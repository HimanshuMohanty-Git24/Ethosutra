// Indra's net, drawn from the record. Each jewel is one person alive at the end of the century in the chosen world;
// the knots within a people are drawn (an artistic lattice), but the threads between peoples and the colours each
// jewel reflects are recorded: a jewel holds the colour of another people only if its own people met them.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Claim } from '../../components/Claim';
import { usePrefersReducedMotion, useInView } from '../../components/Bits';
import { type RunData } from '../../lib/data';
import { fmt } from '../../lib/format';
import { REGION_COLOR, type Region } from '../../lib/runs';
import { REGIONS } from './data';

type Mode = 'preregistered' | 'contact';

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const regionOf = (id: string) => id.slice(0, 2) as Region;

interface Link {
  a: Region;
  b: Region;
  first: number;
  exchanges: number;
  techniques: number;
}

function linksOf(d: RunData): Link[] {
  const key = (a: Region, b: Region) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const m = new Map<string, Link>();
  const get = (a: Region, b: Region) => {
    const k = key(a, b);
    let l = m.get(k);
    if (!l) {
      const [x, y] = k.split('|') as [Region, Region];
      l = { a: x, b: y, first: 0, exchanges: 0, techniques: 0 };
      m.set(k, l);
    }
    return l;
  };
  for (const f of d.contact.first) if (f.regions.length >= 2 && f.regions[0] !== f.regions[1]) get(f.regions[0]!, f.regions[1]!).first++;
  for (const e of d.contact.exchanges_between_peoples) {
    const rs = [...new Set(e.households.map(regionOf))];
    if (rs.length >= 2) get(rs[0]!, rs[1]!).exchanges++;
  }
  for (const t of d.contact.technique_between_peoples) {
    const a = regionOf(t.learner);
    const b = regionOf(t.from);
    if (a !== b) get(a, b).techniques++;
  }
  return [...m.values()];
}

