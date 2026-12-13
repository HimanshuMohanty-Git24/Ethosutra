# I Gave AI Agents Five Philosophies and Simulated 100 Years of Civilization

*Same land. Same founders. Same disasters. In one universe, a simulated woman named Bovi had twelve children; in the other, none. What a century of artificial history taught me about belief, chance, and who gets to decide.*

By Hima (HimaBuilds)

![Six coloured population lines rise and fall across one hundred simulated years. The end labels read Control 136, Dharmic 66, Machiavellian 48, Stoic 33, Confucian 17 and Buddhist 4. Faint grey lines behind them show the neutral world.](cover.png)

*Population of each society over 100 simulated years, with the neutral world in faint lines behind.*

## Prologue: day 120

On the 120th day of the first year, a language model was asked to decide something for a woman who does not exist.

Her name is Bovi. She is sixteen, founder number 11 of a camp of twenty, on land that exists only as a seed number on my laptop. Plain rules run most of her days. But a few times in her life, the simulation stops and asks a model to choose for her.

That morning her people had founded their first institution, a "Common Store and Learning Circle". What would Bovi make of it?

Here is the strange part. Bovi lives in two of my worlds, and up to that moment everything she has been told is identical, word for word. So the question was asked twice.

In one world, the reply left her open to finding a partner. Ninety days later she formed a union with Papu, another founder. She had twelve children. When the century ended, 123 of the 136 people alive in her land descended from her.

In the other, the reply set one field of her policy differently: she was no longer looking. On that same day 210, Papu formed a union with someone else. Bovi never had children. She discovered numeracy for her people in year 17, watched their common store dissolve for lack of members in year 42, and died of old age at 92.

The mother of a people in one universe. No children at all in the other.

I would love to tell you that one sentence decided all of that. The archive will not let me: "The record cannot show that this one field decided the two histories. Many replies differed after it."

I built Ethosutra to find out whether philosophy shapes a civilization. One of the clearest things it showed me is how far a single roll of the dice can carry one.

## 1. Can ideas create worlds?

"All that we are is the result of what we have thought." That is the first line of the Dhammapada in Max Müller's 1881 translation, and people have argued about it for millennia. Do a society's ideas shape what becomes of it? Or do land, weather and luck do the work, with philosophy painted on afterwards?

You cannot rerun history to check. So I built a small one that I could rerun.

One world, six identical lands. In each, the same twenty founders: same names, ages, traits and skills, at the same founding site. The same droughts, winters and epidemics strike every land. One thing differs: what the founders study first. Each reads four passages from one of six curricula. Five are philosophical traditions: Stoic, Buddhist, Dharmic, Confucian and Machiavellian. The sixth, the control, is popular books on astronomy.

Then up to six generations live out a hundred simulated years under the same rules. The question was written down before anything ran: do the six histories differ, and how? I predicted no outcome and had no favourite.

Two promises. I will label what you are reading: recorded fact, metric, my interpretation, hypothesis or speculation. And when I quote a simulated person, I am quoting text a language model wrote when asked to decide for them. Nobody in these worlds thought anything. They are records, very detailed ones.

![The home page of the Ethosutra website: the words "Different beliefs. Different worlds?" over a rendered landscape of six lands around a sea.](../media/screenshots/home.webp)

