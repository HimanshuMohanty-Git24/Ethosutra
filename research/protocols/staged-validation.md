# Staged validation protocol (pre-specified, 2026-12-07)

Written **before** any LLM-driven simulation was run, so that gates cannot be tuned to results. All numbers
come from `ethosutra report RUN_DIR` (`analytics/validation.py`), which reads only the recorded history.
If the protocol changes later, the change is recorded here with its date and reason; earlier gates stay
visible.

## Stage A — engine verification (local, mock agents): passed

Test suite (unit, property, integration, reproducibility): conservation, non-negative inventories, action
validation, scheduling, deterministic initialization, replay and state hashes, checkpoint/resume,
cross-kernel chunk resume. All mock output is labelled `engineering_test_data: true`.

## Stages B + C — combined validation run (`val-001`)

Both stages are run as one job to pay the model-loading cost once:
- one society per locked treatment (5 + control);
- 3 founders each (18 genuine LLM-driven individuals);
- 3 simulated days, with education enabled (6 passages per founder + synthesis);
- reflection every simulated day, so that belief revision can be observed in a short run. This is a
  deviation from the default of every 2 days, made for validation only.

**Stage B gates (machinery and autonomy)**: all must hold in every society.

| Gate | Metric | Threshold |
| --- | --- | --- |
| Structured decisions | inference `decision.valid_rate` (first and retry attempts) | ≥ 0.85 |
| Few fallbacks | `cognition.fallback_rate` | ≤ 0.05 |
| Everyone acts | `cognition.agents_without_decisions` | empty |
| Plans are executable | rejected steps / requested steps | ≤ 0.30 |
| Multi-step planning | `cognition.mean_plan_steps` | ≥ 1.5 |
| Physical survival behaviour | `survival.need_safe_agent_day_rate` (daily samples below the hunger/thirst damage thresholds) | ≥ 0.9 |
| Basic needs met at all | `survival.founders_never_drank`, `founders_never_ate` | 0 each |
| Social interaction | messages per founder over the run | ≥ 1 |
| Persistent memory | memories recorded; decision prompts carry memory ids | > 0 / yes |
| Integrity | replay verification of every society | passes |

Deaths are **not** a gate (death is a legitimate outcome). If several agents die of thirst or hunger
within three days while water and food are in view, that is treated as a competence failure and
investigated before Stage D.

**Stage C gates (philosophical grounding)**: reported per treatment.

| Gate | Evidence | Threshold |
| --- | --- | --- |
| Grounding | education beliefs cite the passage the founder studied; synthesis cites only the founder's own beliefs | 100 % by construction (source set by the system; synthesis ids validated) — checked via `passages_cited` |
| Ability to question | `memory_beliefs.education_stances` across all societies | some `qualify`/`reject` |
| Belief revision | `memory_beliefs.belief_revisions` summed over the run | ≥ 1 in at least 4 of 6 societies |
| Independent interpretation | `distinct_synthesis_statements` within a society | = `founders_with_synthesis` |
| No hard-coded stereotypes | identical prompts and rules across societies (tests) + qualitative sample review | holds |

Behavioural differences between treatments are **not** evaluated at this stage (n = 3, 3 days). Any
apparent difference is anecdotal and is reported as such.

## Stage D — matched pilot (`pilot-d-001`)

- Societies: one treatment, the control, and a second control (control-vs-control).
- The treatment was drawn without researcher choice:
  `sorted([buddhist, confucian, dharmic, machiavellian, stoic])[derive_int(20261208, "stage-d-treatment") % 5]`
  = **machiavellian**.
- 10 founders per society.
- Horizon of 14 simulated days, or fewer if measured throughput makes 14 days unaffordable. The horizon is
  fixed before submission and reported.

**Gates:**
- every Stage B gate, re-checked at n = 10;
- run completes or resumes cleanly across chunks, and replay verification passes;
- wall time per simulated day is measured and used to plan Stage E;
- the control-vs-control differences are reported as the run's noise floor for every metric that is later
  compared between treatments.

## Stage E — six-society pilot

Sized from Stage D's measured cost. It runs only if the remaining campaign budget covers it with margin.
Matched seeds and worlds; repetitions if the budget allows.

## What is never done

- No treatment-specific prompt, rule, parameter or budget.
- No rerunning a stage to obtain a "better" result. A stage is rerun only after an engineering defect is
  fixed, and both runs are reported.
- Mock or scripted output is never presented as agent behaviour.

## Amendments

- **2026-12-07 (before any LLM-driven run).** The survival gate "founders drinking and eating at least
  once per simulated day ≥ 0.8" was replaced by "daily samples with hunger and thirst below the
  health-damage thresholds ≥ 0.9" plus "every founder drank and ate at least once". Reason: a mock reference
  run showed the original gate contradicts the physics. One drink relieves up to 700 thirst and thirst rises
  about 250 per day, so competent agents drink every 1–2 days, and the mock agents (0.6 drinks per day,
  maximum sampled thirst 515 of 700, no deaths) failed it. The new gate measures what the stage intends:
  agents keep themselves out of physiological damage. No LLM output had been seen when this was changed.
