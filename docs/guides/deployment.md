# Deploying the website

The website (`website/`) is a static build: HTML, JavaScript, fonts, textures and JSON datasets. It needs no server
code, no database, no environment secrets and no access to the run archives, because every dataset it reads is
committed under `website/public/data/`. Any static host works. The project's own site, https://ethosutra.pages.dev,
is a **Cloudflare Pages** project deployed by Direct Upload with Wrangler (below); Git integration is documented
first because it suits a fork best. Facts below were checked against Cloudflare's documentation on 2026-12-13.

## Cloudflare Pages (Git integration)

Each push to `main` builds and deploys the site; pull requests get preview deployments.

1. In the Cloudflare dashboard of the account that should own the site, open **Workers & Pages**, create an
   application, choose **Pages**, then **Import an existing Git repository** (labelled *Connect to Git* in some
   versions of the dashboard). Authorise GitHub when asked; private repositories are supported, and the GitHub
   installation can be reviewed at github.com/settings/installations.
2. Select the repository and set:

   | Setting | Value |
   |---|---|
   | Project name | `ethosutra` (gives `https://ethosutra.pages.dev` if the name is free) |
   | Production branch | `main` |
   | Framework preset | None |
   | Build command | `npm run build` |
   | Build output directory | `dist` |
   | Root directory (advanced) → Path | `website` |
   | Environment variables | none needed: the production URL is committed as `site.url` in `website/src/lib/site-meta.json` (canonical links, absolute Open Graph URLs and `sitemap.xml` follow it). `ETHOSUTRA_SITE_URL` overrides it for one build. Optional: `ETHOSUTRA_ANALYTICS_TOKEN` turns on Cloudflare Web Analytics (see below) |

   Node.js is pinned by `website/.nvmrc`, which Pages reads from the root directory. `npm ci` runs automatically
   because `website/package-lock.json` is present.
3. Save and deploy. The first build takes a few minutes.

A Git-integrated Pages project cannot later be turned into a Direct Upload project, so choose this mode
deliberately. (Cloudflare now recommends Workers with static assets for *new* projects; the site works there too,
with `not_found_handling = "404-page"`, but this guide covers Pages.)

### What the repository configures

- `website/public/_redirects`: rewrites (status 200) for the dynamic routes `/people/:run/:id` and `/people/:id`,
  which are rendered by the app rather than pre-built. Every other route has its own pre-built `index.html`, and
  unknown paths receive `404.html` with status 404. A top-level `404.html` disables Pages' single-page fallback,
  which is why the dynamic routes are listed explicitly.
- `website/public/_headers`: security headers (a Content Security Policy that allows only the site's own scripts,
  styles, fonts, images, data and WebGL workers, plus the Cloudflare Web Analytics beacon and its endpoint; `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`,
  framing protection) and caching (the content-hashed files directly under `/assets/` are immutable for a year;
  `/data/*` and the credits register revalidate after an hour).

### Web analytics (optional)

The published site counts page views with Cloudflare Web Analytics, which uses no cookies or local storage. Add the
site under Web Analytics in the Cloudflare dashboard, copy the token from its JavaScript snippet, and give it to the
build as `ETHOSUTRA_ANALYTICS_TOKEN` (a Pages environment variable, or in the shell for Direct Upload). The app adds
the beacon itself (`website/src/lib/analytics.ts`) and only when the page is served from `site.url`, so local
servers, preview deployments and copies hosted elsewhere never load it. The token is not committed. Without it the
site makes no outside request.

### Free-plan limits and this site

| Limit (Free plan) | Value | This site |
|---|---|---|
| Files per deployment | 20,000 | about 320 |
| Size of one file | 25 MiB | largest about 1.7 MiB |
| Builds per month | 500 | one per push to `main` or pull request |
| Build timeout | 20 minutes | about 1 minute |

CI checks the file count and largest file size on every build. Nothing in the deployment needs a paid feature: no
Functions, KV, R2, analytics or paid plan.

### Checking a deployment

```bash
curl -sI https://<your-site>/                         # 200, security headers present
curl -sI https://<your-site>/people/v3-chronicles-002/r3-p0011   # 200 (rewrite)
curl -sI https://<your-site>/no-such-page             # 404
```

Then open every room in a browser (desktop and mobile) and check the console for errors and Content Security Policy
violations.

## Direct Upload (how the project's site is deployed)

Build from a clean checkout of the commit being released, then upload with Wrangler:

```bash
cd website
npm ci
ETHOSUTRA_ANALYTICS_TOKEN=<token> npm run build    # optional token; the site URL comes from src/lib/site-meta.json
npx wrangler pages project create ethosutra --production-branch main    # once
npx wrangler pages deploy dist --project-name ethosutra --branch main \
  --commit-hash "$(git rev-parse HEAD)" --commit-dirty=false
```

- **Account.** When the signed-in Cloudflare user belongs to several accounts, set `CLOUDFLARE_ACCOUNT_ID` to the
  account that should own the project and check it with `npx wrangler whoami` before deploying. A login that only
  this project uses can be kept apart from other Wrangler logins by setting `XDG_CONFIG_HOME` to a separate folder,
  and limited to what deploying needs: `wrangler login --scopes account:read user:read pages:write`.
- **Workers delegation.** Wrangler 4.17x, when it detects that an AI coding agent is running it, turns
  `pages project create` (and a first `pages deploy`) for a *new* project into a Workers deployment: it adds packages
  and a `wrangler.jsonc` to the project and deploys a Worker. The hidden `--force` flag on `pages project create`
  keeps the project on Pages. Once the Pages project exists, later deploys go to Pages without it.
- **Upload failures.** `Failed to upload files` with `ECONNRESET` or connect timeouts in the log is a network
  problem; run the deploy again: files already uploaded are skipped.
- A Direct Upload project cannot later be switched to Git integration; a Git-integrated project would be a new
  project.

## Other static hosts

`npm run build` writes an `index.html` for every room, a `404.html`, `robots.txt` and, when `ETHOSUTRA_SITE_URL` is
set, `sitemap.xml` and canonical links. Configure the host to serve `404.html` for unknown paths and to rewrite
`/people/*` to the app shell. For a sub-path, build with `ETHOSUTRA_BASE=/sub-path/`.
