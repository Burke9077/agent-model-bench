# Agent Model Bench: LLM coding agents on Lean 4 proofs

Cheap-to-frontier LLMs as the model behind one frozen coding agent, on real Lean 4 proof tasks: pass/fail, wall time,
cost.

**Site: https://burke9077.github.io/agent-model-bench/** (updates live while runs are going). Tabs: **Qualifier**
(can the model do the job?), **Live** (real open tasks from the board), **Method**.

Round 1 (Qualifier): solved replay tasks, one agent harness. Round 2 (Live, ongoing): real, open L1-L3 tasks from the
board, given to an adaptive pool of Qualifier models and ranked per level by cost to finish a task.

| file | what |
|---|---|
| `index.html` | the Qualifier page |
| `live.html` | the Live page: per-level pool, bailout model, rankings, task log |
| `METHOD.html` (`METHOD.md`) | method and caveats: rounds, tasks, harness, outcomes, integrity measures, compaction, cost basis, data formats |
| `data/results.json` | what the table shows (per row: round, model, route, setting; per cell: outcome, wall minutes, cost, compactions, peak prompt, trigger) |
| `data/results.csv` | one line per scored run, with token counts |
| `data/live.json` | what the Live page shows (per level: pool with selection weights, bailout model, scored rows with intervals; task log, ids only once settled) |
| `data/live.csv` | one line per live attempt |
| `results.png` | the results page as an image |
| `site.css`, `live.js`, `favicon.svg` | shared style, live refresh, icon |
| `status` branch, `data/status.json` | the running-now record (one commit, replaced on each update) |

Qualifier: n = 1 per cell. Live: small samples, shown with 95% intervals. Costs are list-price estimates.
