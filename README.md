# Enter XP | Monthly client letter | Release VF

This workflow turns a client's brokerage statement, risk profile and a macro report into a two-page letter in Portuguese, ready for the investment advisor to review. It covers one example client and one month: April 2025.

The finished letter is in [letter/Enter_VF_Letter_April_2025.pdf](letter/Enter_VF_Letter_April_2025.pdf). It has not been approved yet. The advisor approves and sends. The code never does.

[Case brief and input files](workflow/wiki/enter/case/enunciado/) · [Revised Rivet graph](workflow/wiki/enter/case/workflow/v_enter/enter_challenge.rivet-project)

## How it works

1. **Python computes.** It reads the statement, measures the month's returns, applies the recommendation rules and extracts the macro projections from the report.
2. **The writer explains.** One model call receives the facts and the page as it will be printed, and writes the missing passages. Exact facts enter as references, such as `[[available_balance]]`, which the code fills in.
3. **Code checks.** Every figure must match a verified fact about the subject the sentence names. If one does not, the letter stops.
4. **The reviewer reads.** A second model call compares each sentence with the facts. Its flags are warnings for the advisor.
5. **The letter prints.** The page is measured first. If the text does not fit two pages, the letter stops. Nothing is cut and no type is reduced.

| Part | Where, under `workflow/wiki/enter/case/workflow/` |
|---|---|
| Launcher | `thin_path/v7.mjs` |
| Returns | `returns/` |
| Facts and recommendations | `thin_path/facts.py`, `thin_path/recommend.py`, `thin_path/house_params.json` |
| Requests to both models | `thin_path/prompt_context.mjs` |
| Checks | `thin_path/letter_check.mjs`, `thin_path/scenario_check.mjs` |
| Rivet graph | `v_enter/enter_challenge.rivet-project`, graph `main_challenge_incrementumtest` |
| Page | `thin_path/finish.mjs`, `letter/src/` |

## 1. Use the included inputs

Download the entire repository and extract it before running the workflow. The [case folder](workflow/wiki/enter/case/enunciado/) contains the brief, the starter graph and all seven input files. The revised workflow reads the portfolio PDF, risk profile TXT and macro report TXT in place. Keep them unchanged. The case uses a fictional client and portfolio.

## 2. Prepare the machine

Tested on Windows with PowerShell 7.7.0, Python 3.12.10, Node.js 24.14.0, npm 11.12.1 and Rivet Desktop 1.11.3. Use a short folder path. Open PowerShell in the `workflow` folder of this repository and stop at the first error.

```powershell
$ErrorActionPreference = 'Stop'
$wf = 'wiki/enter/case/workflow'
python -m venv .venv
if ($LASTEXITCODE) { throw 'Could not create the Python environment' }
.\.venv\Scripts\python.exe -m pip install -r "$wf/thin_path/requirements.txt"
if ($LASTEXITCODE) { throw 'Could not install the Python packages' }
npm.cmd install --prefix "$wf" --ignore-scripts --no-audit --no-fund --save-exact '@ironclad/rivet-cli@1.25.0' '@ironclad/rivet-core@1.25.0' '@ironclad/rivet-node@1.25.0' 'playwright@1.59.1'
if ($LASTEXITCODE) { throw 'Could not install the Node packages' }
node "$wf/node_modules/playwright/cli.js" install chromium
if ($LASTEXITCODE) { throw 'Could not install Chromium' }
```

Messages from the launcher are in Portuguese. Where one mentions `COMO_RODAR_V7.md`, use this guide.

## 3. Run it

Start with the offline run. It checks the installation and makes no model call.

```powershell
node wiki/enter/case/workflow/thin_path/v7.mjs --offline
```

It uses fixed replies, and its PDF is marked as a demonstration.

**A live run calls the OpenAI API and costs money.** First prepare Rivet Desktop:

- Save your own OpenAI key in the app's settings. Never save it in a file.
- Select the **Browser** executor.
- If Rivet is already open, save your work and close it. The launcher opens it with a local control port, 9333. Use a computer you trust.

Then run it once, without pressing Run in the app or changing tabs:

```powershell
node wiki/enter/case/workflow/thin_path/v7.mjs --real
```

If the key belongs to a project with data residency in the United States, use the regional address:

```powershell
node wiki/enter/case/workflow/thin_path/v7.mjs --real --openai-region us
```

Each live run makes one call to the writer and, if the text passes the checks, one to the reviewer. It never retries by itself. Both calls use the model `gpt-6-luna`. Close Rivet when you finish.

To print a finished run again without the API, pass the folder shown after **Captura**:

```powershell
node wiki/enter/case/workflow/thin_path/v7.mjs --layout "PATH OF THE CAPTURE"
```

## 4. Read the result

Each run creates its own folder in `workflow/tmp/enter-thin/`. Keep these folders private and out of Git.

- **READY** means the checks passed and the two-page PDF was printed. Read the reviewer's flags in `letter/checks.json` and the source of each figure in `letter/trace.csv`.
- **STOPPED** means no letter was released. The terminal gives the reason. Exit code 3 is a failed check, 2 is a wrong input or option, and 1 is a technical failure.
- If a live run fails or times out, the call may already have been charged. Keep the folder and read the reason before you try again.

READY is not approval. The reviewer can miss an error or question a correct sentence, and the text changes from one run to the next. Before the letter goes out, the advisor reads it against the facts and checks the client's expenses and reserve in `facts.json`. Every trade needs the client's authorization.

## Release

The tested version of the code is in [workflow/SOURCE_COMMIT.txt](workflow/SOURCE_COMMIT.txt). The letter in this repository came from one live run of that version on 22 December 2026. The writer and the reviewer were each called once, and the reviewer flagged none of its 20 sentences.
