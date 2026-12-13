# Kaggle runtime environment (measured)

Measured by job **smoke-001** (kernel `ethosutra-gpu-smoke-test`, accelerator "GPU T4 x2", 2026-12-07,
44 s, 0.01 GPU-h). Raw report: `artifacts/remote/smoke-001/output/smoke_report.json` (local, not committed).

| Item | Measured value |
| --- | --- |
| Python | 3.13.16 (GCC 13.3.0), Linux 6.18, glibc 2.39 |
| CPU / RAM | 4 vCPU, 32.9 GB RAM |
| GPUs | 2 × Tesla T4, 15360 MiB each, compute capability 7.5, driver 580.178 |
| CUDA | nvcc 13.0.88; torch 2.11.0+cu130 |
| Precision | fp16 native; torch reports bf16 "supported" (emulated on Turing, not used) |
| Disk | /kaggle/working 20.9 GB free |
| Internet | available when enabled (PyPI, Hugging Face, GitHub reachable) |
| Libraries present | transformers 5.20.2, accelerate 1.15.0, tokenizers 0.23.3, safetensors 0.8.0, triton 3.6.0, polars 1.35.2, pyarrow 23.0.1, duckdb 1.3.2, pydantic 2.14.1, typer 0.27.3, PyYAML 6.0.3, sentence-transformers 5.7.0, networkx 3.7, numpy 2.1.3 |
| Libraries absent | vllm, llama_cpp, bitsandbytes, flash_attn, xformers, auto_gptq, awq, optimum, outlines, xgrammar |
| Model mount | `/kaggle/input/models/<owner>/<model>/<framework>/<variation>/<version>` |
| Qwen3 on Kaggle Models (official) | `qwen-lm/qwen-3/transformers/{0.6b,1.7b,4b,8b}/1` (hybrid-thinking releases) |
| Qwen3-4B-Instruct-2507 | not published officially on Kaggle Models (only third-party mirrors); fetched from Hugging Face by job fetch-qwen3-4b-2507 |

Generation sanity check: Qwen3-0.6B, batch of 8, 96 new tokens in 1.90 s (50.5 tok/s aggregate), peak
VRAM 1.67 GB, valid JSON output. This is a smoke test, not a throughput benchmark. bench-001 measures the
real workload.

Consequences for the code (ADR 0004):
- code must run on Python 3.11–3.13;
- transformers v5 API (`dtype=` replaces `torch_dtype=`);
- no quantised or vLLM path offline;
- one fp16 replica per T4.
