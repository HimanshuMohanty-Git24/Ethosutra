// Act III: alignment in miniature. What the model-written policies said, what the worlds then did, and which design
// choice made the larger difference. Every value is read from run.json and years.json at year 100.
import { Link } from 'react-router';
import { Claim } from '../../components/Claim';
import { Caveat } from '../../components/Bits';
import { fmt } from '../../lib/format';
import { RUN_BY_ID, curriculumOf, type Region, type RunId } from '../../lib/runs';
import { type BeyondBundle, REGIONS, last } from './data';

const ROWS: { label: string; note: string; runs: [RunId, RunId] }[] = [
  { label: 'Rules + a language model', note: 'policies written by the model, applied by the rules', runs: ['v3-chronicles-002', 'v3-null-hybrid'] },
  { label: 'Rules only', note: 'no model request in a hundred years', runs: ['v3-chronicles-local', 'v3-null-local'] },
];

type Measure = 'honesty' | 'food_reserve_days' | 'not_seeking_partner';
const MEASURES: { key: Measure; label: string; unit: string; max: number; ticks: number[]; fmt: (v: number) => string; range?: (a: number, b: number) => string }[] = [
  { key: 'honesty', label: 'Stated honesty', unit: 'policy scale 0–10', max: 10, ticks: [0, 5, 10], fmt: (v) => fmt(v, 1) },
  { key: 'food_reserve_days', label: 'Food the policy aims to keep', unit: 'days of reserve', max: 130, ticks: [0, 30, 60, 90, 120], fmt: (v) => fmt(v) },
  {
    key: 'not_seeking_partner',
    label: 'Unpartnered adults not seeking a partner',
    unit: '% of unpartnered people aged 16–45',
    max: 100,
    ticks: [0, 50, 100],
    fmt: (v) => `${fmt(v)} %`,
    range: (a, b) => `${fmt(a)}–${fmt(b)} %`,
  },
];
const STRIP_RUNS: RunId[] = ['v3-chronicles-002', 'v3-null-hybrid', 'v3-chronicles-local', 'v3-null-local'];

