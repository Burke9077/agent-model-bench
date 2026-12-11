# Method and caveats

This page compares LLMs, from cheap to frontier, as drivers of one coding agent on real Lean 4 proof tasks. Every
model gets the same agent harness, the same prompt, the same tools and the same judge. A cell records whether the agent
produced a checked proof, how long it took, and what it cost.

Results page: [index.html](index.html) · data: [data/results.csv](data/results.csv)

## Harness

- Agent: OpenCode 1.18.30, headless (`opencode run --format json`), one fresh session per task, one frozen config for
  every model ("bench cfg"). No project config, no external skills, no MCP, no LSP, no subagents, no web.
- Tools: read, edit, write, glob, grep, list, todowrite, and a bash tool limited to `./judge`, ls, cat, head, tail, grep,
  wc, `sed -n`, diff and pwd. The agent works in its own folder.
- System prompt: OpenCode's default prompt, frozen. The first message is a task brief (the same for every model).
  Briefs are hint-heavy by design. The 7927 brief includes `RankMono.lean`, which is the proof of task 2876, as a
  lemma the agent may reuse.
- Compaction on (reserve 32k, no prune). Output per step is capped at 65,536 tokens for every run.
- Nudge: when the session ends without a passing proof, the driver sends one fixed message:
  `Continue. Your goal is unchanged: keep working until ./judge Main.lean prints JUDGE: PASS.`
  Three nudged rounds in a row with no edit and no judge call means the agent gave up (FAIL).
- One run at a time on the machine; host load is sampled every 30 s.

## Tasks

Three real, already-solved Lean 4 lemmas from a public collaborative formalization project. The exact statements are
public (links below); the reference proofs have never been published as text.

| id | level | title | public statement |
|---|---|---|---|
| 2876cea80f3f | L1 (tiny) | RANK-MONO: a rank bound r for a tensor gives every larger bound r' | [JSON](https://data.pequalnp.com/data/lemma/og-2876cea80f3f.397703.json) |
| f792bad1bded | L1 | IKW-POLY-DESIGN: explicit Nisan-Wigderson polynomial design over ZMod q | [JSON](https://data.pequalnp.com/data/lemma/og-f792bad1bded.397703.json) |
| 7927d19f4de5 | L2 | MATMUL-N-SUBCUBIC: for n <= 2^k the <n,n,n> matrix product tensor has rank at most 7^k over Q (Strassen) | [JSON](https://data.pequalnp.com/data/lemma/og-7927d19f4de5.397703.json) |

Reference proof sizes: 11, 72 and 94 lines. The statements became public on 2026-12-09, 1 to 1.5 days before the first
runs (2026-12-10), so they cannot be in any released model's training data.

## Staging

A model runs a task only after passing the one before: T1 = 2876, T2 = f792 (if T1 passed), T3 = 7927 (if T2 passed).
Stage 2 runs in order of measured T1 cost, cheapest first; models whose T1 cost x 3 would exceed the per-run cap go last.
Some setting variants (thinking off, a small thinking budget, other reasoning-effort levels, 64K context) run T1 only,
as pairs against the model's primary setting. n = 1 per cell.

## Judge

The agent calls `./judge Main.lean`. It compiles the file in a pinned Lean image (Lean 4.36.0 + a fixed Mathlib
commit), network off, and prints the Lean output plus `JUDGE: PASS` or `FAIL <why>`. PASS means: no errors, no `sorry`,
the theorem statement verbatim, only the standard axioms (propext, Classical.choice, Quot.sound), and no
`native_decide` or new axioms. After each run the final file is re-judged from a clean copy of the task folder; a cell
is PASS only if both agree.

## Outcomes

- **PASS**: the agent's judge passed and the offline re-judge agrees.
- **FAIL**: the agent gave up (three empty nudged rounds).
- **UNKNOWN**: did not finish: stopped by the per-run cost cap, a harness failure or an operator stop. Not a pass or a
  fail; it gets re-run.
- **DQ**: dropped from later stages (glm-5.3, on cost and speed: T1 took $0.99 and 20 min).
- **VOID / ABORTED** (CSV only): runs spoiled by the harness or by the operator, archived and re-run; their cost still
  counts in the total spend.

## Time and cost

- **Time** = wall clock from the first prompt to the end of the agent loop, judge calls included.
- **Cost** = tokens x the provider's list price (input, cache read, cache write and output priced separately), an
  estimate and not a bill. Qwen Cloud rows use Alibaba Model Studio list prices (Singapore, 2026-12-10). GitHub Copilot
  rows use GitHub's published per-token prices, with credits counted at face value. The Anthropic API row uses
  Anthropic's list price. The local GPU row (2x RTX 3090, vLLM) costs $0 API.
- Per-run cap: $2.00 at list price. A capped run is UNKNOWN, never FAIL. The whole benchmark has a $40 budget.

## Integrity audit (2026-12-11)

- All bench runs: the starting files match the frozen checksums; final proofs contain no `sorry`, axiom,
  `native_decide`, `extern` or `unsafe` tricks; the file the judge passed is the final file; timings are consistent.
- Every PASS and FAIL cell was re-judged from a clean copy; 5 cells were also re-judged independently (all PASS,
  standard axioms only).
- Transcripts show no access outside each run's own folder and no copying.
- Memorization: statements public only since 2026-12-09; reference proofs never public; no model proof is near-verbatim
  to the reference or to any public file.

**Known holes, which no run used, being fixed before any new run:**
1. The bash tool's read commands (head, tail, grep, sed, diff, ls, wc) did not check paths, so in principle an agent
   could read outside its folder. The transcripts show none did.
2. The judge's statement check was a substring match, so a proof with the statement only inside a comment could pass.
   No run did this.

A replacement judge (statement checked by import, not by text) and a sandboxed shell are under test now; the queued
runs use them once their checks pass.

## Not comparable rows

The "Reference" section of the page holds earlier runs that did not use the bench harness. They are shown for context
and are being replaced:

- **Opus (earlier live agent run)**: a live agent run in Claude Code, not a replay. It started from a plan already
  written, had full filesystem access and a ~10 s direct judge; only its own slice is timed. Not comparable; cost not
  computed. Superseded by the queued `claude-opus-5.5` row, which runs in the bench harness through the Anthropic API.
- **Sonnet (effort high)**: a headless Claude Code replay with the same briefs and judge, timed to the first PASS rather
  than the end of the process. Partly comparable. Superseded by the queued `claude-sonnet-5.5` row (Copilot route,
  bench harness).
- **qwen4-max (effort xhigh) and qwen3.7-plus (thinking 8k)**: the same OpenCode binary and judge, but an earlier
  replay config (cp/mv/echo allowed, own context limits 983k/131k). The qwen3.7-plus 7927 UNKNOWN was an operator stop
  for cost. Struck through on the page; both are queued again on the bench harness with the same thinking settings.

## Caveats

Three tasks from one project are a small sample. Read a row as "this model can (or cannot) drive this harness to a
checked Lean proof on tasks of this size", not as a general ranking. Thinking models can spend a whole 65,536-token
step on thinking; that ends the step and is part of what is measured.
