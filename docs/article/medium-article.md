# I Gave AI Agents Five Philosophies and Simulated 100 Years of Civilization

*Six societies, one world, and a century that passed in five hours on my laptop. What it taught me about culture, chance, time, and what it means to be the one watching.*

By Hima (HimaBuilds)

![Six coloured population lines rise and fall across one hundred simulated years. The end labels read Control 136, Dharmic 66, Machiavellian 48, Stoic 33, Confucian 17 and Buddhist 4. Faint grey lines behind them show the neutral world.](cover.png)

*Population of each society over 100 simulated years, with the neutral world in faint lines behind.*

## Prologue: a day of Brahma

In the Bhagavad Gita, Krishna tells Arjuna that a single day of Brahma, the creator, lasts a thousand ages, and his night as long. Worlds appear at that dawn and dissolve at that nightfall. In Sir Edwin Arnold's 1885 translation:

> "When that vast Dawn doth break, th' Invisible / Is brought anew into the Visible; / When that deep Night doth darken, all which is / Fades back again to Him Who sent it forth"

I did not expect to meet those lines inside my own experiment. But there they were, among the first passages read by a simulated founder named Pomobon, one of 120 people I had placed in a world that existed only on my laptop.

His world lasted a hundred years. On my side of the screen it lasted five hours and seventeen minutes: for every second I waited, almost two days went by in theirs. Children were born, harvests failed, institutions were founded, writing was invented and outlived its inventor. Then the night came, and the whole world folded back into a file.

I had built it to ask an old question with a new instrument: do the ideas a people hold shape what becomes of them? What came back was stranger than an answer: a lesson about chance, about the machinery underneath a culture, and about being the one watching.

Pomobon is a record, not a mind; nobody in that world thought anything. But I read his lesson twice.

## 1. Can ideas create worlds?

You cannot rerun human history to see what Rome would have become had it read the Analects. So I built a small history I could rerun.

One world: a ring of six identical lands around a central sea. In each, the same twenty founders, with the same names, ages, traits and skills, at the same founding site. The same droughts, harsh winters and epidemics strike every land on the same days. One thing differs: what the founders study before their first day. Each reads four passages from one of six curricula:

- **Stoic:** Marcus Aurelius, Epictetus and Seneca.
- **Buddhist:** the Dhammapada and the Buddha's long discourses.
- **Dharmic:** the Bhagavad Gita.
- **Confucian:** the Analects, Mencius, the Great Learning and the Doctrine of the Mean.
- **Machiavellian:** The Prince and the Discourses on Livy.
- **Control:** century-old popular books on astronomy.

Then up to six generations live out a hundred simulated years under identical rules. I wrote the question down before anything ran (do the six histories differ, and how?) and predicted no winner.

Two promises. I will label what you are reading: fact, measurement, interpretation, hypothesis or speculation. And when I quote a simulated person, I am quoting text a language model wrote when asked to decide for them. These are records, not minds. Very detailed records.

![The home page of the Ethosutra website: the words "Different beliefs. Different worlds?" over a rendered landscape of six lands around a sea.](../media/screenshots/home.webp)

