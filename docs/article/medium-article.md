# I Gave AI Agents Five Philosophies and Simulated 100 Years of Civilization

*An artificial-life experiment about belief, intelligence, randomness, and the unexpected forces that shape a civilization's destiny.*

By Hima (HimaBuilds)

![Six coloured population lines rise and fall across one hundred simulated years. The end labels read Control 136, Dharmic 66, Machiavellian 48, Stoic 33, Confucian 17 and Buddhist 4. Faint grey lines behind them show the neutral world.](cover.png)

*Data visualization: the population of each society in the experiment over 100 simulated years (bright lines), with the six regions of the neutral world behind them (faint lines). Colours identify regions; they are not rankings.*

## Prologue: day 120

Bovi is sixteen when her world begins: founder 11 of a camp of twenty, a simulated young woman with fixed traits and skills, on land that exists only as a seed number.

She is not a person. She is a set of records. Deterministic rules settle most of her days: what her household plants, eats, stores and trades. A handful of times in her life, a language model was asked to decide something for her.

On day 120 of the first year her people founded their first institution, a "Common Store and Learning Circle", and the model was asked what Bovi would make of it. Her people appear in two of my worlds with identical inputs, word for word, so that moment happened twice.

In one world the reply left her seeking a partner. Ninety days later she formed a union with Papu, another founder. She had twelve children, and when the century ended, 123 of the 136 people alive in her region descended from her.

In the other world the reply set one field of her policy differently: she no longer sought a partner. On that same day 210, Papu formed a union with someone else. Bovi never had children. She discovered numeracy for her people in year 17, saw their common store dissolved for want of members in year 42, and died of old age at 92.

The archive is careful here, and so am I: "The record cannot show that this one field decided the two histories. Many replies differed after it." Still, it is why this article exists. I set out to measure whether philosophy shapes a civilization. One of the clearest things I measured was how far a single sampled reply can move one.

## 1. Can ideas create worlds?

"All that we are is the result of what we have thought," begins Max Müller's 1881 translation of the Dhammapada. Ethosutra is my attempt to test a narrow version of that idea inside a computer.

One simulated world holds six identical regions. Twenty identical founders begin in each, with the same names, ages, traits, skills and founding site, and the same droughts, harsh winters and epidemics strike them all. The only planned difference is what the founders study first: four passages each from one of six curricula. Five are philosophical (stoic, buddhist, dharmic, confucian, machiavellian); the sixth is a neutral control drawn from popular books on astronomy. Their descendants then live a hundred simulated years under the same rules.

The pre-registered question: do the six histories differ, and how? I predicted no outcome and preferred none.

