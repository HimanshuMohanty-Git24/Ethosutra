import { useMemo, useState } from 'react';
import type { Reply } from '../../lib/data';
import { fmt } from '../../lib/format';
import { RUN_BY_ID, type RunId } from '../../lib/runs';
import { CATEGORY_LABEL, CATEGORY_ORDER, VOICE_RUNS, perYear, type VoicesBundle } from './data';

interface Cell {
  cat: string;
  year: number;
  n: number;
}

/** When the replies came: one row per kind of situation, one column per year, per world (small multiples, one hue). */
export function Rhythm({ bundle }: { bundle: VoicesBundle }) {
  const [tip, setTip] = useState<{ run: RunId; cell: Cell; x: number; y: number } | null>(null);
  const grids = useMemo(
    () =>
      VOICE_RUNS.map((run) => {
        const replies = bundle.worlds[run].replies;
        const cats = CATEGORY_ORDER.filter((c) => replies.some((r) => r.category === c));
        const rows = cats.map((c) => ({ cat: c, counts: perYear(replies, (r: Reply) => r.category === c), total: replies.filter((r) => r.category === c).length }));
        const totals = perYear(replies);
        return { run, rows, totals, max: Math.max(...rows.flatMap((r) => r.counts)) };
      }),
    [bundle],
  );
  const globalMax = Math.max(...grids.map((g) => g.max));

  return (
    <div className="rhythm">
      {grids.map((g) => {
        const meta = RUN_BY_ID[g.run];
        const peak = g.totals.reduce((b, v, i) => (v > g.totals[b]! ? i : b), 0);
        return (
          <figure key={g.run} className="rhythm-world">
            <figcaption>
              <span className="rhythm-name" style={{ ['--c' as string]: meta.color }}>
                {meta.title}
              </span>
              <span className="mono micro faint">
                {fmt(g.rows.reduce((a, r) => a + r.total, 0))} replies · busiest year {peak + 1} ({g.totals[peak]})
              </span>
            </figcaption>
            <div className="rhythm-grid" role="table" aria-label={`${meta.title}: replies per year by kind of situation`}>
              {g.rows.map((row) => (
                <div key={row.cat} role="row" style={{ display: 'contents' }}>
                  <span className="rhythm-label" role="rowheader">
                    {CATEGORY_LABEL[row.cat] ?? row.cat}
                  </span>
                  <span className="rhythm-cells" role="cell" aria-label={`${CATEGORY_LABEL[row.cat] ?? row.cat}: ${row.total} replies`}>
                    {row.counts.map((n, i) => (
                      <i
                        key={i}
                        className={n ? 'on' : ''}
                        style={n ? { ['--a' as string]: String(0.25 + 0.75 * Math.sqrt(n / globalMax)) } : undefined}
                        onMouseEnter={(e) => {
                          if (!n) return setTip(null);
                          const r = (e.target as HTMLElement).getBoundingClientRect();
                          const host = (e.target as HTMLElement).closest('.rhythm')!.getBoundingClientRect();
                          setTip({ run: g.run, cell: { cat: row.cat, year: i + 1, n }, x: r.left - host.left + r.width / 2, y: r.top - host.top });
                        }}
                        onMouseLeave={() => setTip(null)}
                      />
                    ))}
                  </span>
                  <span className="rhythm-total mono micro" role="cell">
                    {row.total}
                  </span>
                </div>
              ))}
              <div aria-hidden="true" style={{ display: 'contents' }}>
                <span className="rhythm-label faint" />
                <span className="rhythm-axis mono micro faint">
                  <span>1</span>
                  <span>25</span>
                  <span>50</span>
                  <span>75</span>
                  <span>100</span>
                </span>
                <span />
              </div>
            </div>
          </figure>
        );
      })}
      {tip && (
        <div className="chart-tooltip rhythm-tip" style={{ left: tip.x, top: tip.y }} role="status">
          <p className="tt-head">
            {RUN_BY_ID[tip.run].short} · year {tip.cell.year}
          </p>
          <p className="tt-row">
            {CATEGORY_LABEL[tip.cell.cat] ?? tip.cell.cat}: <b>{tip.cell.n}</b> {tip.cell.n === 1 ? 'reply' : 'replies'}
          </p>
        </div>
      )}
      <p className="micro faint rhythm-key">
        Each cell is one simulated year; brighter cells hold more replies (square-root shading, the same scale in all three worlds; exact counts on hover and in the
        totals). Empty cells: no reply that year.
      </p>
    </div>
  );
}
