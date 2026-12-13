import { useEffect, useRef, useState } from "react";
import type { AgentLite, SocietyView, World } from "./api";
import { societyColor } from "./api";

// Muted terrain so that the society colour of individuals stays the loudest thing on the map.
const TERRAIN_COLORS = ["#1b3550", "#26331f", "#1a2c1c", "#38383a", "#3a4520", "#4a3a2a"];
const SURFACE = "#191919";

interface Props {
  world: World | null;
  view: SocietyView | null;
  selected: string | null;
  onSelect: (agentId: string) => void;
  showFood: boolean;
}

interface Layout {
  cell: number;
  ox: number;
  oy: number;
}

interface Placement {
  gx: number; // centre in grid units
  gy: number;
  slot: number; // index among the individuals sharing the tile
  of: number;
}

function agentPositions(agents: AgentLite[], cell: number): Map<string, Placement> {
  // Individuals sharing a tile are fanned out so each stays visible and clickable; their labels are
  // stacked beside the tile (see the drawing code) instead of overlapping.
  const byTile = new Map<string, AgentLite[]>();
  for (const a of agents) {
    const k = `${a.x},${a.y}`;
    byTile.set(k, [...(byTile.get(k) ?? []), a]);
  }
  const r = Math.max(4, cell * 0.34);
  const spread = Math.max(0.3, (r + 2) / cell);
  const out = new Map<string, Placement>();
  for (const group of byTile.values()) {
    group.forEach((a, i) => {
      if (group.length === 1) {
        out.set(a.id, { gx: a.x + 0.5, gy: a.y + 0.5, slot: 0, of: 1 });
        return;
      }
      const ang = -Math.PI / 2 + (2 * Math.PI * i) / group.length;
      out.set(a.id, {
        gx: a.x + 0.5 + spread * Math.cos(ang),
        gy: a.y + 0.5 + spread * Math.sin(ang),
        slot: i,
        of: group.length,
      });
    });
  }
  return out;
}

