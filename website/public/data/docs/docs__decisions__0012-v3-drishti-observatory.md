# ADR 0012 — DRISHTI: the V3 observatory in Ethosutra Live

Status: accepted (2026-12-09). Code: `src/ethosutra/v3/views.py`, `src/ethosutra/live/v3api.py`,
`src/ethosutra/live/server.py` (routes `/api/v3/...`), `web/src/V3App.tsx`, `V3Atlas.tsx`, `V3Panels.tsx`,
`v3api.ts`.

## Context

A century-long V3 run contains millions of events and long stretches of routine. Researchers need to see
the atlas, settlements, families, beliefs, technologies, institutions, trade, diplomacy and cognition at any
moment. They must never mistake an animation or a summary for something the simulation recorded.

## Decisions

1. **Same service, same rules as V2 Live (ADR 0008).**
   - Loopback-only stdlib HTTP with Server-Sent Events.
   - The archive is opened read-only.
   - No inference and no provider contact.
   - Controls (pause, stop, resume) only write `control.json` or spawn `chronicles resume`. They need the
     same-origin control header, and replay mode refuses them.

   V3 runs live under `artifacts/runs/v3/<run_id>` and appear as a separate group in the run list
   (`#/v3/<run_id>`).
2. **Three kinds of evidence, always labelled.** Every API response carries a `kind`:
   - `recorded`: events from the hash-chained log, and state read from a checkpoint;
   - `interval`: aggregated routine periods such as `interval.month`;
   - `frame`: derived monthly snapshots.

   The frontend marks any position drawn between two frames as interpolated. Agent-generated text
   (policy goals, rationales) is shown as such.
3. **State views come from checkpoints, and say so.** Person, family, belief, technology, institution,
   demography, trade and diplomacy views read the latest checkpoint at or before the requested day
   (`V3RunView.state_at`, with a small cache). They do not re-simulate or extrapolate. Every such response
   carries `checkpoint_t`, and the UI shows "state at checkpoint year Y (day d)". The person view also lists
   the recorded events since that checkpoint. Chronicles writes a checkpoint every simulated year, so a state
   view is at most one year behind the cursor. Event and frame views are exact to the day. Nothing is shown
   that the archive does not hold.
4. **Treatment labels.** Regions are shown by region id in the world views. The treatment label appears
   only in the overview for the researcher, as in the analysis outputs. It is never sent back into a run.

## Consequences

- Known gaps, left for later:
  - the event list has no descending order or total count;
  - the routine filter is applied after the limit;
  - frame days are not listed;
  - the cognition view shows current status, not status at day t;
  - frames do not carry person names;
  - the age pyramid (from state) and the births/deaths counts (from events) can describe slightly
    different moments.
- The built frontend is committed in `src/ethosutra/live/static`, so Node.js is only needed to change it.
