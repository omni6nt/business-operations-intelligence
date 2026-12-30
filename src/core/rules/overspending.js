// Has recorded spending gone over an approved limit? Works for any budget.
import { entriesAbout } from "../entries.js";
import { DAY, round } from "../values.js";
import { notEnoughData } from "./shared.js";

export const overspending = {
  itemKind: "budget",
  label: "confirmed",
  why: "The recorded expenses add up to more than the company's limit for this budget.",
  settings: {
    failAbovePercent: { min: 1, max: 100 },
    staleAfterDays: { min: 1, max: 366 },
  },

  evaluate({ rule, item, entries, now }) {
    const from = Date.parse(item.period.from);
    const to = Date.parse(item.period.to);
    if (now < from || now >= to) return notEnoughData(`The period of ${item.name} is not current.`);
    const inPeriod = ({ at }) => Date.parse(at) >= from && Date.parse(at) <= now;
    const own = entriesAbout(entries, item.id).filter(inPeriod);
    // A transfer is recorded on the budget that receives it, and reduces the one that gives.
    const given = entries.filter((entry) => entry.type === "transfer" && entry.fromItem === item.id && inPeriod(entry));
    const sum = (list, ...types) => list.reduce((total, { type, value }) => total + (types.includes(type) ? value : 0), 0);
    // Credits alone say nothing about what was spent.
    const expenses = own.filter(({ type }) => type === "expense");
    if (expenses.length === 0) return notEnoughData(`No expenses are recorded for ${item.name} in this period.`, own);

    const spent = round(sum(own, "expense") - sum(own, "credit"));
    if (spent < 0) return notEnoughData(`More was credited to ${item.name} than was spent, so the records do not add up.`, own);
    const limit = round(item.approvedLimit + sum(own, "limit_change", "transfer") - sum(given, "transfer"));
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
};
