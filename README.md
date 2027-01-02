# Countersign

**Countersign reads a business's records, finds what is going wrong and compares the fixes. A person approves one exact fix. It stays open until new records prove that it worked.**

Try it: [Countersign](https://countersign-floor.vercel.app) and its supplier, [Harbour Wholesale](https://harbour-wholesale-demo.vercel.app). No account and no AI key.

![The floor of a small supermarket, with three problems marked](docs/images/floor.png)

A shop, a small factory and a guesthouse fail in the same quiet ways: stock runs out before the next delivery, a budget goes over, a machine warms up overnight. The facts are in somebody's book. Nobody joins them up in time. And when somebody says "it's sorted", nobody checks.

Countersign is an open agentic website for that. Open it and you are on the floor of a working company, drawn from its own records.

1. **Look.** The round checks every department with fixed rules, not AI. Each problem shows its records, how sure it is, and what the records cannot tell.
2. **Choose.** Fixes are compared on cost, time, risk and your own limits. One press asks the supplier's own website for its real price.
3. **Countersign.** You approve one exact fix, once.
4. **Do it.** A person does the work and writes down what was done.
5. **Prove it.** Only new records can close the problem. When a supplier sold you the fix, its website says what it delivered, and your own count has to agree: 40 bags on its note and 38 on your shelf is not fixed. If the records say it did not work, the problem opens again with its history.

All companies, suppliers and figures are fictional.

## Who decides what

| | |
|---|---|
| Ordinary code | What is a problem, what fits the limits, and whether a fix worked |
| AI agents | Explain, compare, open the right screen, and ask a supplier for a price after you agree |
| A person | Chooses, countersigns, and does the work |

The agents have no action for approving, recording or closing anything. They are told whether a fix fits the company's limits, never the amounts.

## For almost any business

Got a shop? Press **check your own stock list** and paste a table from a spreadsheet: products, stock, delivery days, cost and a few days of sales. It stays in your browser.

Behind that, a company is [one file](docs/company-file.md): departments, things to watch, rules, records and a floor plan. Three are included, and no code names any of them. Load your own under **Rules**.

Other agentic sites can use the engine too. Countersign shares one action with everyone, `check_operations`: send a company and its records, get back what fails, why, and which records show it. It runs in the visitor's browser and stores nothing. [Harbour Wholesale does this](https://harbour-wholesale-demo.vercel.app/#warehouse) with its own stock, using [one small file](sites/supplier/check-with-countersign.js) that any site can copy.

## Run it

Node.js 20 or newer. No packages to install.

```bash
npm run dev      # Countersign at http://localhost:8201, its supplier at http://127.0.0.1:8202
npm test         # browser tests also need Node.js 22 and Chrome
npm run deploy   # publish both sites to your own Vercel account
```

## Where things are

| | |
|---|---|
| `src/core` | The engine: rules, findings, fixes and proof. [How it works](docs/detection-engine.md) |
| `src/workflow.js`, `src/session.js` | From a problem to a proven fix. [The controls](docs/problem-to-fix.md) |
| `src/stock-list.js` | A pasted spreadsheet becomes a company |
| `companies` | The three sample companies |
| `sites/buyer` | Countersign: the floor, the steps, and its agents |
| `sites/supplier` | Harbour Wholesale, a separate fictional supplier with its own agent |
| `scripts` | Build, local server, publishing and checks |
| `vendor/agentic-web` | The official runtime, unmodified |

More: [the agents and what they may see](docs/agentic-web.md), [publishing](docs/deploying.md), [where the price of rice comes from](docs/pricing.md).

## Limits

- It is a demonstration. It places no orders, moves no money and sends no messages.
- Your work is kept in your browser. It is not shared or tamper-proof, and names are not verified.
- It checks records while the page is open. It does not watch anything in the background.
- Three kinds of rule so far: stock, budgets and equipment readings.

## What is new, and what was reused

Made for the Open Agentic Web Challenge. The first commit is from 29 December 2026.

| New for Countersign | Reused |
|---|---|
| The engine, its rules, fixes and proof. The approval workflow and session. Both websites and their agents, the floor, the shared check, the three sample companies | The challenge's official runtime, unmodified, in `vendor/agentic-web` |
| The tests of all of these | The browser test harness and the first version of the build script, from the author's earlier project `omni6nt/service-notice-network` |
| | The Archivo typeface |
