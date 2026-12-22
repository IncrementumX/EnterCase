# Enter XP | Monthly client letter | v_Incrementum

This workflow turns a client's brokerage statement, risk profile and a macro report into a two-page letter in Portuguese, ready for the investment advisor to review. It covers one example client and one month: April 2025.

This is a case study for Enter. The client and the portfolio are fictitious and were provided by Enter. This is not an XP document, is not endorsed by XP or Enter, and is not investment advice. XP's name, logo and published figures belong to their owners.

## Start here

| To | Do this |
|---|---|
| Read the letter | Open [letter/Enter_VF_Letter_April_2025.pdf](letter/Enter_VF_Letter_April_2025.pdf). Nothing to install. It has not been approved yet. The advisor approves and sends. The code never does. |
| Review the case | Open the [assignment and inputs](workflow/wiki/enter/case/enunciado/). All seven files are included. The three used by the launcher are already in place. |
| Inspect the Rivet graph | Open `workflow/wiki/enter/case/workflow/v_enter/enter_challenge.rivet-project` in Rivet Desktop and choose the graph `main_challenge_incrementumtest`. It is a template to read. Do not press Run in it. |
| Run the product | Follow steps 1 to 3 on Windows. Start with `--offline`: no key and no cost. |

## Assumption: the matured CDB was paid

The statement still lists a Banco C6 CDB that matured on 5 September 2024. The inputs show no payment, renewal or reinvestment. This exercise assumes that the CDB was paid and that the money stayed in the account: R$ 40,182.00, estimated at maturity and net of income tax, counted as cash with no return.

The letter states the payment as a fact ("um CDB vencido e pago", a CDB that matured and was paid). The advisor sheet of step 4 marks it as an assumption. The amount is part of the R$ 114,854.62 in cash that funds two of the three suggestions. With a real client, confirm the payment before the letter goes out.

The assumption and the calculation are recorded in `returns/cases/albert_2025-04/case.json`, under `workflow/wiki/enter/case/workflow/`. Without that record, the code asks the advisor to confirm the payment.

## How it works

One launcher, `thin_path/v7.mjs`, runs the whole sequence: code before Rivet, four steps inside the Rivet graph, and the print step after it.

| Where | Step | What it does | Source, under `workflow/wiki/enter/case/workflow/` |
|---|---|---|---|
| Before Rivet | Calculation and proposals | Python reads the statement, measures the month's returns and applies the recommendation rules | `returns/`, `thin_path/facts.py`, `thin_path/recommend.py`, `thin_path/house_params.json` |
| Before Rivet | Macro table | Python extracts the macro projections from the report, once per report | `macro_v5/` |
| Before Rivet | Graph of the run | Node writes this run's copy of the graph, with its file paths and checksums | `thin_path/build_graph.mjs` |
| Inside Rivet | Context and macro check | Code confirms the inputs by checksum, verifies every projection against the report and prepares the context of both requests | `thin_path/scenario_check.mjs`, `thin_path/prompt_context.mjs` |
| Inside Rivet | Writer | Model call 1 receives the facts and the page as it will be printed, and writes the missing passages. Exact facts enter as references, such as `[[available_balance]]` | `thin_path/prompt_context.mjs` |
| Inside Rivet | Number binding and validation | Code checks typed figures against the subject named in the sentence and verifies that each reference is allowed in its section. A valid reference can still be attributed to the wrong asset in the prose. The reviewer and advisor check that attribution | `thin_path/letter_check.mjs` |
| Inside Rivet | Reviewer | Model call 2 reads the filled text and compares each sentence with the facts. Its flags are warnings for the advisor | `thin_path/prompt_context.mjs` |
| After Rivet | PDF | Node repeats the check, measures the page and prints the PDF on your computer. If the text does not fit two pages, the letter stops. Nothing is cut and no type is reduced | `thin_path/finish.mjs`, `letter/src/` |

**The Rivet file in `v_enter/` is a template.** For each run, `v7.mjs` prepares the facts and the macro table, then writes that run's own copy of the graph, with the file paths of that run. The copy stays in the run folder as `desktop.rivet-project` (live run) or `graph.rivet-project` (offline run). Opening the template and pressing Run skips that preparation. To see a graph that ran, open the copy.

## 1. Use the included inputs