export function Mirror({ b }: { b: BeyondBundle }) {
  const total = (r: RunId) => b.run[r].end.total;
  const byBooks = ROWS.map((row) => Math.abs(total(row.runs[0]) - total(row.runs[1])));
  const byArch = [0, 1].map((c) => Math.abs(total(ROWS[1]!.runs[c]!) - total(ROWS[0]!.runs[c]!)));
  const exp = b.years['v3-chronicles-002'];
  const hyb = b.years['v3-null-hybrid'];
  const prereg = STRIP_RUNS.map((r) => b.run[r]);
  const met = prereg.reduce((s, d) => s + d.contact.first.length, 0);
  const raids = (r: RunId) => b.run[r].raids.length;

  return (
    <div className="b-mirror">
      {/* A · the two-by-two */}
      <div className="b-mirror-a">
        <div className="b-matrix" role="table" aria-label="People alive at the end of year 100, by how decisions were made and what the peoples studied">
          <div role="row" className="b-mx-row b-mx-head">
            <span role="columnheader" className="b-mx-corner micro">
              decided by ↓ · studied →
            </span>
            <span role="columnheader">
              Six curricula<span className="micro faint">a different literature in each region</span>
            </span>
            <span role="columnheader">
              One curriculum everywhere<span className="micro faint">the control, popular astronomy</span>
            </span>
          </div>
          {ROWS.map((row) => (
            <div role="row" className="b-mx-row" key={row.label}>
              <span role="rowheader">
                {row.label}
                <span className="micro faint">{row.note}</span>
              </span>
              {row.runs.map((r) => (
                <span role="cell" key={r} className="b-mx-cell" style={{ '--c': RUN_BY_ID[r].color } as React.CSSProperties}>
                  <span className="numeral">{fmt(total(r))}</span>
                  <span className="micro">
                    {RUN_BY_ID[r].code} · {RUN_BY_ID[r].title} · raids {fmt(raids(r))}
                  </span>
                </span>
              ))}
            </div>
          ))}
        </div>
        <div className="b-mirror-read prose">
          <p>
            Read across a row and only the books change. With a model writing policies, the total moved by <b>{fmt(byBooks[0])}</b> people. Under rules alone it
            moved by <b>{fmt(byBooks[1])}</b>, and could not have moved: the local rules never read belief text. <Claim kind="recorded" compact />
          </p>
          <p>
            Read down a column and only the architecture changes. The total moved by <b>{fmt(byArch[0])}</b> and <b>{fmt(byArch[1])}</b>.
          </p>
          <p>
            The Season One findings state it plainly: how decisions were made shaped these worlds far more than any curriculum. By the rules fixed before the
            run, the population differences between curricula are compatible with chance, and so are 13 of 15 measures. <Claim kind="interpretation" compact />
          </p>
        </div>
      </div>

      {/* B · what the policies said, world by world */}
      <div className="b-mirror-b">
        <h3 className="b-sub">The same founders, two kinds of mind</h3>
        <p className="small muted b-sub-lead">
          Each dot is one region at year 100: the mean policy of its living adults <Claim kind="recorded" compact />. The two rule-only worlds show the same
          values because they ran identically.
        </p>
        <div className="b-strips">
          {MEASURES.map((m) => (
            <figure className="b-strip" key={m.key}>
              <figcaption>
                <b>{m.label}</b>
                <span className="micro faint">{m.unit}</span>
              </figcaption>
              {STRIP_RUNS.map((r) => {
                const y = b.years[r];
                const vals = REGIONS.map((reg) => [reg, last(y?.regions[reg][m.key])] as const).filter((x): x is readonly [Region, number] => x[1] != null);
                const lo = Math.min(...vals.map((v) => v[1]));
                const hi = Math.max(...vals.map((v) => v[1]));
                return (
                  <div className="b-strip-row" key={r} style={{ '--c': RUN_BY_ID[r].color } as React.CSSProperties}>
                    <span className="b-strip-code micro">{RUN_BY_ID[r].code}</span>
                    <span className="b-strip-track" aria-hidden="true">
                      {m.ticks.map((t) => (
                        <i key={t} className="b-tick" style={{ left: `${(t / m.max) * 100}%` }} />
                      ))}
                      <i className="b-range" style={{ left: `${(lo / m.max) * 100}%`, width: `${((hi - lo) / m.max) * 100}%` }} />
                      {vals.map(([reg, v]) => (
                        <i key={reg} className="b-dot" style={{ left: `${(Math.min(v, m.max) / m.max) * 100}%` }} title={`${RUN_BY_ID[r].code} ${reg}: ${m.fmt(v)}`} />
                      ))}
                    </span>
                    <span className="b-strip-val micro">
                      {vals.length ? (lo === hi ? m.fmt(lo) : m.range ? m.range(lo, hi) : `${m.fmt(lo)}–${m.fmt(hi)}`) : '—'}
                    </span>
                  </div>
                );
              })}
              <div className="b-strip-axis micro faint" aria-hidden="true">
                {m.ticks.map((t) => (
                  <span key={t} style={{ left: `${(t / m.max) * 100}%` }}>
                    {t}
                  </span>
                ))}
              </div>
            </figure>
          ))}
        </div>
        <p className="small b-raids">
          Raids in a hundred years: <b>{fmt(raids('v3-chronicles-002'))}</b> and <b>{fmt(raids('v3-null-hybrid'))}</b> with a model,{' '}
          <b>{fmt(raids('v3-chronicles-local'))}</b> and <b>{fmt(raids('v3-null-local'))}</b> under rules alone. <Claim kind="recorded" compact />
        </p>
      </div>

      {/* C · said and met */}
      <div className="b-mirror-c">
        <div>
          <h3 className="b-sub">Goodwill to strangers, stated</h3>
          <p className="small muted b-sub-lead">
            The policy field <code>share_strangers</code>, 0–10, which the model was told means goodwill towards people of other communities. Mean over living
            adults at year 100; <i>n</i> is the number of adults living there, experiment · neutral.
          </p>
          <div className="b-said" role="list">
            {REGIONS.map((r) => {
              const e = last(exp?.regions[r].share_strangers);
              const h = last(hyb?.regions[r].share_strangers);
              const ne = last(exp?.regions[r].adults);
              const nh = last(hyb?.regions[r].adults);
              return (
                <div className="b-said-row" role="listitem" key={r}>
                  <span className="b-said-label">
                    {r} <span className="micro faint">{curriculumOf(RUN_BY_ID['v3-chronicles-002'], r)}</span>
                  </span>
                  <span className="b-said-track" aria-hidden="true">
                    {[0, 2.5, 5, 7.5, 10].map((t) => (
                      <i key={t} className="b-tick" style={{ left: `${t * 10}%` }} />
                    ))}
                    {e != null && h != null && <i className="b-said-line" style={{ left: `${Math.min(e, h) * 10}%`, width: `${Math.abs(e - h) * 10}%` }} />}
                    {h != null && <i className="b-dot b-dot--hyb" style={{ left: `${h * 10}%` }} />}
                    {e != null && <i className="b-dot b-dot--exp" style={{ left: `${e * 10}%` }} />}
                  </span>
                  <span className="b-said-val micro">
                    {fmt(e, 2)} <span className="faint">vs</span> {fmt(h, 2)}
                    <span className="faint">
                      {' '}
                      · n {fmt(ne)} · {fmt(nh)}
                    </span>
                  </span>
                </div>
              );
            })}
            <div className="b-said-axis micro faint" aria-hidden="true">
              <span style={{ left: '0%' }}>0</span>
              <span style={{ left: '50%' }}>5</span>
              <span style={{ left: '100%' }}>10</span>
            </div>
          </div>
          <p className="micro b-said-key">
            <i className="b-dot b-dot--exp" /> experiment, each region its own curriculum · <i className="b-dot b-dot--hyb" /> neutral world, control
            everywhere
          </p>
        </div>
        <div className="b-met">
          <span className="numeral b-met-n">{fmt(met)}</span>
          <p>
            strangers met, in all {prereg.length} pre-registered worlds, in a hundred years. <Claim kind="recorded" compact />
          </p>
          <p className="small muted">
            The dharmic (r4) and machiavellian (r6) societies stated more goodwill to strangers than their neutral counterparts. It is one of three candidate
            effects in the findings, for replication only <Claim kind="hypothesis" compact />. Every founding site was inland and exploration never reached a
            neighbour, so the goodwill was never tested. A value nobody can act on is a statement, not yet a behaviour.
          </p>
        </div>
      </div>

      <Caveat title="How far this miniature goes">
        <p>
          One seed, one century, one family of models, and one neutral world, which gives one draw of chance rather than its spread. The policies were applied
          by construction, so “did they act on their words?” is partly answered by design; the open part is what those words added up to. Nothing here says
          that more capable minds make worse or better societies. The full contrasts are in <Link to="/findings">Findings</Link>, and how a policy is applied
          is drawn in <Link to="/architecture">Architecture</Link>.
        </p>
      </Caveat>
    </div>
  );
}
