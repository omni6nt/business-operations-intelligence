# From a problem to a proven fix

`src/workflow.js` takes one finding through these steps. Every company uses the same code.

Detected → Investigated → Awaiting approval → Approved → Assigned → Checking the result → Resolved, or Reopened

On the page these are five: Look, Choose, Countersign, Do it, Prove it. A problem whose rule passes again before any approval becomes "No longer detected". That is not the same as resolved.

## One source of truth

`Session` holds the company's records and one ordered log of what the visitor did. Records, clock, limits and problems are worked out from that log. Problems hold record ids, not copies. `detect()` decides every pass and failure.

The browser saves only the log. When it is read, each step goes through the same checks as when it was taken. If one is refused, none of the saved data is loaded.

## Controls

- **Approval** covers one exact fix, once. It is refused if the fix has changed, a quote has expired, it belongs to an earlier proposal, or it is over the company's limits.
- **Cash** already spent on, or promised to, other fixes is not available to this one.
- **Supplier quotes** are checked before use, and replace the estimate for that order only. A quote orders nothing.
- **Name and role** are self-declared. There is no sign-in.
- **Action** can be recorded once per approval, and must be dated after it. The page carries out nothing itself.
- **Proof** must be added after the action was recorded, and dated after the action.
- **Resolved** is reached only through the check. No step asks for it, and the agents have no action for choosing, approving, assigning, recording or closing.
- **Rules and limits** cannot be changed under an approved fix.
- **Stopping** an approved fix needs a name and reason. It can only reopen the problem.

## What proves a fix

| Rule | Records needed after the action | Passes when |
|---|---|---|
| `stock_shortage` | A delivery no larger than approved, then a stock count. If a supplier's quote was used, its delivery note too | The rule passes, and the company's counts show that everything on the note arrived |
| `overspending` | The approved transfer or limit increase, no larger than approved, and no other change | The rule passes, and a budget that gave money stays within its limit |
| `rising_reading` | An inspection, then the rule's number of new readings | Those readings alone pass the rule |

The check fails if the rule still fails on new records and everything needed has arrived, or was due. Old, contradictory or too few records are neither a pass nor a failure.

## Two sides of one delivery

When a fix was approved at a supplier's own price, its site must also say what it delivered (`get_delivery_note`). Only the quote's reference is sent, after the visitor agrees.

What arrived is worked out from the company's own counts: the count after, minus the count before, plus what was sold between them. So typing "40 delivered" does not hide that 38 came. While anything is missing the problem stays open, even when there is enough stock for the rule to pass.

The demo supplier is fictional and keeps no database. Its note answers as if the order had been placed and sent in full, and its reference has a check character, not a signature.

## Simulation

"See what happens next" adds made-up records for the time after an action, so that a visitor can see each ending: as planned, a few missing, or half missing. They are marked Simulation wherever they appear. The rule treats them like any others. Nothing is made up about another problem that is waiting for its own proof.

## Limits

- History is saved in one browser. It is not shared, authenticated or tamper-proof. Somebody who edits storage can add steps that pass the checks.
- The engine cannot tell that a typed record is false.
- Risk levels are simple rules in `src/core/rules`, not a risk model.
- Time follows the sample's clock, which moves only when a later record or action is added. The device's real time is recorded beside it.

## A real shop

A company made from a stock list is marked `live`. It differs from a sample in three ways.

- **The clock is real.** Each step moves it to the time on the device, so old counts become too old to rely on.
- **Prices can be told.** `price` writes down what a supplier said by phone or message, with its name. It counts for 3 days, and it is refused when the company's usual supplier has a website to ask. A supplier that the owner added is compared beside it.
- **Delivery notes can be on paper.** `paper` writes down the quantity on the note. It goes through the same comparison with the shop's own count, so it cannot close anything alone.

`src/sheet.js` compares two readings of a Google Sheet. A new column is a new day of sales. What it cannot place, such as a renamed column, is reported and not guessed. `api/sheet.js` fetches the sheet for the page, can reach nothing but Google Sheets, and keeps no copy.
