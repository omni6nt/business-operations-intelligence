// Has recorded spending gone over an approved limit? Works for any budget.
import { entriesAbout } from "../entries.js";
import { DAY, HOUR, round } from "../values.js";
import { fits, notEnoughData, simulated, suggest } from "./shared.js";

export const overspending = {
  itemKind: "budget",
  label: "confirmed",
  why: "The recorded expenses add up to more than the company's limit for this budget.",
  settings: {
    failAbovePercent: { min: 1, max: 100 },
    staleAfterDays: { min: 1, max: 366 },
  },

  evaluate({ rule, item, entries, now }) {
    if (now < Date.parse(item.period.from) || now >= Date.parse(item.period.to)) return notEnoughData(`The period of ${item.name} is not current.`);
    const { own, given, spent, limit } = totals(item, entries, now);
    // Credits alone say nothing about what was spent.
    const expenses = own.filter(({ type }) => type === "expense");
    if (expenses.length === 0) return notEnoughData(`No expenses are recorded for ${item.name} in this period.`, own);

    if (spent < 0) return notEnoughData(`More was credited to ${item.name} than was spent, so the records do not add up.`, own);
    const threshold = round((limit * rule.failAbovePercent) / 100);
    const evidence = [...own, ...given].map(({ id }) => id);
    // Old records can prove overspending, because it has already happened. They cannot prove
    // that a budget is healthy, because newer expenses may be missing.
    if (spent <= threshold && now - Date.parse(expenses.at(-1).at) > rule.staleAfterDays * DAY) {
      return notEnoughData(`The last recorded expense for ${item.name} is too old to say that it is within its limit.`, [...own, ...given]);
    }
    return {
      state: spent > threshold ? "fails" : "passes",
      reason: spent > limit ? `${item.name} is over its approved limit.`
        : spent > threshold ? `${item.name} has passed ${rule.failAbovePercent}% of its approved limit.`
          : `${item.name} is within its limit.`,
      facts: { failAbovePercent: rule.failAbovePercent },
      // Amounts are for the owner's page only. They must not go to an agent or a supplier.
      private: { spent, limit, threshold, over: round(spent - limit) },
      urgencyDays: 7,
      evidence,
    };
  },
  explain({ private: { spent, limit, over } }, { rule }) {
    return {
      workings: [["Spent, less refunds", spent, "money"], ["Approved limit, with any changes", limit, "money"], ["Over the limit by", Math.max(0, over), "money"], ["Rule fails above", rule.failAbovePercent, "percent"]],
      unknown: "The records do not say whether every expense has been entered, or whether more are on the way.",
    };
  },

  responses({ rule, item, company, entries, now, result, committed }) {
    const { spent, limit } = result.private;
    // The smallest change that brings spending back to the rule's level, in whole units.
    const amount = Math.max(1, Math.ceil(round(spent / (rule.failAbovePercent / 100) - limit)));
    const transfers = company.items.filter(({ kind, id }) => kind === "budget" && id !== item.id).map((from) => {
      const other = totals(from, entries, now);
      const known = other.own.some(({ type }) => type === "expense");
      const enough = known && other.limit - other.spent >= amount;
      return {
        id: `transfer-${from.id}`, kind: "transfer", label: `Move money from ${from.name}`, cost: 0, days: 0, amount, fromItem: from.id, ...fits(company, 0, committed), shouldWork: enough,
        effect: enough ? `Closes the gap, and ${from.name} stays within its limit.` : known ? `${from.name} does not have enough left.` : `${from.name} has no expenses recorded, so nobody can tell what is left.`,
        risk: enough ? ["low", `Less is left in ${from.name}.`] : ["high", "It could put the other budget over its limit."],
      };
    });
    return [...suggest(transfers, () => 0), {
      id: "raise-limit", kind: "limit_change", label: "Approve a higher limit", cost: amount, days: 0, amount, ...fits(company, amount, committed), shouldWork: true, suggested: false,
      effect: "Closes the gap by adding new money.", risk: ["medium", "Spends money that was not planned."],
    }, {
      id: "pause", kind: "task", label: "Pause spending that can wait", cost: 0, days: 0, ...fits(company, 0, committed), shouldWork: false, suggested: false,
      effect: "Stops the gap growing, but does not close it.", risk: ["high", "The budget stays over its limit."],
    }];
  },

  proof({ item, response, after, company, entries, now }) {
    const from = company.items.find(({ id }) => id === response.fromItem);
    const isApproved = ({ type, fromItem }) => type === response.kind && fromItem === response.fromItem;
    const changes = after.filter(({ type }) => type === "transfer" || type === "limit_change");
    const total = changes.filter(isApproved).reduce((sum, { value }) => sum + value, 0);
    const other = from && totals(from, entries, now);
    return {
      measured: after.length > 0,
      required: [
        response.kind === "transfer" ? { text: `A transfer from ${from.name}, no larger than approved`, met: total > 0 && total <= response.amount }
          : response.kind === "limit_change" ? { text: "A limit increase, no larger than approved", met: total > 0 && total <= response.amount }
            : { text: "A refund or credit", met: after.some(({ type }) => type === "credit") },
        { text: "No other transfer or limit increase, because it was not approved", met: changes.every(isApproved) },
        ...(from ? [{ text: `${from.name} within its own limit`, met: other.spent <= other.limit }] : []),
      ],
    };
  },

  /** The approved change in full, or only half of it. Pausing brings one more bill. */
  simulate({ item, response, works, now }) {
    const at = now + HOUR;
    if (response.kind === "task") return [simulated(item, "expense", at, Math.max(1, Math.round(item.approvedLimit / 100)), { note: "A bill that could not wait" })];
    const amount = works ? response.amount : Math.max(1, Math.floor(response.amount / 2));
    return [simulated(item, response.kind, at, amount, response.fromItem ? { fromItem: response.fromItem } : { note: "Approved increase" })];
  },
  idle: () => [],
};

/** What was spent, and the limit after every recorded change, in the period so far. */
function totals(item, entries, now) {
  const inPeriod = ({ at }) => Date.parse(at) >= Date.parse(item.period.from) && Date.parse(at) <= now;
  const own = entriesAbout(entries, item.id).filter(inPeriod);
  // A transfer is recorded on the budget that receives it, and reduces the one that gives.
  const given = entries.filter((entry) => entry.type === "transfer" && entry.fromItem === item.id && inPeriod(entry));
  const sum = (list, ...types) => list.reduce((total, { type, value }) => total + (types.includes(type) ? value : 0), 0);
  return {
    own, given,
    spent: round(sum(own, "expense") - sum(own, "credit")),
    limit: round(item.approvedLimit + sum(own, "limit_change", "transfer") - sum(given, "transfer")),
  };
}
