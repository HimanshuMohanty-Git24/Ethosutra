# ADR 0013 — An exploratory contact branch of the Chronicles run

Status: accepted (2026-12-09), at the user's request, while `v3-chronicles-002` was in year 80. Code:
`src/ethosutra/v3/society.py` (`contact_opening`, `make_contact`), `src/ethosutra/v3/config.py`
(`AtlasConfig.contact_introduction`), `src/ethosutra/v3/runner.py` (`branch_run`), `src/ethosutra/cli/v3.py`
(`chronicles branch`). Config: `configs/experiments/v3-chronicles-002-contact.yaml`. Tests:
`tests/v3/test_v3_branch.py`.

## Context

The pre-registered design never forces contact. Peoples meet only by exploration, migration or sea voyage
(protocol §2). In `v3-chronicles-002` no two peoples had met by year 80. Two properties of the world, not
checked before launch, explain most of this:

- **The sea route was closed in practice.** A boat can be built only by a household of a coastal settlement,
  and the shared founding site, like every settlement founded later, lies inland. No boat was ever built.
- **The land route was very slow.** Exploration reveals the nearest unknown tiles first, about 12 per trip. The
  households closest to a foreign settlement still had about 716 unmapped tiles in the way. Exploration
  priority had fallen to 1.6–3.6 of 10, and nobody explored after year 60.

The validation exercised the contact path by raising a contact situation directly (the life-path probe).
It never showed that natural contact was reachable within the horizon.

## Decisions

1. **The pre-registered run is not changed.** `v3-chronicles-002` runs to year 100 exactly as registered.
   Its result, no contact, stands, together with the limitation above (protocol change log).
2. **A separate, exploratory branch.** `v3-chronicles-002-contact` shares `-002`'s recorded history up to the
   start of year 60, the day the links open. It differs only in `world.atlas.contact_introduction: nearest`.
   It is reported as exploratory, never as part of the pre-registered comparison.
3. **One symmetric rule, fixed before any post-contact outcome existed.** When the links open, each living
   settlement, in id order, learns of its nearest foreign settlement by path distance over the open links
   (ties by id), unless it already knows it. Both sides receive the same news ("Word came along the newly
   opened routes of a people living at a distant place."). The leader or elder of each side raises the
   ordinary `contact` situation. On `-002`'s year-60 state this introduces every pair of neighbouring peoples
   in the ring (6 pairs) and raises 14 contact situations, within the contact reserve of 10 per society.
   Everything after that (trade, raids, migration, deliberation, belief exchange) follows the ordinary
   rules: nothing else is forced.
4. **Branching keeps the history honest.**
   - `chronicles branch SOURCE CONFIG --at-year Y` refuses a config that differs from the source's in
     anything but `run_id`, `notes` and `world.atlas.contact_introduction`, and a source still being advanced.
   - It copies the archive and drops every checkpoint, hash, frame, event and decision after the start of
     year Y, so the branch asks its own questions from there.
   - It records the source run, the config hash and the checkpoint's hash in the meta key `branch`, which
     the manifest repeats. `requests_sent` is reset to the requests behind the shared history.
   - Replaying the branch from genesis reproduces the source up to year Y and the branch after it.
5. **Same envelopes.** The branch inherits `-002`'s budget state at year 60: 600 requests in total, of which
   371 were used, with the contact reserves untouched. It runs on the same plan allowance, with no
   additional expenditure, after `-002` has finished, so that two instances of this world never run at
   once.

## Consequences

- The default (`none`) leaves every existing run unchanged: the reference runs still replay to identical
  hashes.
- The branch answers a different question from the pre-registered one: given contact at year 60, how do
  these six histories respond? Differences remain single observations.
- The introduction is a researcher intervention. It is labelled in the branch's config, manifest, memories
  (the news text) and every report.
