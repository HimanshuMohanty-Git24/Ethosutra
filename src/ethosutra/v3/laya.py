"""The local Laya decision provider (V3).

Laya is a non-autoregressive decision model (``convaiinnovations/laya``, Apache-2.0): a ModernBERT-large
encoder plus a small decision head that scores every option of a ``choice`` question at its own ``[MASK]``
marker and softmaxes over that question's options. It never generates text, so there is nothing to parse.

This module reimplements loading and inference with plain ``torch`` + ``transformers`` (the ``laya`` PyPI
package is deliberately not used). The checkpoint is the classic English root checkpoint at a pinned,
reviewed revision; ``model.safetensors`` is verified against a pinned SHA-256 before every load and loading
is refused on mismatch. Weights live outside the repository (``default_model_dir()``).

Decisions:

* only the ``choice`` question type is used; an item has 2..8 options with unique keys;
* probabilities are softmax(logits / T), with T looked up per option-count bucket in the checkpoint's
  ``rl_agent_config.json`` (``temperature_by_options``, else ``temperature[0]``), optionally overridden,
  and clamped to [0.5, 5.0];
* probabilities are reported as integer permille that sum to exactly 1000 (largest-remainder rounding,
  ties to the lowest index); the choice is the argmax of the permille values (ties to the lowest index)
  and the confidence is the permille of the chosen option;
* Laya has no built-in abstention: a result abstains when its confidence is below ``min_confidence``;
* **batch independence:** every item is evaluated in its own forward pass (batch of one, no padding), so a
  result never depends on which other items were submitted with it. Padded batching was measured not to
  reproduce single-item logits bit for bit on CPU, so a permille value could cross a rounding boundary
  depending on its batch-mates (``batch_consistency`` repeats the measurement; the numbers are in
  ``research/reports/laya-evaluation.md``). The intra-op thread count is set explicitly for the same reason.

Importing this module never imports torch or transformers; they are imported lazily when a
``LayaDecider`` is constructed.
"""

from __future__ import annotations

import gc
import hashlib
import importlib.util
import json
import math
import os
import sys
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

LAYA_REPO = "convaiinnovations/laya"
LAYA_REVISION = "55cf4c4ebb4ebe31b2550e8bdf3bd21b99753851"
LAYA_SHA256 = "891102d372688fc2a094dac56a384bc537b87c63f21f9f3dac0be2b7cbc8d86c"
LAYA_WEIGHTS_BYTES = 842_609_210
LAYA_LICENSE = "Apache-2.0"
LAYA_MODEL_ID = f"{LAYA_REPO}@{LAYA_REVISION[:12]}"
WEIGHTS_FILE = "model.safetensors"
LAYA_FILES: tuple[str, ...] = (
    "rl_agent_config.json",
    "encoder/config.json",
    "tokenizer/tokenizer.json",
    "tokenizer/tokenizer_config.json",
    WEIGHTS_FILE,
)

QTYPE_CHOICE = 0  # QTYPES = {"choice": 0, "score": 1, "noul": 2}
MIN_OPTIONS = 2
MAX_OPTIONS = 8
OPTION_TOKEN_CAP = 48
TEMPERATURE_MIN = 0.5
TEMPERATURE_MAX = 5.0
TEMPERATURE_BUCKETS = ("choice:2", "choice:3-5", "choice:6-10", "choice:11+")
DEFAULT_MIN_CONFIDENCE = 600
DEFAULT_MAX_LEN = 512
DEFAULT_HEAD_MAX_LEN = 192
PERMILLE = 1000
_MB = 1024.0 * 1024.0


class LayaIntegrityError(RuntimeError):
    """The weights on disk are missing or do not match the pinned revision; loading is refused."""


@dataclass(frozen=True)
class LayaItem:
    """One decision put to Laya, phrased from the individual's own perspective."""

    item_id: str
    category: str
    instructions: str
    options: tuple[tuple[str, str], ...]
    state: str


@dataclass(frozen=True)
class LayaResult:
    """Laya's answer to one item. ``probabilities`` are permille in the item's option order."""

    item_id: str
    probabilities: tuple[int, ...]
    choice: int
    confidence: int
    abstained: bool
    latency_ms: float
    model: str


