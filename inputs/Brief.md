# AI financial advisor for XP customers

(Enter working session)

## Context

XP is an investment management with a network of 20,000+ financial advisors that offer a personal touch to its clients and are responsible for managing key accounts by (i) explaining fluctuations in a client’s investment portfolio, (ii) outlining current market trends to clients in lay terms, and (iii) recommending investment opportunities that are aligned with clients’ risk profiles.

Each financial advisor is responsible for a range of between 50 and 300 clients. XP is struggling to deliver high-quality, tailored advice to all its clients, especially “middle market” ones that have less than R$1 million managed through an XP account.

XP has hired you to build a proof-of-concept language model workflow that will empower financial advisors to manage three times as many middle market clients as they currently do.

The company’s goal is to grow its client NPS and share of wallet in this segment.

## Objective

Your team’s mission is to build an application that sends a monthly report to every XP client, explaining:

1. How their investment portfolio performed
2. How market events may affect their portfolio in the future
3. How they should consider adjusting their portfolio in a way that is compatible with A) their risk profile, and B) recommendations set forth by investment research professionals

## Challenge

A first version of the MVP has been built by your team — but it does not meet the quality standards we want to present to XP leadership tomorrow. Your task is to review and iterate on the current product to bring it to a level you’d be proud to present.

Your mission is to:

1. Carefully review the current output and workflow
2. Identify quality issues or inconsistencies
3. Address the improvement areas below
4. Make the improvements and document your reasoning

Suggested improvement areas:

- Portfolio Profitability Calculation: Calculate the portfolio’s return for last month and present the information going beyond a basic return calculation. For example, use external data sources or present the information with additional context and/or visual elements that help the client better understand his/her performance.
- Buy/Sell Recommendation Logic: Improve the recommendation logic by adding a module that recommends which assets the client should consider buying or selling.
- Automated Formatting: Improve the output generation logic to create a professional-looking letter, ready to be sent to the client. This should be done programmatically using Rivet nodes or external scripts — not manually.

Feel free to make any other changes you consider important. In preparation for the meeting, prepare answers to the questions below:

1. What are the main issues with the first version of the workflow?
2. How did you decide on your approach to implementing the suggested changes?
3. How would you plan the rollout and measure impact of the workflow to XP's business model?
4. What else would you do if you had a full month to prepare this MVP? How?

## Toolkit

- [Google Drive](README.md#input-checksums) with all the files. Inputs include:
   - The asset allocation for Albert, a middle market XP client
   - The risk profile statement for Albert
   - XP’s macroeconomic analysis
   - An unfinished Excel with the calculation of last month’s profitability
- Feel free to add any other information you consider relevant to building the application.
- Rivet – the tool used to build the workflow. Download it [here](https://rivet.ironcladapp.com/).
- Quick Rivet tutorial [here](https://www.loom.com/share/1d45b9e565754e3d8b782f864e3662f1).

## Constraints

- The monthly report should have up to two pages
- Your prompts, code and overall Rivet graph must be in English
- The monthly report to be shared with Albert should be in letter format, in Portuguese
- You may assume the monthly letter is being generated on the same date as the portfolio snapshot (May 7, 2025)

## Deliverables

1. A revised language model workflow (Rivet or other tool)
2. The new version of the monthly report, in letter format (Portuguese)
3. A short report (1 or 2 pages max) outlining:
   - The issues you found in the original version
   - The rationale behind your approach
   - What you’d do next if you had a full month to build this product
4. Any supporting code or scripts you used, and all files needed to run the workflow

## Additional tips

- Change and customize your solution to demonstrate unique skills you have. Strict adherence to the project requirements and provided documents is not mandatory
- Strong answers to this challenge typically combine both prompt engineering and code, wherever most appropriate
- Feel free to message us on WhatsApp with questions at any time
