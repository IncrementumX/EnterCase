# Enter XP | Monthly client letter | v_Incrementum

This workflow turns a client's brokerage statement, risk profile and a macro report into a two-page letter in Portuguese, ready for the investment advisor to review. It covers one example client and one month: April 2025.

This is a case study for Enter, in its delivery version, v_Incrementum. The client and the portfolio are fictitious and were provided by Enter. This is not an XP document, is not endorsed by XP or Enter, and is not investment advice. XP's name, logo and published figures belong to their owners.

## Start here

| To | Do this |
|---|---|
| Read the letter | Open [letter/Enter_VF_Letter_April_2025.pdf](letter/Enter_VF_Letter_April_2025.pdf). Nothing to install |
| Read the case report | Open [report/Enter_XP_Report.pdf](report/Enter_XP_Report.pdf). Two pages in English |
| Browse the site | Open [the online version](https://incrementumx.github.io/EnterCase/), or download this repository and open `docs/index.html` |
| Review the assignment | Open [inputs](inputs/README.md): the assignment, the graph that came with it and the seven original files |
| Inspect the Rivet graph | Open [workflow/rivet/enter_challenge.rivet-project](workflow/rivet/enter_challenge.rivet-project) in Rivet Desktop and choose the graph `main_challenge_incrementumtest`. It is a template to read. Do not press Run in it |
| Run the workflow | Follow the [technical guide](workflow/README.md) on Windows. Start with the [demonstration](workflow/README.md#demonstration): no key and no cost |
| See what changed after the letter | Open [workflow/CHANGES.md](workflow/CHANGES.md) |

## How it works

One command runs the whole sequence, and each part has one job.

| Part | Job |
|---|---|
| Python calculates | It reads the statement, measures the month's returns, applies the recommendation rules and extracts XP's projections from the macro report |
| Rivet writes and reviews | The model writes the explanations, with references in place of the exact figures. Code checks the text and puts the values in. A second model call compares each sentence with the facts and leaves warnings for the advisor |
| Node.js prints | It repeats the checks, measures the page and prints the letter on your computer. A letter that fails a check is not released |

The guide shows [each step and its source file](workflow/README.md#what-runs-where).

## About the letter

- It has not been approved yet. The advisor approves and sends. The code never does.
- The statement still lists a Banco C6 CDB that matured on 5 September 2024. The exercise assumes that it was paid and that the money, R$ 40,182.00, stayed in the account. The letter states the payment as a fact. With a real client, [confirm it first](workflow/README.md#the-matured-cdb).
- It came from one live run on 22 December 2026, before the [last changes to this package](workflow/CHANGES.md). The calculations, the rules, the prompts and the layout of the letter are the same.