@dataclass(frozen=True)
class EncodedSequence:
    """Token ids of one question and the positions of its option markers."""

    ids: tuple[int, ...]
    markers: tuple[int, ...]
    state_tokens: int
    state_kept: int

    @property
    def state_truncated(self) -> bool:
        return self.state_kept < self.state_tokens


class TokenizerLike(Protocol):
    """The part of a Hugging Face tokenizer that ``build_sequence`` uses."""

    mask_token: str
    mask_token_id: int
    cls_token_id: int
    sep_token_id: int

    def __call__(self, text: str, *, add_special_tokens: bool = ...) -> Mapping[str, Any]: ...


# --------------------------------------------------------------------------------------------- pure helpers


def validate_item(item: LayaItem) -> None:
    """Reject items Laya cannot answer faithfully (raises ``ValueError``)."""
    if not item.item_id:
        raise ValueError("item_id must be non-empty")
    if not item.category:
        raise ValueError(f"item {item.item_id!r}: category must be non-empty")
    if not item.instructions.strip():
        raise ValueError(f"item {item.item_id!r}: instructions must be non-empty")
    n = len(item.options)
    if not MIN_OPTIONS <= n <= MAX_OPTIONS:
        raise ValueError(f"item {item.item_id!r}: needs {MIN_OPTIONS}..{MAX_OPTIONS} options, got {n}")
    keys = [key for key, _ in item.options]
    if any(not key.strip() for key in keys):
        raise ValueError(f"item {item.item_id!r}: option keys must be non-empty")
    if len(set(keys)) != n:
        raise ValueError(f"item {item.item_id!r}: option keys must be unique, got {keys}")


def render_options(options: Sequence[tuple[str, str]]) -> list[str]:
    """Choice options as Laya renders them: ``"key: description"``, or ``"key"`` without a description."""
    return [key if not description else f"{key}: {description}" for key, description in options]


def temperature_bucket(n_options: int) -> str:
    """Key of the per-cardinality temperature for a choice question with ``n_options`` options."""
    if n_options < 1:
        raise ValueError("a question needs at least one option")
    if n_options <= 2:
        return "choice:2"
    if n_options <= 5:
        return "choice:3-5"
    if n_options <= 10:
        return "choice:6-10"
    return "choice:11+"


def clamp_temperature(value: float) -> float:
    if not math.isfinite(value) or value <= 0.0:
        raise ValueError(f"temperature must be a positive finite number, got {value!r}")
    return min(TEMPERATURE_MAX, max(TEMPERATURE_MIN, value))


def resolve_temperature(
    n_options: int,
    by_options: Mapping[str, float],
    default: float,
    override: Mapping[str, float] | None = None,
) -> float:
    """Temperature for a choice question: override, else the checkpoint's bucket, else its default; clamped."""
    bucket = temperature_bucket(n_options)
    if override is not None and bucket in override:
        return clamp_temperature(float(override[bucket]))
    if bucket in by_options:
        return clamp_temperature(float(by_options[bucket]))
    return clamp_temperature(float(default))


def softmax(logits: Sequence[float], temperature: float = 1.0) -> list[float]:
    """Numerically stable softmax of ``logits / temperature`` in double precision."""
    if not logits:
        raise ValueError("softmax of an empty sequence")
    if temperature <= 0.0:
        raise ValueError("temperature must be positive")
    scaled = [float(x) / temperature for x in logits]
    if not all(math.isfinite(x) for x in scaled):
        raise ValueError(f"non-finite logits: {list(logits)}")
    top = max(scaled)
    exps = [math.exp(x - top) for x in scaled]
    total = sum(exps)
    return [e / total for e in exps]


