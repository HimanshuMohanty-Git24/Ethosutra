# Release provenance: the public repository and the research repository

Ethosutra was developed in a private research repository between 2026-12-07 and 2026-12-13. That repository holds the
complete history (every commit the runs were made from), the agent directives, and alongside it, outside Git, the run
archives. The public repository is published from it by a script, as a **fresh history**: its first commit is the
v1.0.0 release, not a copy of the research history.

## Why a fresh history

The research history contains material that is not for publication: the private agent directives, the subscription
plan's name in several documents, and local paths. Removing them from history would mean rewriting the commits that
the run manifests cite, which would break the link between each recorded run and the code it ran on. So the research
history is kept intact and private, and the public repository starts from a reviewed snapshot.

What this means in practice:

- **Commit identifiers in the reports refer to the research repository.** For example, the final report gives
  `eceafb6` as the commit `v3-chronicles-002` ran on. Those commits are not in the public history. Each run's
  manifest also records a fingerprint of the package's Python files, and the reports give both.
- **The public v1.0.0 corresponds to one research commit**, recorded in `docs/release/public-snapshot.json` (written by
  the export script) together with the rules applied.
- **The `season-one` tag** marks the close of the research in the research repository. It is not recreated in the
  public repository; the public release is tagged `v1.0.0`.

## How the public tree is made

`scripts/public_release.py --ref <commit> --out <public checkout>`:

1. `git archive` of the commit: tracked files only. Run archives, environments, caches, model weights and anything
   untracked are never included.
2. Remove the private agent directives (`MasterPrompt.md`, `MasterPromptV2.md`, `MasterPromptV3.md`,
   `MasterPromptWebsite.md`).
3. In documents and data (never in code), replace the subscription plan's name with "subscription plan" and local
   backup paths with placeholders. The website's exporter applies the same rules to its copies.
4. Regenerate `research/season-one/SHA256SUMS` for the public copies and list, in
   `research/season-one/PUBLIC-COPY.md`, the original and public SHA-256 of every file whose text changed.
5. Audit the result for the local account name, home directory, the Git e-mail address, Windows and POSIX home paths,
   the plan name, secret-like strings and any personal e-mail address. Any finding stops the export before the
   destination is touched.
6. Write `docs/release/public-snapshot.json` and replace the destination's files (its `.git` is kept).

Before publishing, the release was also scanned with [gitleaks](https://github.com/gitleaks/gitleaks), both the
public tree and the full research history, with no findings.

Commits in the public repository are authored with the maintainer's GitHub no-reply address.

## What was not changed

No number, finding, citation, quotation, protocol, recorded decision or event was altered. The redactions replace a
plan name and paths; `PUBLIC-COPY.md` lets anyone confirm that by comparing hashes with the originals in the Season
One snapshot.

## Updating the public repository

Changes are made in the research repository, committed, exported with the script, reviewed (`git diff` in the public
checkout) and committed there. The research repository records each export's source commit in
`docs/release/public-snapshot.json` of the public commit.
