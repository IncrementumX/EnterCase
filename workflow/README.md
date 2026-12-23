# Technical guide

How to install the workflow, run it and read the result. **Every command starts in this folder, `workflow`.** The [front page](../README.md) has the overview.

[What runs where](#what-runs-where) · [Install](#install) · [Run](#run) · [Read the result](#read-the-result) · [If it stops](#if-it-stops) · [Inputs and assumptions](#inputs-and-assumptions) · [Names and sources](#names-and-sources)

## What runs where

The launcher, `run.mjs`, runs these steps in order.

| Where | Step | What it does | Source |
|---|---|---|---|
| Python | Calculation and proposals | Reads the statement in two independent ways, measures the month's returns and applies the recommendation rules | `returns/`, `pipeline/facts.py`, `pipeline/recommend.py`, `pipeline/house_params.json` |
| Python | Macro table | Extracts the projections from the macro report, once per report | `macro/` |
| Node.js | Graph of the run | Writes this run's copy of the graph, with its file paths and checksums | `pipeline/build_graph.mjs` |
| Rivet, code | Context and macro check | Confirms the inputs by checksum, verifies every projection against the report and prepares the context of both requests | `pipeline/scenario_check.mjs`, `pipeline/prompt_context.mjs` |
| Rivet, model | Writer | Receives the facts and the page as it will be printed, and writes the missing passages. Exact facts enter as references, such as `[[available_balance]]` | `pipeline/prompt_context.mjs` |
| Rivet, code | Number binding and validation | Checks typed figures against the subject named in the sentence, verifies that each reference is allowed in its section and puts the values in. A valid reference can still be attributed to the wrong asset in the prose. The reviewer and the advisor check that attribution | `pipeline/letter_check.mjs` |
| Rivet, model | Reviewer | Reads the filled text and compares each sentence with the facts. Its flags are warnings for the advisor | `pipeline/prompt_context.mjs` |
| Node.js | Letter in PDF | Repeats the check, measures the page and prints it with Chromium on your computer. If the text does not fit two pages, the letter stops. Nothing is cut and no type is reduced | `pipeline/finish.mjs`, `letter/` |
| Node.js | Advisor sheet | Prints one internal page with the warnings and the open points | `pipeline/advisor_sheet.mjs` |

In the demonstration, the graph runs on Rivet's command line and a local server answers in place of the model (`rivet/stand_in.mjs`). In a live run, the same graph runs in Rivet Desktop (`rivet/rivet_app.mjs`).

**The Rivet file in `rivet/` is a template.** Each run writes its own copy of the graph, with the file paths of that run: `desktop.rivet-project` in a live run and `graph.rivet-project` in a demonstration. To see a graph that ran, open that copy, in the folder shown after `Saída`.

**Use the launcher to run the workflow.** Pressing Run in Rivet on a saved graph, even one from a demonstration, can trigger paid API calls outside the launcher.

## Install

Download the repository with Code, Download ZIP and extract it, or clone it. The commands work on Windows only. The installation needs internet access and about 1 GB of disk space.

| Tool | Version | Tested with |
|---|---|---|
| Windows PowerShell | 5.1, which comes with Windows, or 7 | 5.1 and 7.7.1 |
| Python | 3.11 or newer | 3.12.10, and the demonstration from 3.11 to 3.15 |
| Node.js | 22.12 or newer. On version 20, 20.19 or newer | 24.14.0 with npm 11.12.1, and the demonstration on 20.19.0, 22.12.0 and 26.15.1 |
| Rivet Desktop, for a live run only | 1.11.3 | 1.11.3 |

Keep the full path of the repository folder under 85 characters. With a longer one, Windows may be unable to write the macro table. Do not use a semicolon or square brackets in folder names.

Open PowerShell in the `workflow` folder and paste the whole block. It takes a few minutes, stops at the first error and says which step failed.

```powershell
& {
    $ErrorActionPreference = 'Stop'
    if (-not (Test-Path run.mjs)) { throw 'Open PowerShell in the workflow folder of this repository' }
    python -m venv .venv
    if ($LASTEXITCODE) { throw 'Could not create the Python environment' }
    .\.venv\Scripts\python.exe -m pip install -r requirements.txt
    if ($LASTEXITCODE) { throw 'Could not install the Python package' }
    npm.cmd ci --ignore-scripts --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'Could not install the Node.js packages' }
    node node_modules/playwright/cli.js install chromium
    if ($LASTEXITCODE) { throw 'Could not install Chromium' }
}
```

Warnings about deprecated packages come from Rivet's own dependencies and are expected.

## Run

| Command | Text of the letter | Needs | Cost |
|---|---|---|---|
| `node run.mjs --offline` | Fixed replies from a local stand-in. No model call | The installation | None |
| `node run.mjs --layout "PATH OF THE RUN"` | The text of a run you already made, checked and printed again | The complete folder of that run. The package brings none | None |
| `node run.mjs --real` | Written by the model, through the OpenAI API | The installation, Rivet Desktop and your own key | Paid |

### Demonstration

Start here. It confirms the installation, and the calculation and the checks are the real ones. The replies are fixed, and both PDFs are marked as a demonstration. It takes about a minute.

```powershell
node run.mjs --offline
```

The result lines are in Portuguese. A demonstration ends with these:

| Line | What follows it |
|---|---|
| `Saída` | The folder of this run |
| `Captura` | The folder that `--layout` takes |
| `READY (demonstração)` | The letter. After a live run the line says `READY para revisão humana`, ready for human review |
| `Conferência` | The checks |
| `Ficha do assessor (uso interno)` | The advisor sheet, for internal use |

### Print a run again

Give the folder shown after `Captura`. Leave that folder where the run created it.

```powershell
node run.mjs --layout "PATH OF THE RUN"
```

### Live run

**A live run calls the OpenAI API and costs money.** Prepare Rivet Desktop first:

- Use version 1.11.3, installed at `%LOCALAPPDATA%\Rivet\Rivet.exe`, where its installer puts it for the current user. Anywhere else, the launcher stops before any model call. Do not accept an update before the run.
- Save your own OpenAI key in the app's settings. Never save it in a file. The key needs access to `gpt-6-luna`.
- Select the **Browser** executor.
- For a key, organization or endpoint left empty in its settings, Rivet uses `OPENAI_API_KEY`, `OPENAI_ORG_ID` or `OPENAI_ENDPOINT` from the terminal that starts it.
- Save your work and close Rivet. The launcher opens it with a local control port, 9333. Use a computer you trust.

No project needs to be open. The launcher works from Rivet's welcome screen and in a laptop-size window.

Run it once. Until it ends, leave the Rivet window open and visible. Do not minimize it, press Run or change tabs.

```powershell
node run.mjs --real
```

If the key belongs to a project with data residency in the United States, use the regional address:

```powershell
node run.mjs --real --openai-region us
```

The terminal shows `Rivet Desktop: uma tentativa com API` just before the paid calls. Then it stays silent, for up to about four minutes. This is normal. Do not stop it.

A typical run sends one request to the writer and, if the text passes the checks, one to the reviewer. Both use `gpt-6-luna`. The launcher starts one run and never repeats it. Rivet can send a request again on its own: after a network error, a rate limit, a server error or an empty reply, or when a reply that has started brings nothing new for 30 seconds. Each request can be charged.

If the terminal reports `still running after 3 minutes`, the run may still be active: press Abort in Rivet before you try again. Close Rivet when you finish.

## Read the result

Each run creates its own folder in `runs/`, with the client's data, the requests and the replies. Git ignores it. Keep it private. These files are in the folder shown after `Captura`, or after `Saída` when you print a run again:

| File | What it shows |
|---|---|
| `letter/letter.pdf` | The letter, two pages in Portuguese |
| `advisor_sheet/advisor_sheet.pdf` | One internal page in Portuguese: what to settle before sending, what to discuss with the client, what the reviewer flagged and which data are assumed. It never goes to the client |
| `letter/checks.json` | The verdict and every check with its status: OK, WARNING or STOPPED. The reviewer's flags and the items left to the advisor are warnings |
| `letter/trace.csv` | One row for each reference in the text and each value of the macro table: reference, value, meaning and source. The figures of the other tables are in `facts.json` |
| `facts.json` | Everything the letter may state. Under `rule`: `known_expenses`, `considerations` (where the reserve is), `proposals` and `advisor_pending` |

| Verdict | Exit code | Meaning |
|---|---|---|
| READY | 0 | The checks passed and the two-page PDF was printed |
| STOPPED | 3 | A check failed |
| STOPPED | 2 | A problem with an input, an option or the installation |
| STOPPED | 1 | A technical failure. A missing Chromium and a macro report that was changed also end here |

**READY is not approval.** The reviewer can miss an error or question a correct sentence, and the text changes from one live run to the next. Before the letter goes out, the advisor reads it against the facts, goes through every warning and checks the client's expenses and reserve in `facts.json`. Every trade needs the client's authorization. This release does not correct a letter by itself.

**STOPPED means that no letter was released.** The terminal gives the reason. Discard any partial output of that run. A review that cannot be read, is missing or is not text stops the workflow before it prints. A readable review with objections or incomplete coverage leaves warnings for the advisor.

**The advisor sheet can fail alone.** The terminal then says so, and the letter stays valid. With more than about ten flagged sentences the sheet does not fit its page and is not printed. The flags are in `letter/checks.json`.

## If it stops

| The terminal says | What to do |
|---|---|
| `Open PowerShell in the workflow folder of this repository` | The terminal is in another folder. Open it in `workflow` and paste the block again |
| `is not recognized`, `Could not create ...` or `Could not install ...` | Python or Node.js is missing or has another version, or there is no internet connection. Compare with the table in [Install](#install). After installing one, open a new PowerShell window and paste the block again |
| `Siga a instalação em workflow/README.md`, `Executable doesn't exist` or `No module named 'fitz'` | The installation is missing or incomplete. Paste the block again |
| `not found` or `not on disk`, with a file of `inputs/` | The file is missing. Restore `inputs/` from a clean download |
| `Review required: incomplete or changed macro actuals` or `is not the file the case was reviewed with` | An input changed. In the macro report, different line endings are enough. Compare it with the [checksums](../inputs/README.md#input-checksums) and restore the original |
| `macro table review required` | If the message goes on with `No such file or directory`, the path of the repository is too long: use a shorter one. Otherwise restore `inputs/` from a clean download, delete `runs/macro` and run again |
| `Esta não é a pasta de uma execução completa` | The folder after `--layout` is not a complete run. Use the one shown after `Captura` |
| `Rivet is open without the debugging port` | Save your work, close Rivet and run the command again |
| Nothing for a minute after Rivet opens, not even `Rivet Desktop: uma tentativa com API` | The window may be minimized. Press Ctrl+C in PowerShell, close Rivet and run again with the window visible |
| `CAPTURE INCOMPLETE`, with the name of a chat | The model call failed. The reason is on that card in Rivet. Check the key, its access to the model and its region |

If a live run fails or times out, the call may already have been charged. Keep the folder and read the reason before you try again. When the writer's text is what stopped it, this command lists every fault in that text, without a model call. Give the folder shown after `Captura`:

```powershell
node pipeline/diagnose.mjs --run "PATH OF THE RUN"
```

## Inputs and assumptions

The launcher reads three files directly from [inputs](../inputs/README.md): the portfolio PDF, the risk profile TXT and the macro analysis TXT. Keep their names and contents unchanged.

This folder also contains the fictional client and advisor names, account number, balances, holdings, risk profile criteria and macro table used by the workflow.

The projections come from the macro report. For this exercise, the 2024 actuals were supplied separately in `returns/cases/albert_2025-04/macro_actuals.json` and are tied to the original report.

### The matured CDB

The statement still lists a Banco C6 CDB that matured on 5 September 2024. The inputs show no payment, renewal or reinvestment. This exercise assumes that the CDB was paid and that the money stayed in the account: R$ 40,182.00, estimated at maturity and net of income tax, counted as cash with no return.

The letter states the payment as a fact ("um CDB vencido e pago", a CDB that matured and was paid). The advisor sheet marks it as an assumption. The amount is part of the R$ 114,854.62 in cash that funds two of the three suggestions. With a real client, confirm the payment before the letter goes out.

The assumption and the calculation are recorded in `returns/cases/albert_2025-04/case.json`. Without that record, the code asks the advisor to confirm the payment.

## Names and sources

**This version.** The delivery version is `v_Incrementum`. The letter's file name calls it VF. [CHANGES.md](CHANGES.md) records the run that wrote the letter and everything that changed afterwards.

**Names in the files.** `enter-thin-facts`, `enter-thin-writer` and the node ids that start with `thin` are format names that the code checks. `DEC-nn`, `E-nn` and `RET-nn`, in comments, data and `checks.json`, are entries of the author's decision log. The data files also cite extracts and notes of the author. None of these is included, and no step reads them.

**Data sources.** XP reports, B3, CVM, BCB, IBGE, FGC, Yahoo Finance, Status Invest, Investidor10 and Dados de Mercado. The data files in `returns/` and `pipeline/` record where the values came from. Each source keeps its own terms, and this repository grants no license over third-party material.
