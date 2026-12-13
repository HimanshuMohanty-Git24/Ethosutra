"""Shared-prefix KV caching gives the same greedy output as the plain path (tiny random Qwen3, CPU fp32)."""

from __future__ import annotations

from pathlib import Path

import pytest

from ethosutra.inference.base import GenerationRequest

torch = pytest.importorskip("torch")
transformers = pytest.importorskip("transformers")
tokenizers = pytest.importorskip("tokenizers")

CHATML = (
    "{% for m in messages %}<|im_start|>{{ m['role'] }}\n{{ m['content'] }}<|im_end|>\n{% endfor %}"
    "{% if add_generation_prompt %}<|im_start|>assistant\n{% endif %}"
)
WORDS = [
    "you",
    "are",
    "a",
    "person",
    "living",
    "in",
    "wild",
    "land",
    "with",
    "others",
    "reply",
    "in",
    "json",
    "i",
    "am",
    "hungry",
    "and",
    "see",
    "berries",
    "near",
    "stranger",
    "offers",
    "wood",
    "for",
    "food",
    "night",
    "falls",
    "cold",
    "water",
    "river",
    "walk",
    "east",
    "west",
    "build",
    "hut",
    "rest",
    "sleep",
    "talk",
]


def _tiny_model(path: Path) -> None:
    from tokenizers import Tokenizer, models, pre_tokenizers
    from transformers import PreTrainedTokenizerFast, Qwen3Config, Qwen3ForCausalLM

    specials = ["<pad>", "<unk>", "<|im_start|>", "<|im_end|>"]
    vocab = {w: i for i, w in enumerate([*specials, "system", "user", "assistant", *sorted(set(WORDS))])}
    tok = Tokenizer(models.WordLevel(vocab=vocab, unk_token="<unk>"))
    tok.pre_tokenizer = pre_tokenizers.WhitespaceSplit()
    fast = PreTrainedTokenizerFast(
        tokenizer_object=tok,
        pad_token="<pad>",
        unk_token="<unk>",
        eos_token="<|im_end|>",
        additional_special_tokens=["<|im_start|>"],
    )
    fast.chat_template = CHATML
    fast.save_pretrained(path)
    torch.manual_seed(0)
    cfg = Qwen3Config(
        vocab_size=len(vocab),
        hidden_size=32,
        intermediate_size=64,
        num_hidden_layers=2,
        num_attention_heads=4,
        num_key_value_heads=2,
        head_dim=8,
        max_position_embeddings=512,
        eos_token_id=vocab["<|im_end|>"],
        pad_token_id=vocab["<pad>"],
    )
    Qwen3ForCausalLM(cfg).save_pretrained(path)


def _reqs() -> list[GenerationRequest]:
    sys_a = "you are a person living in wild land with others reply in json " * 6
    sys_b = "walk east west build hut rest sleep talk " * 4
    users = ["i am hungry and see berries near", "stranger offers wood for food", "night falls cold", "water river"]
    out = [
        GenerationRequest(
            f"a{i}", ({"role": "system", "content": sys_a}, {"role": "user", "content": u}), 8, 0.0, 1.0, i
        )
        for i, u in enumerate(users)
    ]
    out.append(
        GenerationRequest(
            "b0", ({"role": "system", "content": sys_b}, {"role": "user", "content": "rest"}), 8, 0.0, 1.0, 9
        )
    )
    return out


def test_prefix_cache_matches_plain_greedy(tmp_path: Path) -> None:
    from ethosutra.inference.transformers_provider import TransformersProvider

    _tiny_model(tmp_path)
    plain = TransformersProvider(str(tmp_path), dtype="float32", batch_size=3)
    cached = TransformersProvider(str(tmp_path), dtype="float32", batch_size=3, prefix_cache=True)
    a, b = plain.generate(_reqs()), cached.generate(_reqs())
    assert [r.text for r in a] == [r.text for r in b]
    assert [r.prompt_tokens for r in a] == [r.prompt_tokens for r in b]
    assert [r.completion_tokens for r in a] == [r.completion_tokens for r in b]
    st = cached.info()["stats"]
    assert st["prefix_cached_batches"] >= 3 and st["prefix_tokens_saved"] > 0  # two prefixes -> separate batches
    assert plain.info()["stats"]["prefix_cached_batches"] == 0


def test_chunked_prefill_matches_plain_greedy(tmp_path: Path) -> None:
    from ethosutra.inference.transformers_provider import TransformersProvider

    _tiny_model(tmp_path)
    plain = TransformersProvider(str(tmp_path), dtype="float32", batch_size=3)
    if not plain.prefill_chunk_supported:
        pytest.skip("this transformers version has no chunked prefill")
    expected = [r.text for r in plain.generate(_reqs())]
    assert max(r.prompt_tokens for r in plain.generate(_reqs())) > 8  # several chunks per prompt
    for prefix in (False, True):
        chunked = TransformersProvider(
            str(tmp_path), dtype="float32", batch_size=3, prefill_chunk_size=4, prefix_cache=prefix
        )
        assert [r.text for r in chunked.generate(_reqs())] == expected, f"prefix_cache={prefix}"
        assert chunked.info()["prefill_chunk_size"] == 4


def test_attention_variants_report_and_restore_settings(tmp_path: Path) -> None:
    from ethosutra.inference.benchmark import attention_variants, sdpa_probe
    from ethosutra.inference.transformers_provider import TransformersProvider

    _tiny_model(tmp_path)
    p = TransformersProvider(str(tmp_path), dtype="float32", batch_size=3)
    items = [
        {"id": r.request_id, "system": r.messages[0]["content"], "user": r.messages[1]["content"]} for r in _reqs()
    ]
    assert sdpa_probe(p) == {"skipped": "no CUDA device"}
    out = attention_variants(p, items, rows_per_replica=4, max_new_tokens=6)
    v = out["variants"]
    assert v["default"]["same_text_as_default"] == 1.0
    # fp32 on CPU: every variant that runs must reproduce the default greedy text exactly
    for name in ("chunked_prefill_512", "prefix_cache", "prefix_cache+chunked_prefill_512"):
        assert v[name].get("same_text_as_default") == 1.0, (name, v[name])
    assert out["selected"] in v and "seconds" in v[out["selected"]]
    # settings are restored afterwards
    assert (p.prefix_cache, p.prefill_chunk_size, p.sdpa_backends, p.batch_size) == (False, None, None, 3)
