// Public URLs are configurable and never invented. The repository is not yet public, so source links fall back to
// repository-relative paths (shown as code) until VITE_ETHOSUTRA_REPO_URL is set at build time, e.g.
//   VITE_ETHOSUTRA_REPO_URL=https://example.org/your/ethosutra npm run build

const raw = (import.meta.env.VITE_ETHOSUTRA_REPO_URL as string | undefined)?.trim();
export const REPO_URL: string | null = raw ? raw.replace(/\/$/, '') : null;

/** A link to a file in the repository, or null when no public repository URL is configured. */
export function repoHref(path: string): string | null {
  if (!REPO_URL) return null;
  return `${REPO_URL}/blob/v1.0.0/${path.replace(/^\//, '')}`;
}

/** The public address of this website, for citations: VITE_ETHOSUTRA_SITE_URL at build time, else the address it is
 * served from (never a development server), else a placeholder. */
export function siteUrl(): string {
  const env = (import.meta.env.VITE_ETHOSUTRA_SITE_URL as string | undefined)?.trim();
  if (env) return env.replace(/\/$/, '');
  if (typeof window !== 'undefined' && !/^(localhost|127\.|\[::1\])/.test(window.location.hostname)) return `${window.location.origin}${import.meta.env.BASE_URL}`.replace(/\/$/, '');
  return '<url of this archive>';
}

/** Repository clone placeholder used in commands until a public URL exists. */
export const CLONE_URL = REPO_URL ? `${REPO_URL}.git` : '<repository-url>';

/** External documentation checked on 2026-12-12 (web search of the providers' public docs). */
export const EXTERNAL_DOCS = {
  uv: 'https://docs.astral.sh/uv/getting-started/installation/',
  codex: 'https://developers.openai.com/codex/cli',
  codexRepo: 'https://github.com/openai/codex',
  opencode: 'https://opencode.ai/docs/cli',
  claudeCode: 'https://code.claude.com/docs/en/setup',
} as const;
export const DOCS_CHECKED = '2026-12-12';
