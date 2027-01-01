# Countersign

**Agents walk your business and bring you what is going wrong, with fixes. Nothing happens until you countersign. Nothing closes until new records prove it.**

![The floor of a small supermarket, with three problems marked](docs/images/floor.png)

A shop, a small factory and a guesthouse fail in the same quiet ways: stock runs out before the next delivery, a budget goes over, a machine warms up overnight. The facts are in somebody's book. Nobody joins them up in time. And when somebody says "it's sorted", nobody checks.

Countersign is an open agentic website for that. Open it and you are on the floor of a working company, drawn from its own records.

1. **Look.** The agents go round. Each problem shows its records, how sure it is, and what the records cannot tell.
2. **Choose.** Fixes are compared on cost, time, risk and your own limits. One press asks the supplier's own website for its real price.
3. **Countersign.** You approve one exact fix, once.
4. **Do it.** A person does the work and writes down what was done.
5. **Prove it.** Only new records can close the problem. If they say it did not work, it opens again with its history.

No account and no AI key. All companies, suppliers and figures are fictional.

## Who decides what

| | |
|---|---|
| Ordinary code | What is a problem, what fits the limits, and whether a fix worked |
| AI agents | Explain, compare, open the right screen, and ask a supplier for a price after you agree |
| A person | Chooses, countersigns, and does the work |

The agents have no action for approving, recording or closing anything. They are told whether a fix fits the company's limits, never the amounts.

## For almost any business

A company is [one file](docs/company-file.md): departments, things to watch, rules, records and a floor plan. Three are included, and no code names any of them. Load your own under **Rules**.

Other agentic sites can use the engine too. Countersign shares one action with everyone, `check_operations`: send a company and its records, get back what fails, why, and which records show it. It runs in the visitor's browser and stores nothing.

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

Made for the Open Agentic Web Challenge. The official runtime, the browser test harness and the first build script came through the author's earlier project, `omni6nt/service-notice-network`.
