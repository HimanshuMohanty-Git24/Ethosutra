// Destinations and page metadata. Also read by scripts/postbuild.mjs (through a regex-free JSON export in
// src/lib/site-meta.json) to write per-route HTML with titles, descriptions and Open Graph tags.

import meta from './site-meta.json';

export interface Destination {
  path: string;
  num: string;
  title: string;
  nav?: string;
  blurb: string;
  description: string;
  og: string;
}

export const DESTINATIONS: Destination[] = meta.destinations;
export const SITE = meta.site;

export function destination(path: string): Destination | undefined {
  return DESTINATIONS.find((d) => d.path === path);
}
