import { useEffect, useState } from 'react';

/** One third-party asset as public/assets/credits.json (and each group CREDITS.json) records it. */
export interface AssetCredit {
  id: string;
  kind?: string;
  title: string;
  author?: string;
  date?: string;
  source?: string;
  url?: string;
  license?: string;
  commons_license?: string;
  files?: string[];
  changes?: string;
  /** The credits file this record came from. */
  from: string;
}

const BASE = import.meta.env.BASE_URL;

/**
 * The shared credits file and the per-exhibit CREDITS.json files that sit beside their assets. Only files known to
 * exist are listed (a missing file would log a 404); one that is missing or answered with HTML is skipped, never an
 * error. Add a folder here when an exhibit adds its own CREDITS.json.
 */
export const CREDIT_FILES = ['assets/credits.json', 'assets/meaning/CREDITS.json'];

function isCredit(x: unknown): x is Omit<AssetCredit, 'from'> {
  return !!x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string' && typeof (x as { title?: unknown }).title === 'string';
}

async function readOne(file: string): Promise<AssetCredit[]> {
  try {
    const res = await fetch(BASE + file, { headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const type = res.headers.get('content-type') ?? '';
    if (type.includes('text/html')) return [];
    const body: unknown = JSON.parse(await res.text());
    const list = Array.isArray(body) ? body : (body as { assets?: unknown })?.assets;
    if (!Array.isArray(list)) return [];
    return list.filter(isCredit).map((a) => ({ ...a, from: file }));
  } catch {
    return [];
  }
}

let cache: Promise<AssetCredit[]> | null = null;

/** Every credited asset, de-duplicated by id (the first file that names an id wins). */
export function loadCredits(): Promise<AssetCredit[]> {
  if (!cache) {
    cache = Promise.all(CREDIT_FILES.map(readOne)).then((groups) => {
      const seen = new Set<string>();
      const out: AssetCredit[] = [];
      for (const g of groups)
        for (const a of g) {
          if (seen.has(a.id)) continue;
          seen.add(a.id);
          out.push(a);
        }
      return out;
    });
  }
  return cache;
}

export function useCredits(): { credits: AssetCredit[] | null; byId: Map<string, AssetCredit> } {
  const [credits, setCredits] = useState<AssetCredit[] | null>(null);
  useEffect(() => {
    let live = true;
    loadCredits().then((c) => live && setCredits(c));
    return () => {
      live = false;
    };
  }, []);
  return { credits, byId: new Map((credits ?? []).map((c) => [c.id, c])) };
}

/** "Title, Author, date. Licence." for a caption. */
export function creditLine(a: AssetCredit | undefined): string {
  if (!a) return '';
  const who = [a.title, a.author, a.date].filter(Boolean).join(', ');
  return a.license ? `${who}. ${a.license}.` : `${who}.`;
}
