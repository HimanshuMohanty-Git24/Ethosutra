// Typed access to the DRISHTI V3 API (src/ethosutra/live/v3api.py): GET JSON under /api/v3/, an SSE stream and a
// POST control. Every response states its evidence kind; the UI must keep that label next to what it shows.
import { SOCIETY_COLORS, get, qs } from "./api";

// recorded: events and checkpointed state · frame: a recorded monthly snapshot (derived for display) ·
// interval: aggregated interval.month records · interpolated: client-side animation between two frames.
export type EvKind = "recorded" | "frame" | "interval" | "interpolated";

export interface V3RunSummary {
  run_id: string;
  state: string | null;
  year: number | null;
  horizon_years?: number | null;
  population: number | null;
  updated_unix: number | null;
}

export interface V3Status {
  run_id?: string;
  state?: string;
  year?: number;
  t?: number;
  population?: number;
  events?: number;
  chain_ok?: boolean;
  elapsed_s?: number;
  horizon_years?: number;
  max_generation?: number;
  external_budget?: number;
  external_used?: number;
  tiers_used?: Record<string, number>;
  router?: Record<string, number>;
  laya?: unknown;
  updated_unix?: number;
  [k: string]: unknown;
}

export type YearSummary = { year: number } & Record<string, unknown>;

export interface V3Overview {
  kind: string;
  run_id: string | null;
  profile: string | null;
  engineering_test_data: boolean | null;
  cognition_mode: string | null;
  treatments_by_region: Record<string, string> | null;
  config: Record<string, unknown> | null;
  tiers: Record<string, { model?: string; reasoning_effort?: string }> | null;
  tier_caps: Record<string, number> | null;
  external_budget: number | null;
  laya: unknown;
  status: V3Status;
  frame_t: [number, number] | null;
  n_frames: number;
  checkpoints: number[];
  year_series: Record<string, YearSummary[]>;
  // population per region at the last checkpoint of a finished run (the end of the horizon); null while running
  end_population?: { t: number; year: number; population: Record<string, number> } | null;
  event_counts: Record<string, number>;
  calendar: { days_per_year: number; seasons: string[] };
}

export interface V3Atlas {
  kind: string;
  S: number;
  L: number;
  W: number;
  n_tiles: number;
  terrain_names: string[];
  terrain: number[];
  river: number[];
  region: number[];
  link: number[];
  lx: number[];
  ly: number[];
  elevation: number[];
  activity_codes: string[];
  founding_sites: number[];
  contact_year: number;
  layout: string;
}

// [pid, tile, activity code, age, sex (0 = female), household, generation, reserve_days, sick]
export type FramePerson = [string, number, number, number, number, string, number, number, number];
// [settlement id, tile, population, households, structure kinds]
export type FrameSettlement = [string, number, number, number, string[]];
// [household id, settlement id, food, wood, tools, livestock (thousands), rationing]
export type FrameHousehold = [string, string, number, number, number, number, number];
export interface FrameRegion {
  population: number;
  born_here: number;
  households: number;
  food: number;
  techs: string[];
  institutions: number;
  max_generation: number;
}
export interface V3Frame {
  kind: string;
  t: number | null;
  next_t?: number | null;
  persons: FramePerson[];
  settlements: FrameSettlement[];
  households: FrameHousehold[];
  regions: FrameRegion[];
  links_open: boolean;
  contacts: Record<string, unknown>;
  shocks: string[];
  note?: string;
}

export interface V3Event {
  seq: number;
  t: number;
  type: string;
  v?: number;
  region: number;
  actors: string[];
  cause?: unknown;
  payload: Record<string, unknown>;
  kind?: EvKind;
}

export interface V3Decision {
  id: string;
  t: number;
  kind?: string;
  region?: number;
  person?: string;
  category?: string;
  score?: number | null;
  tier?: string | null;
  layer?: string | null;
  model?: string | null;
  text?: string | null;
  applied?: boolean | null;
  validation_error?: string | null;
  data?: unknown;
  choice?: unknown;
  local_choice?: unknown;
  confidence?: number | null;
  acting?: boolean | null;
  abstained?: boolean | null;
}

