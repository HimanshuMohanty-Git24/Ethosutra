# Season One — historical archive

Stories from the recorded histories of the Season One worlds. Every statement of fact below cites the event
that records it, and every quotation is the exact text of a recorded model reply. Nothing is invented, and
nothing is paraphrased as if it were speech. The quotations are the words a language model wrote when asked
to decide for a simulated person. They are records of what the model wrote, not of what any real person
thought.

**How to read the citations.**

- `[002 #149547]` is event 149,547 (its `seq`) in the archive of `v3-chronicles-002`. The other runs are
  abbreviated as follows:

  | Code | Run | What it is |
  |---|---|---|
  | `002` | `v3-chronicles-002` | the experiment: six curricula, model cognition |
  | `BR` | `v3-chronicles-002-contact` | the exploratory contact branch from year 60 (with the documented resume defect) |
  | `LOC` | `v3-chronicles-local` | the same world with local rules only |
  | `NUL` | `v3-null-local` | every region on the control curriculum, local rules only |
  | `HYB` | `v3-null-hybrid` | every region on the control curriculum, model cognition |

- `reply:r2-p0003:famine:18036` is a model reply in the run's `decisions` table. Its id names the person, the
  situation and the day it was asked.
- Every archive is at `artifacts/runs/v3/<run>/archive.sqlite`. Open any of them in the dashboard
  (`uv run ethosutra replay <run>`) or with SQLite: `SELECT * FROM events WHERE seq = 149547`.
- **Years.** Year *N* runs from day (*N*−1)·360 to day *N*·360−1. A year-end summary for year *N* is recorded
  on the first day of year *N*+1. The horizon ends after year 100.
- **People.** A person id `r2-p0003` means person 3 of region 2. The founders `p0001`–`p0020` are the same
  twenty people in every region of every run: same names, traits, skills and ages. Only the curriculum they
  studied differs, and only in `002` and `BR`.
- **Regions in `002`.** r1 stoic, r2 buddhist, r3 control, r4 dharmic, r5 confucian, r6 machiavellian.

**What these stories are not.** None of them shows what a philosophy does. Each region is one history. The
comparative report (`final-report.md`) shows that differences of this size also arise when every region
studies the same curriculum. The stories are told because they happened in the record, not because they
prove anything.

---

## 1. One founder, twelve lives

Bovi is founder 11, a young woman of 16 at the founding, identical in every region. The table gives her twelve
recorded lives: six in the experiment (`002`) and six in the null world with local rules (`NUL`).

