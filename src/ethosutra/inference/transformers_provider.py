"""Hugging Face Transformers provider (offline-capable GPU/CPU inference).

* One model replica per configured device; batches are split across replicas
  and generated concurrently in threads (CUDA kernels release the GIL). Two
  T4s are *not* treated as unified memory (MasterPrompt §17).
* Requests are sorted by prompt length before batching to minimize padding.
  Batches are capped by count (``batch_size``) and, optionally, by KV-cache
  footprint: ``rows x (longest prompt + max_new_tokens) <= max_batch_tokens``.
* Replicas pull batches from one shared queue (no idle GPU behind a slow one).
* A CUDA out-of-memory error splits the batch in half and retries; the event is
  counted in ``stats["oom_splits"]`` and further batches are capped below the
  failing size.
* Optional shared-prefix caching (``prefix_cache=True``): the system turn, which is
  identical for every request of a purpose, is prefilled once per replica and its
  KV cache is copied into each batch. Inputs become ``prefix + pads + suffix`` with a
  matching attention mask, so positions (derived from the mask) are unchanged.
  Greedy outputs are token-identical to the plain path in fp32 (tested); in fp16
  kernels differ slightly, like any change of batch shape.
* Left padding, chat template with ``enable_thinking=False`` where supported
  (Qwen3 hybrid-thinking models), fp16 on Turing GPUs.
* Sampling seeds: per-batch ``torch.manual_seed`` derived from the requests'
  seeds; HF does not support per-sequence seeds inside one batch, so fresh
  inference is **not** claimed to be reproducible.
"""

from __future__ import annotations

import queue
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from ethosutra.inference.base import GenerationRequest, GenerationResult


def model_provenance(model_path: str) -> dict[str, Any]:
    """Cheap, honest provenance of the weights in ``model_path`` (MasterPrompt §32).

    Small files are hashed; weight files are listed with sizes. If the directory carries a
    hash-verified ``ethosutra_model_manifest.json`` (fetch_model job) its repo, revision and
    per-file hashes are included. Kaggle Models mounts are identified by their handle path.
    """
    import hashlib  # noqa: PLC0415
    import json  # noqa: PLC0415
    from pathlib import Path  # noqa: PLC0415

    root = Path(model_path)
    files = []
    for f in sorted(p for p in root.iterdir() if p.is_file()):
        entry: dict[str, Any] = {"name": f.name, "size": f.stat().st_size}
        if f.stat().st_size <= 64 * 1024 * 1024 and f.suffix != ".safetensors":
            entry["sha256"] = hashlib.sha256(f.read_bytes()).hexdigest()
        files.append(entry)
    out: dict[str, Any] = {"path": str(root), "files": files}
    parts = root.parts
    if "models" in parts:  # /kaggle/input/models/<owner>/<model>/<framework>/<variation>/<version>
        i = len(parts) - 1 - parts[::-1].index("models")
        if len(parts) - i == 6:
            out["kaggle_model"] = "/".join(parts[i + 1 :])
    manifest = root / "ethosutra_model_manifest.json"
    if manifest.exists():
        m = json.loads(manifest.read_text("utf-8"))
        out.update(
            source="huggingface",
            repo=m.get("repo"),
            revision=m.get("revision"),
            license=m.get("license"),
            verified=m.get("verified"),
            weights_sha256={f["path"]: f["sha256"] for f in m.get("files", []) if f.get("sha256")},
        )
    else:
        out["weights_sha256"] = "not computed (identified by mount handle/version and file sizes)"
    return out


