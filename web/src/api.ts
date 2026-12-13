// Typed access to the Ethosutra Live JSON/SSE API (src/ethosutra/live/server.py). Read-only except control.

export interface RunSummary {
  dir: string;
  run_id: string;
  universe: string | null;
  status: string | null;
  simulated_days: number | null;
  horizon_days: number | null;
  model: string | null;
  provider: string | null;
  engineering_test_data: boolean | null;
  updated_unix: number | null;
  active: boolean;
}

export interface Window {
  usedPercent: number;
  windowDurationMins: number;
  resetsAt: number;
}

export interface Limits {
  plan_type?: string;
  primary?: Window | null;
  secondary?: Window | null;
  credits?: { hasCredits: boolean; unlimited: boolean; balance: string } | null;
  rate_limit_reached?: string | null;
  read_unix?: number;
}

export interface Activity {
  request_id: string;
  provider: string;
  model: string;
  society: string | null;
  agent: string | null;
  purpose: string | null;
  tick: number | null;
  started_unix: number;
  sent_unix?: number | null; // null: queued for a pacing slot; absent: written by an older gateway
  finished_unix?: number;
  latency_ms?: number;
  ok?: boolean;
  error_kind?: string | null;
}

export interface Usage {
  provider?: string;
  model?: string;
  requests?: number;
  ok?: number;
  failed?: number;
  throttled?: number;
  throttle_wait_s?: number;
  tokens_in?: number;
  tokens_out?: number;
  tokens_cached?: number;
  tokens_reasoning?: number;
  isolation_violations?: number;
  latency_ms_mean?: number | null;
  errors_by_kind?: Record<string, number>;
}

export interface Overview {
  run_id: string;
  dir: string;
  universe: string | null;
  status: string | null;
  status_reason: string | null;
  active: boolean;
  engineering_test_data: boolean | null;
  model: { provider?: string; model_id?: string; reasoning_effort?: string } | null;
  routines: boolean | null;
  horizon_days: number | null;
  simulated_days: number | null;
  ticks_per_day: number;
  societies: { society_id: string; treatment?: string }[];
  progress: {
    status?: string;
    status_reason?: string;
    tick?: number;
    day?: number;
    hour?: number;
    alive?: Record<string, number>;
    pid?: number;
    updated_unix?: number;
  };
  supervisor: {
    state?: "running" | "waiting" | "stopped" | string;
    until_unix?: number;
    why?: string;
    resumes?: number;
    status?: string;
    pid?: number;
    updated_unix?: number;
  };
  provider: {
    usage: Usage | null;
    usage_total: Usage | null;
    limits: Limits | null;
    throttle: { request_interval_s?: number; throttled_until_unix?: number; [k: string]: unknown };
    inflight: Activity[];
    recent: Activity[];
  };
  guard: { max_primary_used_percent?: number; max_secondary_used_percent?: number; [k: string]: unknown };
  cognition_usage: Record<string, unknown> | null;
  pauses: Record<string, unknown>[];
  stops: Record<string, unknown>[];
  max_tick: number;
  replay_only: boolean;
  updated_unix: number;
}

export interface World {
  width: number;
  height: number;
  terrain: number[];
  terrain_names: string[];
  spawn: number[];
}

export interface AgentLite {
  id: string;
  name: string;
  x: number;
  y: number;
  alive: boolean;
  health: number;
  hunger: number;
  thirst: number;
  energy: number;
  collapsed: boolean;
  action: string | null;
  goal: string;
  routine: string | null;
  inventory: Record<string, number>;
  groups: string[];
  death_cause: string | null;
}

export interface Placed {
  id: string;
  kind?: string;
  x: number;
  y: number;
  [k: string]: unknown;
}

export interface SocietyView {
  society: string;
  tick: number;
  day: number;
  hour: number;
  agents: AgentLite[];
  structures: Placed[];
  sites: Placed[];
  plots: Placed[];
  groups: { id: string; name: string; purpose: string; members: string[] }[];
  offers_open: number;
  ground: { tile: string; [k: string]: unknown }[];
  shocks: unknown[];
  food?: number[];
}

export interface Belief {
  id: string;
  statement: string;
  status: string;
  origin: string;
  created_tick: number;
  sources: string[];
  conviction: number | null;
  revisions: { tick?: number; status?: string; reason?: string }[];
}

export interface AgentDetail {
  id: string;
  name: string;
  sex: string;
  x: number;
  y: number;
  health: number;
  hunger: number;
  thirst: number;
  energy: number;
  alive: boolean;
  death_cause: string | null;
  inventory: Record<string, number>;
  action: { kind: string; remaining: number; params: Record<string, unknown> } | null;
  plan: Record<string, unknown>[];
  goal: string;
  routine?: { name: string; steps: Record<string, unknown>[]; [k: string]: unknown };
  beliefs: Record<string, Belief>;
  relationships: Record<string, { messages_sent: number; messages_received: number; gifts_given: number; gifts_received: number }>;
  groups: string[];
  memories: { id: string; tick: number; kind: string; text: string; importance: number }[];
  memory_count: number;
  decisions_today: number;
  places_known: number;
  personality: Record<string, number>;
  skills: Record<string, number>;
  tick: number;
}

