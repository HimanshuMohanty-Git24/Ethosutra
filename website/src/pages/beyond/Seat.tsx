// Act I: the seat outside. What the makers of the world set, what they could do, and what they could not.
import { Link } from 'react-router';
import { Claim } from '../../components/Claim';
import { type AtlasData, useData } from '../../lib/data';
import { fmt } from '../../lib/format';
import { RUN_BY_ID } from '../../lib/runs';
import { decisionTotals, VOICE_RUNS } from '../voices/data';
import { ArtFigure, ART } from './Art';
import { READER, type BeyondBundle, useStudied, WORLD_RUNS, useSeen } from './data';

export function Seat({ b }: { b: BeyondBundle }) {
  const [ref, near] = useSeen<HTMLDivElement>('600px');
  const atlas = useData<AtlasData>(near ? 'world/atlas.json' : null).data;
  const { corpus } = useStudied('v3-chronicles-002', 'r3', READER, near);
  const exp = b.run['v3-chronicles-002'];
  const br = b.run['v3-chronicles-002-contact'];
  const founders = b.people.exp.rows.filter((r) => r[3] === 0).length;
  const regions = Object.keys(exp.end.population).length;
  const seeds = new Set(WORLD_RUNS.map((r) => b.run[r].seed));
  const events = WORLD_RUNS.reduce((s, r) => s + b.run[r].status.events, 0);
  const chainsOk = WORLD_RUNS.every((r) => b.run[r].status.chain_ok);
  const resumedAt = br.sessions.find((s) => (s.resumed_from_t ?? 0) > 0)?.resumed_from_t ?? br.branch_from_t;
  // replies actually written (the contact branch inherits the experiment's first 60 years)
  const written = VOICE_RUNS.reduce((s, r) => s + decisionTotals(b.run[r]).external, 0) - (br.cognition.replies - br.cognition.replies_branch_only);
  const prereg = WORLD_RUNS.filter((r) => RUN_BY_ID[r].preregistered);
  const local = prereg.reduce((s, r) => s + decisionTotals(b.run[r]).local, 0);
  const reproduced = WORLD_RUNS.every((r) => b.run[r].gates.gates.checkpoints_reproduce_hash === true);
  const checkpoints = exp.gates.checkpoints_checked;

  return (
    <div className="b-seat" ref={ref}>
      <ArtFigure
        art={ART.earthrise}
        sizes="(max-width: 900px) 100vw, 34vw"
        className="b-seat-art"
        note={<span className="b-credit-lead">The first photograph of home taken from outside it. </span>}
      />
      <div className="b-seat-cols">
        <section aria-labelledby="set-t">
          <h3 id="set-t" className="b-col-h">
            We set
          </h3>
          <dl className="b-ledger">
            <div>
              <dt>The seed</dt>
              <dd>
                <span className="numeral">{fmt(exp.seed).replace(/,/g, '')}</span>
                {seeds.size === 1 ? `, the same in all ${WORLD_RUNS.length} worlds` : ''}.
              </dd>
            </div>
            <div>
              <dt>The land</dt>
              <dd>
                {atlas ? (
                  <>
                    {regions} identical regions of {atlas.S} × {atlas.S} tiles in a ring around a central sea, joined by mountain passes:{' '}
                    {fmt(atlas.n_tiles)} tiles in all.
                  </>
                ) : (
                  `${regions} identical regions in a ring around a central sea.`
                )}
              </dd>
            </div>
            <div>
              <dt>The founders</dt>
              <dd>
                {fmt(founders)} people, {fmt(founders / regions)} to a region, with the same names in every world.
              </dd>
            </div>
            <div>
              <dt>The books</dt>
              <dd>
                {corpus ? `${fmt(corpus.sources)} public-domain works cut into ${fmt(corpus.passages)} passages` : 'Public-domain works cut into passages'}, four
                passages to each founder. <Link to="/civilizations">The curricula</Link>
              </dd>
            </div>
            <div>
              <dt>The rules</dt>
              <dd>
                Every rate and threshold, fixed before day 0 and hashed into each run’s record; the questions to be asked of the result, pre-registered.{' '}
                <span className="faint">{RUN_BY_ID['v3-chronicles-002'].role}</span>
              </dd>
            </div>
          </dl>
        </section>
        <section aria-labelledby="could-t">
          <h3 id="could-t" className="b-col-h">
            We could
          </h3>
          <dl className="b-ledger">
            <div>
              <dt>Watch everything</dt>
              <dd>
                <span className="numeral">{fmt(events)}</span> events in the archives of the {WORLD_RUNS.length} worlds, each chained to the hash of the one
                before{chainsOk ? '; every chain verifies' : ''}. <Claim kind="recorded" compact />
              </dd>
            </div>
            <div>
              <dt>Pause and replay</dt>
              <dd>
                The engine is deterministic and every model reply is stored under the hash of its prompt, so a world can be run again from its record.
                {reproduced ? ` At each of the ${fmt(checkpoints)} yearly checkpoints, every world’s state reproduced its recorded hash.` : ''}
              </dd>
            </div>
            <div>
              <dt>Branch</dt>
              <dd>
                Copy the experiment at year {fmt(br.contact.opening[0]?.year ?? 60)} and introduce neighbours to each other:{' '}
                <Link to="/universes">the contact branch</Link>, exploratory and labelled as such.
              </dd>
            </div>
          </dl>
        </section>
        <section aria-labelledby="couldnot-t">
          <h3 id="couldnot-t" className="b-col-h">
            We could not
          </h3>
          <dl className="b-ledger">
            <div>
              <dt>Choose an outcome</dt>
              <dd>
                In the {prereg.length} pre-registered worlds no birth, death, union, harvest or raid was set by hand: {fmt(local)} situations were settled by the
                local rules and {fmt(prereg.reduce((s, r) => s + decisionTotals(b.run[r]).external, 0))} by a model. We intervened once, openly, in the contact
                branch: in year 60 each settlement was told of its nearest foreign neighbour.
              </dd>
            </div>
            <div>
              <dt>Write a word</dt>
              <dd>
                All {fmt(written)} replies were written by a language model through the Codex CLI, and checked by the engine before they were applied.{' '}
                <Link to="/voices">The Voices</Link>
              </dd>
            </div>
            <div>
              <dt>Leave no mark</dt>
              <dd>
                Resuming the contact branch from day {fmt(resumedAt)} left a trace: a documented defect that makes it differ from the experiment from the first day
                of year 60, before any contact.
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
