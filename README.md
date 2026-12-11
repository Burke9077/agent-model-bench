# Agent Model Bench: LLM coding agents on Lean 4 proofs

Cheap-to-frontier LLMs as the model behind one frozen coding agent, on real Lean 4 proof tasks: pass/fail, wall time,
cost.

**Results page: https://burke9077.github.io/agent-model-bench/** (updates live while runs are going)

Round 1: solved replay tasks, one agent harness. Round 2 (planned): live tasks from the board.

| file | what |
|---|---|
| `index.html` | the results page |
| `METHOD.html` (`METHOD.md`) | method and caveats: rounds, tasks, harness, outcomes, integrity measures, compaction, cost basis, data formats |
| `data/results.json` | what the table shows (per row: round, model, route, setting; per cell: outcome, wall minutes, cost, compactions, peak prompt, trigger) |
| `data/results.csv` | one line per scored run, with token counts |
| `results.png` | the results page as an image |
| `site.css`, `live.js`, `favicon.svg` | shared style, live refresh, icon |
| `status` branch, `data/status.json` | the running-now record (one commit, replaced on each update) |

n = 1 per cell; costs are list-price estimates.