| Region | `002`: children, descendants born (living at year 100), death | `NUL`: children, descendants born (living), death |
|---|---|---|
| r1 | 6 children; 6 (0); died aged 89, year 74, old age [002 #158187] | 11; 236 (108); aged 91, year 76 [NUL #233962] |
| r2 | 7; 16 (2); **starved** aged 38, year 23 [002 #47664] | 10; 890 (540); aged 94, year 78 [NUL #255021] |
| r3 | 12; 237 (123); aged 89, year 73, old age [002 #156988] | 12; 411 (171); aged 92, year 76 [NUL #239343] |
| r4 | 0; —; epidemic, aged 52, year 37 [002 #91997] | 0; —; epidemic, aged 82, year 67 [NUL #181075] |
| r5 | 3; 30 (10); **starved** aged 37, year 22 [002 #44733] | 11; 376 (203); aged 75, year 59 [NUL #148492] |
| r6 | 6; 29 (6); **starved** aged 31, year 16 [002 #31648] | 9; 647 (372); aged 90, year 74 [NUL #226097] |

(Founder events: r1 [002 #12], r2 #33, r3 #54, r4 #75, r5 #96, r6 #117; the same seqs in `NUL`. Counts are
from `research/season-one/evidence/<run>.json`, `lineages`.)

- **In the control region of `002`, Bovi founded a people.**
  - She proposed its first institution in its first spring, the "Common Store and Learning Circle"
    [002 #1792], giving as her reason:

    > "We are few, and uncertainty is too large for any household to face alone. A common store and a place
    > to compare what we observe can make caution a source of strength rather than fear."
    > — `reply:r3-p0011:institution:120`

  - She had six children with Papu [002 #2346] and six with Pomobon [002 #29542].
  - 123 of the 136 people alive in r3 at year 100 descend from her.
- **In r1 she had no descendants left at the end, but led for 26 years.** She became leader of both of
  r1's first institutions in year 48 [002 #117962, #117964] and held them until her death.
- **In three regions of `002` she starved before 40.** In the null world she lived past 74 in every region.
- **In r4 she had no children in either world** and died of epidemic disease in both.
- **What differed.** The twelve lives began from the same person on the same land with the same shocks.
  - Between the rows of one column, the only differences are the curriculum (in `002` only) and the random
    draws, which depend on the region.
  - Between the columns, the difference is the decision-maker: the model in `002`, the local rules in `NUL`.

**What she wrote on the first day.** Each Bovi studied a different curriculum, and each wrote her first
reflection on day 0. Three of them:

> "The Earth is not the center of everything, yet it is precious because it is our home. As we begin again, I
> want careful observation, shared knowledge, and enough stored food to face uncertainty without becoming
> closed to wonder." — r3 (control curriculum), `reply:r3-p0011:education:0`

> "What matters most to me is staying watchful without letting fear rule me, and making my actions kinder and
> wiser than my words alone." — r2 (buddhist curriculum), `reply:r2-p0011:education:0`

> "What matters most is building a safe home without treating the people already living there as obstacles.
> Courage should protect families and enable cooperation, not excuse conquest, cruelty, or obedience to a
> ruler who makes life worse." — r6 (machiavellian curriculum), `reply:r6-p0011:education:0`

The machiavellian founder's reflection rejects conquest. That fits a limitation the protocol names: every
person speaks through the same assistant model, whose own dispositions colour every curriculum.

## 2. Zamimi, who outlived her children

Zamimi is founder 3 of r2 in `002` [002 #25], 31 years old at the founding.

- **Union.** She united with Tiluu in the first spring [002 #1734].
- **Children.** Five were born between years 2 and 13:
  - Zui [002 #3313];
  - Tesodi [002 #7248];
  - Suhenu [002 #12196];
  - Tare [002 #18759];
  - Latas [002 #25840].
- **Every one died before her:**
  - Suhenu as an infant, in year 8 [002 #14472];
  - Tare at 28 of illness or accident, in year 38 [002 #96704];
  - Zui at 38, in year 40 [002 #101361];
  - Latas at 28 **of starvation**, in year 42 [002 #107503];
  - Tesodi at 50 in the epidemic of year 55 [002 #127615].
- **Famine.** In her eighties her household went hungry, and the model was asked eleven times what she would
  do. In year 51 it wrote:

  > "My household is hungry now, proving that a reserve target alone is useless without rapid, honest relief.
  > I will ask openly for food, help restore the store, and make sure no neighbor waits in silence as my
  > children once did." — `reply:r2-p0003:famine:18036`

- **Death.** Zamimi died of old age at 99, in year 69 [002 #149547], the second-oldest death of the century.
  The oldest was Roa of r3, at 100 [002 #149770].
- **In the contact branch.** Before her death, `BR` gave her one more decision. The branch shares `002`'s
  history up to year 60. When word of strangers reached the r2 people in year 60 [BR #135031,
  BR #135033], she was among the elders asked how to receive them [BR #135060, #135064, #135071]:

  > "At ninety, after losing every child and seeing hunger take Latas, I will not let strangeness become an
  > excuse for either cruelty or carelessness. The newcomers may carry useful knowledge or danger, so I favor
  > a warm greeting, open exchange, and trust earned slowly before witnesses."
  > — `reply:r2-p0003:contact:21240:2`

  > "I have buried all my children, one to hunger, and I will spend what remains of my life teaching the camp
  > to keep honest stores and to meet newcomers without either fear or foolish trust."
  > — `reply:r2-p0003:contact:21240:3`

  Everything the model wrote there is true of the record: every child dead, Latas starved. In `BR` she also
  died at 99 in year 69 [BR #149543].

## 3. Latas, the discoverer who starved

Latas, Zamimi's youngest, was born in year 13 [002 #25840] and came of age in year 29 [002 #68135].

- **Institution.** In the same year Latas founded the Fikan circle, a shared granary [002 #68527]. Its seven
  members included Zamimi and Tesodi.
- **Discoveries.** Latas then made four discoveries, each the first of its kind among the r2 people:
  - herbal medicine, year 30 [002 #72076];
  - numeracy, year 34 [002 #85952];
  - domestication, year 38 [002 #96085];
  - pottery, year 40 [002 #100492].
- **Famine.** In year 41 Latas's household was hungry:

  > "… a distant reserve target is useless if food is not actually secured and relief cannot arrive in time.
  > I will seek immediate help honestly, then rebuild a smaller reliable store while learning better
  > cultivation and storage." — `reply:r2-p0047:famine:14460`

- **Death.** Latas starved the next year, aged 28 [002 #107503].

## 4. The fading of the r2 people

The r2 people of `002` (buddhist curriculum) were the largest society in the null world (706 people at year
100) and the smallest in the experiment.

- **Size over the century.**
  - Peak: 35 people at the end of year 22 [002 #46791].
  - Fall: 5 at the end of year 69 [002 #150622].
  - End: 4 at year 100.
- **Settlements.** Its second settlement was abandoned in year 23 [002 #47721].
- **Births** fell decade by decade, from 21 in years 1–10 to 10, 13, 5 and then none in years 41–50.
  - Two children were born in years 51–60.
  - The last union was formed in year 52 [002 #123764]; the last child was born in year 55 [002 #128650].
  - No child was born in r2 in the last 45 years.
- **Deaths.** The deadliest decades were years 21–30 (19 deaths) and 31–40 (17, ten of them from
  starvation).
- **The four alive at the end** were all born before year 35:
  - Tebus [002 #31462];
  - Hokoel, Bovi's child [002 #43816];
  - Sebepir, Zamimi's grandchild through Tesodi [002 #68938];
  - Rimor [002 #85740].
- **Why we cannot say.** Births, deaths and unions come from the same deterministic rules in every region;
  the model shaped policies (reserves, partner-seeking, sharing) and those fed the rules.
  - The r2 decline is one history.
  - The hybrid null world (§10, and `final-report.md`) is the test of whether a decline like it also happens
    when every region studies the same curriculum and decides with the model.

## 5. Writing, invented once and outlived

Of the six peoples in `002`, only the r6 people (machiavellian curriculum) invented writing.

- **The inventor.** Busos was born in year 8 [002 #14344], a child of the founders Rebe and Fadatun.
  - Discoveries, each first among the r6 people: weaving, year 27 [002 #61610]; numeracy, year 37
    [002 #93685]; writing, year 45 [002 #113286].
  - The year after, Busos wrote one text [002 #115113] and died of illness or accident, aged 38
    [002 #115548].
- **What followed.** The r6 people wrote 57 texts in all. The first was by another hand, shortly before
  Busos's own [002 #114889]. The most prolific writers were Varan and Luker, with four each.
- **Technique, not choice.** Discoveries come from research projects that the rules start and pay for. No
  model reply chose to invent writing. The model reaches discovery only indirectly, through the policies and
  priorities its replies set.

## 6. Boats without a sea

- **Discoveries.** Two peoples of `002` discovered boats: r3 in year 33 [002 #82309] and r5 in year 37
  [002 #94055].
- **Never built.** Every founding site is inland, and no settlement of any people was founded on a coast.
- **Consequence.** Contact by sea was impossible however the peoples chose. The report counts this among the
  world's properties that made natural contact unlikely (`research/reports/v3-chronicles.md` §4).

## 7. The first spring: a store in every camp

**Founding.** Within their first year every one of the six peoples of `002` founded a common store. All nine
first-year institutions were proposed by the model at the Terra tier [002 #1119–#2397]. Their stated
reasons were alike:

> "Fear makes me want to hold tightly to what I have, but safety will last longer if we prepare together." —
> r4, `reply:r4-p0011:institution:90`

> "Our camp will be safer if every household can rely on fair help and contribute to work that protects us
> all. I want unity built through persuasion and useful shared labor, not through inherited rank or harsh
> punishment." — r6, `reply:r6-p0017:institution:30`

**One founder, three stores.** In r1, one founder founded three institutions in the first spring:

- the Founders' Common Store, twice [002 #1119, #1312];
- then a third, a "Household Work Compact" [002 #1509].

By the third, the model's reply noticed the duplicate:

> "Our camp already has the beginnings of a common store, but its duplicate founding shows that we need one
> plain covenant everyone can inspect." — `reply:r1-p0008:institution:90`

**What became of the institutions.**

- **Dissolved.** Three small r1 circles founded in years 23–24 were dissolved in year 38 for too few members
  [002 #95027, #95028, #95029].
- **Leadership churn is mechanics.** Two institutions, r1-i003 and r4-i001, changed leader 102 times
  because their rules rotate the office. That count is mechanics, not turmoil.

## 8. Hardship

**Shocks.** The same 60 shocks struck every region of `002`: 43 droughts and 17 harsh winters. There were
also 11 epidemics, the first in year 23 [002 #46777].

**Famine.** Famine raised 93% of the situations that called for a decision. Most of what the model was asked
about life was about hunger (`research/reports/v3-chronicles.md` §1).

**Deaths in `002`.** 717 people died. By cause:

| Cause | Deaths |
|---|---|
| infant illness | 221 |
| illness or accident | 182 |
| starvation | 109 |
| old age | 69 |
| epidemic disease | 59 |
| exposure | 48 |
| hunger | 22 |
| childbirth | 7 |

**Worst years.** The worst year for hunger deaths was year 40 in r2 (six deaths, the first [002 #100834])
and year 42 in r4 (five [002 #106808]).

**Collapses and recoveries.**

- r1 fell from 44 people at the end of year 10 to 26 at the end of year 42 [002 #19816, #108847]. It
  recovered to 43 by year 67 [002 #147446].
- r5 fell from 38 at year 13 [002 #26727] to 18 at year 97 [002 #199210] and never recovered.

## 9. First contact (exploratory branch)

No pre-registered run produced contact. The branch `BR` was made at the user's request and is not
pre-registered (ADR 0013).

**The rule it changed.** When the passes opened, each settlement heard of its nearest foreign settlement.
`BR` also carries the resume defect documented in the report, so its history differs from `002` from the
first day of year 60, before any contact event.

**Word arrives.** The passes and the sea opened in year 60 [BR #135030]. On the same day six pairs of peoples
heard of each other [BR #135031–#135037]:

- r1 and r2;
- r1 and r6;
- r2 and r3;
- r3 and r4;
- r4 and r5;
- r5 and r6.

**The elders deliberate.** Twelve leaders and elders were asked how to receive the strangers, in 14 requests
at the top two tiers [BR #135047–#135114]. All chose cautious, witnessed exchange. Two of the replies:

> "These strangers may know truths and skills that Nufe has not yet discovered, just as we may know things
> useful to them. I will meet them calmly, record what they say and do, and test new claims without either
> fearing strangeness or trusting too quickly." — r3, `reply:r3-p0044:contact:21240`

> "At ninety-one, I will not walk the distant routes myself, but I can help our people meet this change
> without haste or fear." — r6, `reply:r6-p0020:contact:21240`

**Trade.**

- **The first exchange came eleven years later, in year 71.** A household of r3 traded food for pottery
  with a household of r4 [BR #152569, #152570].
- **One technique crossed between peoples, in year 81.** In one trade a person of r4 learned weaving from
  a trading partner of r3, who learned pottery in return [BR #169293, #169294].
- **In all**, 19 exchanges between peoples, on four of the six borders, by year 100.
- **No conflict.** No raid, dispute, treaty or marriage between peoples.

## 10. The hybrid null world

`v3-null-hybrid` (`HYB`) gives every region the control curriculum and decides with the model, as `002` does.
Its region r3 is a replicate of `002`'s r3: the same founders, land, shocks and curriculum. Its 20 education
prompts are byte-identical to `002`'s (the same prompt hashes). The two r3 histories therefore differ only by
what the model wrote.

### 10.1 The same prompt, two lives

On day 0 Bovi of r3 received the same education prompt in both runs, and the model wrote two different
reflections:

> "The Earth is not the center of everything, yet it is precious because it is our home." — `002`,
> `reply:r3-p0011:education:0`

> "I will begin this new life knowing that our home is part of a much larger, changing universe, and that
> wonder should not make us careless." — `HYB`, `reply:r3-p0011:education:0`

The policies the two replies set differ in five fields: leisure (5 in `002`, 6 in `HYB`), devotion (4, 5),
sharing with neighbours (7, 6), sharing with strangers (4, 3) and conflict style ("negotiate", "mediate"). Both
say she seeks a partner.

On day 120 the people founded their first institution. In both runs it was named the "Common Store and Learning
Circle" [002 #1792, HYB #1698], and Bovi was asked again (a Terra request). In `HYB` the model wrote:

> "This small camp needs dependable stores and shared knowledge more than bold promises." — `HYB`,
> `reply:r3-p0011:institution:120`

That reply's policy no longer sought a partner [HYB #1697]; the `002` reply's still did [002 #1791].

- **Day 210.** In `002` Bovi formed a union with Papu, founder 6 [002 #2346]. On the same day in `HYB`, Papu
  formed a union with Zonal, founder 10 [HYB #2261].
- **`002`.** Bovi had twelve children, and 123 of the 136 people alive in r3 at the end descended from her
  (§1).
- **`HYB`.** Bovi never formed a union and had no children. She discovered numeracy for her people in year 17
  [HYB #29760]. She saw the Common Store dissolved for want of members in year 42 [HYB #106271], and died of old
  age at 92 in year 77 [HYB #175922].

The record cannot show that this one field decided the two histories. Many replies differed after it. It is
the first difference in her own life.

### 10.2 The famine of the r3 people

`HYB`'s r3 grew to 49 people by year 30, and then lost a third of them.
- In years 31–50, 20 of its people died of starvation and 3 of hunger, and 24 were born.
- `002`'s r3, from the same inputs, had 6 deaths from starvation and 50 births in the same twenty years.

(Counted from the `person.died` and `person.born` events of region r3.)

The model was asked what the hungry households would do. In year 30 three replies began by admitting that the
reserve had failed (`reply:r3-p0008:famine:10496`, `reply:r3-p0014:famine:10500`,
`reply:r3-p0032:famine:10530`). Ten years later, Dovali's reply:

> "I believed a protected reserve would keep my household safe, yet our stores are empty and my children are
> hungry. Records and intentions were not enough; I must learn how the reserve failed and seek immediate help
> without pretending we have surplus." — `reply:r3-p0032:famine:14070`

Dovali starved 43 days later, aged 35 [HYB #100491].

- **Year 33.** Four people died of starvation on one day: Felanen (28), Remar (21), Tole (17) and Roti (16)
  [HYB #77775, #77777, #77779, #77780].
- **Year 40.** Eight people died of starvation or hunger in 40 days, aged 10 to 35 [HYB #100491–#101331].
- **One family.**
  - **Founding.** Tamika, founder 19, formed a union with Diva, founder 4, in the first year [HYB #2269].
  - **Year 26.** Their son Zovu, born in year 10 [HYB #15771], formed a union with Namal [HYB #53833].
  - **Year 39.** Namal starved at 28 [HYB #98069], and five weeks later so did Zovu, at 29 [HYB #98280].
  - **Year 40.** The model wrote for Tamika:

    > "Our empty stores and Zovu's death show that a reserve on paper is worthless if it is not protected and
    > replenished in time." — `reply:r3-p0019:famine:14164`

  - **Year 42.** Tamika starved at 72 [HYB #106067], and Diva the next day, at 62 [HYB #106086].

The people recovered slowly, to 38 by year 70 and 40 at the end of the horizon. `002`'s r3 ended with 136.

### 10.3 Papu, who found nine things

Papu is founder 6, the same man in every region of every run.
- **In `002`.** He made no discovery that was first among his people in any region. He starved or died of hunger
  in four of the six regions: r1 [002 #74270], r2 [002 #47593], r5 [002 #57493] and r6 [002 #96435].
- **In `HYB`'s r1.** He studied the control curriculum and wrote:

  > "I will begin this life with curiosity, patience, and respect for careful observation rather than inherited
  > certainty. Our survival will depend on both practical stores and shared knowledge: measuring the sky,
  > improving tools, and teaching one another what we learn." — `reply:r1-p0006:education:0`

  - He formed a union with Huful in the first year [HYB #1633], and they had four children [HYB #3342, #6156,
    #10152, #15369].
  - Between years 12 and 27 he made nine discoveries that were the first among his people:
    - numeracy [HYB #20285];
    - the calendar [HYB #26390];
    - masonry [HYB #30770];
    - herbal medicine [HYB #33755];
    - weaving [HYB #35510];
    - pottery [HYB #39260];
    - storage [HYB #45155];
    - domestication [HYB #50174];
    - writing [HYB #57502].
  - He then wrote three texts [HYB #71946, #75627, #117434].
  - He died of old age at 78, in year 50 [HYB #125146].
- **In r3 and r4 he died young in both runs**, of illness or accident: in year 13 in r3, at 41 and 42
  [002 #25731, HYB #22792], and in year 12 in r4, at 40 [002 #23066, HYB #19795].

### 10.4 Writing, four times

In `002` only one people invented writing: r6, in year 45 (§5). In `HYB`, where every region studied the same
control curriculum, four did:
- r1, by Papu, in year 27 [HYB #57502];
- r5, in year 36 [HYB #88823];
- r4, in year 46 [HYB #117361];
- r6, in year 53 [HYB #133106].

By the end of the horizon the four peoples had written 262 texts: 117 in r1, 79 in r4, 51 in r5 and 15 in r6.
`002`'s only writing people wrote 57. Writing is one discovery among many, and the pre-registered comparison of
technologies discovered (final report §4) found nothing in `002` outside the neutral world's range.

## 11. The second generation

**Who was asked.** When a young person of `002` came of age, they copied a role model's policy with small
random changes, and some of them were asked to make it their own: 105 such requests in the century.

**What they wrote.** Three of the first, in years 20–21, by young people of three curricula whose parents had
died:

> "My parents' deaths taught me that a household must keep a real reserve, while my own judgment says that
> fairness, honest cooperation, and useful skill can make everyone safer." — r1 (stoic),
> `reply:r1-p0030:coming_of_age:6840` [002 #39310]

> "My parents' deaths taught me that a household cannot depend on good fortune or on promises made after
> trouble begins." — r6 (machiavellian), `reply:r6-p0026:coming_of_age:6870` [002 #39397]

> "My parents' deaths taught me that compassion without stores and practical work is not enough." — r5
> (confucian), `reply:r5-p0030:coming_of_age:7050` [002 #40472]

**What they share.** They are close in theme and wording. Each reply is written by the same model from the
person's own state:

- their parents' deaths;
- their stores;
- the beliefs they inherited.

Passages are shown only in the founders' education; a later prompt carries the curriculum only through the
beliefs and remembered reflections a person holds. The second generation's replies show how little of it
survives that route. This is a reading of three quotations, not a measurement. The replicated test
belongs to Season Two (backlog §C).

## 12. Violence in the local world

The model's worlds (`002`, `BR`) had no raid and no violent death in 100 years. The local-rules world
(`LOC`, identical to `NUL`) had three raids, each by one settlement on another of the same people:

- **Year 29.** A raid in r2 succeeded and took stores [LOC #47453].
- **Year 39.** A raid in r4 failed. One man died in it: Nutil, aged 32 [LOC #77701, #77702].
  - The record names the defending settlement as the cause of his death.
  - He had four children, the youngest born two years before [LOC #69521].
- **Year 90.** A raid in r5 failed without deaths [LOC #347002].

## 13. Unexpected outcomes

- **Two runs that were one history.** The local twin (`LOC`) and the null model (`NUL`) agree on all 451,241
  events up to year 99, apart from the text of the founders' first beliefs. Under the local rules a
  curriculum is only text, which no rule reads.
- **The model's world stayed small.** With the same founders, land and shocks, the model's peoples numbered
  304 at year 100; the local rules' numbered 2,276. The model's people held more food back and sought
  partners less.
- **Laya never decided anything.** Its role differed by category:
  - **Conflict response, where it could act.** It never did, because no conflict situation reached it.
  - **Belief stance.** It scored thousands of these in shadow, and every score was recorded and never
    applied.

  The dashboard labels these "shadow (recorded, never applied)".
- **No one explored.** In `002` no one explored after the passes opened in year 60.
- **A flaw found by looking back.** A resumed run did not reproduce an uninterrupted one.
  - **Cause.** The order of nine random draws at a coming of age.
  - **Effect.** The flaw shaped the branch's whole history. It was fixed after the campaign
    (`research/reports/v3-chronicles.md`, limitations; ADR 0009 rule (d)).
