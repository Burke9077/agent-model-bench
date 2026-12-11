# Method and caveats

Agent Model Bench compares LLMs, from cheap to frontier, as the model behind one coding agent working on Lean 4 proof
tasks. Every model gets the same agent harness, the same brief, the same tools, the same judge and the same clock. A
cell records whether the agent produced a checked proof, how long it took and what it cost.

## Rounds {#rounds}

**Round 1: replay (in progress).** Every model gets the same already-solved tasks, gated in order: T1 (level L1), then
T2 (L1) if T1 passed, then T3 (L2) if T2 passed. All runs stay inside the cost and time caps below. Some extra settings
of a model (another thinking effort, thinking off, a small thinking budget, a 64k context) are setting comparisons,
shown under the model's main row: they run T1, and go on to T2 and T3 (with the same pass rule) only if they pass T1
at a lower T1 cost than the model's main setting; otherwise they stay at T1. Every row in the results table has `"round": "replay"`.

**Round 2: live tasks (planned, after Round 1).** Models that qualify on L1 and are good value get one real, open L1
task from the board. Cost-effective models that also pass the L2 replay task get an L2 task too. Each run records cost,
wall time and outcome under the same caps. If a model fails, the task goes to a model already known to handle that
level, and the run is recorded as FAIL. Live tasks are unseen: no public answer exists when the run starts. Round 2
rows will carry `"round": "live"`.

**Later.** More rounds may follow, for example more tasks per level or repeated runs per cell.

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
  Three nudged rounds in a row with no edit and no judge call means the model gave up (FAIL).
- One run at a time per machine.

## Outcomes

| outcome | meaning |
|---|---|
| **PASS** | The independent judge accepted a proof of the exact statement. |
| **FAIL** | The model gave up: three nudges in a row with no edit and no judge call. |
| **DQ-COST** | Spend reached the $2.00 per-task cap. Not a FAIL. |
| **DQ-TIME** | Over 120 minutes, or 30 minutes with no change to the proof file and no judge call. The reason says which. |
| **DQ-OTHER** | Disqualified for another reason, which is always stated. |
| **queued** | Planned, not run yet. A run that breaks for reasons outside the model (harness or provider failure) is also shown as queued and run again. |
| **gated** | Runs only if the task before it passes. |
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
6. **Caps.** $2.00 per task and 120 minutes per task (30 without progress), enforced by the harness; a run that hits a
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
  Copilot** uses GitHub's published per-token prices, with credits counted at face value. **via Anthropic API** uses
  Anthropic's list price. **via local GPU** is an open-weights model on our own 2× RTX 3090 (4-bit AWQ, vLLM) and costs
  $0 in API fees.

## Live updates {#live}

The results page updates itself while it is open, without reloading. It checks one small file, the running-now
record, every 60 seconds while a run is in progress and every 5 minutes when nothing is running, and not at all while
the tab is in the background. The results file is downloaded again only when the running-now record says a newer one
is live. The header shows "live · checked Xs ago", or "reconnecting…" while it retries (backing off up to 10 minutes).

- **Running now** (which model is on which task, its clock, spend so far, compactions and, where the harness reports
  it, the current context size as a small bar against the model's context limit, with a tick at the point where the
  conversation is compacted) comes from a record the harness updates at the start of a run, at least every 5 minutes
  during it, and at the end. The bar is green below 70% of the compaction point, orange from 70%, red from 90%, and
  the text next to it says the same in words. The table marks the cell at once:
  "running", or "re-running" with the earlier result kept in small type until the new one lands. A run with no row
  yet gets a temporary row. A run with no update for more than 10 minutes is marked as possibly stopped.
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
  `model`, `route_name`, `setting`, `role` ("setting" on setting-comparison rows) and `cells[]`; each cell has `task`, `state` (pass, fail, dq, queued, gated, cond, none),
  `o` (outcome), `wall_min`, `cost_usd`, `compactions`, `peak`, `context_limit` and `trigger`. `tasks` lists the
  tasks with their public statements and links.
- [data/results.csv](data/results.csv): one line per scored run, with columns model, setting, route, harness, task,
  outcome, wall_min, input_tokens, cache_read_tokens, cache_write_tokens, output_tokens, cost_usd, context_limit,
  compaction_trigger, compactions and peak_prompt_tokens.
- `data/status.json` on the repository's `status` branch: the running-now record (`running[]` and `recent[]`).

## Caveats

- n = 1 per cell, on a small set of tasks from one project. Read a row as "this model can (or cannot) drive this
  harness to a checked Lean proof on tasks of this size", not as a general ranking.
- Briefs are hint-heavy. The T3 brief includes the T1 proof file as a lemma the agent may reuse.
- The Round 1 statements and their accepted proofs became public on 9 Dec 2026. Runs cannot reach the web, but a
  model trained on data from after that date could have seen them.
- Costs are list-price estimates; GitHub Copilot credits are counted at face value.
- Thinking models can spend a whole 65,536-token step on thinking; that ends the step and is part of what is measured.
