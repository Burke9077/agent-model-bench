# Method and caveats

Agent Model Bench compares LLMs, from cheap to frontier, as the model behind one coding agent working on Lean 4 proof
tasks. Every model gets the same agent harness, the same brief, the same tools, the same judge and the same clock. A
cell records whether the agent produced a checked proof, how long it took and what it cost.

The site has three tabs: **Qualifier** (can the model do the job? Round 1), **Live** (real, open tasks from the board,
Round 2) and **Method** (this page).

## Rounds {#rounds}

**Round 1: Qualifier, replay (in progress).** Every model gets the same already-solved tasks, gated in order: T1 (level L1), then
T2 (L1) if T1 passed, then T3 (L2) if T2 passed. All runs stay inside the cost and time caps below. Some extra settings
of a model (another thinking effort, thinking off, a small thinking budget, a 64k context) are setting comparisons,
shown under the model's main row: they run T1, and go on to T2 and T3 (with the same pass rule) only if they pass T1
at a lower T1 cost than the model's main setting; otherwise they stay at T1. Every row in the Qualifier table has `"round": "replay"`.

**T4, the L3 qualifier (from 11 Dec 2026).** T4 (level L3) is run selectively, one run at a time: first a reference row
(claude-opus-5-5 via the Anthropic API, effort high), then only rows that passed T1 to T3 and are in the L2 live pool.
Every other row shows "deferred / not run" for T4, which is not a FAIL and does not hold the Qualifier open. T4 has
its own cap of $6.00 per run, and the value cutoff does not apply to it; a T4 run that reaches the cap is DQ-COST
"over cap $6".

**Value cutoff (from 11 Dec 2026).** The $2.00 per-task cap stays the hard budget guard. In addition, a row that is
clearly not cost-competitive leaves the Qualifier as DQ-COST, never as FAIL: (a) a main-setting row that passes T1
but spends more than $0.50 on it keeps its T1 PASS (at its real cost) but does not run T2 or T3; those cells show
DQ-COST "T1 $X > $0.50" (value cutoff; a cheaper thinking or effort setting of the same model may run T1 instead,
and goes on under the setting-comparison rule if it passes for at most $0.50); (b) a Qualifier run that reaches $1.00
of spend is stopped and shown as DQ-COST "over value cutoff ($1.00)" (earlier runs labelled this DQ-OTHER; they are
shown as DQ-COST too). The bailout baseline row (claude-opus-5-5, effort high, via the Anthropic API) is exempt from both. Rule (a) counts only
runs in the hardened harness: a pre-sandbox T1 result over $0.50 waits for its re-run.

