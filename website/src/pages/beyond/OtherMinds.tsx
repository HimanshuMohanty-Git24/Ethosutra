// Act IV: other minds. One founder as the world computed her (her row in the people index) beside the words a
// language model wrote on her behalf. No claim is made either way about an inner life.
import { Link } from 'react-router';
import { Claim } from '../../components/Claim';
import { FLAG, type PeopleIndex, type PersonRow } from '../../lib/data';
import { ageAt, fmt, stamp, yearOf } from '../../lib/format';
import { type BeyondBundle, BOVI, usePersonReplies, useSeen } from './data';

const TIMES = ['never', 'once', 'twice', 'three times', 'four times', 'five times'];

const FLAG_WORDS: Record<string, string> = {
  founder: 'founder',
  leader: 'leader',
  discoverer: 'discoverer',
  writer: 'writer',
  institution_founder: 'founded an institution',
  consulted_model: 'consulted a model',
  literate: 'literate',
  violent_death: 'violent death',
  alive_at_end: 'alive at the end',
};

function decode(idx: PeopleIndex, row: PersonRow): string[] {
  const [, , sex, gen, birth, death, cause, , , children, flags, age] = row;
  const out = [sex === 0 ? 'female' : 'male', gen === 0 ? 'a founder' : `generation ${gen}`];
  if (birth < 0) out.push(`aged ${ageAt(birth, 0)} on day 0`);
  if (death != null) out.push(`died in year ${yearOf(death)}, aged ${fmt(age)}, of ${cause != null ? idx.causes[cause] : 'unknown causes'}`);
  out.push(children === 0 ? 'no children' : children === 1 ? '1 child' : `${fmt(children)} children`);
  const f = Object.entries(FLAG)
    .filter(([k, bit]) => k !== 'founder' && flags & bit)
    .map(([k]) => FLAG_WORDS[k] ?? k);
  if (f.length) out.push(f.join(', '));
  return out;
}

function Row({ idx, row, label }: { idx: PeopleIndex; row: PersonRow; label: string }) {
  return (
    <figure className="b-row">
      <figcaption className="micro">{label}</figcaption>
      <pre className="b-row-raw" aria-label={`${label}, as stored in the people index`}>
        {idx.fields.map((f, i) => `${f.padEnd(12, ' ')}${JSON.stringify(row[i] ?? null)}`).join('\n')}
      </pre>
      <p className="small b-row-read">{decode(idx, row).join(' · ')}</p>
    </figure>
  );
}

export function OtherMinds({ b }: { b: BeyondBundle }) {
  const [ref, near] = useSeen<HTMLDivElement>('700px');
  const { replies, error } = usePersonReplies('v3-chronicles-002', BOVI, near);
  const rowE = b.people.exp.rows.find((r) => r[0] === BOVI);
  const rowN = b.people.hyb.rows.find((r) => r[0] === BOVI);
  const words = replies?.filter((r) => r.t > 0) ?? [];

  return (
    <div className="b-minds" ref={ref}>
      <div className="b-minds-grid">
        <div className="b-minds-col">
          <h3 className="b-col-h">As the world computed her</h3>
          {rowE && <Row idx={b.people.exp} row={rowE} label="Experiment · people/index.json" />}
          {rowN && <Row idx={b.people.hyb} row={rowN} label="Neutral world · the same founder" />}
          <p className="micro faint">
            Recorded <Claim kind="recorded" compact /> · <Link to={`/people/experiment/${BOVI}`}>her full record</Link>
          </p>
        </div>
        <div className="b-minds-col b-minds-words">
          <h3 className="b-col-h">As a language model wrote her</h3>
          {replies === null ? (
            <p className="small faint">{error ? 'Her replies could not be loaded. Reload the page to try again.' : 'Reading her replies…'}</p>
          ) : (
            words.map((r) => (
              <figure className="b-reply" key={r.id}>
                <blockquote>
                  <p>{r.reflection}</p>
                </blockquote>
                <figcaption className="micro">
                  {stamp(r.t)} · {r.category} · {r.tier} · model-written <Claim kind="recorded" compact />
                </figcaption>
              </figure>
            ))
          )}
          {replies && (
            <p className="micro faint">
              A model was asked on her behalf {TIMES[replies.length] ?? `${fmt(replies.length)} times`} in a life of {fmt(rowE?.[11])} years. The first answer is shown with Flammarion, above.
            </p>
          )}
        </div>
      </div>
      <div className="b-minds-text prose">
        <p>
          Which of these is Bovi? Between replies, a person in Ethosutra was a few numbers updated by rules. When a model was asked, it read a description of
          her situation, her household and her beliefs, and wrote a reflection, beliefs and a policy, which the engine checked and applied. Whether that is
          thinking is the same question asked one level up, of the model.
        </p>
        <p>
          The sentences are evidence of what a language model writes when it is asked to speak for someone. They are not evidence that anyone was there to be
          spoken for, and the record cannot show that no one was. Thomas Nagel’s 1974 essay “What Is It Like to Be a Bat?” and David Chalmers’s 1995 statement of
          the “hard problem” of consciousness name the gap that no record of behaviour closes.
        </p>
        <p className="b-minds-claim">
          Ethosutra makes no claim that its people were conscious. It leaves the question where the evidence leaves it: open.{' '}
          <Claim kind="unsupported" label="Not claimed: that the agents were conscious" />
        </p>
      </div>
    </div>
  );
}