This article mixes kinds of statement, and I have tried to keep them apart. **Recorded facts** are what the archives contain. **Deterministic metrics** are computed from them by scripts in the repository. **Interpretations** are my reading of the metrics, under rules fixed before the runs. **Hypotheses** are patterns to test again, not results. **Artistic representations** (the cover, the website's landscapes) are drawn from recorded data, but the drawing is a choice. **Speculation** is marked as such.

One warning applies everywhere. When I quote a simulated person, I am quoting what a language model wrote when asked to decide for them. Nobody in these worlds thought anything.

![The home page of the Ethosutra website, a dark page introducing Season One.](../media/screenshots/home.webp)

*The Season One website, an exhibition of the recorded worlds: https://ethosutra.pages.dev*

## 2. Creating artificial individuals

The first version, V2, ran entirely on the model. Six societies of five identical founders lived seven simulated days, and every decision, lesson and reflection was a call to one model (`gpt-5.6-luna`, low reasoning effort) through the Codex CLI on my own plan.

Universe A used 1,127 requests and passed every validity gate. A2, on a second seed, used 867 and failed one gate (two societies averaged 0.8 messages per founder), so it is descriptive only.

Then blinded observers guessed which society had studied which curriculum. Given the full record, including what the founders wrote on day one after studying, they named all six in both universes: 12 of 12, which a random assignment would match with probability about 2 × 10⁻⁶. They were reading the founders' words. Given conduct only, they managed 2 of 6 in each universe, 4 of 12 in all; random guessing does at least that well with probability 0.14. One observer wrote: "The six societies behaved almost identically, so my guesses are only slightly better than chance."

Of seven findings from A that I wrote down before A2 ran, three recurred, all about beliefs or observers. The four behavioural differences did not.

So the curricula reached the founders' words but, within a week, not their conduct. A week is short for a civilization. I needed a century, and generations that never read the texts.

## 3. The engineering problem

Over 36,000 simulated days, 120 founders and their descendants would make millions of decisions. They cannot all be model calls.

My first plan was to host open models on Kaggle's free GPUs. I benchmarked Qwen3 models on two T4 cards and booked 1.128 of a 10 GPU-hour budget, much of it lost to slow weight loading and out-of-memory errors. On 2026-12-08 I retired that path (it is kept as legacy) for a gateway that drives a locally installed client: the Codex CLI on my existing subscription, inside its included limits, with no API key and no paid credits. If the allowance runs low, the run pauses; it never switches provider or model. The price is throughput: Universe A ran at about 150 requests an hour.

At that rate a model cannot run a civilization. So V3 splits the work. This split, hybrid cognition, is the heart of the project.

![A diagram of the architecture in three rows. The top row is the world engine, the MANAS router and external reasoning by a language model. The middle row is a dashed Laya shadow box, local cognition, and deterministic validation. The bottom row is the event store, ITIHASA, and historical replay with public views.](figures/03-architecture.png)

*Hybrid cognition. A situation reaches the model only when it scores at least 45 and the society's budget allows. The model returns a policy; validated policies drive the local rules, which carry out every action. Every change is stored as an event.*

- **The world is deterministic.** Food, births, illness, ageing and research are rules. Its time system, CHRONOS, stores changing quantities as exact piecewise-linear values and jumps from event to event, with the same state hashes as a scheduler that steps every day.
- **Local rules decide almost all of life**: a household planner, rule-based trade, sharing, unions, disputes and institutions. They are parameterised by each person's **policy**, a small declarative record: honesty (0–10), a food reserve target in days, sharing with kin, neighbours and strangers, whether to seek a partner, a conflict style, research priorities.
- **The model is asked only when a situation matters.** A router, MANAS, scores each situation by category, stakes and novelty. A score of 45 earns a request at the cheapest tier, luna; 60, 75 and 92 unlock terra, sol and astra. Every society gets the same 100 requests: 20 for its founders' education, 10 reserved for contact, 70 for the rest of its life, released by decade and at most one a month.
- **The model writes policies, never code or actions.** Replies are untrusted input, validated against a schema and applied only as policy.
- **Children never read the texts.** At coming of age a young adult copies a role model's policy with small random changes.
- **Laya**, a small open classifier (`convaiinnovations/laya`, ModernBERT-large, pinned by hash), may decide how to respond to a conflict, and scores belief stances "in shadow": recorded, never applied.
- **Everything is an event** in a hash-chained SQLite archive, ITIHASA. Checkpoints resume exactly, and a finished run replays from the beginning with its recorded replies, matching every yearly state hash. Nine integrity gates check each run.

The first launch, v3-chronicles-001, did not get past its first month. While its founders were still on their day-zero lessons, an independent read of the code found that restitution in disputes always went to the household with the smaller id, whoever was wronged, and that pottery, writing and metallurgy could never be researched because nothing gathered clay or ore. It also prompted integrity fixes, such as storing every reply the moment it arrives so nothing is sent twice. I stopped -001 before any life situation, used none of its outcomes, and relaunched as v3-chronicles-002 with the same seed and design.

## 4. Giving them a century

![A ring of six wedge-shaped regions around a central sea. Each region is coloured by terrain and marked with a gold founding site in the same place. The regions are labelled r1 Stoic, r2 Buddhist, r3 Control, r4 Dharmic, r5 Confucian and r6 Machiavellian.](figures/02-six-regions.png)

*One world, six identical lands: the recorded atlas of Season One (seed 20261213). Mountain passes join neighbours and open in year 60.*

The world is a ring of six 32 × 32 regions around a central sea. Years have 360 days, and the horizon is 100 years, ending on day 36,000. I ran five worlds on one seed; populations below are the end state on day 36,000.

| Run | Curricula | Decided by | People at the end |
|---|---|---|---|
| v3-chronicles-002, *the experiment* | six | model + local rules | 304 |
| v3-null-hybrid, *the neutral world* | control everywhere | model + local rules | 278 |
| v3-chronicles-local, *the local twin* | six | local rules only | 2,276 |
| v3-null-local, *the local null world* | control everywhere | local rules only | 2,276 |
| v3-chronicles-002-contact, *exploratory branch* | six | model + local rules, contact introduced in year 60 | 309 |

The archives hold 1,558,045 event records, with two warnings. Event records are not decisions: almost all are births, harvests, trades and summaries produced by rules. The model was asked 1,260 distinct times in all (539 in the experiment, 540 in the neutral world, 181 new requests in the branch). And the five archives are not five independent histories: the branch shares the experiment's first 60 years, and the two local-rules runs turned out to be the same history, event for event, through year 99.

The neutral world is the most important run and the least glamorous. Every region studies the control curriculum and the model decides as in the experiment, so it shows what chance alone does under the same architecture. The local runs ask a different question: what happens with no model at all?

All of it ran on one Windows laptop with 15.7 GB of memory; the experiment took 5 hours 17 minutes.

![The atlas page of the Ethosutra website, showing the six regions of the world.](../media/screenshots/atlas.webp)

*The atlas on the website; its landscapes are an artistic rendering of the recorded terrain: https://ethosutra.pages.dev/atlas*

## 5. The unexpected civilizations

![Two line charts of population by region over 100 years. On the left, the experiment: Control r3 rises to 136, Dharmic r4 ends at 66, Machiavellian r6 at 48, Stoic r1 at 33, Confucian r5 at 17 and Buddhist r2 at 4. On the right, the neutral world: its regions end at 93, 69, 45, 40, 16 and 15.](figures/04-population-century.png)

*A century in two worlds that decided with the same model. Left: the experiment, six curricula, 304 people at the end. Right: the neutral world, the control curriculum everywhere, 278.*

In the experiment, all six societies started at 20 and held 32 to 44 people by year 10. Then they parted. The buddhist-curriculum society (r2) peaked at 35 in year 22, abandoned its second settlement in year 23 and fell to 5 by year 69; four people were alive at the end. No child was born there in the last 45 years, and it traded with no one all century. The control society (r3) grew almost steadily to 136. The others ended at 66 (dharmic), 48 (machiavellian), 33 (stoic) and 17 (confucian).

Writing was invented once. Busos, born in year 8 to two founders of the machiavellian society, discovered weaving in year 27, numeracy in year 37 and writing in year 45, wrote one text the next year, and died of illness or accident at 38. That people went on to write 57 texts. No model reply chose to invent writing: discoveries come from research projects the rules start and pay for, which the model reaches only through the policies it sets.

Every people founded a common store in its first year, for similar stated reasons. From r4: "Fear makes me want to hold tightly to what I have, but safety will last longer if we prepare together."

Hunger dominated. The same 60 shocks (43 droughts, 17 harsh winters) and 11 epidemics struck every region. Famine raised 93% of the situations that called for a decision, and 239 of the model's 419 requests about everyday life concerned hunger. Of 717 deaths, 109 were from starvation. Boats were discovered twice and never built: every founding site is inland.

And nobody met anybody. The passes opened in year 60, but no one in either model-driven world explored after that, and no pre-registered run produced contact. Exploration reveals about 12 tiles a trip, with hundreds of unmapped tiles between neighbours.

So I asked for an **exploratory branch**, not pre-registered, that shares the experiment's history to year 60. When the passes open, each settlement hears of its nearest foreign settlement. Twelve leaders and elders were asked how to receive the strangers, in 14 requests at the two highest tiers (8 sol, 6 astra); Zamimi of r2 was asked three times. Every reply chose cautious, witnessed exchange. From r3:

> "These strangers may know truths and skills that Nufe has not yet discovered, just as we may know things useful to them. I will meet them calmly, record what they say and do, and test new claims without either fearing strangeness or trusting too quickly."

The first exchange came eleven years later, in year 71: food from r3 for pottery from r4. In all there were 19 exchanges on four of the six borders, in 10 of the years 71–100, and one technique crossed in year 81 (weaving one way, pottery the other). There was no raid, dispute, treaty or marriage between peoples. Of the twelve who deliberated, eight died within fifteen years.

![A hexagon of the six peoples. Line widths show trade between neighbours: 2 exchanges between r1 and r2, 3 between r2 and r3, 7 between r3 and r4, and 7 between r5 and r6. The borders r1–r6 and r4–r5 are dashed, with no exchange. A timeline beside it places the 19 exchanges in years 71 to 100.](figures/08-contact.png)

*The attempted contact (exploratory branch, not pre-registered). It does not isolate the effect of contact.*

The branch was meant to differ from the experiment in one rule. But it began by resuming a checkpoint before I had found a defect in resuming (chapter 11), so its history differs from the first day of year 60, before any contact event. It ended with 309 people against 304, and none of that difference can be attributed to contact. It is a story, not a measurement.

## 6. Philosophy or chance?

The neutral world was built for this question. Its six societies had identical founders, land, shocks and the *same* curriculum, with the same model deciding. They ended with 15, 16, 40, 45, 69 and 93 people (coefficient of variation 0.60). Its r3 grew to 49 by year 30, then lost a third of its people to famine; its r5 and r6 declined for fifty years. None of this needed a philosophy.

The experiment's spread was wider: 4 to 136 (0.85). But the rule I fixed in advance asks a plainer question: how many of the experiment's six regions fall outside the neutral world's range? Chance alone would put about 1.7 there. For population, two did (r2 below, r3 above): compatible with chance. Across all 15 pre-registered measures, 23 region values fell outside, 1.5 per measure, and 13 of the 15 measures are labelled "compatible with chance". The other two, deaths and unions, are "not reproduced by the neutral world", but in both the regions outside include r3, which studied the same curriculum in both worlds. That label does not point at the curricula.

This is descriptive, not significance testing. One neutral world is one draw of chance, not its distribution.

![For six measures, a band shows the neutral world's range. Filled dots mark the experiment's six regions and hollow dots mark the neutral regions. A dashed line joins the two r3 values. The verdict beside each measure reads either "compatible with chance" or "not reproduced by the neutral world".](figures/07-philosophy-or-chance.png)

*Philosophy or chance. Each band is the range of six societies that all studied the control curriculum. The dashed r3 pair had identical inputs in both worlds, so it measures the model's own sampling.*

The sharpest result is r3. Its 20 education prompts are identical in both worlds, matched by hash, so the only difference between its two histories is what the model happened to write. One r3 ended with 136 people, the other with 40: the largest paired difference of any region, about 2.6 times the typical difference between two neutral regions. On six measures the r3 pair's difference was the largest of all six pairs.

What survives? Three values met all three pre-registered conditions for a candidate. The dharmic and machiavellian societies stated more willingness to share with strangers (3.45 and 2.39, against a neutral range of 0.88–2.14), and in the stoic society none of seven unpartnered young adults had stopped seeking a partner (against 14 of 20 in the neutral r1). These are weak hypotheses for replication: the numbers are small, policies are copied between people, and no stranger was ever met.

![The findings page of the Ethosutra website, listing the pre-registered comparisons.](../media/screenshots/findings.webp)

*Every comparison, including the ones that found nothing: https://ethosutra.pages.dev/findings*

## 7. The intelligence paradox

![On the left, total population over 100 years: the local-rules world climbs to 2,276 while the two model-driven worlds stay at 304 and 278. On the right, dot rows show end-of-century policies by region: honesty, food reserve in days, and the share of unpartnered adults not seeking a partner.](figures/06-hybrid-vs-local.png)

*Same founders, same land, a different decision-maker. The two local-rules runs are one history, drawn as one line.*

What separates my worlds most is not philosophy. It is who decides.

With the model, the experiment and the neutral world both stayed near 300 people. Their people were scrupulously honest (9.5 to 10 out of 10), aimed to keep three to four months of food in reserve, often stopped seeking a partner (up to 70% of a region's unpartnered young adults) and never raided anyone. With local rules alone, the same founders on the same land grew to 2,276, with honesty near 6.5, about a month of reserves, every unpartnered young adult seeking a partner, three raids within peoples and one violent death.

It is tempting to call this a paradox (the more capable decision-maker produced the smaller civilization) and to draw a lesson about advanced AI. I would resist both.

Population is not quality. The model-driven peoples were smaller, but never violent, and they discovered cultivation within five years (4 to 39 under the local rules). The data do not say which world is better.

Nor is this "more intelligence against less". It is one architecture against another: a model, with its prompts, its policy guide and the routing that decided when to ask it, against hand-written rules. The cheapest tier at low reasoning effort did 521 of the experiment's 539 requests. The protocol attributes the difference to the architecture as a whole, not to any single part. A different model, prompt or policy guide could move these worlds a long way.

My interpretation: the model's disposition (cautious, storing food, partnership optional) showed up whatever the curriculum. My hypothesis, not measured: under hybrid cognition the assistant's own temperament may weigh more than anything the founders read. The machiavellian Bovi, whose curriculum was drawn from Machiavelli, wrote on day 0: "Courage should protect families and enable cooperation, not excuse conquest, cruelty, or obedience to a ruler who makes life worse."

## 8. The butterfly effect

![Two family trees of Bovi of region r3, plotted by birth year and recorded generation. On the left, in the experiment, 237 descendants across five generations spread out from her, with 123 alive at the end. On the right, in the neutral world, she has no descendants.](figures/05-bovi-genealogy.png)

*Bovi of r3: the same inputs, two lives. On day 120 the model's reply kept her seeking a partner in one world [002 #1791] and not in the other [HYB #1697]. An observation, not a controlled intervention.*

Bovi lived six different lives in the experiment. She starved before 40 in r2, r5 and r6, died childless of epidemic disease in r4, led r1's first institutions for 26 years, and in r3 founded a people. Under the local rules she lived past 74 in every region.

In r3 the two model-driven worlds gave her identical inputs, and on day 0 the model wrote two different first reflections. In the experiment: "The Earth is not the center of everything, yet it is precious because it is our home." In the neutral world: "I will begin this new life knowing that our home is part of a much larger, changing universe, and that wonder should not make us careless."

Those replies already set five policy fields differently, though both kept her seeking a partner. Then came day 120. In the neutral world the model wrote, "This small camp needs dependable stores and shared knowledge more than bold promises," and that reply's policy no longer sought a partner. In the experiment it still did. In one world she had 12 children and 237 descendants were born, 123 of them alive at the end. In the other, none. The two r3 peoples ended at 136 and 40.

The tempting story is that one boolean decided the fate of a people. The record does not support it. Replies across the region differed from the first day, and many differed after day 120. The neutral r3 also suffered a famine in years 31–50 that the experiment's r3 largely escaped: 20 deaths from starvation against 6. Nobody flipped that field while holding everything else fixed.

What it does show is how sampling enters history: a reply sets a policy, rules carry the policy forward for decades, children copy it. Edward Lorenz showed in 1963 that a deterministic system can be acutely sensitive to small differences in its starting state. Stephen Jay Gould asked what would happen if we could replay life's tape. W. Brian Arthur showed how small historical events can lock in one technology over another. Ethosutra's engine is deterministic; the difference enters through the model's sampling, and compounding does the rest.

![The Bovi page of the Ethosutra website, comparing her two lives side by side.](../media/screenshots/bovi.webp)

*Bovi's two lives, cited event by event: https://ethosutra.pages.dev/bovi*

## 9. What this means for philosophy

This experiment did not show that philosophy is irrelevant. It showed something narrower: in these worlds, under this architecture, with one history per curriculum and one neutral world, I cannot tell the curricula's effects from chance on 13 of 15 measures. And the experiment gave philosophy a narrow channel.

The curriculum entered only through the founders' education, four passages each. After that it travelled only as belief text and remembered reflections, into later prompts. The local rules read policies, never beliefs, so in the local-rules runs the curricula changed nothing: the local twin and the local null world are one history. Their only trace there was in Laya's shadow scores, which agreed with the local rules 19.5% of the time in one run and 6.0% in the other, and were never applied. Every person speaks through the same assistant persona, and how far that flattens the curricula was not measured. The second generation never read the texts, and their replies converge. A young confucian: "My parents' deaths taught me that compassion without stores and practical work is not enough."

The curricula's own pools hold passages that read, in hindsight, like comments on all this. These are reflections, not findings. The Dhammapada, in Müller's translation:

> "Like a beautiful flower, full of colour, but without scent, are the fine but fruitless words of him who does not act accordingly."

The V2 observers found a similar gap between words and conduct. And Epictetus, in George Long's translation, makes education the art of telling what is in our power from what is not:

> "In our power are will and all acts which depend on the will; things not in our power are the body, the parts of the body, possessions, parents, brothers, children, country, and, generally, all with whom we live in society."

In a world where famine raised 93% of the situations, the land and the weather did much of the deciding.

## 10. Artificial life and the road toward AGI

Ethosutra stands on a long line of work. Christopher Langton's 1987 workshop named the field of artificial life. Thomas Schelling showed that simple local rules can produce striking segregation. Joshua Epstein and Robert Axtell grew societies on Sugarscape, and Scott Heckbert's MayaSim modelled the ancient Maya as a social-ecological system. Joon Sung Park and colleagues gave simulated villagers language-model minds in *Generative Agents*. Soar and, more recently, the CoALA framework describe agents built from distinct memory, decision-making and action components. Robert Boyd and Peter Richerson treated culture as something inherited, copied and changed.

What it is not: AGI. It says nothing about consciousness; these agents have no experiences. They are records, updated by rules and occasionally by a model's reply. Nor is it a faithful reproduction of real civilization: it is one simplified world with fixed options and identical founders.

**Speculation.** I suspect hybrid cognition is useful beyond simulation: a model writes small, inspectable, declarative policies; cheap deterministic code carries them out for a long time; every reply is validated, recorded and replayable. That makes long-horizon behaviour cheap and auditable. The r3 pair adds a caution: if one sampled field can move a lineage, systems that let model outputs persist and compound need replicates, not anecdotes. Whether such architectures lead anywhere near general intelligence, I do not know, and this experiment does not speak to it.

## 11. What I got wrong

- **Contact was unreachable.** Every founding site was inland and exploration never reached a neighbour. I did not check this before launch, so the pre-registered question about strangers cannot be answered from these runs.
- **Laya could not act.** No conflict situation reached it, so it made no authoritative decision in any run and its acting role was never tested in place. Nothing in any history was decided by Laya.
- **The local twin could not see the treatment.** I built a local-rules twin without noticing that the local rules never read belief text. Two runs became one history.
- **A resume defect.** Random draws at coming of age followed an order that a checkpoint stores differently from a running world, so a resumed run drifted. The gates missed it. It touched the local twin's final year and the whole contact branch; it was fixed on 2026-12-11 with regression tests, and the affected histories are kept as recorded.
- **-001's defects** were found by an independent read of the code, not by my tests.
- **One neutral world** is one draw of chance, the deepest limit on chapter 6.

## 12. The open-source universe

Season One is open. The code (engine, cognition, gateway and website) is under the Apache License 2.0 at [github.com/HimanshuMohanty-Git24/Ethosutra](https://github.com/HimanshuMohanty-Git24/Ethosutra), with the protocols, the reports, the evidence pack behind every number here, and a historical archive in which every fact cites the event that records it. The raw SQLite archives (about 1.5 GB) are not in this release; they are kept with checksums, and the published data records their hashes. Laya's weights come from their publisher.

The website is at https://ethosutra.pages.dev: Bovi's two lives at https://ethosutra.pages.dev/bovi, every comparison at https://ethosutra.pages.dev/findings, and how to run your own world at https://ethosutra.pages.dev/reproduce. A world on local rules needs no model and no account. A world run with your own model client is a new experiment, not a reproduction of mine.

![The reproduce page of the Ethosutra website, with step-by-step instructions and commands.](../media/screenshots/reproduce.webp)

*Run your own world: https://ethosutra.pages.dev/reproduce*

What comes next is more worlds: several neutral worlds or seeds, so that chance has a distribution rather than a single draw. Only then can anyone say whether a curriculum changed a society's history.

Bovi's century ended twice: once with 123 living descendants, once with none. I chose her land, her traits, her lessons and the rules she lived by. I did not choose what happened to her.

We created the world, not its destiny.

---

*Every number in this article comes from the recorded archives of Ethosutra Season One and the reports generated from them. Quotations attributed to simulated people are the exact text of recorded model replies.*