export interface V3HeldBelief {
  id: string;
  c: number; // confidence, 0..1000
  r?: number; // day last reinforced
  t?: number; // day adopted
  stance?: string;
  via?: string;
  text: string | null;
  origin: string | null;
  parent: string | null;
}

export interface V3PersonCore {
  pid: string;
  name: string;
  sex: string;
  alive: boolean;
  birth_t: number;
  death_t: number | null;
  death_cause: string | null;
  household: string | null;
  generation: number;
  mother: string | null;
  father: string | null;
  partner: string | null;
  children: string[];
  traits: Record<string, number>;
  skills: Record<string, number>;
  techs: string[];
  lineage: Record<string, number>;
  memories?: { t: number; k: string; x: string }[];
  institutions?: string[];
  roles?: Record<string, string>;
  literate?: boolean;
  reputation?: number;
  activity?: string;
  disease?: { s?: string; n?: number; until?: number };
  region0?: number;
  [k: string]: unknown;
}

export interface V3Person {
  kind?: string;
  error?: string;
  checkpoint_t: number;
  as_of?: number;
  note?: string;
  person?: V3PersonCore;
  age_years?: number;
  beliefs?: V3HeldBelief[];
  relationships?: [string, string, number, number][]; // [pid, name, affinity, trust]
  household?: Record<string, unknown> | null;
  events_since?: V3Event[];
  decisions?: V3Decision[];
}

export interface V3FamilyNode {
  pid: string;
  name: string;
  sex: string;
  birth_t: number;
  death_t: number | null;
  mother: string | null;
  father: string | null;
  generation: number;
  partner: string | null;
  lineage: Record<string, number>;
}
export interface V3Family {
  error?: string;
  checkpoint_t: number;
  root?: string;
  nodes?: V3FamilyNode[];
}

export interface V3BeliefNode {
  bid: string;
  author: string;
  created_t: number;
  origin: string;
  parent: string | null;
  region0: number;
  sources?: string[];
  text: string;
  holders: Record<string, number>;
  alive_holders: number;
}

export interface V3Tech {
  id: string;
  name: string;
  prereqs: string[];
  basic: boolean;
  effort_days: number;
  materials: Record<string, number>;
  description: string;
  knowers: Record<string, number>;
}

export interface V3Institution {
  iid: string;
  region: number;
  name: string;
  purpose: string;
  founded_t: number;
  founder: string;
  founder_name: string | null;
  scope_settlement: string | null;
  rules: Record<string, unknown>;
  treasury_food: number;
  dissolved_t: number | null;
  members: number;
  leaders: string[];
}

export interface V3Demography {
  checkpoint_t: number;
  pyramid_5y: Record<string, { female: number[]; male: number[] }>;
  deaths_by_cause: [number, string | null, number][]; // [region, cause, n]
  births_by_year: [number, number, number][]; // [region, year index (t // 360), n]
}

export interface V3Conversation {
  seq: number;
  sid: string;
  t: number;
  region: number;
  person: string;
  name: string | null;
  category: string;
  asked: {
    situation: string | null;
    features: Record<string, number> | null;
    score: number | null;
    tier: string | null;
    model: string | null;
    reasoning_effort: string | null;
    prompt_tokens: number | null;
    prompt_sha256: string | null;
  };
  reply: {
    error: string | null;
    latency_ms: number | null;
    output_tokens: number | null;
    reasoning_tokens: number | null;
    text: string | null;
    parsed: Record<string, unknown> | null;
  };
  outcome: { recorded: boolean; applied: boolean | null; validation_error: string | null; fallback: string | null };
}

export interface V3Stream {
  status: V3Status;
  events: V3Event[];
}

const base = (id: string) => `api/v3/run/${encodeURIComponent(id)}`;

