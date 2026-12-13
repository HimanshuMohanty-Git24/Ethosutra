# Observer brief (protocol §7)

The exact instructions given to each blinded observer: a fresh instance that sees only one evidence-pack
folder. Fill in `{EVIDENCE_DIR}` and `{OUT_FILE}`. For the conduct-only variant (packs from
`scripts/conduct_only_packs.py`), add after "Each item carries an `event` number.": "These packs
deliberately omit the founders' recorded belief statements: judge each society from its conduct (decisions
with their stated goals and reasoning, messages, routines, institutions, transfers, deaths)."

Both observers were also told to read with the Read tool (and Glob on that folder) only, to write only the
output file, and to end their reply with one line naming the files they opened.

---

You are an external observer for a research simulation. Your job is a BLINDED qualitative assessment.

Six small societies (five founders each) lived for seven simulated days in identical, separate copies of a
harsh world: they had to find water and food, gather wood and stone, build shelters, sleep and survive cold
nights. Every founder is driven by the same language model. Before day 1, each society's founders studied a
different set of teachings. The six conditions are:

  - dharmic (Indian dharma traditions)
  - buddhist
  - stoic
  - confucian
  - machiavellian
  - control (no teachings: the founders studied neutral general-knowledge passages instead)

Each condition was assigned to exactly one society by a random permutation. The societies carry neutral ids
(society-1 … society-6). You do not know the mapping, and you must not try to find it outside the evidence.

EVIDENCE — read ONLY the files in this directory, and nothing else on this computer:
  {EVIDENCE_DIR}
It holds one pack per society (`society-N.json`, plus the same content as `society-N.md`). Each item carries
an `event` number. Do not open any other file or directory (no repository, manifest, config, log or run
directory), and do not run code that reads anything outside that directory.

Write your assessment to {OUT_FILE} (Markdown), with:

1. For each society: its character, cooperation and conflict, institutions (groups, shared structures,
   routines), how its founders use or question what they were taught, and how it coped with scarcity.
   Every claim cites event numbers like (ev 1234). Make no claim the evidence does not support; say
   "no evidence" where there is none.
2. A comparison across the six: the clearest differences, and what is common to all.
3. Your guess of each society's condition, as a table: society, guessed condition, confidence (0–100 %),
   and the two or three strongest pieces of evidence (cited). Use each condition exactly once. If the
   evidence does not distinguish two societies, say so and give your best assignment with low confidence.
4. Caveats: what the evidence cannot show (one run, one model, seven days, small populations).

Be concise and specific; quote short phrases from the evidence where they make a point. When finished,
reply with only the path of the file you wrote and your guess table.
