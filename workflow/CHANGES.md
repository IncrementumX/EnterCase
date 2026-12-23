# What changed after the letter

## Where the letter came from

The [letter](../letter/Enter_VF_Letter_April_2025.pdf) in this repository came from one live run on 22 December 2026. It was not generated again.

- The run recorded one reply from the writer and one from the reviewer. The reviewer read 20 sentences and objected to none.
- It still recorded nine warnings for the advisor. One lists seven items the letter does not carry, one lists two passages above their word limit, and two concern the matured CDB. A READY letter with no reviewer flag can still have open points.
- It used the code of commit `a95a267c9f944b6d9e7532c0550109b2610854fd` in the author's private development repository. That repository is not public, so the commit cannot be opened from here. In this repository, the same code is commit `3a456332a4b1647c8cec841f516dfed0b9555e76`, with the Rivet file reduced to the graph of this workflow.

## What is the same

The calculations, the recommendation rules, the prompts, the checks made inside the graph, the graph's nodes and connections, and the layout of the letter.

## What changed

**Behavior**

- After every READY letter, the same command also prints one internal page for the advisor.
- The workflow now stops before printing when the review cannot be read, is missing or is not text. A readable review with objections or incomplete coverage still leaves warnings for the advisor.
- The launcher also opens a project from Rivet's welcome screen and reads the whole graph on a small screen. The check of the three input paths before Run is the same.
- When a step fails, the launcher shows the reason on every supported version of Node.js. `--layout` refuses a folder that is not a complete run before it creates anything.

**Installation**

- `package-lock.json` and `requirements.txt` fix the version of every package. npm refuses a version of Node.js that the workflow does not support.
- The print step and the control of Rivet Desktop use only the packages installed in this folder.

**Inputs**

- [inputs](../inputs/README.md) holds the assignment, a copy of the starter graph with relative paths and all seven files. The workflow reads the same three files as before.
- `profitability_calc_wip.csv` has the bytes received. Its line endings had been converted when it was first added here. The workflow does not read this file.

**Folders and names**

| Before | Now |
|---|---|
| `workflow/wiki/enter/case/enunciado/` and its `Input/` | `inputs/` |
| `thin_path/v7.mjs` | `workflow/run.mjs` |
| `thin_path/` | `workflow/pipeline/` |
| `macro_v5/` | `workflow/macro/` |
| `v_enter/` and `rivet_app.mjs` | `workflow/rivet/` |
| `returns/` and `letter/`, inside the old case folder | `workflow/returns/` and `workflow/letter/` |
| Run folders called `V7_...`, inside a `tmp` folder | Run folders called `run_...`, inside `workflow/runs/` |

Unused code was removed. Comments that pointed to files outside this repository were rewritten.

## What was tested with these changes

- On Windows, in clean copies: the installation, the demonstration and the reprint. The demonstration gives the same letter, advisor sheet, calculations and requests to the model as it did in the previous folders.
- Rivet Desktop, up to the moment before Run, from the welcome screen and with a project open, in windows 960 and 2,560 pixels wide.
- Rivet Desktop, in one live run on 22 December 2026, with the app already open. It ended in READY and printed the letter and the advisor sheet. The reviewer read 18 sentences and flagged one, which the advisor sheet shows as a warning. That letter is not the one in this repository.
