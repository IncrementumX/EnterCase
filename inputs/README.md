# Enter × XP | Case materials

[Read the assignment](Brief.md) · [Verify all seven files](#input-checksums) · [Open the revised workflow instructions](../workflow/README.md)

The assignment is transcribed from the supplied Word document. The text is preserved, with list formatting adapted for GitHub. The shared drive link now opens the list of files below.

## Files used by the revised workflow

The launcher reads three files from this folder. Leave the file names and contents unchanged. If the input check fails, restore the files from a clean download.

| Source | File | What the workflow uses |
|---|---|---|
| Portfolio | [Statement](XP%20-%20Albert_s%20portfolio.pdf) | Holdings, balances and the date of the statement |
| Risk profile | [Profile](XP%20-%20Albert_s%20risk%20profile.txt) | Client identity, investment profile and objectives |
| Market outlook | [Macro report](XP%20-%20Macro%20analysis.txt) | The economic outlook and projection table |

## Reference material

The [starter graph](starter.rivet-project) shows the workflow supplied with the assignment. Its three absolute file paths were replaced with relative paths to the text files in this folder. The prompts and connections are unchanged. Use the [revised graph](../workflow/rivet/enter_challenge.rivet-project) to inspect the solution.

The remaining files are the [portfolio as text](XP%20-%20Albert_s%20portfolio.txt), the original [profile PDF](XP%20-%20Albert_s%20risk%20profile.pdf), the [macro PDF](XP%20-%20Macro%20analysis.pdf) and the [unfinished price comparison](profitability_calc_wip.csv). The revised workflow uses its own dated price series for the return calculation.

## Input checksums

In PowerShell, run `Get-FileHash *.pdf, *.txt, *.csv` from this folder to compare the files with their original SHA-256 values.

| File | SHA-256 |
|---|---|
| `XP - Albert_s portfolio.pdf` | `31c8a9ef17cc432c905d93f34ecbdcf2922231f48c86775bb7db3170eb9dca47` |
| `XP - Albert_s portfolio.txt` | `fc00933adf8d09ddf8ae404ca9c0356c02277be382882b5ad01ffcec337cdb47` |
| `XP - Albert_s risk profile.pdf` | `20bb240ec49d9a806940fbb68d708de83a63479ebcff8481e9028279e69c09b5` |
| `XP - Albert_s risk profile.txt` | `cb43ac741599ded3e5670a0868abcf291f378c5ea72e6b865d2d29caf3fcb4fb` |
| `XP - Macro analysis.pdf` | `a29169579e272ceed5b044877a4b65f96afd618e044e609952c6253f50934fd3` |
| `XP - Macro analysis.txt` | `7382ade7618b5009451f3831f6c8f448f9a9d89e7dcb213743af6a258d8146b8` |
| `profitability_calc_wip.csv` | `b5584f41d9f4a2511e043a774549e3f19d0f65e78b5e9f0feefada708c12263e` |