export function MapCanvas({ world, view, selected, onSelect, showFood }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layout = useRef<Layout>({ cell: 8, ox: 0, oy: 0 });
  const [size, setSize] = useState({ w: 600, h: 400 });
  const [hover, setHover] = useState<{ x: number; y: number; agent: AgentLite | null; tile: [number, number] } | null>(
    null,
  );

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !world || !world.width) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.max(1, Math.floor(size.w * dpr));
    c.height = Math.max(1, Math.floor(size.h * dpr));
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = SURFACE;
    ctx.fillRect(0, 0, size.w, size.h);

    const cell = Math.max(2, Math.min((size.w - 16) / world.width, (size.h - 16) / world.height));
    const ox = (size.w - cell * world.width) / 2;
    const oy = (size.h - cell * world.height) / 2;
    layout.current = { cell, ox, oy };

    for (let y = 0; y < world.height; y++) {
      for (let x = 0; x < world.width; x++) {
        ctx.fillStyle = TERRAIN_COLORS[world.terrain[y * world.width + x]] ?? "#333";
        ctx.fillRect(ox + x * cell, oy + y * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
    if (showFood && view?.food) {
      const max = Math.max(1, ...view.food);
      for (let i = 0; i < view.food.length; i++) {
        const f = view.food[i];
        if (!f) continue;
        const x = i % world.width;
        const y = Math.floor(i / world.width);
        ctx.fillStyle = `rgba(210, 142, 5, ${(0.15 + 0.6 * (f / max)).toFixed(3)})`;
        const s = cell * 0.5;
        ctx.fillRect(ox + x * cell + (cell - s) / 2, oy + y * cell + (cell - s) / 2, s, s);
      }
    }
    if (!view) return;

    // Plots, then structures (outlined squares with an initial), then individuals on top.
    ctx.lineWidth = 1;
    for (const p of view.plots) {
      ctx.strokeStyle = "#8f9a5a";
      ctx.setLineDash([2, 2]);
      ctx.strokeRect(ox + p.x * cell + 1, oy + p.y * cell + 1, cell - 2, cell - 2);
    }
    ctx.setLineDash([]);
    for (const s of view.structures) {
      const px = ox + s.x * cell;
      const py = oy + s.y * cell;
      ctx.fillStyle = "#2b2b2b";
      ctx.fillRect(px + 1, py + 1, cell - 2, cell - 2);
      ctx.strokeStyle = "#cfcfcf";
      ctx.strokeRect(px + 1.5, py + 1.5, cell - 3, cell - 3);
      if (cell >= 10) {
        ctx.fillStyle = "#efefef";
        ctx.font = `${Math.floor(cell * 0.55)}px system-ui`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(s.kind ?? "?").charAt(0).toUpperCase(), px + cell / 2, py + cell / 2 + 0.5);
      }
    }
    for (const s of view.sites) {
      ctx.strokeStyle = "#9c9c9c";
      ctx.setLineDash([3, 2]);
      ctx.strokeRect(ox + s.x * cell + 1.5, oy + s.y * cell + 1.5, cell - 3, cell - 3);
      ctx.setLineDash([]);
    }

    const color = societyColor(view.society);
    const pos = agentPositions(view.agents, cell);
    const r = Math.max(4, cell * 0.34);
    for (const a of view.agents) {
      const pl = pos.get(a.id) ?? { gx: a.x + 0.5, gy: a.y + 0.5, slot: 0, of: 1 };
      const cx = ox + pl.gx * cell;
      const cy = oy + pl.gy * cell;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 2, 0, 2 * Math.PI);
      ctx.fillStyle = SURFACE; // 2px surface ring separates overlapping marks
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, 2 * Math.PI);
      if (a.alive) {
        ctx.fillStyle = color;
        ctx.fill();
      } else {
        ctx.strokeStyle = "#8a8a8a";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - r * 0.6, cy - r * 0.6);
        ctx.lineTo(cx + r * 0.6, cy + r * 0.6);
        ctx.moveTo(cx + r * 0.6, cy - r * 0.6);
        ctx.lineTo(cx - r * 0.6, cy + r * 0.6);
        ctx.stroke();
      }
      if (a.id === selected) {
        ctx.beginPath();
        ctx.arc(cx, cy, r + 4, 0, 2 * Math.PI);
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      // Direct labels: few individuals per society, so every one is named.
      ctx.font = "11px system-ui";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(17,17,17,0.85)";
      const label = a.name.split(" ")[0];
      // A lone individual is labelled beside its mark; a shared tile gets one stacked column of names.
      const spreadPx = Math.max(0.3 * cell, r + 2);
      const lx = pl.of === 1 ? cx + r + 4 : ox + (a.x + 0.5) * cell + spreadPx + r + 6;
      const ly = pl.of === 1 ? cy : oy + (a.y + 0.5) * cell + (pl.slot - (pl.of - 1) / 2) * 13;
      ctx.strokeText(label, lx, ly);
      ctx.fillStyle = a.alive ? "#efefef" : "#8a8a8a";
      ctx.fillText(label, lx, ly);
    }
  }, [world, view, selected, size, showFood]);

  const locate = (e: React.MouseEvent) => {
    const rect = (e.target as HTMLCanvasElement).getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const { cell, ox, oy } = layout.current;
    let best: AgentLite | null = null;
    let bestD = Math.max(8, Math.min(cell * 0.6, 14));
    if (view) {
      const pos = agentPositions(view.agents, cell);
      for (const a of view.agents) {
        const pl = pos.get(a.id) ?? { gx: a.x + 0.5, gy: a.y + 0.5, slot: 0, of: 1 };
        const d = Math.hypot(ox + pl.gx * cell - mx, oy + pl.gy * cell - my);
        if (d < bestD) {
          bestD = d;
          best = a;
        }
      }
    }
    return { mx, my, agent: best, tile: [Math.floor((mx - ox) / cell), Math.floor((my - oy) / cell)] as [number, number] };
  };

  const terrainAt = (t: [number, number]) => {
    if (!world || t[0] < 0 || t[1] < 0 || t[0] >= world.width || t[1] >= world.height) return null;
    return world.terrain_names[world.terrain[t[1] * world.width + t[0]]] ?? null;
  };

  return (
    <div className="map-wrap" ref={wrap}>
      <canvas
        ref={canvas}
        onMouseMove={(e) => {
          const l = locate(e);
          setHover({ x: l.mx, y: l.my, agent: l.agent, tile: l.tile });
        }}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => {
          const l = locate(e);
          if (l.agent) onSelect(l.agent.id);
        }}
        role="img"
        aria-label={view ? `Map of ${view.society} with ${view.agents.length} individuals` : "World map"}
      />
      {hover && (hover.agent || terrainAt(hover.tile)) && (
        <div className="tooltip" style={{ left: Math.min(hover.x + 14, size.w - 240), top: hover.y + 14 }}>
          {hover.agent ? (
            <>
              <div style={{ fontWeight: 600 }}>
                {hover.agent.name} <span className="muted">{hover.agent.id}</span>
              </div>
              <div className="muted">
                {hover.agent.alive ? (hover.agent.action ?? "idle") : `died (${hover.agent.death_cause ?? "?"})`}
                {hover.agent.routine ? ` · routine ${hover.agent.routine}` : ""}
              </div>
              <div className="num">
                health {hover.agent.health} · hunger {hover.agent.hunger} · thirst {hover.agent.thirst} · energy{" "}
                {hover.agent.energy}
              </div>
              {hover.agent.goal && <div style={{ marginTop: 2 }}>“{hover.agent.goal.slice(0, 140)}”</div>}
            </>
          ) : (
            <div>
              ({hover.tile[0]}, {hover.tile[1]}) · {terrainAt(hover.tile)}
              {showFood && view?.food && world ? ` · food ${view.food[hover.tile[1] * world.width + hover.tile[0]] ?? 0}` : ""}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function TerrainLegend() {
  const names = ["water", "grassland", "forest", "mountain", "fertile", "deposit"];
  return (
    <div className="legend">
      {names.map((n, i) => (
        <span className="item" key={n}>
          <span className="sw" style={{ background: TERRAIN_COLORS[i], border: "1px solid #555" }} />
          {n}
        </span>
      ))}
      <span className="item">
        <span className="sw" style={{ border: "1px solid #cfcfcf", background: "#2b2b2b" }} />
        structure
      </span>
    </div>
  );
}
