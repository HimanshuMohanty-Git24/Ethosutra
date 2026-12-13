// A genealogy drawn as a directed acyclic graph: one row per recorded generation, every person exactly once,
// and an edge from each parent who is part of the line. Children of two descendants keep both edges, so
// the lines that rejoin stay visible instead of being duplicated as in a tree.

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { fmt, yearOf } from '../../lib/format';
import { REGION_COLOR } from '../../lib/runs';
import { descendants, personPath, type PeopleArchive, type Person } from './model';

interface Node {
  p: Person;
  x: number;
  y: number;
  row: number;
  role: 'root' | 'partner' | 'descendant';
}

const ROW_H = 112;
const GAP = 13;
const MIN_ZOOM = 0.55;
const ORD = ['Children', 'Grandchildren', 'Great-grandchildren', 'Fourth generation', 'Fifth generation', 'Sixth generation', 'Seventh generation'];

export default function Genealogy({ archive, root, runSlug }: { archive: PeopleArchive; root: string; runSlug: string }) {
  const navigate = useNavigate();
  const scroller = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);

  const g = useMemo(() => {
    const rootP = archive.byId.get(root)!;
    const desc = descendants(archive, root);
    const inLine = (id: string | null) => !!id && (id === root || desc.has(id));
    const partners = new Set<string>();
    for (const k of archive.kids.get(root) ?? []) {
      const c = archive.byId.get(k)!;
      const other = c.pa === root ? c.pb : c.pa;
      if (other) partners.add(other);
    }
    const nodes = new Map<string, Node>();
    // row 0: the root between her partners, in the order of the unions (birth order of first child)
    const partnerList = [...partners].sort((a, b) => {
      const fa = Math.min(...(archive.kids.get(a) ?? []).filter((k) => desc.has(k)).map((k) => archive.byId.get(k)!.birthT));
      const fb = Math.min(...(archive.kids.get(b) ?? []).filter((k) => desc.has(k)).map((k) => archive.byId.get(k)!.birthT));
      return fa - fb;
    });
    nodes.set(root, { p: rootP, x: 0, y: 0, row: 0, role: 'root' });
    partnerList.forEach((id, i) => {
      const side = i % 2 === 0 ? -1 : 1;
      nodes.set(id, { p: archive.byId.get(id)!, x: side * (60 + Math.floor(i / 2) * 50), y: 0, row: 0, role: 'partner' });
    });
    const rows = new Map<number, Person[]>();
    for (const id of desc) {
      const p = archive.byId.get(id)!;
      const r = Math.max(1, p.gen - rootP.gen);
      if (!rows.has(r)) rows.set(r, []);
      rows.get(r)!.push(p);
    }
    const maxRow = Math.max(0, ...rows.keys());
    for (let r = 1; r <= maxRow; r++) {
      const list = rows.get(r) ?? [];
      const withTarget = list.map((p) => {
        const xs = [p.pa, p.pb].map((x) => (x ? nodes.get(x)?.x : undefined)).filter((v): v is number => v !== undefined);
        return { p, t: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0 };
      });
      withTarget.sort((a, b) => a.t - b.t || a.p.birthT - b.p.birthT);
      const xs: number[] = [];
      withTarget.forEach((w, i) => xs.push(i === 0 ? w.t : Math.max(w.t, xs[i - 1]! + GAP)));
      // centre the row on its targets so the packing does not drift to one side
      const shift = withTarget.reduce((s, w, i) => s + (w.t - xs[i]!), 0) / Math.max(1, withTarget.length);
      withTarget.forEach((w, i) => nodes.set(w.p.id, { p: w.p, x: xs[i]! + shift, y: r * ROW_H, row: r, role: 'descendant' }));
    }
    const edges: { from: string; to: string; strong: boolean }[] = [];
    for (const n of nodes.values()) {
      if (n.role !== 'descendant') continue;
      for (const par of [n.p.pa, n.p.pb]) if (par && nodes.has(par)) edges.push({ from: par, to: n.p.id, strong: inLine(par) });
    }
    const minX = Math.min(...[...nodes.values()].map((n) => n.x));
    const maxX = Math.max(...[...nodes.values()].map((n) => n.x));
    const rowStats = Array.from({ length: maxRow }, (_, i) => {
      const list = rows.get(i + 1) ?? [];
      return { row: i + 1, n: list.length, alive: list.filter((p) => p.alive).length };
    });
    const twoParents = [...desc].filter((id) => {
      const p = archive.byId.get(id)!;
      return inLine(p.pa) && inLine(p.pb);
    }).length;
    return { nodes, edges, minX, maxX, maxRow, rowStats, desc, twoParents };
  }, [archive, root]);

  // highlight the ancestry (all paths up to the root) and the descendants of the hovered person
  const lit = useMemo(() => {
    if (!hover) return null;
    const s = new Set<string>([hover]);
    const up = [hover];
    while (up.length) {
      const x = up.pop()!;
      const p = archive.byId.get(x);
      for (const par of [p?.pa, p?.pb])
        if (par && g.nodes.has(par) && !s.has(par)) {
          s.add(par);
          up.push(par);
        }
    }
    const down = [hover];
    while (down.length) {
      const x = down.pop()!;
      for (const k of archive.kids.get(x) ?? [])
        if (g.nodes.has(k) && !s.has(k)) {
          s.add(k);
          down.push(k);
        }
    }
    return s;
  }, [hover, g, archive]);

  const padX = 150;
  const W = g.maxX - g.minX + padX * 2;
  const H = (g.maxRow + 1) * ROW_H + 40;
  const ox = padX - g.minX;
  const oy = 40;
  const hv = hover ? g.nodes.get(hover) : null;
  const color = REGION_COLOR.r3;
  const fitZoom = (el: HTMLDivElement) => Math.max(MIN_ZOOM, Math.min(1, el.clientWidth / W));

  // open fitted to the width (down to a readable minimum); below that, centre the founder in view
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const z = Math.max(MIN_ZOOM, Math.min(1, el.clientWidth / W));
    setZoom(z);
    requestAnimationFrame(() => {
      el.scrollLeft = Math.max(0, ox * z - el.clientWidth / 2);
    });
  }, [W, ox]);

  // zoom about the centre of the visible part
  const applyZoom = (next: number) => {
    const el = scroller.current;
    const z = Math.max(MIN_ZOOM, Math.min(2.2, next));
    if (!el) return setZoom(z);
    const cx = (el.scrollLeft + el.clientWidth / 2) / zoom;
    setZoom(z);
    requestAnimationFrame(() => {
      el.scrollLeft = Math.max(0, cx * z - el.clientWidth / 2);
    });
  };

  return (
    <div className="genealogy">
      <div className="gen-tools">
        <span className="micro faint">
          {fmt(g.desc.size)} descendants · {fmt(g.twoParents)} with both parents in the line · scroll sideways or zoom
        </span>
        <span className="spacer" />
        <button type="button" className="btn small" onClick={() => applyZoom(zoom * 1.25)} aria-label="Zoom in">
          +
        </button>
        <button type="button" className="btn small" onClick={() => applyZoom(zoom / 1.25)} aria-label="Zoom out">
          −
        </button>
        <button
          type="button"
          className="btn small"
          onClick={() => {
            const el = scroller.current;
            if (el) applyZoom(fitZoom(el));
          }}
        >
          Fit
        </button>
      </div>
      <div className="gen-scroll" ref={scroller} tabIndex={0} aria-label="Genealogy, scrollable">
        <svg width={W * zoom} height={H * zoom} viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Descendants of the founder, ${g.desc.size} people in ${g.maxRow} generations`}>
          <defs>
            <radialGradient id="gen-glow">
              <stop offset="0" stopColor="#f0d9a6" stopOpacity="0.55" />
              <stop offset="1" stopColor="#f0d9a6" stopOpacity="0" />
            </radialGradient>
          </defs>
          {g.rowStats.map((r) => (
            <g key={r.row} transform={`translate(0 ${oy + r.row * ROW_H})`}>
              <line x1={0} x2={W} y1={0} y2={0} stroke="rgba(241,235,221,0.05)" />
              <text x={14} y={-30} className="gen-row-label">
                {ORD[r.row - 1] ?? `Generation ${r.row}`}
              </text>
              <text x={14} y={-15} className="gen-row-sub">
                {r.n} born · {r.alive} alive at the end
              </text>
            </g>
          ))}
          <g fill="none">
            {g.edges.map((e, i) => {
              const a = g.nodes.get(e.from)!;
              const b = g.nodes.get(e.to)!;
              const x1 = a.x + ox,
                y1 = a.y + oy,
                x2 = b.x + ox,
                y2 = b.y + oy;
              const my = (y1 + y2) / 2;
              const on = lit ? lit.has(e.from) && lit.has(e.to) : null;
              return (
                <path
                  key={i}
                  d={`M${x1},${y1 + 5} C${x1},${my} ${x2},${my} ${x2},${y2 - 5}`}
                  stroke={on ? '#f0d9a6' : e.strong ? 'rgba(212,188,132,0.32)' : 'rgba(241,235,221,0.12)'}
                  strokeWidth={on ? 1.6 : 0.9}
                  opacity={on === false ? 0.25 : 1}
                />
              );
            })}
          </g>
          {[...g.nodes.values()].map((n) => {
            const x = n.x + ox,
              y = n.y + oy;
            const on = lit ? lit.has(n.p.id) : true;
            const r = n.role === 'root' ? 11 : n.role === 'partner' ? 7 : 4.6;
            return (
              <g
                key={n.p.id}
                className={`gen-node gen-${n.role}`}
                transform={`translate(${x} ${y})`}
                opacity={on ? 1 : 0.3}
                tabIndex={0}
                role="link"
                aria-label={`${n.p.name}${n.role === 'partner' ? ', partner' : ''}, ${n.p.id}${n.p.birthT >= 0 ? `, born year ${yearOf(n.p.birthT)}` : ''}${n.p.alive ? ', alive at the end' : `, died year ${yearOf(n.p.deathT!)}`}`}
                onPointerEnter={() => setHover(n.p.id)}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(n.p.id)}
                onBlur={() => setHover(null)}
                onClick={() => navigate(personPath(runSlug, n.p.id))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate(personPath(runSlug, n.p.id));
                  }
                }}
              >
                {n.p.alive && <circle r={r * 2.6} fill="url(#gen-glow)" />}
                <circle r={r + 5} fill="transparent" />
                <circle
                  r={r}
                  fill={n.role === 'partner' ? '#101411' : n.p.alive ? '#f0d9a6' : '#101411'}
                  stroke={n.role === 'partner' ? 'rgba(241,235,221,0.5)' : n.p.alive ? '#fff4dc' : color}
                  strokeWidth={n.role === 'root' ? 2.4 : 1.4}
                />
                {n.role !== 'descendant' && (
                  <text y={n.role === 'root' ? -20 : -14} textAnchor="middle" className={n.role === 'root' ? 'gen-root-label' : 'gen-partner-label'}>
                    {n.p.name}
                  </text>
                )}
                {n.role === 'partner' && ' '}
                {n.role === 'partner' && (
                  <text y={22} textAnchor="middle" className="gen-row-sub">
                    partner
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="gen-legend micro">
        <span>
          <i className="gl-alive" /> alive at day 36,000
        </span>
        <span>
          <i className="gl-dead" style={{ borderColor: color }} /> died
        </span>
        <span>
          <i className="gl-edge" /> parent → child (each parent in the line draws one edge)
        </span>
        <span className="faint">Hover or focus a person to trace every path back to the founder; click to open the life.</span>
      </div>
      {hv && hv.role === 'descendant' && (
        <div className="gen-card" aria-live="polite">
          <b>{hv.p.name}</b> <code>{hv.p.id}</code> · generation {hv.row} from the founder
          <span>
            born year {yearOf(hv.p.birthT)} · {hv.p.alive ? `alive at the end, aged ${hv.p.age}` : `died year ${yearOf(hv.p.deathT!)} at ${hv.p.age}${hv.p.cause ? ` (${hv.p.cause})` : ''}`}
          </span>
          <span>
            parents:{' '}
            {[hv.p.pa, hv.p.pb]
              .filter(Boolean)
              .map((x) => `${archive.byId.get(x!)?.name ?? x}${g.desc.has(x!) || x === root ? '' : ' (outside the line)'}`)
              .join(' and ')}
          </span>
        </div>
      )}
    </div>
  );
}
