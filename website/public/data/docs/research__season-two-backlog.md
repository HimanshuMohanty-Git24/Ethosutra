# Season Two backlog

Work that Season One identified but did not do. Nothing here is started or authorized. Each item needs the
user's decision, and any new experiment needs its own pre-registration before it is launched. The Season One
results are in [season-one/final-report.md](season-one/final-report.md).

Items are grouped by what they would change. Within a group, the most important comes first.

## A. To answer the Season One question at all

1. **Replicate before interpreting.**
   - Season One has one history per curriculum and one AI-driven neutral world.
   - Candidate differences are hypotheses until they recur. That needs either several seeds per curriculum,
     or several neutral worlds under the same cognition, giving a distribution of regional spread rather than
     one draw. Season One's candidates (final report §5.3):
     - sharing with strangers, higher in the dharmic and machiavellian societies;
     - in the stoic society, no unpartnered young adult had stopped seeking a partner.
   - **The model's sampling alone is large.** Region r3 had identical inputs in `-002` and `v3-null-hybrid`
     and ended with 136 and 40 people (final report §5.2). Replicates should also repeat identical inputs, so
     that sampling variation is measured directly, not only through different regions.
   - Open level differences to test, not yet hypotheses: sharing with neighbours, and writing (four neutral
     societies against one).
   - **Before launch:** pre-register the number of replicates, the measures and the decision rules, with
     the subscription allowance as the budget. For scale: 539 requests per 100-year world, and about 4 points
     of the weekly window per 720 requests.
2. **Fix a threshold for "model sampling" in advance.**
   - The `v3-null-hybrid` protocol said the report would note when r3's paired difference (identical inputs)
     is "about as large as" the differences between regions, but fixed no threshold.
   - Season Two should state the comparison numerically before launch.
3. **Match the scale of the baselines.**
   - The local-rules worlds grow to about 2,300 people; the model's worlds stay near 300.
   - Relative variation is larger in small populations, so spreads at different scales are not comparable.
   - A neutral baseline must run under the same cognition, as `v3-null-hybrid` does; replicates should
     follow the same rule.

## B. The world's mechanics

4. **Make contact reachable, and check it before launch.**
   - Every founding site is inland, so boats cannot be built. Exploration reveals the nearest unknown land
     first, about 12 tiles a trip, so no people reached another in 100 years.
   - The pre-registered question about conduct towards strangers is unanswered.
   - A launch gate should show, in a model-free run, that contact is reachable within the horizon.
5. **Famine dominates.** It raised 93% of the situations that called for a decision in `v3-chronicles-002`.
   - **Study first:** whether the food rules (yields, spoilage, reserve targets) leave room for other
     situations to arise.
   - **Change:** only with a model-free sensitivity study.
6. **Demography follows two policy fields.** Seeking a partner and the food reserve aimed for drive
   population size in every run.
   - Examine how strongly the rules turn these two fields into births and deaths.
   - Decide whether that sensitivity is intended.
7. **Founders are identical in every region.** That makes regions comparable, but it also means one founder
   population, so every result is conditional on these twenty people.
   - Consider several founder draws, the same across regions within a world.

## C. Cognition

8. **Laya's acting category was never exercised.**
   - A raid raises a conflict situation only for a defender whose policy lists "conflict" as a reason to
     reconsider, and no one's did.
   - **Revisit:** the trigger.
   - **Check in place:** that the conflict category's calibration items resemble the engine's conflict
     prompts.
   - **Add:** the treatment-sensitivity probe that was never run for it.
9. **The shared assistant persona.**
   - Every person speaks through the same assistant model.
   - The machiavellian founders' first reflections reject conquest (historical archive §1).
   - Measure how far the persona flattens the curricula before attributing anything to them. Two ways:
     - prompts that ask for the curriculum's own reasoning;
     - a probe with matched passages.
10. **Anonymize the curricula.** The passages name their traditions. The protocol listed this as a
    limitation.
11. **Few model calls per person, fixed option sets.** Most of life is decided by deterministic rules.
    - Any change to the routing or the envelopes is a new design.
    - It must not be made to a running or finished run.
12. **The local twin is blind to the treatment.**
    - Under the local rules a curriculum is only belief text that no rule reads, so the local twin and the
      local null are one history.
    - A future local baseline is informative only if some local rule reads the curriculum. Otherwise it should
      be dropped from the design and replaced by a neutral world under the same cognition.

## D. Engineering and integrity

13. **Resume equality as a launch gate.**
    - The Season One defect (draw order at a coming of age) escaped the gates, because a resumed checkpoint
      reproduces its own hash and a replay never resumes.
    - Add `scripts/v3_resume_check.py` from several checkpoints as a pre-launch gate, as Season One's
      after-the-fact check did.
14. **Re-run the contact branch with the fixed code** if contact is still of interest. The Season One branch
    differs from `-002` by the resume defect as well as by the introduction.
    - Needs authorization and the allowance.
    - It remains exploratory unless pre-registered.
15. **Evaluator defaults.** The evaluator's summary now gives the end-of-horizon population and separates
    authoritative Laya decisions from shadow ones (Season One close).
    - Carry both into any new summary or chart.
    - Never report a year-99 summary as the end state.
16. **Dashboard.**
    - The Season One close fixed V3 replay, legacy configs, the end-of-horizon point and the Laya roles.
    - Still missing, and worth adding only where data exists:
      - a comparison view of two runs side by side;
      - a lineage view.
17. **Snapshot routine.** `scripts/season_one_snapshot.py` writes a self-contained backup outside the
    repository.
    - Keep a copy on separate media.
    - Run it at every season's close.

## E. Not for Season Two without a separate decision

- New world mechanics, new cognitive architectures and V4 features. Season One's close excluded them, and
  each would need its own design and review.
- Publication of any run, dataset or report, or a public repository. Each needs the user's explicit
  approval.
