# Licensing

Ethosutra contains several kinds of material. They do not all come under one licence, and third-party material keeps
its own terms. This file says which terms apply to what. If anything here conflicts with a licence text, the licence
text governs.

| Material | Where | Terms |
|---|---|---|
| Ethosutra source code: engine, cognition, gateway, tools, tests, the Ethosutra Live dashboard and the website's source | `src/`, `tests/`, `scripts/`, `infrastructure/`, `web/`, `website/` (code) | [Apache License 2.0](LICENSE) |
| The project's own documentation, protocols, reports and decision records | `docs/`, `research/`, `*.md` | Apache License 2.0, as part of the repository |
| Data derived from the Season One run archives: the evidence pack and the website's datasets | `research/season-one/evidence/`, `website/public/data/` | Apache License 2.0, as part of the repository. See [docs/data.md](docs/data.md) for what each dataset is |
| Recorded model replies (what the language model wrote for simulated people) | inside the evidence pack, `website/public/data/runs/*/conversations.json` | Published by the project as research records, under the repository's licence. They are outputs of a language model, not statements by any person |
| Philosophical corpus passages | `corpora/processed/`, `website/public/data/curricula/` | Public-domain translations (published before 1930, public domain in the United States). Not relicensed. Source, translator and edition of each passage: `corpora/sources.yaml`, `corpora/manifests/corpus.json` |
| Third-party images and textures | `website/public/assets/` | CC0 1.0 or public domain. Not relicensed. Credits: `website/public/assets/credits.json` and `website/public/assets/meaning/CREDITS.json`, and the website's About page |
| Fonts: Fraunces, Inter, IBM Plex Mono (bundled into the built website from Fontsource packages) | `website/node_modules/@fontsource*` at build time | SIL Open Font License 1.1. Not relicensed |
| Software dependencies | `uv.lock`, `website/package-lock.json`, `web/package-lock.json` | Their own licences (MIT, Apache-2.0, BSD, ISC, Zlib and similar; none copyleft at the time of the v1.0.0 audit) |
| Laya decision model weights (`convaiinnovations/laya`) | not included; fetched by the user | Apache-2.0, from its publisher on Hugging Face. Ethosutra pins it by revision and SHA-256 and does not redistribute it |

## What is not distributed

- **The Season One run archives** (SQLite, about 1.5 GB with checkpoints and inference records). They are kept by the
  project and are not part of this repository or release. The evidence pack and the website's datasets are derived
  from them, read-only, with the archives' hashes recorded. See [docs/data.md](docs/data.md).
- **The original agent directives** that guided development (`MasterPrompt*.md`). They are private engineering
  documents; [docs/release/provenance.md](docs/release/provenance.md) describes the public release and what it leaves
  out.
- **Model weights, provider credentials and account data** of any kind.

## Using the material

- Code: under Apache-2.0, with its notice and change requirements.
- Corpus passages: public domain in the United States. Check the status in your own jurisdiction.
- Images: CC0 or public domain. The credits are given as a courtesy and to make provenance checkable.
- Datasets and reports: under the repository's licence. Please cite the project ([CITATION.cff](CITATION.cff)) and
  keep the distinction it draws between recorded facts, derived metrics and interpretation.
