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
| `stock_shortage` | A delivery no larger than approved, then a stock count | The rule passes |
| `overspending` | The approved transfer or limit increase, no larger than approved, and no other change | The rule passes, and a budget that gave money stays within its limit |
| `rising_reading` | An inspection, then the rule's number of new readings | Those readings alone pass the rule |

The check fails if the rule still fails on new records and everything needed has arrived, or was due. Old, contradictory or too few records are neither a pass nor a failure.

## Simulation

"See what happens next" adds made-up records for the time after an action, so that a visitor can see both endings. They are marked Simulation wherever they appear. The rule treats them like any others. Nothing is made up about another problem that is waiting for its own proof.

## Limits

- History is saved in one browser. It is not shared, authenticated or tamper-proof. Somebody who edits storage can add steps that pass the checks.
- The engine cannot tell that a typed record is false.
- Risk levels are simple rules in `src/core/rules`, not a risk model.
- Time follows the sample's clock, which moves only when a later record or action is added. The device's real time is recorded beside it.
