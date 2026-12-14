# Preenche Vaga (English summary)

> Full documentation is in Portuguese: [README.MD](README.MD). This page summarizes the project for non-Portuguese readers.

**Live product (Node backend + frontend, fictional data, read-only):** https://preenche-vaga-demo.onrender.com (free tier: first visit may take ~50 s to wake up) · **Static demo:** https://mariajuliabat.github.io/preenche-vaga/ · **Architecture decisions:** [`docs/adr/`](docs/adr/README.md)

## The problem

Job seekers re-type the same data (name, contact, experience, education) dozens of times on different sites. I timed it myself: **15 min** for a new site, **7 min** for a site with saved data, plus **at least 10 min** to tailor a résumé to each job. That is **17 to 25 minutes per application**; at 10 applications a day, at least 2 hours. Public posts on r/brdev (Brazil's developer community) describe the same pain: hundreds of applications, very few replies, and the advice to tailor each résumé.

**With the robot** (measured on 2026-12-12, simulation mode): 1 application filled in 13 s, 3 in 28 s (about 9 s each). Small sample: an order of magnitude, not a guarantee.

## What it is

| Part | What it does | Can it submit? |
|---|---|---|
| **Chrome extension** (`content/`, `popup/`) | Stores the résumé in the browser and fills the open form on click. | **Never.** |
| **Pipeline** (`pipeline/`, Node.js CLI) | Finds jobs, builds a tailored PDF résumé per job, fills the form, logs to a spreadsheet. Deterministic, no LLM. | Only with `AUTO_SUBMIT=true` and outside `--dry-run`. |
| **Dashboard** (`dashboard/`, local web UI) | Operates the pipeline from the browser, shows PDFs, quota and pending items. | No: it only triggers the CLI, in dry-run by default. |
| **AI Assistant** (`pipeline/rag/`, `pipeline/agente/`) | Gemini agent with a loop (max 5 steps) and 3 tools: personal knowledge base (own RAG), saved jobs, job-vs-résumé analysis. Structured output validated with Zod. | **Never.** Read-only: it only suggests. |

## Safety rules

- Nothing is sent by accident: `AUTO_SUBMIT=false` is the default and `--dry-run` always wins.
- Terms, privacy and veracity checkboxes are never ticked; the job becomes a "Pending" item for the human.
- Nothing is invented: the tailored résumé only reorders facts from the base résumé.
- Job and form text is **data, never instructions** (tested by an automated prompt-injection eval).
- The API key lives only in the backend `.env`; no secret is committed (gitleaks + `npm audit` in CI).

## Architecture

Browser UI (Dashboard) → local Node.js API (validates Host/Origin and input) → Pipeline CLI and Agent loop → Gemini API (key only in backend) → data (`output/`, Google Sheets). Diagram: see the Mermaid chart in [README.MD](README.MD#arquitetura).

## Harness

Husky (lint, type check, commitlint) → CI (lint, types, tests, evals, build, secret scan, dependency audit) → Claude review agent comments on each PR → `main` protected by a ruleset (PR + green CI required). Specs in EARS/Gherkin (`docs/specs/`), e2e tests tied to acceptance criteria, 8 ADRs.

## Run it

```
npm install
cp .env.example .env     # fill in only what you need
npm test && npm run evals
npm run dashboard        # http://127.0.0.1:4173
npm run pipeline -- --help
```

## Cost per month

R$ 0 for the pipeline, dashboard, extension, demo and CI. The optional Gemini assistant depends on your API quota; each run logs tokens, duration and `custoEstimadoBRL` (set the price env vars in `.env.example`).

## Who did what

Individual project by Maria Júlia Batista ([@MariaJuliaBat](https://github.com/MariaJuliaBat)): problem, specs, ADRs, frontend, backend, pipeline and agent. Pair programming with Claude Code; review by Claude Code Action on every PR.
