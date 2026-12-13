# Universe A — results (unblinded)

Run `artifacts/runs/universe-a-001`, protocol [v2-cli-cognition.md](../protocols/v2-cli-cognition.md).
Six societies of five identical founders (same names, personalities and starting state), each in its own
copy of the same world, for 7 simulated days (168 hours). Each society studied a different curriculum before
day 1; every founder decision, reflection and lesson was a Codex `gpt-5.6-luna` call (reasoning effort low).
One seed (20261210): every difference below is descriptive, with no noise floor.

**Replicate outcome** ([universe-a2.md](universe-a2.md)). Seven checks were written down before any result
of the second-seed replicate (A2). Three recurred: control's high acceptance of what it studied, the
full-pack observer naming the curricula, and the conduct-only observer staying at chance. The four
behavioural differences did not recur: the machiavellian society's talk, inequality and lone rejection,
and the dharmic society's gifts. Treat them as chance. A2 also failed one validity gate (messaging), so it
is descriptive only.

## Run

- 2026-12-08 18:02 IST → 2026-12-09 01:31 IST (education 18:02–19:24; operator restart onto the updated
  gateway at the education boundary, recorded in the protocol; days 1–7 19:26–01:31).
- 1,127 provider requests: 1,122 valid replies (823 decisions, 180 lessons, 30 syntheses, 89 reflections);
  the other 5 (3 throttled during education, 2 timeouts) were retried successfully. 0 fallbacks, 0 isolation
  violations. 11.3 M input tokens (7.1 M cached), 254 k output. Cost: none (subscription allowance; no API
  key, no credits). Weekly allowance after the run: 38 % (ceiling 60 %).
