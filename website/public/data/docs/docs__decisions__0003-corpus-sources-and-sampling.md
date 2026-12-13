# ADR 0003 — Corpus: public-domain translations, matched pools, systematic sampling

Status: accepted (2026-12-07). Details: `docs/corpus.md`.

## Context

The curriculum is the only treatment-dependent input. Comparisons are only meaningful if pools are matched
in size and form, and are reproducible and legally redistributable.

## Decision

- Use only US-public-domain English translations (Project Gutenberg, Wikisource), fetched by a script with
  a SHA-256 lock. Sites that block automated access (sacred-texts.com) are not used.
- 150 passages per treatment, 60–200 words, with identical extraction, quality filters and segmentation for
  every treatment. Strata pair translators or works where possible.
- Within each stratum, systematic sampling in document order with a seeded integer start.
- The control society gets expository astronomy prose of the same era, filtered (control only) to remove
  survival and doctrinal vocabulary.
- Founders read contiguous blocks of a stratum-interleaved, seeded order, so every founder sees every
  stratum and the curriculum size is the same in every society.
- Anonymization of proper names is available as an optional probe, off by default.

## Alternatives rejected

- **Modern translations:** copyrighted, so they cannot be redistributed with runs.
- **LLM-written summaries of each tradition:** they would inject the model's own view of the tradition and
  break provenance.
- **Unfiltered control text:** the astronomy books discuss agriculture, calendars and religion, which would
  leak survival and ethical content into the control.

## Consequences

Victorian translation idiom and translator framing (Legge, Müller, Besant) are a documented limitation.
Token counts differ by up to about 20 % between treatments even with matched word counts.
