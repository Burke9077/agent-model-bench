# Agent model benchmark: Lean 4 proof tasks

Cheap-to-frontier LLMs on real Lean 4 proof tasks in one frozen agent harness: pass/fail, wall time, cost.

**Results page: https://burke9077.github.io/agent-model-bench/**

| file | what |
|---|---|
| `index.html` | the results page (rendered table) |
| `results.png` | the same page as an image |
| `data/results.csv` | one row per run: model, setting, route, harness, task, outcome, wall minutes, tokens, cost (USD, list price), comparability |
| `METHOD.md` | harness, tasks (with links to the public statements), judge, staging, cost basis, integrity audit, known holes, not-comparable rows |

The page is regenerated from the run ledger as new runs finish. n = 1 per cell; costs are list-price estimates.