*The Living Archive, a museum of the recorded worlds: [ethosutra.pages.dev](https://ethosutra.pages.dev)*

## 2. Creating artificial individuals

Before the century came a week. My first version was all model: six societies of five identical founders, one simulated week, every lesson, decision and reflection a call to a language model (`gpt-5.6-luna`, at low reasoning effort) through the Codex CLI. Universe A took 1,127 requests and passed every validity check; a second universe took 867 and failed one, so it counts as descriptive only.

Then came the test I am still fond of: blinded observers had to guess, from the records, which society had studied which philosophy.

Given everything, including what the founders wrote right after their lessons, they named all six in both universes: 12 out of 12. Random guessing does that about twice in a million tries.

Given only what the founders did, they got 2 of 6 in each universe, which random guessing matches or beats 14% of the time. One observer wrote: "The six societies behaved almost identically, so my guesses are only slightly better than chance."

Philosophy had reached their words. It had not reached their hands. Everything that follows is, in a way, the hundred-year version of that sentence.

## 3. The architecture of a small universe

A century is 36,000 simulated days for 120 founders and every descendant they would have. My budget was zero.

Open models on Kaggle's free GPUs burned 1.128 of my 10 GPU-hour allowance, much of it on slow weight loading and out-of-memory errors, so on 8 December 2026 I switched to something I already had: the Codex CLI on my existing subscription, inside its included limits. No API key, no paid credits; if the allowance ran low, the run would pause, never switch model or spend money. The catch was speed, about 150 requests an hour. At that rate a language model cannot live a civilization's every day.

So I separated the mind from the hands. I call it hybrid cognition.

![A diagram of the architecture in three rows. The top row is the world engine, the MANAS router and external reasoning by a language model. The middle row is a dashed Laya shadow box, local cognition, and deterministic validation. The bottom row is the event store, ITIHASA, and historical replay with public views.](figures/03-architecture.png)

*Hybrid cognition: the model writes policies, the rules carry out every action, and every change is stored as an event.*

- **The world is rules.** Food, births, illness, ageing and research follow fixed equations. A time engine called CHRONOS does not tick through every day; it jumps from one event to the next.
- **Daily life is rules too.** Planting, eating, storing, trading, marrying and quarrelling follow local rules that read each person's **policy**: honesty from 0 to 10, how many days of food to keep, how much to share and with whom, whether to seek a partner.
- **The model is a legislator, never a hand.** A router called MANAS (Sanskrit for "mind") scores every situation. From 45 points up the model is consulted, and higher scores reach larger model tiers. It answers with a policy, the policy is validated, and the rules carry it out for years.
- **Every society gets the same voice:** 100 requests for its whole century.
- **Children never read the texts.** At coming of age they copy a role model's policy, with small random changes.
- **Everything is remembered.** Every change is an event in a hash-chained archive called ITIHASA, the Sanskrit word for history: "so it was". Any world can be replayed from day zero and checked against its own fingerprints.

My first launch never got past the founders' first lessons. An independent read of the code found two bugs that would have quietly poisoned everything: compensation in disputes always went to the household with the smaller ID number, and pottery, writing and metallurgy could never be invented, because nothing gathered clay or ore. I stopped it, kept none of its outcomes, and relaunched with the same seed and design.

## 4. Time, inside and out

![A ring of six wedge-shaped regions around a central sea. Each region is coloured by terrain and marked with a gold founding site in the same place. The regions are labelled r1 Stoic, r2 Buddhist, r3 Control, r4 Dharmic, r5 Confucian and r6 Machiavellian.](figures/02-six-regions.png)

*One world, six identical lands, each 32 by 32 tiles, around a central sea. Mountain passes join neighbours and open in year 60.*

In *Interstellar*, an hour on a planet near a black hole costs seven years back on Earth. The Puranas tell an older version: King Kakudmi waits a short while in Brahma's realm and returns to find that ages have passed below, and everyone he knew is long gone.

My experiment ran on the opposite exchange rate. A year of their world (360 days; the century ends on day 36,000) took about three minutes of mine. Their time was not even uniform. Because CHRONOS leaps from event to event, a quiet stretch costs almost nothing to compute, while a year with a hard decision waits on the model. Time inside was measured in what happened, not in what a clock said. A Stoic founder named Meris read Marcus Aurelius on day zero, in George Long's translation:

> "Time is like a river made up of the events which happen, and a violent stream; for as soon as a thing has been seen, it is carried away, and another comes in its place, and this will be carried away too."

I ran five worlds on the same seed. Here is how many people each had when its century ended:

- **The experiment:** six curricula, model plus local rules. **304** people.
- **The neutral world:** the astronomy curriculum in every land, model plus local rules. **278**.
- **The local twin:** six curricula, local rules only. **2,276**.
- **The local null world:** the astronomy curriculum everywhere, local rules only. **2,276**.
- **The contact branch** (exploratory): the experiment again from year 60, with contact introduced. **309**.

The neutral world is the unglamorous hero of this story. Everyone there studies the same books, so whatever differences appear between its six lands, philosophy cannot be their cause. It is chance, measured.

Two honest notes about scale. The archives hold 1,558,045 event records, but an event record is not a decision: almost all are births, harvests and trades produced by rules. The model was consulted 1,260 times across all the worlds; in the experiment, each people spoke with its "mind" about ninety times in a hundred years. And these are not five independent histories: the branch shares the experiment's first 60 years, and the two local-rules worlds turned out to be the same history, event for event, through year 99.

All of it ran on one Windows laptop with 15.7 GB of memory.

## 5. The unexpected civilizations

![Two line charts of population by region over 100 years. On the left, the experiment: Control r3 rises to 136, Dharmic r4 ends at 66, Machiavellian r6 at 48, Stoic r1 at 33, Confucian r5 at 17 and Buddhist r2 at 4. On the right, the neutral world: its regions end at 93, 69, 45, 40, 16 and 15.](figures/04-population-century.png)

*Left: the experiment, six curricula. Right: the neutral world, one curriculum everywhere. Same model in both.*

For a decade, nothing dramatic happened. All six societies grew from 20 to between 32 and 44. Then they came apart.

The Buddhist-curriculum society peaked at 35 in year 22, abandoned its second settlement a year later, and was down to five people by year 69. No child was born there in its last 45 years. Four people were alive at the end. The astronomy readers grew almost steadily to 136. The others ended at 66 (Dharmic), 48 (Machiavellian), 33 (Stoic) and 17 (Confucian).

Writing was invented exactly once in this world, by a man named Busos of the Machiavellian society, who discovered weaving in year 27, numeracy in year 37 and writing in year 45, and died of illness or accident at 38. His people went on to write 57 texts. No model reply ever chose to invent writing: research is started and paid for by the rules, and the model reaches it only through the policies it sets. Every people founded a common store in its first year. From the Dharmic land: "Fear makes me want to hold tightly to what I have, but safety will last longer if we prepare together."

But hunger was the real ruler. The same 60 shocks (43 droughts and 17 harsh winters) and 11 epidemics struck every land. In the experiment, famine raised 93% of all the situations that called for a decision, and 239 of the model's 419 requests about everyday life were about hunger. Of 717 deaths, 109 were from starvation and 221 were infants lost to illness.

And nobody met anybody. The mountain passes opened in year 60 and nobody went exploring: a trip reveals about 12 tiles, and hundreds of unmapped tiles lay between neighbours. Boats were discovered twice and never built, because every founding site is inland. Six peoples shared one small world for a century and never met.

So I tried something openly unplanned: a branch, not pre-registered, that copies the experiment up to year 60 and then tells each settlement about its nearest neighbour. Twelve leaders and elders were asked how to receive the strangers, and every reply chose cautious, witnessed exchange. From the astronomy land:

> "These strangers may know truths and skills that Nufe has not yet discovered, just as we may know things useful to them. I will meet them calmly, record what they say and do, and test new claims without either fearing strangeness or trusting too quickly."

The first trade came in year 71: food from the astronomy readers for pottery from the Dharmic people. In all there were 19 exchanges on four of the six borders, one swap of techniques, and no raids, treaties or marriages. Of the twelve who deliberated, eight were dead within fifteen years.

![A hexagon of the six peoples. Line widths show trade between neighbours: 2 exchanges between r1 and r2, 3 between r2 and r3, 7 between r3 and r4, and 7 between r5 and r6. The borders r1–r6 and r4–r5 are dashed, with no exchange. A timeline beside it places the 19 exchanges in years 71 to 100.](figures/08-contact.png)

*The attempted contact (exploratory branch, not pre-registered). It does not isolate the effect of contact.*

Then the confession. Because of a resume bug (chapter 11), the branch's history diverges from the first day of year 60, before any contact. It ended with 309 people against 304, and none of that difference can be credited to contact. It is a story, not a measurement.

## 6. Philosophy or chance?

Here is the story I wanted to tell. The control society never read a word of philosophy. It studied the stars: no doctrine of desire, duty, power or the self, nothing to bind its choices. And it thrived, with 136 people at the end, more than twice any other land. Free of ideology, the astronomers adapted to whatever came. A beautiful theory.

The neutral world killed it.

There, every land read those same astronomy books, with the same founders, the same disasters and the same model. They ended with 15, 16, 40, 45, 69 and 93 people. And the very land that ended with 136 in the experiment, given identical inputs with its education prompts matched by hash, ended with 40. The only difference between those two histories is what the model happened to write. That gap is about 2.6 times the typical difference between two neutral lands, and the largest of any land.

Same founders, same books, same land, same disasters: 136 or 40.

Before any run I had fixed a plain rule: count how many of the experiment's six lands fall outside the neutral world's range. Chance alone would put about 1.7 there. For population, two did. Across all 15 pre-registered measures, 13 got the same verdict: compatible with chance. The other two, deaths and unions, were not reproduced by the neutral world, but in both, the lands that stood out included the astronomy land itself, which had studied the same curriculum in both worlds.

In these worlds, I could not hear the books over the dice.

![For six measures, a band shows the neutral world's range. Filled dots mark the experiment's six regions and hollow dots mark the neutral regions. A dashed line joins the two r3 values. The verdict beside each measure reads either "compatible with chance" or "not reproduced by the neutral world".](figures/07-philosophy-or-chance.png)

*Each band is the range of six societies that all studied the same curriculum. The dashed r3 pair had identical inputs.*

This is description, not a significance test; one neutral world is one draw of chance. Three small signals did survive every condition I had set in advance. The Dharmic and Machiavellian societies stated more willingness to share with strangers (3.45 and 2.39, against a neutral range of 0.88 to 2.14), and in the Stoic society none of seven unpartnered young adults had stopped seeking a partner, against 14 of 20 in the matching neutral land. These are hypotheses to test again, nothing more.

## 7. The intelligence paradox

![On the left, total population over 100 years: the local-rules world climbs to 2,276 while the two model-driven worlds stay at 304 and 278. On the right, dot rows show end-of-century policies by region: honesty, food reserve in days, and the share of unpartnered adults not seeking a partner.](figures/06-hybrid-vs-local.png)

*Same founders, same land, a different decision-maker. The two local-rules runs are one history, drawn as one line.*

If the books did not divide these worlds, what did? The machinery.

With the model in the loop, both worlds stayed near 300 people. Their people were scrupulously honest (9.5 to 10 out of 10), aimed to keep three to four months of food in store, often stopped looking for a partner (up to 70% of a land's unpartnered young adults), and never raided anyone. With local rules alone, the same founders on the same land reached 2,276. Honesty hovered near 6.5, they kept about a month of food, and every unpartnered young adult kept looking. There were three raids within peoples and one violent death.

The more capable decision-maker produced the smaller civilization. It is a tempting headline, and I would resist it. **Population is not quality:** the model-driven peoples were small but never violent, and each discovered cultivation within five years (the rule-run lands took 4 to 39). **It is not more intelligence against less:** it is one whole architecture against another, and the cheapest model tier answered 521 of the experiment's 539 requests. **It says nothing general about advanced AI:** one model, one setup, one world.

My interpretation: what I saw was a temperament. Careful, honest, a stockpiler, relaxed about partnership, it showed up in every people whatever they had read. Even a founder of the Machiavellian land, raised on The Prince, wrote on day 0: "Courage should protect families and enable cooperation, not excuse conquest, cruelty, or obedience to a ruler who makes life worse." Five philosophies went in, and one temperament came out. My hypothesis, untested: under hybrid cognition, the assistant's personality may weigh more than the philosophy it is handed.

A Dharmic founder named Fadatun read this on day zero, in Arnold's Gita:

> "There lives a Master in the hearts of men / Maketh their deeds, by subtle pulling—strings, / Dance to what tune HE will."

The Gita means something far larger. But inside my world there really was a hidden hand writing the deeds, and it was the same hand in every land. This is where I think of *The Matrix*, in which people live inside a world rendered by machines they cannot see. My founders' choices were written by a system outside their world, and nothing inside it could have told.

## 8. The butterfly effect

The 136-or-40 gap has a texture. In the astronomy land, the model's replies to identical prompts differed from the very first day. One founder's reply on day 120, about her community's first institution, set a single policy field differently in the two worlds: in one she kept seeking a partner, and in the other she stopped. In one world, her descendants came to be 123 of the land's 136 people at the end. In the other, she had none.

It would make a perfect story if that one true-or-false field had decided the fate of a people. The archive refuses it, in its own words: "The record cannot show that this one field decided the two histories. Many replies differed after it." The neutral version of the land also suffered a famine in years 31 to 50 that the experiment's version largely escaped, with 20 deaths from starvation against 6. Nobody flipped one field while holding everything else still.

What it does show is how chance gets into history here. A reply sets a policy, the rules carry it forward for decades, and children copy it. Edward Lorenz showed that a deterministic system can be acutely sensitive to where it starts; Stephen Jay Gould asked what we would see if we replayed the tape of life; W. Brian Arthur showed how small chance events lock in one path over another. Ethosutra's engine is fully deterministic. The difference enters through the model's sampling, and compounding does the rest.

## 9. What this means for philosophy

This is where it is easiest to overclaim. The experiment did not show that philosophy is irrelevant. It showed something narrower: in these worlds, with one history per curriculum and one neutral world, I cannot tell the curricula's effects from chance on 13 of 15 measures.

And I gave philosophy a narrow door: four passages each, at the start. After that, the texts travelled only as belief text and remembered reflections in later prompts. The local rules read policies, never beliefs, so in the rule-only worlds the curricula changed nothing at all. The second generation never read the texts, and their words converge. A young Confucian: "My parents' deaths taught me that compassion without stores and practical work is not enough." Everyone also speaks through the same assistant voice, and I did not measure how far that flattens six traditions into one.

The texts themselves seem to have anticipated the gap. From the Dhammapada, in Max Müller's 1881 translation:

> "Like a beautiful flower, full of colour, but without scent, are the fine but fruitless words of him who does not act accordingly."

Epictetus made education the art of telling what is in our power from what is not: our will is ours, while our body, our possessions, our family and our country are not. In worlds where famine raised 93% of the situations that called for a decision, the land and the weather did much of the deciding.

## 10. Are we in a simulation?

Ethosutra stands on a long line of work: Christopher Langton's 1987 workshop that named artificial life, Thomas Schelling's segregation model, Joshua Epstein and Robert Axtell's Sugarscape, Scott Heckbert's MayaSim, the language-model villagers of Joon Sung Park and colleagues' *Generative Agents*, and the agent designs of Soar and CoALA. Robert Boyd and Peter Richerson treated culture as something inherited, copied and changed, which is exactly what Ethosutra's children do with their elders' policies.

What this is not: AGI. It says nothing about consciousness; these agents have no experiences. Nor is it a faithful copy of real civilization. It is one simplified world, with fixed options and identical founders.

But it put me on the other side of an old question. In 2003 Nick Bostrom argued that at least one of three things is true: almost no civilization reaches the point of running detailed simulations of its ancestors; almost none that could would choose to; or we are almost certainly living in one. My world is nowhere near that. Still, I learned what the view from the observer's seat is like. I chose the land, the founders, the books and every rule. I could pause the world, replay it from day zero, and read any moment of it. I could not choose what happened in it.

![The Atlas of the Ethosutra website: the recorded world seen from above, with a timeline to move through its hundred years.](../media/screenshots/atlas.webp)

*The observer's seat: the recorded world in the Atlas, [ethosutra.pages.dev/atlas](https://ethosutra.pages.dev/atlas)*

One founder read this from the Dhammapada on day zero: "Look upon the world as a bubble, look upon it as a mirage." From where I sat, it was both: a bubble on a laptop, and a century to everyone inside it.

**Speculation, clearly labelled.** If AI agents become part of how we decide, my small worlds suggest one thing to watch: temperament travels. Six cultures handed their decisions to one assistant and came out sounding alike: cautious, honest, careful with food, and smaller. Whether that is good is a question about values, not data. And if one sampled reply can move a lineage, any system that lets model outputs persist and compound needs replicates, not anecdotes.

## 11. What I got wrong

Science writing usually hides this part. I would rather show it.

- **Contact was unreachable.** Every founding site was inland, and exploration never reached a neighbour. I did not check that before launch, so the pre-registered question about meeting strangers cannot be answered from these runs.
- **Laya never acted.** Laya, a small open classifier, was allowed to settle conflicts, but no conflict reached it, so it made no authoritative decision in any run. Nothing in any history was decided by Laya.
- **The local twin was blind to the treatment.** The local rules never read belief text, and I did not notice. Two runs became one history.
- **A resume bug.** After resuming from a checkpoint, random draws at coming of age followed a different order, and my integrity gates missed it. It touched the local twin's final year and the whole contact branch. It was fixed on 11 December 2026; the affected histories are kept exactly as recorded.
- **My tests did not catch the first launch's bugs.** An independent read of the code did.
- **One neutral world** is one draw of chance. That is the deepest limit on everything in chapter 6.

## 12. The open-source universe

Season One is open: the engine, the cognition layer, the gateway and the website are on GitHub under the Apache License 2.0, at [github.com/HimanshuMohanty-Git24/Ethosutra](https://github.com/HimanshuMohanty-Git24/Ethosutra), with the protocols, the reports and the evidence behind every number here. The raw archives (about 1.5 GB) are kept with checksums, and the published data records their hashes.

The website is a museum of the recorded worlds, where every fact cites the event that recorded it: [ethosutra.pages.dev](https://ethosutra.pages.dev). The parallel worlds are side by side at [ethosutra.pages.dev/universes](https://ethosutra.pages.dev/universes), every comparison, including the ones that found nothing, is at [ethosutra.pages.dev/findings](https://ethosutra.pages.dev/findings), and how to grow a world of your own is at [ethosutra.pages.dev/reproduce](https://ethosutra.pages.dev/reproduce). A world on local rules needs no model and no account.

![The Reproduction Laboratory page of the Ethosutra website, with paths, settings and generated commands.](../media/screenshots/reproduce.webp)

*Grow your own world: [ethosutra.pages.dev/reproduce](https://ethosutra.pages.dev/reproduce)*

What comes next is more worlds, many seeds and many neutral worlds, so that chance has a shape instead of a single draw.

After five hours and seventeen minutes, night fell on Pomobon's world, and everything in it faded back into a file. It can be brought back, replayed from day zero, event for event. That was my only power over it: I could replay it, but not change what happened in it.

**We created the world, not its destiny.**

If someone, somewhere, is watching ours, I wonder what they hear. In mine, I mostly heard the dice.

---

*Every number in this article comes from the recorded archives of Ethosutra Season One and the reports generated from them. Quotations attributed to simulated people are the exact text of recorded model replies; quotations from the curricula are the exact text of the passages the founders read.*