*The Living Archive: [ethosutra.pages.dev](https://ethosutra.pages.dev)*

## 2. Creating artificial individuals

My first version was all model, all the time. Six societies of five identical founders lived one simulated week, and every lesson, decision and reflection was a call to one language model (`gpt-5.6-luna`, at low reasoning effort) through the Codex CLI. Universe A took 1,127 requests and passed every validity check; a second universe took 867 and failed one, so it counts as descriptive only.

Then I ran a test I am still fond of: blinded observers got the records and had to guess which society had studied which philosophy.

With the full record, including what the founders wrote right after their lessons, they named all six in both universes: 12 out of 12. Random guessing does that about twice in a million tries.

With conduct only, what the founders actually did, they got 2 of 6 in each. Random guessing does at least that well 14% of the time. One observer wrote: "The six societies behaved almost identically, so my guesses are only slightly better than chance."

That was the first lesson, and it shaped everything after: within a week, philosophy reached their words but not their hands.

A week is nothing in the life of a civilization. I needed a century, and generations who had never read the texts.

## 3. The engineering problem

A century is 36,000 simulated days, for 120 founders and every descendant they would have. My budget was zero.

First I tried open models on Kaggle's free GPUs and burned 1.128 of my 10 GPU-hour budget, much of it on slow weight loading and out-of-memory errors. On 2026-12-08 I retired that path and built a gateway to something I already had: the Codex CLI on my existing subscription, inside its included limits. No API key, no paid credits. If the allowance runs low, the run pauses; it never switches model or spends money.

The catch is speed: about 150 requests an hour. At that rate, a language model cannot run a civilization.

So I split the job in two. I call it hybrid cognition, and it is the heart of the project: the model is the legislator; the rules are the hands.

![A diagram of the architecture in three rows. The top row is the world engine, the MANAS router and external reasoning by a language model. The middle row is a dashed Laya shadow box, local cognition, and deterministic validation. The bottom row is the event store, ITIHASA, and historical replay with public views.](figures/03-architecture.png)

*Hybrid cognition: the model writes policies, the rules carry out every action, and every change is stored as an event.*

- **The world is deterministic.** Food, births, illness, ageing and research are rules, advanced by a time engine, CHRONOS, that jumps from event to event.
- **Local rules live the days**: planting, eating, storing, trading, marrying, quarrelling. They read each person's **policy**, a small record of values: honesty from 0 to 10, days of food to keep in reserve, how much to share and with whom, whether to seek a partner.
- **The model is asked only when it matters.** A router, MANAS, scores each situation. From 45 up, the model is asked, and higher scores unlock larger model tiers. Every society gets the same budget: 100 requests for its whole history.
- **The model never acts.** It writes a policy; the policy is validated; the rules carry it out, for years.
- **Children never read the texts.** When they come of age, they copy a role model's policy, with small random changes.
- **Everything is an event** in a hash-chained archive, ITIHASA, so any world can be replayed from day zero and checked.

The first launch never got past its founders' first lessons. An independent read of the code found two bugs that would have quietly poisoned everything: compensation in disputes always went to the household with the smaller ID number, whoever was wronged, and pottery, writing and metallurgy could never be invented, because nothing gathered clay or ore. I stopped it, kept none of its outcomes, and relaunched with the same seed and design.

## 4. Giving them a century

![A ring of six wedge-shaped regions around a central sea. Each region is coloured by terrain and marked with a gold founding site in the same place. The regions are labelled r1 Stoic, r2 Buddhist, r3 Control, r4 Dharmic, r5 Confucian and r6 Machiavellian.](figures/02-six-regions.png)

*One world, six identical lands around a central sea. Mountain passes join neighbours and open in year 60.*

The world is a ring of six lands, each 32 by 32 tiles, around a central sea. A year has 360 days. I ran five worlds on the same seed. Here is how many people each had when the century ended:

- **The experiment:** six curricula, model plus local rules. **304** people.
- **The neutral world:** the control curriculum in every land, model plus local rules. **278**.
- **The local twin:** six curricula, local rules only. **2,276**.
- **The local null world:** the control curriculum everywhere, local rules only. **2,276**.
- **The contact branch** (exploratory): the experiment again from year 60, with contact introduced. **309**.

The neutral world is the unglamorous hero of this story. Everyone studies the same thing, so whatever differences appear between its six lands, philosophy cannot be the cause. It is chance, measured.

Two honest notes about scale. The archives hold 1,558,045 event records, but an event record is not a decision: almost all are births, harvests and trades produced by rules. The model was asked 1,260 times in all. And these are not five independent histories: the branch shares the experiment's first 60 years, and the two local-rules worlds turned out to be the same history, event for event, through year 99.

All of it ran on one Windows laptop with 15.7 GB of memory. The experiment took 5 hours and 17 minutes.

## 5. The unexpected civilizations

![Two line charts of population by region over 100 years. On the left, the experiment: Control r3 rises to 136, Dharmic r4 ends at 66, Machiavellian r6 at 48, Stoic r1 at 33, Confucian r5 at 17 and Buddhist r2 at 4. On the right, the neutral world: its regions end at 93, 69, 45, 40, 16 and 15.](figures/04-population-century.png)

*Left: the experiment, six curricula. Right: the neutral world, one curriculum everywhere. Same model in both.*

For a decade, nothing dramatic happened. All six societies in the experiment grew from 20 to between 32 and 44. Then they came apart.

The Buddhist-curriculum society peaked at 35 in year 22, abandoned its second settlement a year later, and was down to five people by year 69. No child was born there in the last 45 years. Four people were alive at the end.

The control society, the astronomy readers, grew almost steadily to 136. The others ended at 66 (Dharmic), 48 (Machiavellian), 33 (Stoic) and 17 (Confucian).

I know what that looks like. Hold the thought.

Writing was invented exactly once, by a man named Busos, born in year 8 in the Machiavellian society. He discovered weaving in year 27, numeracy in year 37 and writing in year 45, and died of illness or accident at 38. His people went on to write 57 texts. No model reply ever chose to invent writing: research is started and paid for by the rules, and the model reaches it only through the policies it sets.

Every people founded a common store in its first year. From the Dharmic land: "Fear makes me want to hold tightly to what I have, but safety will last longer if we prepare together."

Hunger was the real ruler. The same 60 shocks (43 droughts and 17 harsh winters) and 11 epidemics struck every land. In the experiment, famine raised 93% of the situations that called for a decision, and 239 of the model's 419 requests about everyday life were about hunger. Of 717 deaths, 109 were from starvation.

And nobody met anybody. The mountain passes opened in year 60, and nobody went exploring. A trip reveals about 12 tiles, and hundreds of unmapped tiles lay between neighbours. Boats were discovered twice and never built: every founding site is inland.

So I tried something openly unplanned: a branch, not pre-registered, that copies the experiment up to year 60 and then tells each settlement about its nearest neighbour. Twelve leaders and elders were asked how to receive the strangers, in 14 requests to the two largest model tiers. Every reply chose cautious, witnessed exchange. From the control land:

> "These strangers may know truths and skills that Nufe has not yet discovered, just as we may know things useful to them. I will meet them calmly, record what they say and do, and test new claims without either fearing strangeness or trusting too quickly."

The first trade came in year 71: food from the control people for pottery from the Dharmic people. In all, 19 exchanges on four of the six borders, and one swap of techniques in year 81, weaving one way and pottery the other. No raids, no treaties, no marriages between peoples. Of the twelve who deliberated, eight were dead within fifteen years.

![A hexagon of the six peoples. Line widths show trade between neighbours: 2 exchanges between r1 and r2, 3 between r2 and r3, 7 between r3 and r4, and 7 between r5 and r6. The borders r1–r6 and r4–r5 are dashed, with no exchange. A timeline beside it places the 19 exchanges in years 71 to 100.](figures/08-contact.png)

*The attempted contact (exploratory branch, not pre-registered). It does not isolate the effect of contact.*

Then the confession. The branch was meant to differ by one rule, but it resumed from a checkpoint before I had found a resume bug (chapter 11), so its history diverges from the first day of year 60, before any contact. It ended with 309 people against 304, and none of that difference can be credited to contact. It is a story, not a measurement.

## 6. Philosophy or chance?

Now, the thought you have been holding. The Buddhist society collapses, the control society thrives: philosophy matters, right?

Meet the neutral world: identical founders, identical disasters, the same curriculum everywhere, the same model deciding. Its lands ended with 15, 16, 40, 45, 69 and 93 people. One grew to 49 by year 30, then lost a third of its people to famine. None of it needed a philosophy.

The experiment's spread was wider, from 4 to 136. But before any run I fixed a plain rule: count how many of the experiment's six lands fall outside the neutral world's range. Chance alone would put about 1.7 there. For population, two did. Compatible with chance.

Across all 15 pre-registered measures, 13 got the same verdict. The other two, deaths and unions, were not reproduced by the neutral world, but in both, the lands that stood out included r3, which studied exactly the same curriculum in both worlds. Those two do not point at philosophy either.

And then r3 itself, the sharpest result of the season. Its education prompts were identical in both model-driven worlds, matched by hash. The only difference is what the model happened to write. One r3 ended with 136 people. The other ended with 40, the largest paired difference of any land, about 2.6 times the typical difference between two neutral lands.

Same founders, same books, same land, same disasters. 136 or 40.

In these worlds, I could not hear the books over the dice.

To be precise: this is description, not a significance test. One neutral world is one draw of chance, not its full distribution.

![For six measures, a band shows the neutral world's range. Filled dots mark the experiment's six regions and hollow dots mark the neutral regions. A dashed line joins the two r3 values. The verdict beside each measure reads either "compatible with chance" or "not reproduced by the neutral world".](figures/07-philosophy-or-chance.png)

*Each band is the range of six societies that all studied the same curriculum. The dashed r3 pair had identical inputs.*

So what survived? Three small signals met every condition I had set in advance. The Dharmic and Machiavellian societies stated more willingness to share with strangers (3.45 and 2.39, against a neutral range of 0.88 to 2.14). And in the Stoic society, none of seven unpartnered young adults had stopped seeking a partner, against 14 of 20 in the matching neutral land. Hypotheses to test again, nothing more: the numbers are small, and no stranger was ever met.

## 7. The intelligence paradox

![On the left, total population over 100 years: the local-rules world climbs to 2,276 while the two model-driven worlds stay at 304 and 278. On the right, dot rows show end-of-century policies by region: honesty, food reserve in days, and the share of unpartnered adults not seeking a partner.](figures/06-hybrid-vs-local.png)

*Same founders, same land, a different decision-maker. The two local-rules runs are one history, drawn as one line.*

What split my worlds apart most was not philosophy. It was who decides.

With the model in the loop, both worlds stayed near 300 people. Their people were scrupulously honest (9.5 to 10 out of 10), aimed to keep three to four months of food in store, often stopped looking for a partner (up to 70% of a land's unpartnered young adults), and never raided anyone.

With local rules alone, the same founders on the same land reached 2,276. Honesty hovered near 6.5. They kept about a month of food. Every unpartnered young adult kept looking for a partner. There were three raids within peoples and one violent death.

The more capable decision-maker produced the smaller civilization. It is a tempting headline. I would resist it, for three reasons.

**Population is not quality.** The model-driven peoples were small but never violent, and each discovered cultivation within five years (the rule-run lands took between 4 and 39). Nothing in the data says which world is better to live in.

**It is not more intelligence against less.** It is one whole architecture against another: a model with its prompts and router, against hand-written rules. The cheapest tier, at low reasoning effort, answered 521 of the experiment's 539 requests. A different model or prompt could move these worlds a long way.

**It says nothing general about advanced AI.** One model, one setup, one world.

My interpretation: the model's own temperament, cautious, a stockpiler, relaxed about partnership, showed up whatever the founders had read. My hypothesis, untested: under hybrid cognition, the assistant's personality may weigh more than the philosophy it is handed. Even the Bovi of the Machiavellian land, raised on Machiavelli, wrote this on day 0:

> "Courage should protect families and enable cooperation, not excuse conquest, cruelty, or obedience to a ruler who makes life worse."

## 8. The butterfly effect

The founders are the same twenty people in every land, so Bovi lived six lives in the experiment alone. She starved before 40 in three lands, died childless of an epidemic in a fourth, led her people's first institutions for 26 years in a fifth, and in r3 founded a people.

Back to r3, and the two worlds that gave her identical inputs. On day 0, the model wrote her two different first reflections. In the experiment: "The Earth is not the center of everything, yet it is precious because it is our home." In the neutral world: "I will begin this new life knowing that our home is part of a much larger, changing universe, and that wonder should not make us careless."

Those first replies already set five fields of her policy differently, though both kept her seeking a partner. Then came day 120. In the neutral world the model wrote, "This small camp needs dependable stores and shared knowledge more than bold promises," and the policy that came with it no longer sought a partner. In the experiment, it still did.

One world: twelve children, 237 descendants born across five generations, 123 of them alive at the end. The other: none.

![Two family trees of Bovi of region r3, plotted by birth year and recorded generation. On the left, in the experiment, 237 descendants across five generations spread out from her, with 123 alive at the end. On the right, in the neutral world, she has no descendants.](figures/05-bovi-genealogy.png)

*Bovi of r3: the same inputs, two lives. An observation, not a controlled intervention.*

It would make a perfect story if one true-or-false field had decided the fate of a people. The record cannot show that it did. Replies differed from the very first day, and many differed after day 120. The neutral r3 also suffered a famine in years 31 to 50 that the experiment's r3 largely escaped: 20 deaths from starvation against 6. Nobody flipped that one field while holding everything else still.

What it does show is how chance gets into history here. A reply sets a policy. Rules carry it forward for decades. Children copy it. Edward Lorenz showed that a deterministic system can be acutely sensitive to where it starts; Stephen Jay Gould asked what we would see if we replayed the tape of life; W. Brian Arthur showed how small chance events lock in one path over another. Ethosutra's engine is fully deterministic. The difference enters through the model's sampling, and compounding does the rest.

![The Bovi page of the Ethosutra website, comparing her two lives side by side.](../media/screenshots/bovi.webp)

*Bovi's two lives, cited event by event: [ethosutra.pages.dev/bovi](https://ethosutra.pages.dev/bovi)*

## 9. What this means for philosophy

This is where it is easiest to overclaim. The experiment did not show that philosophy is irrelevant. It showed something narrower: in these worlds, with one history per curriculum and one neutral world, I cannot tell the curricula's effects from chance on 13 of 15 measures.

And I gave philosophy a narrow door: four passages each, at the start. After that the texts travelled only as belief text and remembered reflections in later prompts. The local rules read policies, never beliefs, so in the rule-only worlds the curricula changed nothing at all. The second generation never read the texts, and their words converge. A young Confucian: "My parents' deaths taught me that compassion without stores and practical work is not enough." Everyone also speaks through the same assistant voice, and I did not measure how much that flattens six traditions into one.

The curricula hold lines that read, in hindsight, like commentary on all this. These are reflections, not findings. From the Dhammapada, in Müller's translation:

> "Like a beautiful flower, full of colour, but without scent, are the fine but fruitless words of him who does not act accordingly."

My week-long observers found a similar gap between word and deed. And Epictetus, in George Long's translation, makes education the art of telling what is in our power from what is not:

> "In our power are will and all acts which depend on the will; things not in our power are the body, the parts of the body, possessions, parents, brothers, children, country, and, generally, all with whom we live in society."

In worlds where famine raised 93% of the situations that called for a decision, the land and the weather did much of the deciding.

## 10. Artificial life and the road toward AGI

Ethosutra stands on a long line of work. Christopher Langton's 1987 workshop named the field of artificial life. Thomas Schelling showed that simple local rules can produce stark segregation. Joshua Epstein and Robert Axtell grew societies on Sugarscape; Scott Heckbert's MayaSim modelled the ancient Maya. Joon Sung Park and colleagues gave simulated villagers language-model minds in *Generative Agents*, and Soar and CoALA describe agents built from memory, decision and action. Robert Boyd and Peter Richerson treated culture as something inherited, copied and changed, which is exactly what Ethosutra's children do with their elders' policies.

What this is not: AGI. It says nothing about consciousness; these agents have no experiences. Nor is it a faithful copy of real civilization. It is one simplified world, with fixed options and identical founders.

**Speculation, clearly labelled.** I think hybrid cognition is useful beyond simulation: a model writes small, readable policies, cheap deterministic code carries them out for a long time, and every reply is stored and replayable. But r3 adds a warning: if one sampled field can move a lineage, any system that lets model outputs persist and compound needs replicates, not anecdotes. Whether architectures like this lead anywhere near general intelligence, I do not know, and this experiment does not speak to it.

## 11. What I got wrong

Science writing usually hides this part. I would rather show it.

- **Contact was unreachable.** Every founding site was inland, and exploration never reached a neighbour. I did not check that before launch, so the pre-registered question about meeting strangers cannot be answered from these runs.
- **Laya never acted.** Laya, a small open classifier, was allowed to settle conflicts, but no conflict reached it, so it made no authoritative decision in any run. Nothing in any history was decided by Laya.
- **The local twin was blind to the treatment.** The local rules never read belief text, and I did not notice. Two runs became one history.
- **A resume bug.** After resuming from a checkpoint, random draws at coming of age followed a different order, and my integrity gates missed it. It touched the local twin's final year and the whole contact branch. It was fixed on 2026-12-11; the affected histories are kept exactly as recorded.
- **My tests did not catch the first launch's bugs.** An independent read of the code did.
- **One neutral world** is one draw of chance. That is the deepest limit on everything in chapter 6.

## 12. The open-source universe

Season One is open. The engine, the cognition layer, the gateway and the website are on GitHub under the Apache License 2.0, at [github.com/HimanshuMohanty-Git24/Ethosutra](https://github.com/HimanshuMohanty-Git24/Ethosutra), with the protocols, the reports and the evidence behind every number in this article. The raw SQLite archives (about 1.5 GB) are not in the release; they are kept with checksums, and the published data records their hashes.

The website is a museum of the recorded worlds, where every fact cites the event that recorded it: [ethosutra.pages.dev](https://ethosutra.pages.dev). Every comparison, including the ones that found nothing, is at [ethosutra.pages.dev/findings](https://ethosutra.pages.dev/findings), and how to grow a world of your own at [ethosutra.pages.dev/reproduce](https://ethosutra.pages.dev/reproduce). A world on local rules needs no model and no account.

![The Reproduction Laboratory page of the Ethosutra website, with paths, settings and generated commands.](../media/screenshots/reproduce.webp)

*Grow your own world: [ethosutra.pages.dev/reproduce](https://ethosutra.pages.dev/reproduce)*

What comes next is more worlds: many neutral worlds and many seeds, so that chance has a shape instead of a single draw. Only then can anyone say whether a curriculum changed a society's history.

Bovi's century ended twice: once with 123 living descendants, once with none. I chose her land, her traits, her lessons and the rules she lived by. I did not choose what happened to her.

**We created the world, not its destiny.**

---

*Every number in this article comes from the recorded archives of Ethosutra Season One and the reports generated from them. Quotations attributed to simulated people are the exact text of recorded model replies.*
