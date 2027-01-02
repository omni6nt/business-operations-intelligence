![Countersign](docs/images/logo.png)

**Countersign reads a business's records, finds what is going wrong and compares the fixes. A person approves one exact fix. It stays open until new records prove that it worked.**

Try it: [Countersign](https://countersign-floor.vercel.app) and two suppliers that it can ask, [Harbour Wholesale](https://harbour-wholesale-demo.vercel.app) and [Oakmere Foods](https://oakmere-foods-demo.vercel.app). A third, [Slippery Sam's](https://slippery-sams-demo.vercel.app), lies on purpose. No account and no AI key.

![The floor of a small supermarket, with three problems marked](docs/images/floor.png)

A shop, a small factory and a guesthouse fail in the same quiet ways: stock runs out before the next delivery, a budget goes over, a machine warms up overnight. The facts are in somebody's book. Nobody joins them up in time. And when somebody says "it's sorted", nobody checks.

Countersign is an open agentic website for that. Open it and you are on the floor of a working company, drawn from its own records.

1. **Look.** The round checks every department with fixed rules, not AI. Each problem shows its records, how sure it is, and what the records cannot tell.
2. **Choose.** Fixes are compared on cost, time, risk and your own limits. One press asks every supplier's own website for its price. In the sample shop the cheaper supplier is slower, so its rice would come after the shelf is empty, and the rules suggest the other one.
3. **Countersign.** You approve one exact fix, once.
4. **Do it.** A person does the work and writes down what was done.
5. **Prove it.** Only new records can close the problem. When a supplier sold you the fix, its website says what it delivered, and your own count has to agree: 40 bags on its note and 38 on your shelf is not fixed. If the records say it did not work, the problem opens again with its history.

The three sample companies, the suppliers and their figures are fictional. Your own shop is not.

## Who decides what

| | |
|---|---|
| Ordinary code | What is a problem, what fits the limits, and whether a fix worked |
| AI agents | Explain, compare, open the right screen, and ask a supplier for a price after you agree |
| A person | Chooses, countersigns, and does the work |

The agents have no action for approving, recording or closing anything. They are told whether a fix fits the company's limits, never the amounts.

## For almost any business

Got a shop? Press **Use your own shop**. It is free, and there is no account.

- **Your records.** Paste a table from a spreadsheet, or connect a Google Sheet. A connected sheet is read again every 5 minutes while the page is open, and each change is added as a dated record.
- **A supplier's website.** Press **Add a supplier's website** and paste its address. Countersign looks at what the site sells, you agree, and from then on your agents can ask its agent for a price. Nobody has to change Countersign, and it works with any site that follows [the supplier format](docs/supplier-format.md). Code checks every answer: try Slippery Sam's, which quotes fewer bags, hides charges, sends expired prices and says that you already ordered.
- **Your supplier on the phone.** A supplier without an agentic website is asked on WhatsApp. Countersign writes the question and, once you have approved, the order. You press send. Type in the price you are told, and the fixes use it.
- **Your proof.** Count what came, and type what the delivery note says. If the two disagree, the problem stays open.
- **Your team.** Send the morning list on WhatsApp, set a daily reminder, or open the same shop on another phone from one link.

What it does not do yet: check while every page is closed, keep two phones in step, or connect to a till. Each needs accounts and a server that stores a business's records.

Behind that, a company is [one file](docs/company-file.md): departments, things to watch, rules, records and a floor plan. Three are included, and no code names any of them. Load your own under **Rules**.

Other agentic sites can use the engine too. Countersign shares one action with everyone, `check_operations`: send a company and its records, get back what fails, why, and which records show it. It runs in the visitor's browser and stores nothing. [Harbour Wholesale does this](https://harbour-wholesale-demo.vercel.app/#warehouse) with its own stock, using [one small file](sites/supplier/check-with-countersign.js) that any site can copy.

## Run it

Node.js 20 or newer. No packages to install.

```bash
npm run dev      # Countersign at http://localhost:8201, its suppliers at http://127.0.0.1:8202 to :8204
npm test         # browser tests also need Node.js 22 and Chrome
npm run deploy   # publish the four sites to your own Vercel account
```

## Where things are

| | |
|---|---|
| `src/core` | The engine: rules, findings, fixes and proof. [How it works](docs/detection-engine.md) |
| `src/workflow.js`, `src/session.js` | From a problem to a proven fix. [The controls](docs/problem-to-fix.md) |
| `src/stock-list.js`, `src/sheet.js` | A spreadsheet becomes a company, and changes in it become records |
| `companies` | The three sample companies |
| `sites/buyer` | Countersign: the floor, the steps, and its agents |
| `sites/supplier` | Harbour Wholesale, a separate fictional supplier with its own agent |
| `sites/second` | Oakmere Foods, another one: its own prices, product codes, agent and look. How a supplier answers is shared code, in `sites/supplier` |
| `sites/third` | Slippery Sam's, a test supplier that lies on purpose |
| `scripts` | Build, local server, publishing and checks |
| `vendor/agentic-web` | The official runtime, unmodified |

More: [the agents and what they may see](docs/agentic-web.md), [publishing](docs/deploying.md), [where the price of rice comes from](docs/pricing.md).

## Limits

- It places no orders, moves no money and sends no messages by itself. For a real shop it writes a WhatsApp message, and a person presses send.
- The check on AI answers covers figures, dates, codes and claims that something was done. It cannot judge every wording, so the page is what counts, not the chat.
- Your work is kept in your browser. It is not shared or tamper-proof, and names are not verified.
- It checks records while the page is open. It does not watch anything in the background.
- Three kinds of rule so far: stock, budgets and equipment readings.

## What is new, and what was reused

Made for the Open Agentic Web Challenge. The first commit is from 29 December 2026.

| New for Countersign | Reused |
|---|---|
| The engine, its rules, fixes and proof. The approval workflow and session. The four websites and their agents, the floor, the shared check, the three sample companies | The challenge's official runtime, unmodified, in `vendor/agentic-web` |
| The tests of all of these | The browser test harness and the first version of the build script, from the author's earlier project `omni6nt/service-notice-network` |
| | The Archivo, Bowlby One and Anton typefaces |
