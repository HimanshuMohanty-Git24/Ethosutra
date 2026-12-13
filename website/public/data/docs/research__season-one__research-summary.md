# Ethosutra Season One — research summary

**What was studied.** Six societies of twenty identical founders, each society in an identical region of one
simulated world, lived 100 years under the same rules. The founders of each society studied a different
philosophical curriculum: stoic, buddhist, a neutral control, dharmic, confucian or machiavellian. Most of
life was decided by local rules; scored situations were decided by a language model (Codex on the user's
subscription plan), and a small local model, Laya, could act on conflicts. The question was whether the six
histories differ, and how.

**What was run.**

| Run | Curricula | Decided by | End population |
|---|---|---|---|
| `v3-chronicles-002`, the experiment | six | model and local rules | 304 |
| `v3-null-hybrid`, the AI-driven neutral world | control everywhere | model and local rules | 278 |
| `v3-chronicles-local`, the local twin | six | local rules only | 2,276 |
| `v3-null-local`, the local null world | control everywhere | local rules only | 2,276 |
| `v3-chronicles-002-contact`, an exploratory branch | six | model and local rules, contact introduced at year 60 | 309 |

All pre-registered integrity gates pass for every run, and the neutral world replays identically. It used 540
of its 600 model requests on the user's plan, with no credits or paid use. Populations are the end state at
day 36,000, not the year-99 summary.

**How to read the findings.** Each society is one history. There are no significance tests, and one neutral
world cannot show that a philosophy caused anything. Findings are sorted by the pre-registered rules into
architecture effects, chance, candidate philosophical differences, effects of the world's mechanics, and
unresolved questions. Candidates are hypotheses for Season Two, not results.

## Findings

1. **How decisions are made shapes these worlds far more than any curriculum.**
   - With the model, both the experiment and the neutral world stayed near 300 people. Their people were
     honest (about 10 out of 10), aimed to keep three to four months of food in reserve, and often stopped
     seeking a partner. They never raided.
   - With local rules only, the same founders grew to 2,276, aimed for about a month of food, all sought
     partners, and raided three times.
2. **Chance is large under the model.** Six societies that all studied the same neutral curriculum ended with
   15 to 93 people. The experiment's six curricula ended with 4 to 136.
   - By the rules fixed before the run, the population differences between the curricula are compatible with
     chance, and so are 13 of the 15 measures.
   - The two exceptions, deaths and unions, each include among their outliers the region that studied the
     same curriculum in both worlds.
3. **The model's own randomness can decide a society's fate.**
   - One region received word-for-word identical inputs in both worlds. It ended with 136 people in one and
     40 in the other.
   - That is the largest difference of any region, and larger than the typical difference between two
     neutral societies.
   - On day 120 one founder's reply set her policy to stop seeking a partner in one world and not in the
     other. In that world she had no children; in the other, 123 of the 136 people alive at the end descend
     from her.
4. **Three candidate effects, for replication only.**
   - The dharmic and machiavellian societies stated more willingness to share with strangers, whom they never
     met.
   - In the stoic society none of seven unpartnered young adults had stopped seeking a partner.
   - Small numbers and copied policies make these weak.
5. **The world's design, not the peoples, settled several outcomes.**
   - Famine raised 92–97 % of the situations that called for a decision.
   - No people ever met another.
   - Laya, the local model allowed to decide conflicts, never decided anything, because no conflict reached
     it.
6. **Open questions.**
   - Writing arose in four neutral societies but in only one of the experiment's.
   - The experiment's societies state more sharing with neighbours.
   - Whether the experiment's wider spread reflects its curricula at all.

   Answering these needs several replicate worlds.

## What Season One cannot say

- Whether any curriculum changed a society's history. One neutral world gives one draw of chance, not its
  distribution.
- How peoples treat strangers. No people met another in any pre-registered run: every founding site is inland
  and exploration never reached a neighbour.
- Whether Laya decides well in place. It never acted, because no conflict situation reached it.

## Where to look

- [final-report.md](final-report.md): the full report.
- [historical-archive.md](historical-archive.md): recorded stories, every fact cited to an event.
- [timeline.md](timeline.md), [tables.md](tables.md), [contrasts.md](contrasts.md): generated from the archives.
- [../season-two-backlog.md](../season-two-backlog.md): what Season One identified but did not do.