export function IndraNet({ quiet, branch, preregistered }: { quiet: RunData; branch: RunData; preregistered: RunData[] }) {
  const [mode, setMode] = useState<Mode>('preregistered');
  const d = mode === 'contact' ? branch : quiet;
  const links = useMemo(() => linksOf(d), [d]);
  const reduced = usePrefersReducedMotion();
  const [wrapRef, inView] = useInView<HTMLDivElement>('120px');
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // reflections: the regions each people met (its own colour always)
  const met = useMemo(() => {
    const out = Object.fromEntries(REGIONS.map((r) => [r, new Set<Region>([r])])) as Record<Region, Set<Region>>;
    for (const l of links) {
      out[l.a].add(l.b);
      out[l.b].add(l.a);
    }
    return out;
  }, [links]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      w = wrap.clientWidth;
      h = Math.round(Math.max(320, Math.min(760, w < 640 ? w * 1.1 : w * 0.56)));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.height = `${h}px`;
    };

    const draw = (time: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h / 2;
      const ring = Math.min(w, h) * 0.34;
      const unit = Math.min(w, h) / 120;
      const centres = REGIONS.map((r, i) => {
        const a = -Math.PI / 2 + (i * Math.PI) / 3;
        return { r, x: cx + Math.cos(a) * ring * (w > h * 1.3 ? 1.3 : 1), y: cy + Math.sin(a) * ring };
      });

      // the central sea: a faint disc the ring of peoples surrounds
      const sea = ctx.createRadialGradient(cx, cy, 0, cx, cy, ring * 0.8);
      sea.addColorStop(0, 'rgba(54,93,112,0.16)');
      sea.addColorStop(1, 'rgba(54,93,112,0)');
      ctx.fillStyle = sea;
      ctx.beginPath();
      ctx.arc(cx, cy, ring * 0.8, 0, Math.PI * 2);
      ctx.fill();

      // recorded threads between peoples, bowed through the sea
      for (const l of links) {
        const A = centres[REGIONS.indexOf(l.a)]!;
        const B = centres[REGIONS.indexOf(l.b)]!;
        const mx = (A.x + B.x) / 2;
        const my = (A.y + B.y) / 2;
        const qx = mx + (cx - mx) * 0.55;
        const qy = my + (cy - my) * 0.55;
        const weight = 0.8 + Math.sqrt(l.exchanges + l.first + l.techniques * 2) * 0.9;
        const g = ctx.createLinearGradient(A.x, A.y, B.x, B.y);
        g.addColorStop(0, REGION_COLOR[l.a]);
        g.addColorStop(1, REGION_COLOR[l.b]);
        ctx.strokeStyle = g;
        ctx.globalAlpha = 0.75;
        ctx.lineWidth = weight;
        ctx.beginPath();
        ctx.moveTo(A.x, A.y);
        ctx.quadraticCurveTo(qx, qy, B.x, B.y);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // each people: a lattice of jewels, one per person alive at the end
      const shimmer = reduced ? 0 : time / 2600;
      centres.forEach(({ r, x, y }) => {
        const n = d.end.population[r] ?? 0;
        const step = unit * 1.75;
        const pts: [number, number][] = [];
        for (let i = 0; i < n; i++) {
          const rad = step * Math.sqrt(i + 0.5);
          const a = i * GOLDEN;
          pts.push([x + Math.cos(a) * rad, y + Math.sin(a) * rad]);
        }
        // knots: parastichy neighbours (i+8, i+13), drawn, not recorded
        ctx.strokeStyle = 'rgba(212,188,132,0.16)';
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          for (const k of [8, 13]) {
            const j = i + k;
            if (j < n) {
              ctx.moveTo(pts[i]![0], pts[i]![1]);
              ctx.lineTo(pts[j]![0], pts[j]![1]);
            }
          }
        }
        ctx.stroke();

        const reflect = [...met[r]];
        const size = Math.max(1.8, unit * 0.78);
        pts.forEach(([px, py], i) => {
          // jewel body
          const body = ctx.createRadialGradient(px - size * 0.3, py - size * 0.3, size * 0.1, px, py, size);
          body.addColorStop(0, 'rgba(251,247,236,0.95)');
          body.addColorStop(0.45, REGION_COLOR[r]);
          body.addColorStop(1, 'rgba(16,20,17,0.9)');
          ctx.fillStyle = body;
          ctx.beginPath();
          ctx.arc(px, py, size, 0, Math.PI * 2);
          ctx.fill();
          // reflections: one glint per people this people met, turning slowly
          if (reflect.length > 1) {
            reflect.forEach((other, k) => {
              if (other === r) return;
              const a = shimmer + (k / reflect.length) * Math.PI * 2 + i * 0.7;
              ctx.fillStyle = REGION_COLOR[other];
              ctx.beginPath();
              ctx.arc(px + Math.cos(a) * size * 0.55, py + Math.sin(a) * size * 0.55, Math.max(0.7, size * 0.28), 0, Math.PI * 2);
              ctx.fill();
            });
          }
        });

        // label
        ctx.font = '500 11px "IBM Plex Mono", monospace';
        ctx.fillStyle = 'rgba(241,235,221,0.72)';
        ctx.textAlign = 'center';
        const lift = step * Math.sqrt(Math.max(n, 1)) + 14;
        const below = y > cy;
        ctx.fillText(`${r} · ${fmt(n)}`, x, below ? y + lift + 4 : y - lift);
      });
    };

    let last = 0;
    resize();
    draw(last);
    const ro = new ResizeObserver(() => {
      resize();
      draw(last);
    });
    ro.observe(wrap);
    if (!reduced && inView) {
      const loop = (time: number) => {
        last = time;
        draw(time);
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    }
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [d, links, met, reduced, inView, wrapRef]);

  const totals = links.reduce((s, l) => ({ first: s.first + l.first, ex: s.ex + l.exchanges, tech: s.tech + l.techniques }), { first: 0, ex: 0, tech: 0 });
  const people = REGIONS.reduce((s, r) => s + (d.end.population[r] ?? 0), 0);
  const preregMeetings = preregistered.reduce((s, x) => s + x.contact.first.length + x.contact.exchanges_between_peoples.length, 0);

  return (
    <figure className="b-indra">
      <div className="b-indra-head">
        <div className="seg" role="group" aria-label="Which world the net shows">
          <button type="button" aria-pressed={mode === 'preregistered'} onClick={() => setMode('preregistered')}>
            The experiment (pre-registered)
          </button>
          <button type="button" aria-pressed={mode === 'contact'} onClick={() => setMode('contact')}>
            The contact branch (exploratory)
          </button>
        </div>
        <p className="micro faint">
          Jewel lattice <Claim kind="artistic" compact /> · people and threads <Claim kind="recorded" compact />
        </p>
      </div>
      <div ref={wrapRef} className="b-indra-stage">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={
            mode === 'contact'
              ? `Six clusters of jewels, ${fmt(people)} in all, one per person alive at the end of the contact branch. Coloured threads join the peoples who met: ${links
                  .map((l) => `${l.a} and ${l.b}`)
                  .join(', ')}.`
              : `Six separate clusters of jewels, ${fmt(people)} in all, one per person alive at the end of the experiment. No thread joins any two peoples, and every jewel reflects only its own colour.`
          }
        />
      </div>
      <figcaption className="b-indra-cap">
        {mode === 'contact' ? (
          <p>
            <b>{fmt(totals.first)}</b> first meetings, <b>{fmt(totals.ex)}</b> exchanges between peoples and <b>{fmt(totals.tech)}</b> techniques taught across a
            border, all after neighbours were introduced in year {branch.contact.opening[0]?.year ?? 60}. A jewel carries another people’s colour only if its own
            people met them. This branch was not pre-registered and carries a documented resume defect.
          </p>
        ) : (
          <p>
            In the experiment no people ever met another: <b>{fmt(totals.first)}</b> meetings, <b>{fmt(totals.ex)}</b> exchanges between peoples. Across all{' '}
            {preregistered.length} pre-registered worlds the count is <b>{fmt(preregMeetings)}</b>. Each jewel reflects only its own colour. {fmt(people)} people
            were alive at the end, one jewel each.
          </p>
        )}
      </figcaption>
    </figure>
  );
}
