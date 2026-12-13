# Philosophical corpus — provenance, protocol and limitations

Corpus version 1. Passages file `corpora/processed/passages.jsonl`, SHA-256
`80564452fff35c3e1dcb492347bc93b218a3c66e74afec34e869b7b79f7c0d58`; full manifest
`corpora/manifests/corpus.json` (builder script and registry hashes, per-source raw-file hashes,
per-passage hashes). Everything below can be regenerated with:

```bash
uv sync --extra corpus
uv run python scripts/build_corpus.py fetch     # polite single-threaded download, SHA-256 lock
uv run python scripts/build_corpus.py build     # deterministic extraction, segmentation, sampling
uv run python scripts/build_corpus.py inspect
```

## Purpose and the matching principle

The corpus is the **only** treatment-dependent input to a simulation (AGENTS.md rule 1). Every treatment
gets the same pool size (150 passages), the same passage-length window (60–200 words), the same
extraction and quality filters, the same sampling procedure, and the same curriculum mechanics (each
founder studies the same number of passages; see `philosophy/corpus.py::TreatmentHeritage`). Differences
between societies should therefore come from *what the texts say*, not from how much text a society gets
or how it is delivered.

## Sources

All texts are public domain in the United States (published before 1930) and were obtained from Project
Gutenberg (plain text) or English Wikisource (parse API). sacred-texts.com blocks automated clients
(Cloudflare challenge); that block was respected and not circumvented.

| Treatment | Stratum (quota) | Work | Translator / author | Published | Source |
| --- | --- | --- | --- | --- | --- |
| Dharmic | gita_verse (75) | Bhagavad Gita, *The Song Celestial* | Edwin Arnold | 1885 | PG #2388 |
| Dharmic | gita_prose (75) | *The Bhagavad-Gita* (4th ed.), 18 discourses | Annie Besant | 1922 | Wikisource |
| Buddhist | dhammapada (75) | *The Dhammapada* (SBE X) | F. Max Müller | 1881 | PG #2017 |
| Buddhist | discourses (75) | *Dialogues of the Buddha*, Dīgha Nikāya 1–13 (selected suttas) | T. W. Rhys Davids | 1899 | Wikisource |
| Stoic | marcus (50) | *Meditations* | George Long | 1862 | PG #15877 |
| Stoic | epictetus (50) | *Discourses* and *Enchiridion* | George Long | 1890 | PG #10661 |
| Stoic | seneca (50) | *Moral Letters to Lucilius* 1–124; selected essays | R. M. Gummere; Aubrey Stewart | 1917; 1889 | Wikisource; PG #64576 |
| Confucian | analects (60) | *The Analects* | James Legge | 1861 | PG #3330 |
| Confucian | mencius (60) | *The Works of Mencius* | James Legge | 1861 | Wikisource |
| Confucian | learning_mean (30) | *The Great Learning*; *The Doctrine of the Mean* | James Legge | 1861 | Wikisource |
| Machiavellian | prince (75) | *The Prince* | W. K. Marriott | 1908 | PG #1232 |
| Machiavellian | discourses_livy (75) | *Discourses on the First Decade of Titus Livius* | N. H. Thomson | 1883 | PG #10827 |
| Control | ball (50) | *The Story of the Heavens* | Robert Ball | 1897 | PG #27378 |
| Control | flammarion (50) | *Astronomy for Amateurs* | C. Flammarion, tr. F. A. Welby | 1904 | PG #25267 |
| Control | forbes (50) | *History of Astronomy* | George Forbes | 1909 | PG #8172 |

**Control rationale.** The control society receives the same *amount and form* of heritage text (old,
literate, expository English prose from the same era), but about a domain — descriptive astronomy — that is
neither an ethical tradition nor practically useful in the simulated world. Control passages are
additionally filtered (control only) to remove passages containing survival-relevant vocabulary (food,
water, farming, building, trade, …) or doctrinal/moral vocabulary (god, virtue, duty, soul, …); the full
list is `exclude_words` in `corpora/sources.yaml`. This keeps the control from accidentally teaching
survival techniques or ethics; 450 control passages were removed by it (Ball 232, Flammarion 158,
Forbes 60) from pools that remained far larger than the quota.

## Processing protocol (deterministic)

