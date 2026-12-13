import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Caveat, ErrorState, Loading, SectionTitle } from '../components/Bits';
import { Claim } from '../components/Claim';
import { Evidence } from '../components/Evidence';
import { usePageMeta } from '../components/Layout';
import { runPath, type Reply } from '../lib/data';
import { fmt } from '../lib/format';
import { RUN_BY_ID, type RunId } from '../lib/runs';
import { destination } from '../lib/site';
import { Anatomy, Funnel } from './voices/Anatomy';
import { SILENT_RUNS, TIER_COLOR, VOICE_RUNS, decisionTotals, ownReplies, situationTotals, type Tier, type VoicesBundle, useVoices } from './voices/data';
import { Meetings } from './voices/Meetings';
import { Observatory } from './voices/Observatory';
import { ReadingRoom, type Target } from './voices/ReadingRoom';
import { Rhythm } from './voices/Rhythm';
import { Words } from './voices/Words';
import '../styles/pages/voices.css';

export default function Voices() {
  const d = destination('/voices')!;
  usePageMeta(d.title, d.description);
  const { bundle, error } = useVoices();
  const [target, setTarget] = useState<Target | null>(null);

  const onPick = useCallback((run: RunId, reply: Reply) => {
    setTarget({ run, id: reply.id, nonce: Date.now() });
    document.getElementById('reading-room')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  return (
    <div className="page voices">
      <header className="v-hero">
        <div className="wrap full v-hero-top">
          <div className="v-hero-text">
            <p className="eyebrow">
              {d.num} · {d.title}
            </p>
            <h1>
              The world asked. <em>A model answered.</em>
            </h1>
            <HeroLead bundle={bundle} />
          </div>
          {bundle && <HeroLedger bundle={bundle} />}
        </div>
        <div className="wrap full v-obs-wrap">
          {error && <ErrorState error={error} what="the recorded replies" />}
          {!bundle && !error && <Loading label="Gathering every reply of the century" />}
          {bundle && <Observatory bundle={bundle} onPick={onPick} />}
        </div>
      </header>

      {bundle && (
        <>
          <section className="section tight wrap full" aria-labelledby="anat-title">
            <div className="v-sechead">
            <SectionTitle num="01" kicker="What a voice is" id="anatomy">
              <span id="anat-title">One answer, taken apart.</span>
            </SectionTitle>
            <div className="v-intro prose">
              <p>
                A reply is not a conversation between people: the record holds no dialogue between simulated people at all. When the engine raises a situation that weighs enough, the
                router hands it to a language model, which answers once, in the first person, for one simulated person. Then the world goes on.
              </p>
            </div>
            </div>
            <Funnel bundle={bundle} />
            <Anatomy bundle={bundle} />
          </section>

          <section className="section tight wrap full" aria-labelledby="rhythm-title">
            <div className="v-sechead">
              <SectionTitle num="02" kicker="When they spoke" id="rhythm">
                <span id="rhythm-title">The rhythm of a century.</span>
              </SectionTitle>
              <RhythmIntro bundle={bundle} />
            </div>
            <Rhythm bundle={bundle} />
          </section>

          <section className="section tight wrap full" aria-labelledby="words-title">
            <div className="v-sechead">
              <SectionTitle num="03" kicker="What they talked about" id="words">
                <span id="words-title">Food, households, and the words they were taught.</span>
              </SectionTitle>
              <div className="v-intro prose">
                <p>
                  Counted plainly, in your browser, from the verbatim text: the words the replies use most, how the experiment’s differ from the neutral world’s,
                  what each region’s replies favour, and how the words move across the decades. The method, and every word left out, is at the end of this section.
                </p>
              </div>
            </div>
            <Words bundle={bundle} />
          </section>

          <section className="section tight wrap full" aria-labelledby="meet-title">
            <div className="v-sechead">
            <SectionTitle num="04" kicker="How they interacted" id="interactions">
              <span id="meet-title">Neighbours who never met.</span>
            </SectionTitle>
            <div className="v-intro prose">
              <p>
                People in Ethosutra dealt with one another through the world’s rules, not through words: trades, barter, unions, shared institutions, and, in the
                two rule-run worlds only, raids. Between peoples there was nothing. In the four pre-registered worlds no people ever met another, because every
                founding site lay inland and no exploration reached a neighbour. Only the exploratory contact branch opened the way.
              </p>
            </div>
            </div>
            <Meetings bundle={bundle} />
          </section>

          <section className="section tight wrap full" aria-labelledby="room-title" id="reading-room">
            <div className="v-sechead">
            <SectionTitle num="05" kicker="The reading room" id="room">
              <span id="room-title">Every reply, verbatim.</span>
            </SectionTitle>
            <div className="v-intro prose">
              <p>
                Filter by world, region, situation or service level, or search for a word. Each reply links to the person it was written for and carries its archive
                sequence number, so it can be found again in the hash-chained record.
              </p>
            </div>
            </div>
            <ReadingRoom bundle={bundle} target={target} />
          </section>

          <section className="section tight wrap" aria-labelledby="whose-title">
            <SectionTitle num="06" kicker="Whose voice" id="whose">
              <span id="whose-title">These words were written, not spoken.</span>
            </SectionTitle>
            <div className="v-close">
              <div className="prose">
                <p>
                  Every reply on this page was written by a language model, reached through the Codex CLI, when the simulation asked it to decide for a simulated
                  person. They are not the words of any real person, and the people they speak for are records in an integer world.
                </p>
                <p>
                  The replies say <i>I</i>, grieve for children and weigh honesty against hunger. That is how the model was asked to write. Ethosutra makes no claim
                  that anything was felt, and it has no way to tell. The question is taken up in <Link to="/beyond">Beyond the World</Link>.
                </p>
                <p>
                  How a situation travels from the engine to a model and back is drawn on the <Link to="/architecture">Architecture</Link> page. What the replies
                  changed, and what they did not, is in the <Link to="/findings">Findings</Link>.
                </p>
              </div>
              <Caveat title="What these replies cannot show">
                <ul>
                  <li>That any curriculum caused what a people did. Word differences are differences in text.</li>
                  <li>How the model would answer again: one sample per situation was recorded and kept.</li>
                  <li>Anything about real traditions or believers. The societies are simulated.</li>
                </ul>
              </Caveat>
              <Evidence
                spec={{
                  id: 'voices-replies',
                  title: 'Every recorded model reply',
                  claim: 'recorded',
                  definition: 'A reply is the validated output of one external decision: reflection, beliefs, policy and, rarely, an institution, with its situation and archive sequence.',
                  runs: VOICE_RUNS,
                  timeRange: 'Day 0 to day 36,000',
                  source: (
                    <>
                      <code>conversations.json</code> for each run, exported verbatim from the run archives. Provider metadata (thread ids, client warnings, token
                      counts) is excluded. Decision and situation totals from <code>run.json</code> (cognition).
                    </>
                  ),
                  limitations: [
                    'The contact branch repeats the experiment’s replies for years 1–59; its own replies begin in year 60.',
                    'The two local-rule worlds made no model requests, so they have no replies.',
                  ],
                  downloads: VOICE_RUNS.map((r) => ({ label: `${RUN_BY_ID[r].title}: conversations.json`, path: runPath(r, 'conversations.json') })),
                }}
              />
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function HeroLead({ bundle }: { bundle?: VoicesBundle }) {
  if (!bundle) {
    return (
      <p className="lead">
        Most of life in Ethosutra ran on rules. Now and then a situation weighed enough to be put to a language model, which answered in the voice of one
        simulated person.
      </p>
    );
  }
  const exp = bundle.worlds['v3-chronicles-002'];
  const dt = decisionTotals(exp.data);
  const own = VOICE_RUNS.reduce((a, r) => a + ownReplies(bundle.worlds[r]).length, 0);
  return (
    <p className="lead">
      Most of life ran on rules: in the experiment, {fmt(dt.local)} decisions were made by them without a word. {fmt(dt.external)} times, a situation weighed
      enough to be put to a language model, which answered in the voice of one simulated person. Here are all {fmt(own)} answers from the three worlds that
      had them, and the silence of the two that had none.
    </p>
  );
}

function HeroLedger({ bundle }: { bundle: VoicesBundle }) {
  const stats = useMemo(() => {
    const exp = bundle.worlds['v3-chronicles-002'];
    const s = situationTotals(exp.data);
    const tiers: Record<string, number> = {};
    for (const r of VOICE_RUNS) for (const x of ownReplies(bundle.worlds[r])) tiers[x.tier] = (tiers[x.tier] ?? 0) + 1;
    const silent = SILENT_RUNS.reduce((a, r) => a + decisionTotals(bundle.worlds[r].data).local, 0);
    return { s, tiers, silent, ext: decisionTotals(exp.data).external };
  }, [bundle]);
  return (
    <dl className="v-ledger">
      <div>
        <dt>Situations raised in the experiment</dt>
        <dd className="numeral">{fmt(stats.s.total)}</dd>
        <dd className="micro faint">
          {fmt(stats.ext)} reached a model <Claim kind="recorded" compact />
        </dd>
      </div>
      <div>
        <dt>Replies by service level</dt>
        <dd className="v-tiers">
          {(['luna', 'terra', 'sol', 'astra'] as Tier[]).map((t) => (
            <span key={t} style={{ ['--c' as string]: TIER_COLOR[t] }}>
              <b className="numeral">{fmt(stats.tiers[t] ?? 0)}</b>
              <i className="mono micro">{t}</i>
            </span>
          ))}
        </dd>
      </div>
      <div>
        <dt>Decisions in the two silent worlds</dt>
        <dd className="numeral">{fmt(stats.silent)}</dd>
        <dd className="micro faint">all by local rules, none in words</dd>
      </div>
    </dl>
  );
}

function RhythmIntro({ bundle }: { bundle: VoicesBundle }) {
  const exp = bundle.worlds['v3-chronicles-002'].replies;
  const y1 = exp.filter((r) => r.year === 1).length;
  const edu = exp.filter((r) => r.category === 'education').length;
  const famine = exp.filter((r) => r.category === 'famine').length;
  return (
    <div className="v-intro prose">
      <p>
        The century opens loud. In year 1 the experiment holds {fmt(y1)} replies: the education of all {fmt(edu)} founders, each reading their curriculum, and
        the first institutions. After that the voices thin to a few a year, gathering when hunger comes. Famine alone accounts for {fmt(famine)} of the experiment’s{' '}
        {fmt(exp.length)} replies.
      </p>
      <p>
        The thinning is by design. Each society had an equal envelope of model requests: twenty for its founders’ education, ten held back for contact, and
        seventy for life situations, released decade by decade and at most one a month, so that no people could spend its century in its first years (ADR 0010).{' '}
        <Claim kind="recorded" compact />
      </p>
    </div>
  );
}
