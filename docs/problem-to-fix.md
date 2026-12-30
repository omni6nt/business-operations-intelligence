# From a problem to a proven fix

`src/workflow.js` takes one finding through these steps. Both companies use the same code.

Detected → Investigated → Awaiting approval → Approved → Assigned → Checking the result → Resolved, or Reopened

A problem whose rule passes again before any approval becomes "No longer detected". That is not the same as resolved.

## One source of truth

`Session` holds the sample records and one ordered log of what the visitor did. Records, clock and problems are worked out from that log. Problems hold record ids, not copies. `detect()` decides every pass and failure.

The browser saves only the log. When it is read, each step goes through the same checks as when it was taken. If one is refused, none of the saved data is loaded.

## Controls

- **Approval** covers one exact response for one proposal. It is refused if the response has changed, was approved already, belongs to an earlier proposal or is over the company's limits.
- **Name and role** are self-declared. There is no sign-in.
- **Action** can be recorded once per approval, and must be dated after it. The page carries out nothing itself.
- **Proof** must be added after the action was recorded, and dated after the action.
- **Resolved** is reached only through the check. No step asks for it, and no AI agent can reach the workflow.
- **Stopping** an approved response needs a name and reason. It can only reopen the problem.

## What proves a fix

| Rule | Records needed after the action | Passes when |
|---|---|---|
| `stock_shortage` | A delivery no larger than approved, then a stock count | The rule passes |
| `overspending` | The approved transfer or limit increase, no larger than approved, and no other change | The rule passes, and a budget that gave money stays within its limit |
| `rising_reading` | An inspection, then the rule's number of new readings | Those readings alone pass the rule |

The check fails if the rule still fails on new records and everything needed has arrived, or was due. Old, contradictory or too few records are neither a pass nor a failure.

A supplier quote, a pause in spending or a check without an inspection can be approved, but cannot resolve a problem.

## Limits

- History is saved in one browser. It is not shared, authenticated or tamper-proof. Somebody who edits storage can add steps that pass the checks.
- The engine cannot tell that a typed record is false.
- Each cost is compared with the company's limits on its own. Money already approved for another problem is not subtracted.
- Risk levels are simple rules in `src/core/rules`, not a risk model.
- Time follows the sample's clock, which moves only when a later record or action is added. The device's real time is recorded beside it.