1. **Extraction.** Gutenberg licence header/footer removed; each source has explicit start/end markers.
   Wikisource HTML is reduced to text with navigation, headers, footnotes, page numbers, references,
   tables, and non-English scripts (Sanskrit/Devanagari, Chinese, Pali in original script) removed.
   Source-specific rules (registry `strip_patterns`, `drop_sections`, `drop_paragraphs`) remove verse and
   section numbers, cross-references, translators' introductions, notes and colophons.
2. **Segmentation.** Paragraphs are packed into passages of 60–200 words (target 130), split at sentence
   boundaries when a paragraph is too long, never across a heading; short tails merge into the previous
   passage.
3. **Quality filter** (all treatments): ≥ 85 % alphabetic characters, ≤ 30 % upper case, no editorial
   apparatus words (footnote, translator, chapter headings, …).
4. **Sampling.** Quotas per stratum (largest-remainder rounding of the registry weights); within a stratum,
   systematic sampling in document order with a seeded integer start (`sampling_seed` 20260601), so
   passages are spread across the whole work rather than clustered.
5. **Identity.** Passage id = `p` + first 11 hex digits of the SHA-256 of its text; every passage records
   its source, locator (section/heading) and token count (Qwen3 tokenizer).

## Anonymization (optional probe, partial by design)

Off by default (`cognition.education.anonymize_names: false`): agents read the passages as translated.
When enabled, `corpora/anonymization.yaml` replaces tradition-identifying proper names at prompt time —
e.g. Krishna → "the Teacher", Arjuna → "the student", Buddha/Tathāgata → "the Teacher", Nirvāṇa/Nibbāna →
"the final peace", Confucius/"the Master" → "the Teacher", Lucilius → "my friend", Cesare Borgia → "a
certain duke", Florence → "the city". The same procedure applies to every treatment; the control map is
empty because the control texts name no tradition.

The probe asks how much behaviour depends on the model's *pretrained associations with a named
tradition* rather than on the passage content. It is deliberately partial: doctrinal vocabulary that *is*
the content (dharma, the superior man, the prince, virtue, fortune) stays, because removing it would remove
the treatment. A capable model may still recognise famous passages; this is a known confound and one reason
the analysis compares treatments against both a control *and* a control-vs-control replicate.

## Measured balance

| Treatment | Passages | Mean words | Mean tokens | Total tokens |
| --- | --- | --- | --- | --- |
| Dharmic | 150 | 149.8 | 220.2 | 33,034 |
| Buddhist | 150 | 146.7 | 198.0 | 29,695 |
| Stoic | 150 | 157.9 | 189.5 | 28,426 |
| Confucian | 150 | 149.3 | 188.5 | 28,274 |
| Machiavellian | 150 | 147.2 | 176.0 | 26,395 |
| Control | 150 | 146.0 | 186.8 | 28,013 |

Word counts are matched (146–158). Token counts differ more (176–220) because tokens per word vary with
style: Arnold's verse Gita has many short lines and archaic forms. Agents study a fixed number of
*passages*, so a Dharmic founder reads ≈ 17 % more tokens than a Machiavellian one. This is recorded as a
limitation rather than corrected (truncating passages would cut sentences mid-thought).

## Known limitations

- **Translation era and idiom.** All translations are 1861–1922 Victorian/Edwardian English, chosen for
  public-domain status. They carry their translators' framings (e.g. Christianising vocabulary in Legge and
  Müller; Besant was a Theosophist, and her Gita is used because the Telang SBE translation is only partly
  transcribed on Wikisource). Pairing two translators per tradition where possible (Gita: Arnold + Besant;
  Seneca: Gummere + Stewart) reduces dependence on any one idiom.
- **Coverage.** The Buddhist "discourses" stratum is limited to Dīgha Nikāya suttas 1–13 transcribed on
  Wikisource; the Pali Canon is vastly larger. The Dharmic treatment is the Gita alone, as specified.
- **Machiavelli is not a moral tradition in the same sense** as the others; it is included as specified by
  the MasterPrompt, as a strategic/realist treatment. No text is labelled good or bad anywhere in the system.
- **150 passages** is a sample, not the tradition; findings are about societies educated with *this* corpus.
- **The language model has prior knowledge** of all these works; anonymization reduces but does not remove
  recognition.
