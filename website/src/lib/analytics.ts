// Cloudflare Web Analytics: cookieless page-view counts for the published site.
//
// The beacon loads only when a token was given at build time (ETHOSUTRA_ANALYTICS_TOKEN, from the site's entry in
// Cloudflare Web Analytics) and the page is served from the site's own address (site.url in site-meta.json or
// ETHOSUTRA_SITE_URL). Local development, previews, tests and copies hosted elsewhere never load it. The
// Content-Security-Policy in public/_headers allows exactly its script and its reporting endpoint.

const BEACON = 'https://static.cloudflareinsights.com/beacon.min.js';

/** The beacon's data-cf-beacon value, or null when this page should not count visits. */
export function beaconConfig(token: string | undefined, site: string | undefined, origin: string): string | null {
  const t = token?.trim() ?? '';
  if (!/^[0-9a-f]{32}$/i.test(t) || !site) return null;
  try {
    if (new URL(site).origin !== origin) return null;
  } catch {
    return null;
  }
  return JSON.stringify({ token: t });
}

export function startAnalytics(): void {
  const config = beaconConfig(
    import.meta.env.VITE_ETHOSUTRA_ANALYTICS_TOKEN as string | undefined,
    import.meta.env.VITE_ETHOSUTRA_SITE_URL as string | undefined,
    window.location.origin,
  );
  if (!config) return;
  const script = document.createElement('script');
  script.type = 'module';
  script.src = BEACON;
  script.setAttribute('data-cf-beacon', config);
  document.head.appendChild(script);
}