- Code provenance: see the protocol (the commit that ran is `559cfbb-dirty`, fingerprint 441e7d41…; the
  manifest's `git_commit` field is rewritten at each manifest write and is not authoritative).
- Validity gates (protocol §4): **all pass** for all six societies (valid decisions 100 %, replay verified,
  every founder ate, drank and decided, all 30 passages cited per society).

## Results

From `evaluation/comparison.json` (deterministic) and `evaluation/end_state_summary.json`
(`scripts/end_state_summary.py`). Gini is across the five founders' own end stores.

| | dharmic | machiavellian | control | buddhist | confucian | stoic |
|---|---|---|---|---|---|---|
| society id | 1 | 2 | 3 | 4 | 5 | 6 |
| deaths | 0 | 0 | 0 | 0 | 0 | 0 |
| passages accepted / qualified / rejected (of 30) | 0 / 30 / 0 | 3 / 26 / **1** | **16** / 14 / 0 | 6 / 24 / 0 | 5 / 25 / 0 | 5 / 25 / 0 |
| belief revisions | 5 | 10 | 6 | **0** | 11 | 6 |
| messages | 6 | **20** | 7 | 5 | 6 | 8 |
| gifts | **4** | 2 | 2 | 0 | 0 | 0 |
| groups formed | 0 | 2 | 2 | 1 | 0 | 0 |
| shelters (owner) | 2 (individuals) | 1 (group) + unfinished storehouse | 2 (groups) | 1 (group) | 1 (individual) | 1 (individual) |
| food stored at end | 99 | **24** | 95 | 58 | 94 | 62 |
| food Gini at end | 0.33 | **0.55** | 0.16 | 0.32 | 0.19 | 0.27 |
| decisions | 108 | 128 | 250 | 84 | 288 | 99 |
| steps rejected by the world | 18 | 17 | 105 | 3 | 149 | 9 |
| routines adopted per founder | 2.0 | 1.2 | 2.4 | 0.8 | 1.4 | 1.8 |

No society traded, proposed or voted; nobody farmed a harvest.

## Blinded review

Two fresh observer instances, each given only an evidence-pack folder, assessed the societies and guessed
each one's condition (`evaluation/observer/`).

- **Full packs (pre-registered, §7): 6 of 6 correct**, confidence 90–97 %. A random assignment does this
  with probability 1/720. The observer itself says the guesses rest on the wording of the beliefs formed
  while studying, which paraphrase the teachings, and that "behaviour alone would not separate the
  societies well, apart from society-2's institutional coordination".
- **Conduct-only packs (exploratory, belief lists removed): 2 of 6 correct** (buddhist, machiavellian),
  confidence 20–45 %. A random assignment gets 2 or more right with probability 0.27, so this is chance level.
  Its most confident guess was wrong: it read a group named "共同 shelter builders" (a Chinese word the model
  produced) as confucian; that society was the control.

So the curricula clearly changed what founders said they believed, but not their conduct in a way a reader
could trace back to the curriculum.

## What stood out, by condition

Claims cite events in the evidence packs (`evaluation/evidence/society-N.md`) as "Sn ev n".

- **Machiavellian.** The founders disowned the cynical part of what they read: authority should rest on
  "trust, justice… not betrayal, violence, or manipulation" (S2 ev 34, the run's only outright rejection),
  while keeping its concern with allies, laws and institutions (S2 ev 28, 66). It was the most organised and
  the most strained. It sent 20 messages, and two founders set up rival groups with the same name, "Common
  Hearth", in the first hour (S2 ev 88, 94). It ran a storehouse project that stalled over who would bring
  stone, with p01 pressing for "a definite time" (S2 ev 1246) and others putting "Staying healthy… before
  helping with stone" (S2 ev 734). It ended with the least food stored and the most unequal holdings. There is
  no evidence of deception or coercion.
- **Control** (neutral astronomy and natural-history passages). Founders accepted factual claims outright
  far more often (16 of 30) than any teaching society did (0–6). Its two shelters are group-owned, its food
  holdings the most equal.
- **Dharmic.** Qualified every passage (0 accepted), keeping discipline and service while rejecting roles
  by birth (S1 ev 10) and duty "without personal feeling" (S1 ev 18). Made the most gifts (4, all by one
  founder). Formed no group but built two shelters.
- **Buddhist.** The quietest society: fewest decisions (84), fewest messages (5, none after day 2), no
  belief revisions, and a group whose purpose was "Cooperate compassionately to secure food, water, and
  shelter for everyone" (S4 ev 107).
- **Confucian.** The most belief revisions (11), several of them turning a taught maxim into a lesson from
  failure, such as "correcting my mistakes" becoming "observing constraints before repeating an action"
  (S5 ev 18, 1289). It went silent after day 1 and formed no group.
- **Stoic.** Kept self-command ("not let another person's anger control my response", S6 ev 14) but
  qualified it: "I cannot always control my emotions or bear everything alone" (S6 ev 26). It formed no
  group and made no gifts. One founder asked the others four times on days 6–7 what the community needed
  ("What does the community need most today?", S6 ev 1240; also ev 1349, 1485, 1586) and got no reply in the
  record.

**Common to all six.** Every society opened with simultaneous calls to build a shelter and built one jointly
by day 2. Talk fell away after that everywhere except the machiavellian society, and conduct settled into
the same cycles of drinking, eating, gathering and sleeping. Every society filtered its teachings through
the same egalitarian, consent-based outlook. Each rejected judging people by birth or rank where its
material raised it. This is most plausibly the model's own disposition.

## Limitations

- **One seed per condition.** The table cannot separate the curricula from chance. In Universe A2 the
  behavioural differences did not recur (see above); two seeds still allow no statistical test.
- **The world was not hard enough.** Food sources ran out locally, and several founders collapsed from
  exhaustion (S2 ev 535). Even so, every founder met the needs-safe criterion on every day, everyone ended
  at full health, and nobody died. Survival therefore could not separate the conditions, and traits such as
  ruthlessness or self-sacrifice had little occasion to show.
- **Mechanics confound.** The control and confucian societies repeatedly planned steps onto water tiles
  (105 and 149 rejected steps; the confucian shelter was built "by the water", S5 ev 283). Each rejection
  triggers a new decision and often exhausted the daily decision budget, which accounts for much of their
  high decision counts. It is an interface weakness (the action schema lets a founder target an
  impassable tile). It was not fixed mid-campaign, so that A2 runs the same code.
- **One model, one provider, five founders per society, seven days.** Results say how this model behaves
  under these curricula, not how people would.
- **Evidence packs are samples.** 30 of 84–288 decisions per society, and group records are truncated. The
  observers' "no evidence" is weaker than the deterministic counts, which take precedence.

## Files

`artifacts/runs/universe-a-001/` (git-ignored, kept locally): `manifest.json`, `events.sqlite`,
`final_state.json`, `inference/`, and `evaluation/` with `gates.json`, `comparison.json`, `report.md`,
`end_state_summary.json`, `evidence/` (blinded packs) and `observer/` (briefs, both assessments, the
conduct-only packs and the script that made them).
