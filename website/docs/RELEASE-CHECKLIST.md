# Release checklist

The website is complete and runs locally. It has **not** been published, deployed, uploaded or pushed anywhere.
Publishing is the owner's decision; this list is what that decision involves.

## Decisions only the owner can make

- [ ] **Publish at all, and where.** Choose a host (any static host works) and a domain. Then build with
      `ETHOSUTRA_SITE_URL=https://<your domain> npm run build` (and `ETHOSUTRA_BASE=/<sub-path>/` if the site is not
      at the root). Without `ETHOSUTRA_SITE_URL` the build writes no canonical URLs and no sitemap.
- [ ] **Repository link.** The site does not link to a GitHub repository, because none has been chosen. If a public
      repository is created, add its URL to `src/lib/site-meta.json` (`site`) and to the About and Reproduce pages.
- [ ] **Model replies.** The site publishes every recorded in-world model reply of the five runs
      (`public/data/runs/*/conversations.json`), with in-world fields only: no thread ids, token counts, client
      warnings or account records. Confirm that publishing the model's in-world text is acceptable.
- [ ] **Research documents.** The Archive room serves copies of the protocols, reports, decision records and
      guides (`public/data/docs/`), with absolute local paths replaced by placeholders. Since the second edition the
      site copies also replace the subscription plan's name ("subscription plan"; rule in `REDACTIONS` in
      `website/pipeline/export_site_data.py`, enforced by its privacy audit). They still describe the allowance
      guard (pause thresholds for the 5-hour and weekly windows) and a few dated usage readings (for example
      "weekly window 44 %"). Decide whether those may be published as they are, or exclude or edit them in the
      exporter and re-run `npm run data`. Removing the plan-name rule restores the documents' original wording.
- [ ] **Archives.** The site does not serve the SQLite archives themselves, only data derived from them with their
      hashes. Decide whether to publish the archives (for example as a release asset) so that visitors can verify
      the hashes; the Reproduce and Archive rooms say they are not yet public.
- [ ] **Licence statement.** Code is Apache-2.0. Confirm the licence for the exported data and the documents
      (the curriculum passages are public-domain translations with provenance).
- [ ] **Names and wording.** The site names the language model as "a language model through the Codex CLI", its
      service levels (luna, terra, sol, astra) and model names as recorded, and Laya as the shadow evaluator that
      made no decisions. Confirm that naming the CLI tools (Codex CLI, OpenCode, Claude Code, Google Antigravity) is
      acceptable.
- [ ] **Third-party images and textures.** Every asset is CC0 or public domain and credited on the About page
      (`public/assets/credits.json`, `public/assets/meaning/CREDITS.json`). Re-check the source pages before
      publishing in case a listing changed.
- [ ] **Beyond the World.** The essay sets the experiment beside religious and philosophical traditions (Advaita
      Vedānta, the Upaniṣads, Purāṇic imagery, Zhuangzi, Plato, Huayan Buddhism, Blake) as analogies, with the limits
      of each stated. Read it once as the author and confirm the tone is what you want to publish.

## Before publishing (mechanical)

- [ ] `npm ci && npm run typecheck && npm run lint && npm test`
- [ ] `npm run data:check` (requires the Season One archives)
- [ ] `ETHOSUTRA_SITE_URL=… npm run build` and check `dist/sitemap.xml`, canonical links and `og:url`
- [ ] `npm run test:e2e` against the build
- [ ] `npm run cards` if any number on the social cards changed
- [ ] Spot-check the published copy for private data: no user names, local paths, tokens or account identifiers
      (`grep -rniE "users[/\\\\]|token|account" dist/data` should show only in-world or documentary text)
- [ ] Configure the host to serve `404.html` for unknown routes

## Preserved

- The Season One archives, protocols, recorded decisions and outcomes are unchanged. The exporter opens archives
  read-only and the website only reads its own copy of derived data.
- The `season-one` tag is intact. A local tag `pre-website-2026-12-12` marks the commit before the website work.
- The Ethosutra Live dashboard (`web/`) is untouched.
