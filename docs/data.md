# Data: what is published, where it comes from, and what is not

Ethosutra's Season One produced five run archives (SQLite, about 1.5 GB in all with checkpoints and inference
records). This release publishes data **derived** from them, read-only, together with the archives' identities
(event counts, hash-chain heads, checksums), so that every number can be traced. The archives themselves are not
distributed in v1.0.0.

## Published datasets

| Dataset | Location | Size | Contents | Made by |
|---|---|---|---|---|
| Season One evidence pack | `research/season-one/evidence/` | 2.5 MB, 7 JSON | Per-run evidence (populations by year and region, lineages, individuals, knowledge, institutions, hardship, model conversations, contact, Laya counts), the cross-run comparison and the pre-registered contrasts. Checksums: `research/season-one/SHA256SUMS` | `scripts/v3_chronicle_evidence.py`, `v3_compare.py`, `v3_null_hybrid_compare.py` (commands in the final report §9) |
| Reports generated from it | `research/season-one/{tables,timeline,contrasts}.md` | small | Tables, a cited timeline and the contrasts in readable form | `scripts/v3_season_tables.py`, `v3_season_timeline.py`, `v3_null_hybrid_compare.py` |
| Website datasets | `website/public/data/` | 42 MB, 159 files | For each of the five runs: year summaries, monthly world frames, the tiles and what each people knew, people (by region, with an index), recorded beliefs, and the model conversations with in-world fields only; the atlas and technology tree; the curricula; findings; the configuration schema and Season One configurations for the Reproduction Laboratory; redacted copies of the research documents. `manifest.json` records every file's source run, archive event count, chain head and checksum | `website/pipeline/export_site_data.py`, checked by `website/pipeline/check_site_data.py` (more than a thousand assertions against the reports) |
| Philosophical corpus | `corpora/processed/passages.jsonl`, `corpora/manifests/corpus.json` | 1.1 MB | 900 passages, 150 per curriculum, from public-domain translations; per-passage provenance | `scripts/build_corpus.py` from `corpora/sources.yaml` |
| V2 results | `research/reports/universe-a.md`, `universe-a2.md`; `website/public/data/findings/v2.json` | small | The seven-day universes A and A2 | earlier evaluation tools |

Every dataset is published under the repository's licence; the corpus passages stay in the public domain
([LICENSING.md](../LICENSING.md)).

## How to read the numbers

- **Event records are not actions or decisions.** An archive records every state change as an event (births,
  harvests, trades, rate changes, year summaries, …). Most come from deterministic rules; only a small share follow a
  model's reply. The five archives hold 1,558,045 event records, but they are **not five independent histories**: the
  contact branch shares the experiment's first 60 years, and the two local-rules runs are the same history event for
  event through year 99.
- **External model requests.** 1,260 distinct requests across Season One's V3 runs: 539 in the experiment, 540 in the
  AI-driven neutral world and 181 new ones in the contact branch (whose archive also contains the 371 requests it
  inherited from the experiment's first 60 years). The local-rules runs made none.
- **Populations** are the end state at day 36,000 (the end of year 100), not the year-99 summary.
- **Laya** made no authoritative decision in any run; its records are shadow evaluations.

## Not published, and why

| Material | Why not | Effect |
|---|---|---|
| The SQLite run archives and checkpoints | Size (about 1.5 GB) and raw inference records (thread identifiers, token counts, client warnings) that are provider metadata rather than research content | `ethosutra replay`, `chronicles verify` and `chronicles evaluate` need an archive. With this release you can read every derived dataset and run new worlds; you cannot re-verify the recorded hash chains yourself. The website and `website/public/data/manifest.json` show each archive's event count and chain head |
| Laya weights | Third-party model; fetched from its publisher and pinned by SHA-256 | Needed only to run Laya; the local rules run without it |
| V2 raw inference logs | Provider metadata | The V2 reports remain |
| The private agent directives (`MasterPrompt*.md`) | Private engineering documents | Code comments that cite "MasterPrompt §n" refer to them; the design they led to is documented in `docs/` |

The archives are kept, with checksums, in the project's Season One snapshot. Publishing them, for example as a
release asset with the inference metadata removed, is a decision for a later release.

## Regenerating

From the archives (only possible with the snapshot):

```bash
npm --prefix website run data          # export the website datasets and run the consistency checks (about 10 min)
npm --prefix website run data:check    # checks only
```

and the commands in [research/season-one/final-report.md](../research/season-one/final-report.md) §9 for the
evidence pack. Every exporter opens archives read-only (`mode=ro`) and never contacts a model provider.