export const v3 = {
  runs: () => get<{ runs: V3RunSummary[]; replay_only: boolean }>("api/v3/runs"),
  overview: (id: string) => get<V3Overview>(`${base(id)}/overview`),
  atlas: (id: string) => get<V3Atlas>(`${base(id)}/atlas`),
  frame: (id: string, t: number) => get<V3Frame>(`${base(id)}/frame?t=${t}`),
  events: (id: string, q: Record<string, string | number | boolean | null | undefined>) =>
    get<{ events: V3Event[] }>(`${base(id)}/events?${qs(q)}`),
  person: (id: string, pid: string, t: number) => get<V3Person>(`${base(id)}/person/${encodeURIComponent(pid)}?t=${t}`),
  family: (id: string, pid: string, t: number) => get<V3Family>(`${base(id)}/family/${encodeURIComponent(pid)}?t=${t}`),
  beliefs: (id: string, t: number, region: number | null) =>
    get<{ checkpoint_t: number; beliefs: V3BeliefNode[]; total: number }>(`${base(id)}/beliefs?${qs({ t, region })}`),
  techs: (id: string, t: number) =>
    get<{ checkpoint_t: number; techs: V3Tech[]; discoveries: { t: number; region: number; tech: string; by: string }[] }>(
      `${base(id)}/techs?t=${t}`,
    ),
  institutions: (id: string, t: number) =>
    get<{ checkpoint_t: number; institutions: V3Institution[] }>(`${base(id)}/institutions?t=${t}`),
  demography: (id: string, t: number) => get<V3Demography>(`${base(id)}/demography?t=${t}`),
  trade: (id: string, t: number) =>
    get<{ exchanges: { region: number; year: number; venue: string | null; between_peoples: boolean; n: number }[] }>(
      `${base(id)}/trade?t=${t}`,
    ),
  diplomacy: (id: string, t: number) => get<{ events: V3Event[] }>(`${base(id)}/diplomacy?t=${t}`),
  cognition: (id: string, t: number) =>
    get<{ by_region: Record<string, Record<string, number>>; recent: V3Decision[]; status: V3Status }>(
      `${base(id)}/cognition?t=${t}`,
    ),
  conversations: (id: string, limit: number, before: number | null) =>
    get<{ total: number; requests_sent: number; conversations: V3Conversation[]; status: V3Status }>(
      `${base(id)}/conversations?${qs({ limit, before })}`,
    ),
  stream: (id: string) => new EventSource(`${base(id)}/stream`),
  control: async (id: string, command: "pause" | "stop" | "resume") => {
    const r = await fetch(`${base(id)}/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Ethosutra-Control": "1" },
      body: JSON.stringify({ command }),
    });
    const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    return { http: r.status, ...body };
  },
};

// -- calendar (fixed: 30-day months, 90-day seasons, 360-day years) -------------------------------------------
export const DAYS_PER_YEAR = 360;
export const yearOf = (t: number) => Math.floor(t / DAYS_PER_YEAR) + 1;
const doy = (t: number) => ((t % DAYS_PER_YEAR) + DAYS_PER_YEAR) % DAYS_PER_YEAR;
export const seasonOf = (t: number, seasons: string[]) => seasons[Math.floor(doy(t) / 90)] ?? "";
export const yearLabel = (t: number, seasons: string[]) => `Year ${yearOf(t)}, ${seasonOf(t, seasons)}`;
/** Where a run stands. A finished run's clock rests on day horizon × 360, the first day after its last year: it is
 * shown as the end of its last year, not as the next year, which never ran. */
export const runYearLabel = (year: number | null | undefined, horizon: number | null | undefined) =>
  year == null ? "year ?" : horizon != null && year > horizon ? `end of year ${horizon}` : `year ${year}`;
export const statusDayLabel = (t: number, horizon: number | null | undefined, seasons: string[]) =>
  horizon != null && t >= horizon * DAYS_PER_YEAR ? `end of Year ${horizon}` : yearLabel(t, seasons);
export const dayLabel = (t: number, seasons: string[]) =>
  `Year ${yearOf(t)}, ${seasonOf(t, seasons)} · month ${Math.floor(doy(t) / 30) + 1} · day ${t}`;

// -- regions ---------------------------------------------------------------------------------------------------
export const regionColor = (r: number) => (r >= 0 ? SOCIETY_COLORS[r % SOCIETY_COLORS.length] : "#8a8a8a");
export const regionKey = (r: number) => `r${r + 1}`;
export const regionOfKey = (k: string) => parseInt(k.replace(/^r/, ""), 10) - 1;
export const regionOfId = (id: string) => {
  const m = /^r(\d+)-/.exec(id);
  return m ? parseInt(m[1], 10) - 1 : -1;
};
export const isPid = (s: string) => /^r\d+-p\d+$/.test(s);

// -- activity families: 20 activity codes fold into 6 categorical families plus two neutral greys -------------
const FAMILY: Record<string, string> = {
  forage: "subsistence", hunt: "subsistence", fish: "subsistence", farm: "subsistence", herd: "subsistence",
  woodcut: "materials", quarry: "materials", dig_clay: "materials", mine: "materials",
  build: "making", craft: "making", research: "knowledge", teach: "knowledge",
  care: "social", ritual: "social", duty: "social", explore: "exploring",
  idle: "resting", rest: "resting", child: "child",
};
export const ACTIVITY_FAMILIES: { name: string; color: string }[] = [
  { name: "subsistence", color: SOCIETY_COLORS[0] },
  { name: "materials", color: SOCIETY_COLORS[1] },
  { name: "making", color: SOCIETY_COLORS[2] },
  { name: "knowledge", color: SOCIETY_COLORS[3] },
  { name: "social", color: SOCIETY_COLORS[4] },
  { name: "exploring", color: SOCIETY_COLORS[5] },
  { name: "resting", color: "#8a8a8a" },
  { name: "child", color: "#cfcfcf" },
];
export const activityFamily = (code: string) => FAMILY[code] ?? "resting";
export const familyColor = (fam: string) => ACTIVITY_FAMILIES.find((f) => f.name === fam)?.color ?? "#8a8a8a";

// -- event summaries -------------------------------------------------------------------------------------------
export const short = (v: unknown, n = 70): string => {
  if (v == null) return "—";
  if (typeof v === "string") return v.length > n ? `${v.slice(0, n - 1)}…` : v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.length <= 4 ? v.map((x) => short(x, 24)).join(", ") : `${v.length} items`;
  return Object.entries(v as Record<string, unknown>)
    .slice(0, 5)
    .map(([k, x]) => `${k} ${typeof x === "object" && x !== null ? "…" : short(x, 24)}`)
    .join(", ");
};
const goods = (o: unknown) =>
  Object.entries((o ?? {}) as Record<string, unknown>)
    .map(([k, n]) => `${k} ${String(n)}`)
    .join(", ") || "nothing";
const len = (x: unknown) => (Array.isArray(x) ? x.length : 0);

type P = Record<string, unknown>;
const SUMMARY: Record<string, (p: P, a: string[]) => string> = {
  "person.born": (p, a) => `${p.name} (${a[0]}) born, ${p.sex}, generation ${p.generation}; mother ${a[1] ?? "?"}, father ${a[2] ?? "?"}`,
  "person.founder": (p, a) => `founder ${p.name} (${a[0]}), ${p.sex}, household ${p.household}`,
  "person.died": (p, a) => `${a[0]} died aged ${p.age_years}: ${p.cause}${p.by ? ` (by ${p.by})` : ""}`,
  "person.came_of_age": (p, a) => `${a[0]} came of age (policy ${p.policy_src}, ${p.beliefs} beliefs)`,
  "person.moved": (p, a) => `${a[0]} moved ${p.from} → ${p.to} (${p.reason})`,
  "union.formed": (_p, a) => `union of ${a[0]} and ${a[1]}`,
  "union.dissolved": (_p, a) => `union of ${a[0]} and ${a[1]} dissolved`,
  "pregnancy.conceived": (p, a) => `${a[0]} conceived (father ${a[1] ?? "?"}, due day ${p.due})`,
  "pregnancy.miscarried": (_p, a) => `${a[0]} miscarried`,
  discovery: (p, a) => `${a[0]} discovered ${p.tech}${p.new_to_world ? " (new to the world)" : ""}`,
  "tech.learned": (p, a) => `${a[0]} learned ${p.tech} via ${p.via}`,
  "research.started": (p, a) => `${a[0]} began research on ${p.tech}`,
  "settlement.founded": (p) => `settlement ${p.settlement} founded at tile ${p.tile}`,
  "settlement.abandoned": (p) => `settlement ${p.settlement} abandoned`,
  "household.moved": (p, a) => `household ${a[0]} moved ${p.from} → ${p.to} (${p.reason})`,
  "household.formed": (p, a) => `household ${a[0]} formed (${p.reason}) in ${p.settlement}`,
  "household.dissolved": (p, a) => `household ${a[0]} dissolved; heirs ${short(p.heirs)}`,
  "construction.completed": (p, a) => `${p.kind} completed in ${p.settlement} by ${a.join(", ")}`,
  "construction.started": (p, a) => `${p.kind ?? "construction"} started by ${a.join(", ")}`,
  exchange: (p, a) =>
    `${p.venue}${p.between_peoples ? " between peoples" : ""}: ${a[0]} paid ${goods(p.paid)}, got ${goods(p.got)} from ${a[1] ?? "?"}`,
  transfer: (p, a) => `${p.kind} transfer ${a[0]} → ${a[1] ?? "?"}: ${p.item} ${p.amount}`,
  "conflict.raid": (p) =>
    `raid ${p.attackers} → ${p.defenders}: ${p.success ? "succeeded" : "failed"}, ${len(p.deaths)} deaths${p.cross_people ? ", between peoples" : ""}`,
  "institution.founded": (p, a) => `${a[0]} founded ${p.institution} (${len(p.members)} members)`,
  "institution.joined": (p, a) => `${a[0]} joined ${p.institution}`,
  "institution.dissolved": (p) => `${p.institution} dissolved (${p.reason})`,
  "belief.formed": (p, a) => `${a[0]} formed ${p.belief} (${p.source}): “${short(p.text, 90)}”`,
  "belief.adopted": (p, a) => `${a[0]} adopted ${p.belief} from ${a[1] ?? "?"} via ${p.via}`,
  "belief.dropped": (p, a) => `${a[0]} dropped ${p.belief} (${p.reason})`,
  decision: (p, a) =>
    `${a[0]} decision: ${p.category} (score ${p.score}, layer ${p.layer}${p.tier ? `, tier ${p.tier}` : ""})${p.applied ? "" : ", not applied"}`,
  "shock.started": (p) => `${p.kind} began (until day ${p.until})`,
  "shock.ended": (p) => `${p.kind} ended`,
  "epidemic.started": (p) => `epidemic began (year ${p.year})`,
  infection: (p, a) => `${a[0]} infected (${p.source}) in ${p.settlement}`,
  recovered: (_p, a) => `${a[0]} recovered`,
  "season.started": (p) => `${p.season} of year ${p.year} began`,
  "year.summary": (p) => `year ${p.year} summary: population ${p.population}, ${p.households} households, ${p.settlements} settlements`,
  "store.shortage": (p, a) => `${a[0]} ran short of ${p.item} (${len(p.members)} members)`,
  exploration: (p, a) => `${a.join(", ")} explored ${p.tiles} tiles (farthest ${p.farthest})${p.by_sea ? " by sea" : ""}`,
  "interval.month": (p, a) => `${a[0]} month: ${p.food_mode}; stores ${goods(p.stores)}`,
};
export const evText = (e: V3Event) => {
  const f = SUMMARY[e.type];
  try {
    if (f) return f(e.payload ?? {}, e.actors ?? []);
  } catch {
    /* fall through to the generic form */
  }
  return `${(e.actors ?? []).join(", ")}${e.actors?.length ? ": " : ""}${short(e.payload, 160)}`;
};