def to_permille(probabilities: Sequence[float]) -> tuple[int, ...]:
    """Integer permille summing to exactly 1000 (largest remainder; remainder ties go to the lowest index)."""
    if not probabilities:
        raise ValueError("no probabilities")
    if any(not math.isfinite(p) or p < 0.0 for p in probabilities):
        raise ValueError(f"invalid probabilities: {list(probabilities)}")
    total = sum(probabilities)
    if total <= 0.0:
        raise ValueError("probabilities sum to zero")
    scaled = [p / total * PERMILLE for p in probabilities]
    floors = [math.floor(x) for x in scaled]
    missing = PERMILLE - sum(floors)
    order = sorted(range(len(scaled)), key=lambda i: (-(scaled[i] - floors[i]), i))
    for i in order[:missing]:
        floors[i] += 1
    return tuple(int(v) for v in floors)


def argmax_lowest(values: Sequence[int]) -> int:
    """Index of the largest value; ties go to the lowest index."""
    if not values:
        raise ValueError("argmax of an empty sequence")
    best = 0
    for i, value in enumerate(values):
        if value > values[best]:
            best = i
    return best


def decide(
    item_id: str,
    logits: Sequence[float],
    temperature: float,
    min_confidence: int,
    latency_ms: float,
) -> LayaResult:
    """Turn raw option logits into a ``LayaResult`` (calibrated permille, choice, abstention)."""
    permille = to_permille(softmax(logits, temperature))
    choice = argmax_lowest(permille)
    confidence = permille[choice]
    return LayaResult(
        item_id=item_id,
        probabilities=permille,
        choice=choice,
        confidence=confidence,
        abstained=confidence < min_confidence,
        latency_ms=latency_ms,
        model=LAYA_MODEL_ID,
    )