Download and extract the full repository. The [case folder](workflow/wiki/enter/case/enunciado/) contains the brief, the starter graph and all seven input files. The launcher reads the portfolio PDF, risk profile TXT and macro analysis TXT directly from [Input](workflow/wiki/enter/case/enunciado/Input/). Keep their names and contents unchanged. You can check them against the [SHA-256 values](workflow/wiki/enter/case/enunciado/README.md#input-checksums).

The repository also contains the fictional client and advisor names, account number, balances, holdings, risk profile criteria and macro table used by the workflow.

The workflow extracts projections from the macro report. For this exercise, the 2024 actuals were supplied separately in `macro_actuals.json` and are tied to the original report. Even saving the TXT with different line endings can trigger a mismatch. If you see `Review required: incomplete or changed macro actuals`, check that `XP - Macro analysis.txt` still matches its checksum. Restore the original if it changed.

## 2. Prepare the machine

The instructions below are for Windows. The offline workflow was tested on Windows PowerShell 5.1 and PowerShell 7.7.1. Reference versions for setup are Python 3.12.10, Node.js 24.14.0, npm 11.12.1 and Rivet Desktop 1.11.3.

Keep the path of the repository folder under 85 characters. With a longer one, Windows may be unable to write the macro table, and the run stops with `macro table review required`. Open PowerShell in the `workflow` folder of this repository and stop at the first error. Every command in this guide starts from that folder.

```powershell
& {
    $ErrorActionPreference = 'Stop'
    $wf = 'wiki/enter/case/workflow'
    if (-not (Test-Path "$wf/thin_path/v7.mjs")) { throw 'Open PowerShell in the workflow folder of this repository' }
    python -m venv .venv
    if ($LASTEXITCODE) { throw 'Could not create the Python environment' }
    .\.venv\Scripts\python.exe -m pip install -r "$wf/thin_path/requirements.txt"
    if ($LASTEXITCODE) { throw 'Could not install the Python packages' }
    npm.cmd install --prefix "$wf" --ignore-scripts --no-audit --no-fund --save-exact '@ironclad/rivet-cli@1.25.0' '@ironclad/rivet-core@1.25.0' '@ironclad/rivet-node@1.25.0' 'playwright@1.59.1'
    if ($LASTEXITCODE) { throw 'Could not install the Node packages' }
    node "$wf/node_modules/playwright/cli.js" install chromium
    if ($LASTEXITCODE) { throw 'Could not install Chromium' }
}
```

Messages from the launcher are in Portuguese. Where one mentions `COMO_RODAR_V7.md`, use this guide.

## 3. Run it

| Mode | Text of the letter | Needs | Cost |
|---|---|---|---|
| `--offline` | Fixed replies from a local stand-in. No model call | Steps 1 and 2 | None |
| `--real` | Written by the model, through the OpenAI API | Steps 1 and 2, Windows, Rivet Desktop and your own key | Paid |
| `--layout` | The text of a run you already made, printed again | The complete folder of that run. The package brings none | None |

Start with the offline run. It checks the installation and makes no model call.

```powershell
node wiki/enter/case/workflow/thin_path/v7.mjs --offline
```

It uses fixed replies, and its PDFs are marked as a demonstration.

**A live run calls the OpenAI API and costs money.** It works on Windows only. First prepare Rivet Desktop:

- It must be at `%LOCALAPPDATA%\Rivet\Rivet.exe`, where its installer puts it for the current user. Anywhere else, the launcher stops before any model call.
- Save your own OpenAI key in the app's settings. Never save it in a file.
- Select the **Browser** executor.
- Open a project before closing Rivet so it can restore a project tab on launch. The welcome screen alone may prevent the launcher from starting.
- Maximize the window. A narrow view can hide the text of graph nodes. If you see `Wrong or missing MACRO TABLE PATH`, check whether the paths are visible on the cards. If available, try a 1920-pixel-wide display at 100% scaling before closing Rivet.
- If Rivet is already open, save your work and close it. The launcher opens it with a local control port, 9333. Use a computer you trust.

Then run it once, without pressing Run in the app or changing tabs:

```powershell
node wiki/enter/case/workflow/thin_path/v7.mjs --real
```

If the key belongs to a project with data residency in the United States, use the regional address:

```powershell
node wiki/enter/case/workflow/thin_path/v7.mjs --real --openai-region us
```

A typical run calls the writer once and, if the text passes the checks, the reviewer once. Both use `gpt-6-luna`. The launcher starts one run. Rivet may retry individual requests after network errors, rate limits or timeouts. If the terminal reports `still running after 3 minutes`, check Rivet and abort any active run before retrying. For a chat error, read the message on the Rivet node. Close Rivet when you finish.

To print a finished run again without the API, pass the folder shown after **Captura**. Leave that folder where the run created it.

```powershell
node wiki/enter/case/workflow/thin_path/v7.mjs --layout "PATH OF THE CAPTURE"
```

## 4. Read the result

Each run creates its own folder in `workflow/tmp/enter-thin/`. Keep these folders private and out of Git. The terminal prints the run folder and the path of each PDF. The advisor reads four files from the same run:

| File | What it shows |
|---|---|
| `advisor_sheet/advisor_sheet.pdf`, beside `letter/` | One internal page in Portuguese, printed after every READY letter: what to settle before sending, what to discuss with the client, what the reviewer flagged and which data are assumed. It never goes to the client. If only this page fails, the terminal says so and the letter stays valid |
| `letter/checks.json` | The verdict and every check with its status: OK, WARNING or STOPPED. The reviewer's flags and the items left to the advisor are warnings |
| `letter/trace.csv` | One row for each reference in the text and each value of the macro table: reference, value, meaning and source. The figures of the other tables are in `facts.json` |
| `facts.json`, one folder above `letter/` | Everything the letter may state. Under `rule`: `known_expenses`, `considerations` (where the reserve is), `proposals` and `advisor_pending` |

- **READY** means the checks passed and the two-page PDF was printed.
- **STOPPED** means the run failed. Discard any partial output from that run. Check the terminal for the reason. Exit code 3 indicates a failed check, 2 an input or usage error, and 1 a technical failure. A modified macro report can also return code 1. An unreadable review stops the workflow before it prints. A missing or non-text review in the graph output also stops it. A readable review with objections or incomplete coverage leaves warnings for the advisor.
- If a live run fails or times out, the call may already have been charged. Keep the folder and read the reason before you try again.

READY is not approval. The reviewer can miss an error or question a correct sentence, and the text changes from one run to the next. Before the letter goes out, the advisor reads it against the facts, goes through every warning and checks the client's expenses and reserve in `facts.json`. Every trade needs the client's authorization. This release does not correct a letter by itself.

## Release

The letter in this repository came from one live run on 22 December 2026. The writer and the reviewer were each called once. The reviewer read 20 sentences and objected to none. The same run still recorded nine warnings for the advisor. One lists seven items the letter does not carry, one lists two passages above their word limit, and two concern the matured CDB. A READY letter with no reviewer flag can still have open points.

That run used the code of commit `a95a267c9f944b6d9e7532c0550109b2610854fd` in the author's private development repository, recorded in [workflow/SOURCE_COMMIT.txt](workflow/SOURCE_COMMIT.txt). That repository is not public, so this hash cannot be opened from here. In this repository, the same code is commit `3a456332a4b1647c8cec841f516dfed0b9555e76`, with the Rivet file reduced to the graph of this workflow.

Since that run, the package has gained the advisor sheet, the case materials, updated instructions and a check in `thin_path/finish.mjs` before printing. The calculations, recommendation rules, prompts, revised graph and letter layout are unchanged. The letter was not generated again. See [workflow/CHANGES.txt](workflow/CHANGES.txt). The live run was not repeated with this version.

**Names in the code.** The delivery version is `v_Incrementum`. The name of the letter file and the first commit call it VF, and the code keeps its working name, V7: the launcher is `v7.mjs` and run folders start with `V7_`. `thin_path`, `macro_v5`, `v_enter` and `main_challenge_incrementumtest` are working names as well, and the path `workflow/wiki/enter/case/` mirrors the private repository. `DEC-nn`, `E-nn` and `RET-nn`, in comments, data and `checks.json`, are entries of the author's decision log, which is not included. Neither are the `.md` files, the three other graphs and the other folders that comments mention. Launcher words: `Uso` is usage, `Saída` the run folder, `Captura` the folder that `--layout` takes, `Conferência` the checks file, `Ficha do assessor` the advisor sheet, `demonstração` a demonstration, and `para revisão humana` means for human review.

**Data sources.** XP reports, B3, CVM, BCB, IBGE, FGC, Yahoo Finance, Status Invest, Investidor10 and Dados de Mercado. The data files in `returns/` and `thin_path/` record where the values came from. Each source keeps its own terms, and this repository grants no license over third-party material.