export interface EventRow {
  seq: number;
  society: string;
  tick: number;
  type: string;
  actor: string | null;
  target: string | null;
  text: string;
}

export interface InferenceRow {
  id: string;
  society: string;
  agent: string;
  tick: number;
  purpose: string;
  attempt: number;
  model: string;
  raw_output: string;
  valid: number;
  error: string | null;
  tokens_in: number;
  tokens_out: number;
  latency_ms: number;
  created_unix: number;
}

export type DailyStats = { society: string; day: number } & Record<string, unknown>;

export interface StreamMessage {
  overview: Overview;
  events: EventRow[];
  max_tick: number;
}

export async function get<T>(path: string): Promise<T> {
  const r = await fetch(path, { cache: "no-store" });
  if (!r.ok) {
    let msg = "";
    try {
      msg = String(((await r.json()) as { error?: unknown }).error ?? "");
    } catch {
      msg = "";
    }
    throw new Error(msg ? `${msg} (${r.status})` : `${r.status} ${path}`);
  }
  return (await r.json()) as T;
}

const run = (dir: string) => `api/run/${encodeURIComponent(dir)}`;
export const qs = (o: Record<string, string | number | null | undefined | boolean>) =>
  Object.entries(o)
    .filter(([, v]) => v !== null && v !== undefined && v !== "" && v !== false)
    .map(([k, v]) => `${k}=${encodeURIComponent(v === true ? "1" : String(v))}`)
    .join("&");

export const api = {
  runs: () => get<{ runs: RunSummary[]; replay_only: boolean }>("api/runs"),
  overview: (dir: string) => get<Overview>(`${run(dir)}/overview`),
  world: (dir: string) => get<World>(`${run(dir)}/world`),
  society: (dir: string, sid: string, tick: number | null, resources = false) =>
    get<SocietyView>(`${run(dir)}/society/${encodeURIComponent(sid)}?${qs({ tick, resources })}`),
  agent: (dir: string, sid: string, aid: string, tick: number | null) =>
    get<AgentDetail>(`${run(dir)}/agent/${encodeURIComponent(sid)}/${encodeURIComponent(aid)}?${qs({ tick })}`),
  events: (dir: string, o: { society?: string | null; agent?: string | null; upto?: number | null; limit?: number; quiet?: boolean }) =>
    get<EventRow[]>(`${run(dir)}/events?${qs(o)}`),
  stats: (dir: string) => get<DailyStats[]>(`${run(dir)}/stats`),
  inference: (dir: string, o: { society?: string | null; agent?: string | null; upto?: number | null; limit?: number }) =>
    get<InferenceRow[]>(`${run(dir)}/inference?${qs(o)}`),
  stream: (dir: string) => new EventSource(`${run(dir)}/stream`),
  control: async (dir: string, command: "pause" | "stop" | "resume") => {
    const r = await fetch(`${run(dir)}/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Ethosutra-Control": "1" },
      body: JSON.stringify({ command }),
    });
    return (await r.json()) as { ok?: boolean; error?: string; [k: string]: unknown };
  },
};

// -- formatting -----------------------------------------------------------------------------------------
export const TPD = 24;
export const clock = (tick: number, tpd = TPD) =>
  `Day ${Math.floor(tick / tpd) + 1} · ${String(tick % tpd).padStart(2, "0")}:00`;
export const shortClock = (tick: number, tpd = TPD) =>
  `D${Math.floor(tick / tpd) + 1} ${String(tick % tpd).padStart(2, "0")}h`;
export const fmtInt = (n: number | null | undefined) => (n == null ? "—" : Math.round(n).toLocaleString("en-US"));
export const fmtNum = (n: number | null | undefined, d = 1) =>
  n == null || Number.isNaN(n) ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: 0 });
export const ago = (unix: number | null | undefined, now = Date.now() / 1000) => {
  if (!unix) return "—";
  const s = Math.max(0, now - unix);
  if (s < 60) return `${Math.round(s)} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${(s / 3600).toFixed(1)} h ago`;
};
export const until = (unix: number | null | undefined, now = Date.now() / 1000) => {
  if (!unix) return "—";
  const s = unix - now;
  if (s <= 0) return "now";
  if (s < 3600) return `in ${Math.round(s / 60)} min`;
  if (s < 86400) return `in ${(s / 3600).toFixed(1)} h`;
  return `in ${(s / 86400).toFixed(1)} d`;
};

// Fixed society colours: society-N takes categorical slot N, whatever is filtered (colour follows entity).
export const SOCIETY_COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
export const societyIndex = (sid: string) => {
  const m = /(\d+)$/.exec(sid);
  return m ? (parseInt(m[1], 10) - 1) % SOCIETY_COLORS.length : 0;
};
export const societyColor = (sid: string) => SOCIETY_COLORS[societyIndex(sid)];