def build_sequence(
    tok: TokenizerLike,
    state: str,
    instructions: str,
    options: Sequence[tuple[str, str]],
    *,
    max_len: int = DEFAULT_MAX_LEN,
    head_max_len: int = DEFAULT_HEAD_MAX_LEN,
) -> EncodedSequence:
    """``[CLS] choice question: <ins> [SEP] [MASK] opt0 [MASK] opt1 ... [SEP] <state> [SEP]``.

    Mirrors the checkpoint's training-time encoding: option texts are capped at 48 tokens, shrunk evenly
    when the options would leave fewer than 16 tokens of the head budget for the instructions, and the
    state fills the remaining room (truncated on the right).
    """
    mask_tok = tok.mask_token
    rendered = render_options(options)
    ins = str(instructions).replace(mask_tok, " ")
    head_ids = list(tok(f"choice question: {ins}", add_special_tokens=False)["input_ids"])
    opt_ids: list[list[int]] = [
        [
            tok.mask_token_id,
            *list(tok(" " + text.replace(mask_tok, " "), add_special_tokens=False)["input_ids"])[:OPTION_TOKEN_CAP],
        ]
        for text in rendered
    ]
    opt_budget = head_max_len - sum(len(o) for o in opt_ids)
    if opt_budget < 16:
        per = max(4, (head_max_len - 16) // max(1, len(opt_ids)))
        opt_ids = [o[:per] for o in opt_ids]
        opt_budget = head_max_len - sum(len(o) for o in opt_ids)
    head_ids = head_ids[: max(8, opt_budget)]
    ids = [tok.cls_token_id, *head_ids, tok.sep_token_id]
    markers: list[int] = []
    for o in opt_ids:
        markers.append(len(ids))
        ids.extend(o)
    ids.append(tok.sep_token_id)
    room = max(0, max_len - len(ids) - 1)
    state_ids = list(tok(state.replace(mask_tok, " "), add_special_tokens=False)["input_ids"])
    kept = state_ids[:room]
    ids = [*ids, *kept, tok.sep_token_id]
    return EncodedSequence(
        ids=tuple(int(i) for i in ids[:max_len]),
        markers=tuple(m for m in markers if m < max_len),
        state_tokens=len(state_ids),
        state_kept=len(kept),
    )


# --------------------------------------------------------------------------------------------- weights


def default_model_dir() -> Path:
    """Where the pinned weights live: ``$ETHOSUTRA_LAYA_DIR``, else a per-user data folder (outside the repo)."""
    override = os.environ.get("ETHOSUTRA_LAYA_DIR")
    if override:
        return Path(override)
    local = os.environ.get("LOCALAPPDATA")
    if local:
        root = Path(local)
    else:
        xdg = os.environ.get("XDG_DATA_HOME")
        root = Path(xdg) if xdg else Path.home() / ".local" / "share"
    return root / "ethosutra" / "models" / f"laya-{LAYA_REVISION[:7]}"


def sha256_file(path: Path, chunk: int = 8 * 1024 * 1024) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while block := handle.read(chunk):
            digest.update(block)
    return digest.hexdigest()


def missing_files(model_dir: Path) -> list[str]:
    return [name for name in LAYA_FILES if not (model_dir / name).is_file()]


def verify_weights(model_dir: Path) -> str:
    """Check that every pinned file is present and the weights match the pinned SHA-256; return the hash."""
    missing = missing_files(model_dir)
    if missing:
        raise LayaIntegrityError(f"Laya files missing in {model_dir}: {missing}")
    weights = model_dir / WEIGHTS_FILE
    size = weights.stat().st_size
    if size != LAYA_WEIGHTS_BYTES:
        raise LayaIntegrityError(f"{weights} has {size} bytes, expected {LAYA_WEIGHTS_BYTES}; refusing to load")
    digest = sha256_file(weights)
    if digest != LAYA_SHA256:
        raise LayaIntegrityError(f"{weights} sha256 {digest} != pinned {LAYA_SHA256}; refusing to load")
    return digest


def laya_available(model_dir: Path | None = None) -> bool:
    """Weights present (size-checked, not hashed) and the inference stack importable. Never downloads."""
    directory = model_dir if model_dir is not None else default_model_dir()
    if missing_files(directory):
        return False
    if (directory / WEIGHTS_FILE).stat().st_size != LAYA_WEIGHTS_BYTES:
        return False
    return all(importlib.util.find_spec(name) is not None for name in ("torch", "transformers", "safetensors"))


def memory_mb() -> tuple[float, float]:
    """(current, peak) resident memory of this process in MiB; NaN where the platform gives no answer."""
    if sys.platform == "win32":
        import ctypes  # noqa: PLC0415 - platform specific
        from ctypes import wintypes  # noqa: PLC0415

        class _Counters(ctypes.Structure):
            _fields_ = [
                ("cb", wintypes.DWORD),
                ("PageFaultCount", wintypes.DWORD),
                ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t),
            ]

        kernel32 = ctypes.windll.kernel32
        kernel32.GetCurrentProcess.restype = wintypes.HANDLE
        kernel32.K32GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(_Counters), wintypes.DWORD]
        kernel32.K32GetProcessMemoryInfo.restype = wintypes.BOOL
        counters = _Counters()
        counters.cb = ctypes.sizeof(_Counters)
        if not kernel32.K32GetProcessMemoryInfo(kernel32.GetCurrentProcess(), ctypes.byref(counters), counters.cb):
            return (math.nan, math.nan)
        return (counters.WorkingSetSize / _MB, counters.PeakWorkingSetSize / _MB)
    import resource  # noqa: PLC0415 - POSIX only

    peak_raw = float(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
    peak = peak_raw / _MB if sys.platform == "darwin" else peak_raw / 1024.0
    current = math.nan
    statm = Path("/proc/self/statm")
    if statm.is_file():
        pages = int(statm.read_text().split()[1])
        current = pages * os.sysconf("SC_PAGE_SIZE") / _MB
    return (current, peak)


DEFAULT_THREADS = 12  # fastest of 4/6/8/12/16 measured on the development i5-1240P (12 cores, 16 threads)


def default_threads() -> int:
    """Intra-op threads used when none are given: ``DEFAULT_THREADS``, capped by the logical CPU count."""
    return max(1, min(DEFAULT_THREADS, os.cpu_count() or 1))


# --------------------------------------------------------------------------------------------- model


def _build_decision_model(encoder: Any, head_layers: int, n_act: int) -> Any:
    """The checkpoint's ``DecisionModel``; module names match the saved state dict."""
    import torch  # noqa: PLC0415 - optional heavy dependency
    from torch import nn  # noqa: PLC0415

    class DecisionModel(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.encoder = encoder
            d = int(encoder.config.hidden_size)
            nhead = max(1, d // 64)
            layer = nn.TransformerEncoderLayer(d, nhead, 4 * d, 0.1, batch_first=True, norm_first=True)
            self.head = nn.TransformerEncoder(layer, head_layers, enable_nested_tensor=False)
            self.type_emb = nn.Embedding(3, d)
            self.scorer = nn.Sequential(nn.LayerNorm(d), nn.Linear(d, d), nn.GELU(), nn.Linear(d, 1))
            self.act_head = nn.Sequential(nn.Linear(d + 4, 256), nn.GELU(), nn.Linear(256, n_act))
            self.register_buffer("temperature", torch.ones(3))

        def forward(self, input_ids: Any, attention_mask: Any, marker_pos: Any, marker_mask: Any, qtype: Any) -> Any:
            h = self.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state
            h = h + self.type_emb(qtype)[:, None, :]
            pad = ~attention_mask.bool()
            for block in self.head.layers:
                h = block(h, src_key_padding_mask=pad)
            idx = marker_pos.clamp(min=0)[:, :, None].expand(-1, -1, h.size(-1))
            m = torch.gather(h, 1, idx)
            logits = self.scorer(m).squeeze(-1).float()
            return logits.masked_fill(~marker_mask, -1e4)

    return DecisionModel()


class LayaDecider:
    """Loads the pinned Laya checkpoint on CPU (fp32) and answers ``LayaItem`` choice questions."""

    def __init__(
        self,
        model_dir: Path | None = None,
        *,
        threads: int | None = None,
        min_confidence: int = DEFAULT_MIN_CONFIDENCE,
        temperature_override: dict[str, float] | None = None,
        download: bool = False,
    ) -> None:
        if not 0 <= min_confidence <= PERMILLE:
            raise ValueError(f"min_confidence must be in 0..{PERMILLE} permille, got {min_confidence}")
        if threads is not None and threads < 1:
            raise ValueError(f"threads must be >= 1, got {threads}")
        if temperature_override is not None:
            unknown = sorted(set(temperature_override) - set(TEMPERATURE_BUCKETS))
            if unknown:
                raise ValueError(f"unknown temperature buckets {unknown}; known: {list(TEMPERATURE_BUCKETS)}")
            for value in temperature_override.values():
                clamp_temperature(float(value))
        directory = model_dir if model_dir is not None else default_model_dir()
        started = time.perf_counter()
        if download:
            self.ensure_weights(directory)
            digest = LAYA_SHA256
        else:
            digest = verify_weights(directory)
        verify_seconds = time.perf_counter() - started

        import torch  # noqa: PLC0415 - optional heavy dependency
        from safetensors.torch import load_file  # noqa: PLC0415
        from transformers import AutoConfig, AutoModel, AutoTokenizer  # noqa: PLC0415

        self._torch: Any = torch
        self.model_dir = directory
        self.min_confidence = min_confidence
        self.threads = threads if threads is not None else default_threads()
        torch.set_num_threads(self.threads)
        loading = time.perf_counter()
        self.cfg: dict[str, Any] = json.loads((directory / "rl_agent_config.json").read_text(encoding="utf-8"))
        self.max_len = int(self.cfg.get("max_len", DEFAULT_MAX_LEN))
        self.head_max_len = int(self.cfg.get("head_max_len", DEFAULT_HEAD_MAX_LEN))
        self._tokenizer: Any = AutoTokenizer.from_pretrained(str(directory / "tokenizer"), local_files_only=True)
        encoder_config: Any = AutoConfig.from_pretrained(str(directory / "encoder"), local_files_only=True)
        encoder: Any = AutoModel.from_config(encoder_config, attn_implementation="sdpa")  # type: ignore[no-untyped-call]
        encoder.config.reference_compile = False
        model = _build_decision_model(encoder, int(self.cfg["head_layers"]), len(self.cfg["act_costs"]) + 1)
        state = load_file(str(directory / WEIGHTS_FILE))
        self.checkpoint_dtypes = sorted({str(t.dtype).removeprefix("torch.") for t in state.values()})
        self.checkpoint_tensors = len(state)
        model.load_state_dict(state, strict=True)  # raises with the exact missing/unexpected keys
        del state
        gc.collect()
        model.float()
        model.eval()
        self._model: Any = model
        self.load_seconds = time.perf_counter() - loading
        self.verify_seconds = verify_seconds
        self.sha256 = digest
        self.param_count = int(sum(p.numel() for p in model.parameters()))
        self._temperature_default = float(self.cfg.get("temperature", [1.0, 1.0, 1.0])[QTYPE_CHOICE])
        self._temperature_by_options: dict[str, float] = {
            str(k): float(v) for k, v in dict(self.cfg.get("temperature_by_options", {})).items()
        }
        self._temperature_override = dict(temperature_override) if temperature_override else None
        self._checkpoint_temperature = [float(x) for x in model.temperature.tolist()]

    # ---------------------------------------------------------------------------------------- weights

    @staticmethod
    def ensure_weights(model_dir: Path | None = None) -> Path:
        """Download any missing pinned file from the reviewed revision, then verify the weights' SHA-256."""
        directory = model_dir if model_dir is not None else default_model_dir()
        missing = missing_files(directory)
        if missing:
            from huggingface_hub import hf_hub_download  # noqa: PLC0415 - only needed to download

            directory.mkdir(parents=True, exist_ok=True)
            for name in missing:
                hf_hub_download(LAYA_REPO, name, revision=LAYA_REVISION, local_dir=str(directory))
        verify_weights(directory)
        return directory

    # ---------------------------------------------------------------------------------------- inference

    def temperature(self, n_options: int) -> float:
        return resolve_temperature(
            n_options, self._temperature_by_options, self._temperature_default, self._temperature_override
        )

    def encode(self, item: LayaItem) -> EncodedSequence:
        validate_item(item)
        encoded = build_sequence(
            self._tokenizer,
            item.state,
            item.instructions,
            item.options,
            max_len=self.max_len,
            head_max_len=self.head_max_len,
        )
        if len(encoded.markers) != len(item.options):
            raise ValueError(f"item {item.item_id!r}: options do not fit in head_max_len={self.head_max_len}")
        return encoded

    def _forward(self, batch: Sequence[EncodedSequence]) -> list[tuple[float, ...]]:
        """Raw option logits for each sequence (padded to the longest when more than one is given)."""
        if self._model is None:
            raise RuntimeError("LayaDecider is closed")
        torch = self._torch
        n = len(batch)
        width = max(len(e.ids) for e in batch)
        kmax = max(len(e.markers) for e in batch)
        pad_id = int(self._tokenizer.pad_token_id)
        input_ids = torch.full((n, width), pad_id, dtype=torch.long)
        attention = torch.zeros((n, width), dtype=torch.long)
        marker_pos = torch.zeros((n, kmax), dtype=torch.long)
        marker_mask = torch.zeros((n, kmax), dtype=torch.bool)
        for row, enc in enumerate(batch):
            input_ids[row, : len(enc.ids)] = torch.tensor(enc.ids, dtype=torch.long)
            attention[row, : len(enc.ids)] = 1
            marker_pos[row, : len(enc.markers)] = torch.tensor(enc.markers, dtype=torch.long)
            marker_mask[row, : len(enc.markers)] = True
        qtype = torch.full((n,), QTYPE_CHOICE, dtype=torch.long)
        if torch.get_num_threads() != self.threads:
            torch.set_num_threads(self.threads)
        with torch.inference_mode():
            logits = self._model(input_ids, attention, marker_pos, marker_mask, qtype)
        rows = logits.double().tolist()
        return [tuple(float(x) for x in rows[r][: len(enc.markers)]) for r, enc in enumerate(batch)]

    def evaluate_detailed(self, items: list[LayaItem]) -> list[tuple[LayaResult, tuple[float, ...]]]:
        """Results plus the raw (uncalibrated) option logits, one forward pass per item."""
        out: list[tuple[LayaResult, tuple[float, ...]]] = []
        for item in items:
            started = time.perf_counter()
            encoded = self.encode(item)
            logits = self._forward([encoded])[0]
            temperature = self.temperature(len(item.options))
            latency_ms = (time.perf_counter() - started) * 1000.0
            out.append((decide(item.item_id, logits, temperature, self.min_confidence, latency_ms), logits))
        return out

    def evaluate(self, items: list[LayaItem]) -> list[LayaResult]:
        """Answer each item independently (batch of one; results never depend on the other items)."""
        return [result for result, _ in self.evaluate_detailed(items)]

    def batch_consistency(self, items: list[LayaItem], batch_size: int = 8) -> dict[str, Any]:
        """Measure whether padded batching or re-running changes any result versus single-item evaluation."""
        if batch_size < 2:
            raise ValueError("batch_size must be >= 2")
        encoded = [self.encode(item) for item in items]
        single = [self._forward([e])[0] for e in encoded]
        repeat = [self._forward([e])[0] for e in encoded]
        batched: list[tuple[float, ...]] = []
        for start in range(0, len(encoded), batch_size):
            batched.extend(self._forward(encoded[start : start + batch_size]))
        changed_values = 0
        changed_items = 0
        choice_changes = 0
        max_permille = 0
        max_logit = 0.0
        total_values = 0
        for item, a, b in zip(items, single, batched, strict=True):
            t = self.temperature(len(item.options))
            pa, pb = to_permille(softmax(a, t)), to_permille(softmax(b, t))
            diffs = [abs(x - y) for x, y in zip(pa, pb, strict=True)]
            total_values += len(diffs)
            changed_values += sum(1 for d in diffs if d)
            changed_items += int(any(diffs))
            choice_changes += int(argmax_lowest(pa) != argmax_lowest(pb))
            max_permille = max(max_permille, *diffs)
            max_logit = max(max_logit, *(abs(x - y) for x, y in zip(a, b, strict=True)))
        lengths = [len(e.ids) for e in encoded]
        return {
            "items": len(items),
            "batch_size": batch_size,
            "sequence_tokens_min": min(lengths),
            "sequence_tokens_max": max(lengths),
            "repeat_single_bit_identical": single == repeat,
            "batched_bit_identical": single == batched,
            "batched_max_abs_logit_diff": max_logit,
            "batched_permille_values_changed": changed_values,
            "batched_permille_values_total": total_values,
            "batched_items_with_permille_change": changed_items,
            "batched_choice_changes": choice_changes,
            "batched_max_abs_permille_diff": max_permille,
        }

    # ---------------------------------------------------------------------------------------- reporting

    def info(self) -> dict[str, Any]:
        import transformers  # noqa: PLC0415 - already imported by __init__

        current, peak = memory_mb()
        table = {
            bucket: self.temperature(int(bucket.split(":")[1].split("-")[0].rstrip("+")))
            for bucket in TEMPERATURE_BUCKETS
        }
        return {
            "repo": LAYA_REPO,
            "revision": LAYA_REVISION,
            "sha256": self.sha256,
            "license": LAYA_LICENSE,
            "model": LAYA_MODEL_ID,
            "model_dir": str(self.model_dir),
            "params": self.param_count,
            "checkpoint_dtypes": self.checkpoint_dtypes,
            "checkpoint_tensors": self.checkpoint_tensors,
            "dtype": str(next(self._model.parameters()).dtype).removeprefix("torch."),
            "device": "cpu",
            "threads": self.threads,
            "torch": str(self._torch.__version__),
            "transformers": str(transformers.__version__),
            "max_len": self.max_len,
            "head_max_len": self.head_max_len,
            "evaluation_mode": "single-item forward passes (batch of one, no padding)",
            "min_confidence": self.min_confidence,
            "temperature_config_default": self._temperature_default,
            "temperature_config_by_options": dict(sorted(self._temperature_by_options.items())),
            "temperature_override": self._temperature_override,
            "temperature_effective": table,
            "checkpoint_temperature_buffer": self._checkpoint_temperature,
            "verify_seconds": self.verify_seconds,
            "load_seconds": self.load_seconds,
            "rss_mb": current,
            "peak_rss_mb": peak,
        }

    def close(self) -> None:
        self._model = None
        self._tokenizer = None
        gc.collect()
