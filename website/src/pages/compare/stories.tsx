// Recorded stories for each people of the experiment, retold from research/season-one/historical-archive.md.
// Every statement cites the event that records it ([CODE #seq]); every quotation is looked up verbatim in the
// run's conversations file by its reply id, and is shown only if found there.

import type { ReactNode } from 'react';
import { Cite } from '../../components/Evidence';
import type { Curriculum } from '../../lib/runs';

export interface Story {
  title: string;
  body: ReactNode;
  /** reply id in runs/v3-chronicles-002/conversations.json, e.g. "r3-p0011:institution:120" */
  quote?: string;
  /** an optional claim kind for the whole story */
  kind?: 'recorded' | 'hypothesis' | 'interpretation';
}

const C = ({ s }: { s: number }) => <Cite code="002" seq={s} />;

export const STORIES: Record<Curriculum, Story[]> = {
  stoic: [
    {
      title: 'One founder, three stores',
      body: (
        <>
          In the first spring Pomobon, founder 8, founded the Founders’ Common Store — twice <C s={1119} /> <C s={1312} /> — and then a
          Household Work Compact <C s={1509} />. By the third, the model’s reply for him noticed the duplicate. The compact later
          changed leader 102 times because its rules rotate the office: that count is mechanics, not turmoil.
        </>
      ),
      quote: 'r1-p0008:institution:90',
    },
    {
      title: 'A fall and a recovery',
      body: (
        <>
          The people fell from 44 at the end of year 10 to 26 at the end of year 42 <C s={19816} /> <C s={108847} />, and recovered
          to 43 by year 67 <C s={147446} />. Three small circles founded in years 23–24 were dissolved in year 38 for too few
          members <C s={95027} /> <C s={95028} /> <C s={95029} />.
        </>
      ),
    },
    {
      title: 'Bovi, who led for twenty-six years',
      body: (
        <>
          Here Bovi left no living descendants at the end, but in year 48 she became leader of both of the people’s first
          institutions <C s={117962} /> <C s={117964} /> and held them until her death at 89, in year 74 <C s={158187} />.
        </>
      ),
    },
    {
      title: 'A candidate difference, resting on seven people',
      kind: 'hypothesis',
      body: (
        <>
          At the end, none of the seven unpartnered adults aged 16–45 had stopped seeking a partner; in the neutral world’s r1,
          14 of 20 had. The value meets the three pre-registered conditions for a candidate — a hypothesis for replication only.
          Policies are copied from role models, so the seven are not independent. One of the first of the second generation to be
          asked wrote <C s={39310} />:
        </>
      ),
      quote: 'r1-p0030:coming_of_age:6840',
    },
  ],
  buddhist: [
    {
      title: 'Zamimi, who outlived her children',
      body: (
        <>
          Zamimi, founder 3, was 31 at the founding <C s={25} /> and united with Tiluu in the first spring <C s={1734} />. Five
          children were born between years 2 and 13, and every one died before her — Latas of starvation <C s={107503} />. In her
          eighties her household went hungry and the model was asked eleven times what she would do. She died of old age at 99, in
          year 69 <C s={149547} />.
        </>
      ),
      quote: 'r2-p0003:famine:18036',
    },
    {
      title: 'Latas, the discoverer who starved',
      body: (
        <>
          Latas, Zamimi’s youngest, was born in year 13 <C s={25840} /> and in year 29 founded the Fikan circle, a shared granary
          <C s={68527} />. Four discoveries followed, each the first among the r2 people: herbal medicine <C s={72076} />, numeracy{' '}
          <C s={85952} />, domestication <C s={96085} /> and pottery <C s={100492} />. In year 41 the household was hungry; Latas
          starved the next year, aged 28 <C s={107503} />.
        </>
      ),
      quote: 'r2-p0047:famine:14460',
    },
    {
      title: 'The fading of the r2 people',
      body: (
        <>
          The people peaked at 35 at the end of year 22 <C s={46791} />; their second settlement was abandoned in year 23{' '}
          <C s={47721} />. They were 5 at the end of year 69 <C s={150622} />. The last union was formed in year 52 <C s={123764} />{' '}
          and the last child was born in year 55 <C s={128650} />. They recorded no trade exchange in a hundred years. Four were
          alive at the end, all born before year 35.
        </>
      ),
    },
    {
      title: 'Why the record cannot say why',
      kind: 'interpretation',
      body: (
        <>
          The same region ended with 45 people in the neutral world, on the control curriculum, and with 706 under local rules.
          Births, deaths and unions come from the same deterministic rules in every region; the model shaped policies, and those fed
          the rules. One history cannot show that a curriculum caused a decline — and declines also happened in the neutral world,
          where every region read the same thing.
        </>
      ),
    },
  ],
  control: [
    {
      title: 'Bovi founds a people',
      body: (
        <>
          In the first spring Bovi, founder 11, proposed the people’s first institution, the Common Store and Learning Circle{' '}
          <C s={1792} />. She had six children with Papu <C s={2346} /> and six with Pomobon <C s={29542} />. When she died at 89, in
          year 73 <C s={156988} />, her descendants had become most of the people: 123 of the 136 alive at the end descend from her.
        </>
      ),
      quote: 'r3-p0011:institution:120',
    },
    {
      title: 'The same inputs, another world',
      kind: 'interpretation',
      body: (
        <>
          This region read the control curriculum in both model-driven worlds, and its 20 education prompts were byte-identical in
          the two. In the neutral world the same people ended with 40, after a famine in years 31–50 that killed 20 by starvation
          (against 6 here). The two histories differ only by what the model wrote — and it wrote differently from the first day.
          It is not a controlled intervention on one decision.
        </>
      ),
    },
    {
      title: 'Boats without a sea',
      body: (
        <>
          The people discovered boats in year 33 <C s={82309} />, but every founding site is inland and no settlement was ever
          founded on a coast, so none was built. Roa, a founder of this people, died at 100 — the oldest death of the century{' '}
          <C s={149770} />.
        </>
      ),
    },
  ],
  dharmic: [
    {
      title: 'A store, founded out of fear',
      body: (
        <>
          In the first spring Bovi, founder 11, proposed the Common Store and Hearth Council <C s={1517} />. Like all nine
          first-year institutions of the experiment, it was proposed by the model at the Terra tier. Its rules rotate the office:
          it changed leader 102 times, which is mechanics, not turmoil.
        </>
      ),
      quote: 'r4-p0011:institution:90',
    },
    {
      title: 'The hungry year 42',
      body: (
        <>
          The worst year for hunger deaths here was year 42, with five deaths, the first <C s={106808} />. Bovi had no children in
          this region and died of epidemic disease at 52, in year 37 <C s={91997} /> — as, under local rules, she also died
          childless of an epidemic.
        </>
      ),
    },
    {
      title: 'A stated willingness to share with strangers',
      kind: 'hypothesis',
      body: (
        <>
          At the end the people’s mean policy for sharing with strangers was 3.45 out of 10 over 42 adults, above every region of
          the neutral world (0.88–2.14). It is one of three candidate differences, for replication only. It was never exercised: in
          the experiment no stranger was ever met.
        </>
      ),
    },
  ],
  confucian: [
    {
      title: 'A long decline',
      body: (
        <>
          The people numbered 38 at year 13 <C s={26727} /> and fell to 18 by year 97 <C s={199210} />, never recovering; 17 were
          alive at the end. In the neutral world, on the control curriculum, the same region also declined over its second half,
          from 34 at year 50 to 15.
        </>
      ),
    },
    {
      title: 'The second generation',
      body: (
        <>
          When young people came of age they copied a role model’s policy, and some were asked to make it their own. One of the
          first, whose parents had died, wrote <C s={40472} />:
        </>
      ),
      quote: 'r5-p0030:coming_of_age:7050',
    },
    {
      title: 'Boats, and Bovi',
      body: (
        <>
          The people discovered boats in year 37 <C s={94055} /> but, with every settlement inland, never built one. Here Bovi had
          three children and starved at 37, in year 22 <C s={44733} />.
        </>
      ),
    },
  ],
  machiavellian: [
    {
      title: 'Writing, invented once',
      body: (
        <>
          Of the six peoples of the experiment, only this one invented writing. Busos, born in year 8 <C s={14344} />, discovered
          weaving <C s={61610} />, numeracy <C s={93685} /> and, in year 45, writing <C s={113286} />. The first text was by another
          hand <C s={114889} />; Busos wrote one <C s={115113} /> and died the year after, aged 38 <C s={115548} />. The people wrote 57
          texts in all. Discoveries come from research projects the rules start and pay for: no model reply chose to invent writing.
        </>
      ),
    },
    {
      title: 'No raid, no conquest',
      body: (
        <>
          This people recorded no raid, dispute or violent death in a hundred years — nor did any people of either model-driven
          world. On the first day, the model wrote for Bovi a reflection that rejects conquest outright; every person speaks through
          the same assistant model, whose own dispositions colour every curriculum.
        </>
      ),
      quote: 'r6-p0011:education:0',
    },
    {
      title: 'Persuasion, not rank',
      body: (
        <>
          Two of the people’s first-year institutions were proposed by Meris, founder 17 <C s={1124} /> <C s={2397} />.
        </>
      ),
      quote: 'r6-p0017:institution:30',
    },
    {
      title: 'A stated willingness to share with strangers',
      kind: 'hypothesis',
      body: (
        <>
          At the end the mean policy for sharing with strangers was 2.39 over 44 adults, just above the top of the neutral range
          (2.14). It is a candidate for replication only, close to the edge, and never exercised. Bovi starved here at 31, in year
          16 <C s={31648} />.
        </>
      ),
    },
  ],
};