class TransformersProvider:
    def __init__(
        self,
        model_path: str,
        *,
        model_name: str | None = None,
        devices: list[int] | None = None,
        dtype: str = "float16",
        batch_size: int = 16,
        enable_thinking: bool = False,
        max_prompt_tokens: int = 4096,
        attn_implementation: str | None = "sdpa",
        max_batch_tokens: int | None = None,
        prefix_cache: bool = False,
        prefill_chunk_size: int | None = None,
        sdpa_backends: list[str] | None = None,
    ) -> None:
        import torch  # noqa: PLC0415 - optional heavy dependency
        from transformers import AutoModelForCausalLM, AutoTokenizer  # noqa: PLC0415

        self.torch = torch
        self.model_path = model_path
        self.model_name = model_name or model_path
        self.batch_size = batch_size
        self.enable_thinking = enable_thinking
        self.max_prompt_tokens = max_prompt_tokens
        self.max_batch_tokens = max_batch_tokens
        self._oom_cap: int | None = None  # learned row cap after an out-of-memory split
        self.prefix_cache = prefix_cache
        from transformers import GenerationConfig  # noqa: PLC0415

        # Chunked prefill bounds the attention/activation memory of long prompts (transformers >= 4.5x).
        self.prefill_chunk_supported = hasattr(GenerationConfig(), "prefill_chunk_size")  # type: ignore[no-untyped-call]
        self.prefill_chunk_size = prefill_chunk_size
        self.sdpa_backends: list[str] | None = None
        cuda = torch.cuda.is_available()
        if devices is None:
            devices = list(range(torch.cuda.device_count())) if cuda else [-1]
        if not cuda:
            devices = [-1]
        self.devices = devices
        torch_dtype = {"float16": torch.float16, "bfloat16": torch.bfloat16, "float32": torch.float32}[dtype]
        if not cuda:
            torch_dtype = torch.float32
        t0 = time.time()
        self.tokenizer: Any = AutoTokenizer.from_pretrained(model_path)
        self.tokenizer.padding_side = "left"
        self.tokenizer.truncation_side = "left"  # over-long prompts lose their oldest context, never the question
        if self.tokenizer.pad_token is None:
            self.tokenizer.pad_token = self.tokenizer.eos_token
        self.models: list[Any] = []
        for d in devices:
            kwargs: dict[str, Any] = {"device_map": f"cuda:{d}" if d >= 0 else "cpu"}
            if attn_implementation:
                kwargs["attn_implementation"] = attn_implementation
            try:
                model: Any = AutoModelForCausalLM.from_pretrained(model_path, dtype=torch_dtype, **kwargs)
            except TypeError:  # transformers < 4.56 used torch_dtype
                model = AutoModelForCausalLM.from_pretrained(model_path, torch_dtype=torch_dtype, **kwargs)
            model.eval()
            self.models.append(model)
        self.load_seconds = time.time() - t0
        if cuda:
            self.set_sdpa_backends(sdpa_backends)
        self.provenance = model_provenance(model_path)
        self._locks = [threading.Lock() for _ in self.models]
        self._stats_lock = threading.Lock()
        self._prefix_kv: list[dict[str, tuple[Any, int]]] = [{} for _ in self.models]
        gc = self.models[0].generation_config
        eos = gc.eos_token_id if isinstance(gc.eos_token_id, list) else [gc.eos_token_id]
        self._eos = {int(x) for x in eos if x is not None} | {
            int(x) for x in (self.tokenizer.eos_token_id, self.tokenizer.pad_token_id) if x is not None
        }
        self.generation_defaults = {k: getattr(gc, k, None) for k in ("top_k", "min_p", "repetition_penalty")}
        self.stats: dict[str, Any] = {
            "batches": 0,
            "sequences": 0,
            "prompt_tokens": 0,
            "completion_tokens": 0,
            "gen_seconds": 0.0,
            "oom_splits": 0,
            "prefix_cached_batches": 0,
            "prefix_tokens_saved": 0,
        }

    # ------------------------------------------------------------------
    def _render(self, messages: tuple[dict[str, str], ...]) -> str:
        msgs = [dict(m) for m in messages]
        try:
            text = self.tokenizer.apply_chat_template(
                msgs, tokenize=False, add_generation_prompt=True, enable_thinking=self.enable_thinking
            )
        except TypeError:
            text = self.tokenizer.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
        return str(text)

    def count_tokens(self, text: str) -> int:
        return len(self.tokenizer(text, add_special_tokens=False)["input_ids"])

    def _generate_batch(self, replica: int, batch: list[tuple[GenerationRequest, str]]) -> list[GenerationResult]:
        try:
            return self._generate_once(replica, batch)
        except self.torch.cuda.OutOfMemoryError:
            if len(batch) == 1:
                raise
        # Retry outside the handler. Inside it, the exception's traceback keeps the failed attempt's
        # activations alive, so every smaller retry ran out of memory too (bench-001, Qwen3-4B).
        self.release_memory()
        half = len(batch) // 2
        with self._stats_lock:
            self.stats["oom_splits"] += 1
            self._oom_cap = min(self._oom_cap or len(batch), half)
        return self._generate_batch(replica, batch[:half]) + self._generate_batch(replica, batch[half:])

    def release_memory(self) -> None:
        import gc  # noqa: PLC0415

        gc.collect()
        if self.torch.cuda.is_available():
            self.torch.cuda.empty_cache()

    SDPA_BACKENDS = ("flash", "efficient", "cudnn", "math")

    def set_sdpa_backends(self, names: list[str] | None) -> None:
        """Restrict the SDPA kernels torch may choose (None: all). Process-global, set between calls.

        ``torch.nn.attention.sdpa_kernel`` is not used: it flips the same global flags on enter and
        exit, so with one thread per replica one thread's exit would undo another's setting mid-call.

        ``math`` must stay allowed: it is the only kernel that accepts every input. bench-002 ran with
        ``["efficient"]``; the first unpadded batch (transformers then passes GQA key/value heads,
        which the efficient kernel rejects) failed with ``RuntimeError: Invalid backend``.
        """
        allowed = set(self.SDPA_BACKENDS if names is None else names)
        unknown = allowed - set(self.SDPA_BACKENDS)
        if unknown:
            raise ValueError(f"unknown SDPA backends {sorted(unknown)}; choose from {self.SDPA_BACKENDS}")
        if "math" not in allowed:
            raise ValueError("SDPA backends must include 'math', the only kernel that accepts every input")
        cuda = self.torch.backends.cuda
        cuda.enable_flash_sdp("flash" in allowed)
        cuda.enable_mem_efficient_sdp("efficient" in allowed)
        cuda.enable_math_sdp("math" in allowed)
        if hasattr(cuda, "enable_cudnn_sdp"):
            cuda.enable_cudnn_sdp("cudnn" in allowed)
        self.sdpa_backends = None if names is None else sorted(allowed)

    PREFIX_MARKER = "<|im_start|>user"  # ChatML: everything before the first user turn is shared

    def split_prefix(self, text: str) -> tuple[str, str]:
        """(shared system-turn prefix, per-request suffix); empty prefix if not ChatML."""
        i = text.find(self.PREFIX_MARKER)
        return (text[:i], text[i:]) if i > 0 else ("", text)

    def _prefix_cache_for(self, replica: int, prefix: str) -> tuple[Any, int]:
        """KV cache of ``prefix`` on ``replica`` (computed once, kept for a few distinct prefixes)."""
        cache = self._prefix_kv[replica]
        if prefix not in cache:
            from transformers import DynamicCache  # noqa: PLC0415

            model = self.models[replica]
            ids = self.tokenizer(prefix, return_tensors="pt", add_special_tokens=False)["input_ids"].to(model.device)
            with self.torch.inference_mode():
                kv = model(ids, past_key_values=DynamicCache(), use_cache=True).past_key_values
            if len(cache) >= 8:
                cache.pop(next(iter(cache)))
            cache[prefix] = (kv, int(ids.shape[1]))
        return cache[prefix]

    def _encode_plain(self, device: Any, prompts: list[str]) -> tuple[dict[str, Any], list[int]]:
        enc = self.tokenizer(
            prompts,
            return_tensors="pt",
            padding=True,
            truncation=True,
            max_length=self.max_prompt_tokens,
            add_special_tokens=False,
        ).to(device)
        return dict(enc), [int(x) for x in enc["attention_mask"].sum(dim=1)]

    def _encode_prefixed(self, replica: int, prompts: list[str]) -> tuple[dict[str, Any], list[int]] | None:
        prefix = self.split_prefix(prompts[0])[0]
        if not prefix or any(not p.startswith(prefix) for p in prompts):
            return None
        import copy  # noqa: PLC0415

        torch = self.torch
        device = self.models[replica].device
        kv, p_len = self._prefix_cache_for(replica, prefix)
        keep = max(1, self.max_prompt_tokens - p_len)
        suffixes = [self.tokenizer(p[len(prefix) :], add_special_tokens=False)["input_ids"][-keep:] for p in prompts]
        width = max(len(s) for s in suffixes)
        pad = self.tokenizer.pad_token_id
        prefix_ids = self.tokenizer(prefix, add_special_tokens=False)["input_ids"]
        ids = [prefix_ids + [pad] * (width - len(s)) + s for s in suffixes]
        mask = [[1] * p_len + [0] * (width - len(s)) + [1] * len(s) for s in suffixes]
        cache = copy.deepcopy(kv)
        cache.batch_repeat_interleave(len(prompts))
        enc = {
            "input_ids": torch.tensor(ids, device=device),
            "attention_mask": torch.tensor(mask, device=device),
            "past_key_values": cache,
        }
        with self._stats_lock:
            self.stats["prefix_cached_batches"] += 1
            self.stats["prefix_tokens_saved"] += p_len * (len(prompts) - 1)
        return enc, [p_len + len(s) for s in suffixes]

    def _generate_once(self, replica: int, batch: list[tuple[GenerationRequest, str]]) -> list[GenerationResult]:
        torch = self.torch
        model = self.models[replica]
        device = model.device
        prompts = [p for _, p in batch]
        encoded = self._encode_prefixed(replica, prompts) if self.prefix_cache else None
        enc, prompt_tokens = encoded if encoded is not None else self._encode_plain(device, prompts)
        reqs = [r for r, _ in batch]
        max_new = max(r.max_new_tokens for r in reqs)
        temperature = reqs[0].temperature
        do_sample = temperature > 0
        gen_kwargs: dict[str, Any] = {
            "max_new_tokens": max_new,
            "do_sample": do_sample,
            "pad_token_id": self.tokenizer.pad_token_id,
        }
        if do_sample:
            gen_kwargs.update(temperature=temperature, top_p=reqs[0].top_p)
        if self.prefill_chunk_size and self.prefill_chunk_supported:
            gen_kwargs["prefill_chunk_size"] = self.prefill_chunk_size
        seed = sum(r.seed for r in reqs) % (2**31)
        with self._locks[replica]:
            t0 = time.time()
            torch.manual_seed(seed)
            with torch.inference_mode():
                out = model.generate(**enc, **gen_kwargs)
            if device.type == "cuda":
                torch.cuda.synchronize(device)
            dt = time.time() - t0
        prompt_len = enc["input_ids"].shape[1]
        results = []
        eos = self._eos
        for i, r in enumerate(reqs):
            new = out[i, prompt_len:].tolist()
            n_new = 0
            for tok in new:
                if tok in eos:
                    break
                n_new += 1
            text = str(self.tokenizer.decode(new[:n_new], skip_special_tokens=True))
            finish = "length" if n_new >= max_new else "stop"
            results.append(
                GenerationResult(
                    r.request_id, text, prompt_tokens[i], n_new, dt * 1000 / len(reqs), finish, self.model_name
                )
            )
        with self._stats_lock:
            self.stats["batches"] += 1
            self.stats["sequences"] += len(reqs)
            self.stats["prompt_tokens"] += sum(x.prompt_tokens for x in results)
            self.stats["completion_tokens"] += sum(x.completion_tokens for x in results)
            self.stats["gen_seconds"] += dt
        return results

    def _make_batches(self, rendered: list[tuple[GenerationRequest, str]]) -> list[list[tuple[GenerationRequest, str]]]:
        """Group by sampling settings, sort by length, cut by row count and KV-token budget.

        A group is cut into evenly sized batches, and into at least one batch per replica when it has
        enough rows: a simulation tick usually asks for fewer decisions than ``batch_size``, and a single
        batch would leave every other GPU idle while decode time barely depends on rows.
        """
        groups: dict[tuple[float, float, int, str], list[tuple[GenerationRequest, str, int]]] = {}
        for r, text in rendered:
            n_tok = min(self.count_tokens(text), self.max_prompt_tokens)
            prefix = self.split_prefix(text)[0] if self.prefix_cache else ""
            groups.setdefault((r.temperature, r.top_p, r.max_new_tokens, prefix), []).append((r, text, n_tok))
        rows_cap = self.batch_size if self._oom_cap is None else max(1, min(self.batch_size, self._oom_cap))
        batches: list[list[tuple[GenerationRequest, str]]] = []
        replicas = max(1, len(self.models))
        for key in sorted(groups):
            n = len(groups[key])
            n_batches = max(-(-n // rows_cap), min(n, replicas))
            group_cap = -(-n // n_batches)  # even split; never above rows_cap
            cur: list[tuple[GenerationRequest, str]] = []
            longest = 0
            for r, text, n_tok in sorted(groups[key], key=lambda x: (x[2], x[0].request_id)):
                longest_if = max(longest, n_tok)
                too_many = len(cur) >= group_cap
                too_big = (
                    self.max_batch_tokens is not None
                    and cur
                    and (len(cur) + 1) * (longest_if + key[2]) > self.max_batch_tokens
                )
                if cur and (too_many or too_big):
                    batches.append(cur)
                    cur, longest_if = [], n_tok
                cur.append((r, text))
                longest = longest_if
            if cur:
                batches.append(cur)
        return batches

    def generate(self, requests: list[GenerationRequest]) -> list[GenerationResult]:
        if not requests:
            return []
        rendered = [(r, self._render(r.messages)) for r in requests]
        # Longest batches first so the tail of the queue is short work.
        batches = sorted(self._make_batches(rendered), key=lambda b: -len(b[-1][1]) * len(b))
        results: dict[str, GenerationResult] = {}
        if len(self.models) == 1:
            for b in batches:
                for res in self._generate_batch(0, b):
                    results[res.request_id] = res
        else:
            work: queue.SimpleQueue[list[tuple[GenerationRequest, str]]] = queue.SimpleQueue()
            for b in batches:
                work.put(b)

            def worker(replica: int) -> list[GenerationResult]:
                out: list[GenerationResult] = []
                while True:
                    try:
                        b = work.get_nowait()
                    except queue.Empty:
                        return out
                    out.extend(self._generate_batch(replica, b))

            with ThreadPoolExecutor(max_workers=len(self.models)) as pool:
                futures = [pool.submit(worker, i) for i in range(len(self.models))]
                for f in futures:
                    for res in f.result():
                        results[res.request_id] = res
        return [results[r.request_id] for r in requests]

    def reset_peak_memory(self) -> None:
        if self.torch.cuda.is_available():
            for d in self.devices:
                if d >= 0:
                    self.torch.cuda.reset_peak_memory_stats(d)

    def info(self) -> dict[str, Any]:
        info: dict[str, Any] = {
            "provider": "transformers",
            "model": self.model_name,
            "path": self.model_path,
            "devices": self.devices,
            "load_seconds": round(self.load_seconds, 2),
            "batch_size": self.batch_size,
            "max_batch_tokens": self.max_batch_tokens,
            "prefix_cache": self.prefix_cache,
            "prefill_chunk_size": self.prefill_chunk_size,
            "prefill_chunk_supported": self.prefill_chunk_supported,
            "sdpa_backends": self.sdpa_backends or "all",
            "attn_implementation": (
                getattr(self.models[0].config, "_attn_implementation", None) if self.models else None
            ),
            "provenance": self.provenance,
            "oom_row_cap": self._oom_cap,
            "generation_defaults": self.generation_defaults,
            "enable_thinking": self.enable_thinking,
            "stats": dict(self.stats),
        }
        try:
            import transformers  # noqa: PLC0415

            info["transformers_version"] = transformers.__version__
            info["torch_version"] = self.torch.__version__
            if self.torch.cuda.is_available():
                info["peak_vram_gb"] = [
                    round(self.torch.cuda.max_memory_allocated(d) / 1e9, 2) for d in self.devices if d >= 0
                ]
        except Exception:
            pass
        return info

    def close(self) -> None:
        self.models.clear()
        for cache in getattr(self, "_prefix_kv", []):
            cache.clear()  # cached prefix KV tensors live on the GPUs too
        if self.torch.cuda.is_available():
            self.torch.cuda.empty_cache()