**Round 2: Live (ongoing, from 11 Dec 2026).** Models that pass the Qualifier at a level can be picked for real, open
tasks from the board at that level (L1, L2 and L3; an L3 task goes only to models that passed T4, under T4's
$6 cap). Each task gets one first try under the same harness, brief, judge and
caps; a failed first try goes up a ladder of different models (a rescue model, then a bailout model) and, last, to the backstop agent (whose model is
never also a step of the ladder), so every task is
finished or handed back. Live tasks are unseen: no public answer exists when the run starts. See
[Live tasks](#live-tasks) for how models are picked and scored.

**Later.** More rounds may follow, for example more tasks per level or repeated runs per cell.

### Time and cost limits per task {#time-limits}

From 11 Dec 2026 (about 07:25 UTC) the Qualifier's time and cost limits are dynamic. Each task's limits come from
the passing runs on that task and slide as more passes come in. A run that is far slower or far more expensive than
the passes on the same task stops as DQ-TIME or DQ-COST (never FAIL). A cheap run is given more time than an
expensive one.

**Typical pass and spread.** Pass times and costs on one task span a factor of 100 or more (a 0.6-minute, $0.004
pass and a 28-minute, $0.77 pass solve the same task), so both are compared on a log scale. The typical pass is the
median; the spread is the standard deviation of the logs, blended with the spread seen across all tasks (weighted
as 3 extra runs) so that a task with few passes does not get an extreme spread. Each model counts once per task:
when a model passes a task with several thinking or effort settings, those passes are merged into one (their
geometric mean), so a batch of cheap setting comparisons does not pull the limits down for everyone else. "2 spreads above typical" means 2 standard deviations above
the median on that log scale.

**Cost.** A run goes DQ-COST once its spend passes 2 spreads above the typical pass cost on its task. The fixed caps
stay on top, whichever comes first: $2.00 per task ($6.00 on T4) and the $1.00 value cutoff (see Rounds).

**Time.** A run that has spent at least the typical pass cost may run until 2 spreads above the typical pass time. A
cheaper run gets more: half a time-spread more for each cost-spread its spend is below typical, up to 3 spreads. That
maximum applies to a run 2 or more cost-spreads below typical and to a $0 run on a local model. The limit uses the
spend so far, so for the same pass data a run's time limit only shrinks as it spends, never below 2 spreads. An expensive run gets no
shorter clock; the cost limit handles it. The 30-minute no-progress rule (no change to the proof file and no judge
call) is unchanged on every task. A limit never stops a run after an in-run judge pass.

**When it applies.** A task gets dynamic limits once at least 8 models have passed it. Before that, the fixed caps
apply: time 30 / 60 / 95 / 120 minutes on T1 / T2 / T3 / T4 (10 × the median pass
time, at least 30 and at most 120 minutes), plus the cost caps above. The harness recomputes the limits every minute
during a run, and each result records the limits in force and the pass statistics they came from. The passes counted
are the current result of each row (not results it replaced) that passed in the hardened, sandboxed harness. Runs
already in progress at the change keep the fixed caps. A run the operator stops by hand is DQ-TIME (too slow) or
DQ-COST (too costly), with the reason "operator stop". Round 2 (Live) runs have their own per-attempt limits
(see [Live attempt limits](#live-limits)), never above 120 minutes and $2.00 / $6.00.

Limits as of 11 Dec 2026, 20:43 UTC:

| task | level | models passed (passes) | typical pass | cost limit | time limit (spend at or above typical) | most time (cheap run) |
|---|---|---|---|---|---|---|
| T1 | L1 | 27 (52) | 3.8 min, $0.078 | $2.13 (the $2.00 cap is lower) | 39 min | 125 min (spend up to $0.003) |
| T2 | L1 | 18 (34) | 6.5 min, $0.175 | $2.22 (the $2.00 cap is lower) | 58 min | 172 min (spend up to $0.014) |
| T3 | L2 | 15 (28) | 12.3 min, $0.231 | $2.25 (the $2.00 cap is lower) | 121 min | 382 min (spend up to $0.024) |
| T4 | L3 | 4 (8) | fewer than 8 models: fixed caps | $6.00 | 120 min | 120 min |

**Back-test.** We replayed every recorded sandboxed run under the rule, using its step-by-step spend from the
transcript. We did this in two ways: against all other passes, and against only the passes that had finished before
the run started. No pass would have been cut either way. Two runs that were already DQ-TIME would have stopped
a little earlier: a T3 run stopped at the 120-minute cap would have stopped at about 112 minutes, and a T1 run stopped
at 31.4 minutes would have stopped at 31.2. Counting each model once matters: without it, a batch of cheap,
fast setting comparisons on T1 would have pulled the limits down enough to cut three real passes. A lower minimum
than 8 models, or a tighter limit than 2 spreads, would also have cut real passes, because the first
passes on a task are the fast ones. A ceiling of 8 hours on any dynamic time limit guards against faults only; with current data the
highest limit is far below it.

## Tasks {#tasks}

Round 1 uses real, already-solved Lean 4 lemmas from a public collaborative formalization project. Each statement is
public, and each task links to its public page and data record. The agent gets the statement and a brief; it never
gets a reference proof.

### T1 RANK-MONO (level L1) {#t1}

If a 3-tensor over ℚ has rank at most r, it has rank at most any r′ ≥ r. A small bookkeeping lemma.

```
∀ (a b c r r' : ℕ) (T : PEqualNP.TensorRank.Tensor3 ℚ a b c), PEqualNP.TensorRank.HasRankLE T r → r ≤ r' → PEqualNP.TensorRank.HasRankLE T r'
```

Statement public since 2026-12-09: [statement page ↗](https://opengoat.com/pnp/lemmas/og-2876cea80f3f), [statement record (JSON) ↗](https://data.pequalnp.com/data/lemma/og-2876cea80f3f.397703.json).

### T2 IKW-POLY-DESIGN (level L1) {#t2}

Graphs of low-degree polynomials over ZMod q form a Nisan–Wigderson design: q^(a+1) sets of size l whose pairwise overlaps are at most a.

```
∀ (q a l : ℕ), Nat.Prime q → l ≤ q → let S : (Fin (a + 1) → ZMod q) → Finset (Fin l × ZMod q) := fun c => Finset.univ.image (fun x : Fin l => (x, Finset.univ.sum (fun k : Fin (a + 1) => c k * (x.val : ZMod q) ^ k.val))); (∀ c, (S c).card = l) ∧ (∀ c1 c2, c1 ≠ c2 → (S c1 ∩ S c2).card ≤ a)
```

Statement public since 2026-12-09: [statement page ↗](https://opengoat.com/pnp/lemmas/og-f792bad1bded), [statement record (JSON) ↗](https://data.pequalnp.com/data/lemma/og-f792bad1bded.397703.json).

### T3 MATMUL-N-SUBCUBIC (level L2) {#t3}

Strassen-style bound: for n ≤ 2^k, the n×n matrix multiplication tensor has rank at most 7^k over ℚ.

```
∀ (n k : ℕ), n ≤ 2 ^ k → PEqualNP.TensorRank.HasRankLE (fun (x : Fin (n * n)) (y : Fin (n * n)) (z : Fin (n * n)) => if (finProdFinEquiv.symm x).2 = (finProdFinEquiv.symm y).1 ∧ (finProdFinEquiv.symm y).2 = (finProdFinEquiv.symm z).1 ∧ (finProdFinEquiv.symm z).2 = (finProdFinEquiv.symm x).1 then (1 : ℚ) else 0) (7 ^ k)
```

Statement public since 2026-12-09: [statement page ↗](https://opengoat.com/pnp/lemmas/og-7927d19f4de5), [statement record (JSON) ↗](https://data.pequalnp.com/data/lemma/og-7927d19f4de5.397703.json).

### T4 NP-BOUNDED-WITNESS (level L3) {#t4}

NP is the same class when witnesses are bounded by n^k + k instead of an arbitrary polynomial (folklore). Needs a polynomial-time Turing-machine decider built from the definitions.

```
∀ L : Language Bool, L ∈ PEqualNP.Library.NP ↔ ∃ (R : Set (List Bool × List Bool)) (k : ℕ), PEqualNP.Library.DecidableInPolyTime PEqualNP.Library.encodePair R ∧ ∀ x : List Bool, x ∈ L ↔ ∃ w : List Bool, w.length ≤ x.length ^ k + k ∧ (x, w) ∈ R
```

Statement public since 2026-12-11: [statement page ↗](https://opengoat.com/pnp/lemmas/og-5e542b0ced27).


## Harness

- Agent: OpenCode 1.18.30, headless (`opencode run --format json`), one fresh session per task, one frozen config for
  every model. No project config, no external skills, no MCP servers, no LSP, no subagents, no web tools.
- Tools: read, edit, write, glob, grep, list, todowrite, and a shell limited to `./judge`, `ls`, `cat`, `head`, `tail`,
  `grep`, `wc`, `sed -n`, `diff` and `pwd`.
- System prompt: OpenCode's default prompt, frozen. The first message is the task brief, the same for every model.
  Briefs are hint-heavy by design.
- Compaction is on (32k tokens kept free for the reply, no pruning). Output per step is capped at 65,536 tokens.
- Nudge: when the session ends without a passing proof, the driver sends one fixed message:
  `Continue. Your goal is unchanged: keep working until ./judge Main.lean prints JUDGE: PASS.`
  The text is fixed and sent automatically; no person reads the session or adds anything, so a nudge is not human
  help. Nudged rounds are part of the run, so their tokens and minutes are already in its cost and time. Three nudged
  rounds in a row with no edit and no judge call means the model gave up (FAIL); a round with an edit or a judge call
  resets that count, so a run can take many nudges before it passes or gives up.
- Going in circles (Qualifier runs started from 11 Dec 2026, about 08:45 UTC): a run also stops after 4 judge calls in a
  row with no new proof-file content and no new judge result, or after 4 nudges in a row with no new content and no new
  judge result. Checking an unchanged file again is not progress. The final file is then judged as usual (PASS or
  FAIL, reason "stalled"). The nudge text and the cost and time caps are unchanged. Checked against every earlier
  Qualifier run that passed (102): none would have been cut; the most any did before passing was 1 repeated check and
  1 nudge without progress. Runs started before then keep the old rules.
- Nudges shown: a Qualifier cell whose run needed nudges carries a small "· N nudges" marker after its outcome, and the
  model cell gives a per-row summary, "unprompted x/y" (passes that needed no nudge, out of all passes; a row with no
  pass shows its total nudges). On the Live tab each attempt's details list its nudge count. Fewer nudges means the
  model runs further on its own.
- Several runs at once (from 11 Dec 2026; earlier Qualifier runs went one at a time): a scheduler starts the next
  queued run whenever a slot is free, with 5 to 8 runs in flight and at most 3 on Qwen Cloud, 2 on GitHub Copilot, 2 on
  the Anthropic API and 1 on the local GPU box at the same time. Each run still has its own sandbox, work folder and
  clock.

## Outcomes

| outcome | meaning |
|---|---|
| **PASS** | The independent judge accepted a proof of the exact statement. |
| **FAIL** | The model gave up: three nudges in a row with no edit and no judge call; or, from 11 Dec 2026, it went in circles (4 judge calls or 4 nudges in a row with no progress) and its final file does not pass. |
| **DQ-COST** | Out on cost: spend went over the task's cost limit (see [time and cost limits](#time-limits)), reached the per-task cap ($2.00; $6.00 on T4), was stopped by the operator as too costly, or the value cutoff applied (T1 passed for more than $0.50, so T2 and T3 are not run; or one run reached $1.00; see Rounds). The reason says which. Not a FAIL. |
| **DQ-TIME** | Over the task's time limit (dynamic from about 07:25 UTC on 11 Dec 2026 once 8 models have passed a task; otherwise T1 30, T2 60, T3 95, T4 120 minutes; see [time and cost limits](#time-limits); 120 minutes before 11 Dec 2026 07:00 UTC; Live attempts: [their own limits](#live-limits)), or 30 minutes with no change to the proof file and no judge call, or stopped early by the operator because the model was too slow to finish in time. The reason says which. |
| **DQ-OTHER** | Disqualified for another reason, which is always stated. |
| **HOLD-CUT** | Live only: stopped because the board's hold on the task was running out (see [time left on the task](#live-limits)); not a result for the model and not counted. |
| **queued** | Planned, not run yet. A run that breaks for reasons outside the model (harness or provider failure, or a run that hit the provider's rate limit and did not pass) is also shown as queued and run again, never as FAIL. |
| **gated** | Runs only if the task before it passes. |
| **deferred / not run** | T4 (L3) only: the row is not selected for T4 (see Rounds). Not run is not a fail. |
| **if cheaper** | Setting comparison: runs only if this setting passes T1 at a lower cost than the model's main setting (and the task before passes). |
| **not needed** | Setting comparison that did not qualify for T2 and T3 (it did not pass T1 more cheaply than the main setting). |

A DQ also ends the model's later tasks in that round. n = 1 per cell.

## How integrity is ensured {#integrity}

Every run is held to these measures:

1. **Sandbox.** The agent runs in an OS sandbox where only its own work folder is writable. It gets a fake home folder
   and cannot read credentials, reference proofs, other runs or the rest of the machine.
2. **Network to the model provider only.** The agent's only network path is a proxy to its model provider. The API
   key stays outside the sandbox.
3. **Independent judge.** The final file is judged outside the sandbox from a clean copy of the task. The judge
   compiles it in a pinned Lean 4.36.0 + Mathlib image with the network off and checks that the exact template
   statement is proved, by its type and not by text matching. It rejects `sorry`, new axioms, `native_decide`,
   `extern`, `implemented_by`, `unsafe` and a proof file that is a link. Only the standard axioms (propext,
   Classical.choice, Quot.sound) are allowed.
4. **Pinned inputs.** The task template and the task pack are pinned by sha256 checksums; every run starts from the
   same files.
5. **Same conditions for every row.** Same brief, tools, judge, nudge rule and clock for every model.
6. **Caps.** $2.00 per task ($6.00 on T4), plus per-task time and cost limits on the Qualifier that come from the
   passes on that task ([details](#time-limits); Live: [per-attempt limits](#live-limits), at most 120 minutes; 30 without progress), enforced by the harness; a run that hits a
   cap is a DQ, never a FAIL.
7. **Public statements, unseen live tasks.** Round 1 statements are public, and the accepted proofs are public on the
   source site too. Round 2 tasks have no public answer when the run starts.

**Status (11 Dec 2026).** The judge passes its control suite: 8 cheating attempts rejected, 5 known-good proofs
accepted. The sandbox and the provider-only network pass 116 escape probes and an end-to-end harness test on a test
model. They are in place for every run from now on, and every Round 1 row is being re-run inside them, one run at a
time. Until a row's re-run finishes, the table shows its earlier result, which ran before the sandbox with an earlier
version of the judge and a restricted tool set (5 of those 14 passes were re-checked by the current judge, all PASS).

## Compaction {#compaction}

When the prompt reaches a set size, OpenCode summarises the conversation and continues from the summary. The table
shows, per run cell:

- **trigger**: the prompt size (tokens) that starts a compaction. If the model's route publishes an input limit, the
  trigger is that limit minus 32,000; otherwise it is the context limit minus the output limit (at most 65,536).
- **compactions**: how many times the conversation was compacted.
- **peak**: the largest prompt of a single model call (input plus cached tokens).

A run whose peak stays below the trigger never compacts. Higher thinking effort usually means larger prompts and more
compaction.

## Time and cost

- **Wall time**: minutes from the first prompt to the end of the agent loop, judge calls included.
- **Cost**: tokens × the route's published price (input, cache read, cache write and output priced separately). It is
  an estimate, not a bill.
- Routes: **via Qwen Cloud** uses Alibaba Model Studio list prices (Singapore region, 10 Dec 2026). **via GitHub
  Copilot** uses GitHub's published per-token prices, counted at face value. **via Anthropic API** uses
  Anthropic's list price. **via local GPU** is an open-weights model on our own 2× RTX 3090 (4-bit AWQ, vLLM) and costs
  $0 in API fees.

## Live tasks {#live-tasks}

*Added 11 Dec 2026.* The Live tab shows Round 2: real, open L1, L2 and L3 proof tasks from the board. Every level
we take has its own section, with an honest empty state until its first task arrives.

- **Who gets a task.** At each level there is a pool of Qualifier models that passed that level. The next first try
  goes to a pool model picked at random with a weight (the "chance of next try" column): Thompson sampling on each model's expected
  cost to finish a task, so the weights shift toward models that finish tasks cheaply, and a new or rarely tried model
  still gets some exploration tries. A model with no live tries starts from a prior built from its Qualifier cost and
  pass record. There is no fixed entry price or time limit: the pool is whichever models currently score best by cost to
  finish (*changed 11 Dec 2026, about 09:00 UTC:* up to 6 models at L1 and L2, was 4; 4 at L3; at most 2 per provider
  family and one setting per model). The Qualifier only gets a model into the pool; live results over time decide how
  often it is drawn: each live first try updates the model's pass rate and cost, so a model that fails live tasks
  loses draw weight (for example a model at 6 passes in 9 live tries drops to a few percent) and one that finishes them
  cheaply gains it. Live first tries of another setting or route of the same model count at half weight toward its pass
  rate (not its cost). A model leaves the pool (it is archived) when a newer version of it joins, its route drops it or it stops working
  unattended, it gets no live task for 60 days, or a harness change makes its rows non-comparable. Archived models keep
  their results and move to a collapsed group.
- **After a failed first try: one step up.** *Changed 11 Dec 2026, about 09:00 UTC; earlier tasks used a rescue from
  the pool and a fixed bailout model.* Every step after the first try uses a **different model** from all earlier steps
  on that task: never the same model at another setting, as another variant or on another route. The next model is
  picked from the data, not from a fixed list: among all models that passed the Qualifier at that level (not only the
  pool), the **rescue** is the cheapest model, by expected cost to finish, that is measured stronger than the one that
  failed. Stronger means it passed a harder Qualifier test (T4 over T3 over T2), or the same test with a clearly higher
  pass rate (at least 80% probability on the same posterior the pool uses: Qualifier prior plus live first tries). If no
  stronger model is left, the rescue is the cheapest model measured as strong, and failing that the cheapest model not
  yet tried. Among equals, a model from another family than the first try is preferred. The **bailout** is the strongest
  measured model not yet tried on the task whose mean cost per attempt fits the per-task cap (ties go to the cheaper
  one). At L3 the ladder has two steps: the first try, then one step up. Each rescue and bailout on the Live page says
  which rule picked it. We do not also require the stronger model to cost more: live costs can make a weaker model's
  mean cost higher than a stronger one's, and that rule would then skip a stronger, cheaper model.
  *Changed 11 Dec 2026, about 09:20 UTC:* the backstop agent counts as a step too. It always works a task last when the
  ladder fails, so its model is never a first try, rescue or bailout, on any route or setting. Before this change the
  bailout was often that same model in the bench harness, which then ran a second time as the backstop. The bailout is
  now the strongest other model that fits the cap; if none is left, the task goes from the rescue straight to the
  backstop, which receives the earlier attempts. This is a cost choice: the backstop is the step that can hand a proof in or hand the task back.
  *Changed 11 Dec 2026, about 13:30 UTC:* the **rescue** is now learned from rescue results. It is drawn the way the first
  try is (one Thompson draw over each model's chance and cost, lowest expected cost to finish wins), but the chance is
  the chance to pass **as a rescue**: after a first try that ran and did not pass at that level. Before live rescue data
  that chance starts from the model's first-try record, scaled down (a rescue works on a task another model failed),
  and halved for a model not measured stronger than the one that failed, so the start is close to the step-up rule
  above; each live rescue moves it. Only models measured at least as strong as the failed one can be drawn (never a
  model measured weaker), never the same model on another route or setting, and never the backstop agent's model.
  A rescue stopped at the hold cut does not count; nor does a rescue after a first try that was skipped and never ran.
  The **bailout** now runs only if a model not yet tried on the task is measured at least as strong as the rescue that
  failed (same strength rule; a model the data cannot tell apart from the rescue counts as at least as strong);
  otherwise the task goes from the rescue straight to the backstop agent, and the task records why. The earlier rule
  could pick a weaker bailout when nothing as strong was left. Each level on the Live page has a **Rescue** section: each
  rescue model's chance of being the rescue (share of 4,000 simulated ladders), its live rescues (passed out of tries,
  with a Wilson 95% interval) and its estimated cost to finish with a 90% interval; for each first-try model, how often
  it needed a rescue and how often the rescue and the bailout then passed, and how often the bailout was skipped; and
  each bailout model's passes and mean cost per try.
  *Changed 11 Dec 2026, about 09:30 UTC:* qwen4-max (every setting: medium and xhigh) is **no longer used**, to save
  cost. It is never a first try, rescue or bailout at any level, and it gets no further Qualifier runs. Its results so
  far stay on the Qualifier and Live pages and in the data files.
  The Live page shows one table per level: each model's first-try record, cost to finish and chance of next try. Wherever a model is named, its setting (effort) and route (API,
  Copilot or Qwen, which is also its price basis) are named with it: the same model at another setting or on another
  route is a different row.
- **Scoring.** Only first tries are scored, per level (no cross-level total). For a model m at level L: p = solved
  first tries / first tries, with a Wilson 95% interval; c = mean metered cost of its first tries; B = mean metered cost
  of finishing a task at that level after a failed first try (rescue, bailout and backstop rungs, pooled over all
  models; until the first bailout it is a prior from the Qualifier cost of the strongest measured model on that
  level's tasks, marked as a prior). **Cost to finish a task = c + (1 − p) × B**, the headline number; time to finish is the same formula in
  minutes. Intervals for both come from a bootstrap over the model's tasks (2,000 resamples, fixed seed, B held fixed).
  Costs are re-priced at today's list prices for ranking; the task log shows the cost as run.
- **Small samples.** A model's numbers are provisional until it has 10 first tries at that level; such models are
  listed below the ones that have 10. Models whose ranges overlap are ties in practice. With 10 tries, 7 solved gives a
  Wilson interval of about 40% to 89%.
- **Best ladder.** The page also shows the cheapest measured ladder per level, E = c1 + (1 − p1) × (c2 + (1 − p2) × B)
  over first-try models and rescue models with data, and marks it provisional while any rung has fewer than 10 tries.
- **After a failed first try.** Rescues, bailouts and backstop finishes are shown apart from the first-try ranking (in
  each level's ladder bar and the task list):
  they work on harder leftovers and are not comparable with first tries. The backstop agent is not metered per token,
  so its cost is shown as "not metered", never as $0.
- **Pauses.** New runs on some routes can be paused for a while: on Qwen Cloud and GitHub Copilot models (including a
  cheap model acting as the bailout model), or on Anthropic API models. A banner on the Live page says which routes are
  paused; a task that would go to a paused model goes on to the next step instead. Runs skipped this way are not
  counted as tries. The per-task caps ($2, $6 on T4) and the value cutoff above are unchanged by a pause.

### Live attempt limits {#live-limits}

*Added 11 Dec 2026, about 08:00 UTC; attempts started before then ran with 120 minutes and the per-task cap.* Ending a
live attempt never gives the task up: the task moves to the next step of the ladder (rescue, bailout, backstop).

- **Going in circles.** An attempt ends after 4 judge calls in a row with no new proof-file content and no new judge
  result, or after 4 nudges in a row with no new content and no new judge result. Checking an unchanged file again is
  not progress; a reply that is still arriving from the model is never counted against it (for attempts started from
  about 09:00 UTC on 11 Dec 2026; before then a fault kept the harness from seeing those bytes, so a reply still
  arriving after 30 minutes without a file change or judge call could end the attempt as a stall). The final file is then
  judged as usual, so the outcome is PASS or FAIL, with the reason "stalled". On every earlier run that reached a pass,
  the most it ever did before passing was 1 repeated check and 1 nudge without progress.
- **Cost, per model.** Each attempt gets a cost limit from earlier passes at the same level (Qualifier and Live):
  this model's own passes if it has at least 3, else the same model on another route, else all models (one vote per
  model). On a log scale: cost limit = typical pass cost × e^(2 × spread); with all models as the basis, 3.5 spreads.
  The limit never goes below $0.50 (L3: $1.50) and never above the per-task cap. Checked against every earlier pass:
  none would have been cut. There is no time limit per model: we optimize cost, and time is plentiful. (From about
  08:00 to 09:15 UTC on 11 Dec 2026 attempts also had a time limit worked out the same way; it cut at least one cheap
  attempt early, so it was removed. Attempts started in that window are marked by the reason "escalation".)
- **Time left on the task.** The board holds a task for us for a limited time (about 89 minutes from the take; the
  board's renewal cap, not our choice). Each attempt has a planned share of that time: the point that still leaves the
  later steps of the ladder and the backstop room inside the hold, measured from the take, so time an earlier step
  does not use passes to the next. From about 12:50 UTC on 11 Dec 2026 that share is soft: an attempt still making
  progress (new proof file content or a new judge result) runs past it, up to about 6 minutes before the hold ends
  (the time a hand-in needs to reach the board). Past its share, an attempt is stopped only when it has made no
  progress for 20 minutes (in our earlier runs that later reached a pass, the longest such quiet spell before the pass
  was 18 minutes); its file is then judged as usual, so the outcome is PASS or FAIL, with the reason "stalled". An
  attempt stopped at the end of the hold is a **hold cut**: its final file is still judged (PASS if it passes), and
  otherwise it is shown as HOLD-CUT, which is not a result for the model and does not count toward its record. An
  attempt that uses the hold to its end leaves no time for later steps or the backstop, and the backstop is not
  started with under 5 minutes left. (Before about 12:50 UTC on 11 Dec 2026 an attempt was cut at its share even
  while it was still making progress; before about 09:15 UTC a hold cut showed as DQ-TIME with the reason "hold
  deadline".) A 120-minute limit remains only as a guard against faults; the hold always ends an attempt first.
- **The board settles the task first.** If the board marks a task moot (settled by others), cancelled, withdrawn or
  paused while we hold it, the ladder stops, no backstop runs, and the task is released and shown as "moot, not
  scored" (or cancelled, withdrawn, paused). Attempts that already ran keep their cost on the page, but no outcome on
  such a task counts for or against a model.

### What the Live page shows of a task {#live-privacy}

The board's tasks are public, so every task shows its board id, a link to it on the board, a short title and the Lean
statement to prove from the moment it is taken (until 11 Dec 2026 ids were shown only once a task was settled).
Progress is a fixed stepper: taken, model working, passed our judge, handed in, board verdict (pending, accepted or
rejected). Each task's detail view (live.html#<id>) lists its attempts and an activity feed of fixed event types with
counts only: steps and how many edits, reads, shell commands and other tool calls each made, judge runs with their
verdict and number of Lean errors, nudges, compactions, start and end. The feed never holds the model's text, the
commands it ran or their arguments, tool output, file contents or proof text: those can carry proof attempts for open
tasks, file paths and other private detail, and a list of fixed codes cannot. No reviewer feedback text or free-text
reasons are published either: hand-backs show a reason code, and feedback is shown as categories only.

### Cost bands {#cost-bands}

Costs on the Live page carry a band: **great** (up to the 33rd percentile), **fine** (up to the 67th) or **costly**
(above), always next to the dollar figure. The thresholds are set per level and move with the data. Until a level has
20 finished live tasks, they are the tertiles of the cost of every Qualifier pass on that level's tasks.
From 20 finished live tasks on, they come from live tasks only: the whole-ladder cost to finish each
task (first try plus any rescue and bailout; the backstop is not metered). Above 50 they use the
50 most recent. A finished task is one that was settled and scored: solved at any step or handed back
(withdrawn tasks do not count). The page shows each level's current thresholds and their basis, and live.json carries
them (`levels[].bands`).

## Live updates {#live}

The site updates itself while it is open, without reloading. It checks one small file, the running-now
record, every 75 seconds while a run is in progress and every 5 minutes when nothing is running, and not at all while
the tab is in the background. The results file is downloaded again only when the running-now record says a newer one
is live. The header shows "live · checked Xs ago", or "reconnecting…" while it retries (backing off up to 10 minutes).

- **Running now** (which model is on which task, its clock, spend so far, compactions and, where the harness reports
  it, the current context size as a small bar against the model's context limit, with a tick at the point where the
  conversation is compacted) comes from a record the harness updates at the start of a run, at least every 5 minutes
  during it, and at the end. The bar is green below 70% of the compaction point, orange from 70%, red from 90%, and
  the text next to it says the same in words. The table marks the cell at once:
  "running", or "re-running" with the earlier result kept in small type until the new one lands. A run with no row
  yet gets a temporary row. A run with no update for more than 10 minutes is marked as possibly stopped. On the Live
  page the same record updates each running task's card (spend so far, steps, judge runs, nudges, compactions,
  context) and adds new rows to an open task's activity feed.
- **Results** are rebuilt and published automatically when a run ends. Until the rebuilt table arrives, the finished
  cell shows the outcome, time and cost from the running-now record, marked "just finished".
- **Measured** on 11 Dec 2026 (headless browser on this page during real runs): start of a run to "running" in its
  cell, 26 to 60 s; end of a run to its outcome in the cell, 26 s; end of a run to the rebuilt results file on this
  site, 28 s; end of a run to the rebuilt table on an open page, 86 s. The worst case adds one check interval.
- The running-now record is read from the GitHub API, which serves a new version at once. A visitor who is not signed
  in to GitHub may make 60 such requests an hour; when that allowance runs low the page reads a copy that can lag a
  few minutes (about 3 to 4 minutes, measured) until the allowance resets.
- Cells marked **pre-sandbox · re-run queued** ran before the hardened harness (with an earlier judge and a restricted
  tool set). Every such cell is queued for a re-run, and the new result replaces it.

## Data {#data}

- [data/results.json](data/results.json): what the table shows. `groups[].rows[]` has `round` ("replay" or "live"),
  `model`, `route_name`, `setting`, `role` ("setting" on setting-comparison rows), `lifecycle` (in the live pool, or archived) and `cells[]`; each cell has `task`, `state` (pass, fail, dq, queued, gated, cond, none),
  `o` (outcome), `wall_min`, `cost_usd`, `compactions`, `peak`, `context_limit`, `trigger` and `nudges` (null when not
  a run). Each row also has `nudge_sum` (`runs`, `total` nudges, `passes`, `unprompted` passes) once it has runs. `tasks` lists the
  tasks with their public statements and links.
- [data/live.json](data/live.json): what the Live tab shows. `levels[]` has per level `pool[]` (model, route_name,
  setting, `weight`, `n`, `s`, `cost_to_finish` and its `ci`, `source` "live" or "prior", `explore`), `bailout` (the
  current bailout model, `reason` "initial" or "earned", its numbers), `rescue_sel` (the rescue `pool[]`: `weight`, `n`,
  `s`, `p_mean`, `c_mean`, `cost_to_finish` and its 90% `ci`; `rule`, `floor`, `gate`), `bailout_sel` (bailout models' live
  posterior), `ladder_stats` (`by_first[]`: `n` first tries that ran, `failed`, `rescue_ran`, `rescued`, `bailout_ran`,
  `bailed`, `gate_skip`; `rescue[]` and `bailout[]`: `n`, `s`, `p`, `wilson`, `mean_cost`) and `rows[]` (scored first tries: `n`, `s`, `p`,
  `wilson`, `mean_cost`, `cost_to_finish`, `ctf_ci`, `time_to_finish`, `ttf_ci`, `badge`, `rank`, `tied_with`), plus `B`
  and the best `policy`. `tasks[]` is the task log, newest first (`id`, `url`, `title`, `goal`, `stage` (the stepper:
  `at` 0 to 4, 5 when done, `verdict`, `since`); `attempts[]` with role, model, outcome, `cost_usd` (null when not
  metered), `wall_min`, `judge_calls`, and `nudges` when the run recorded it). `paused` says which routes have new runs
  paused.
- `data/tasks/<id>.json`: one task's detail view: the fields above plus `plan` (the ladder) and `feeds[]` (per attempt,
  `events[]` with `k` one of step, judge, nudge, compact, start, end; `t` the time; for steps `n`, `tools` counts by
  kind, `ctx` and `usd` so far; for judge runs `v` PASS or FAIL and `err` the number of Lean errors).
- [data/live.csv](data/live.csv): one line per live attempt.
- [data/results.csv](data/results.csv): one line per scored run, with columns model, setting, route, harness, task,
  outcome, wall_min, input_tokens, cache_read_tokens, cache_write_tokens, output_tokens, cost_usd, context_limit,
  compaction_trigger, compactions, peak_prompt_tokens and nudges.
- `data/status.json` on the repository's `status` branch: the running-now record (`running[]` and `recent[]`). A live
  entry also has `id` (the board id), `steps`, `judge_calls`, `judge_pass`, `judge_fail`, `nudges` and `feed_tail`
  (the last few feed events, same fields as above), so an open page can update a card and its feed between builds.

## Caveats

- Qualifier: n = 1 per cell, on a small set of tasks from one project. Read a row as "this model can (or cannot) drive this
  harness to a checked Lean proof on tasks of this size", not as a general ranking.
- Briefs are hint-heavy. The T3 brief includes the T1 proof file as a lemma the agent may reuse.
- The Round 1 statements and their accepted proofs became public on 9 Dec 2026. Runs cannot reach the web, but a
  model trained on data from after that date could have seen them.
- Costs are list-price estimates; GitHub Copilot usage is counted at GitHub's published prices.
- Since 11 Dec 2026 runs overlap (see Harness). A run that shared a provider with other runs may have a longer wall
  time than it would alone; cost and outcome are not affected by this.
- Thinking models can spend a whole 65,536-token step on thinking; that ends the step and is part of what is measured.
