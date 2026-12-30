// Will stock run out before more can arrive? Works for anything counted, used and delivered.
import { entriesAbout } from "../entries.js";
import { DAY, HOUR, round } from "../values.js";
import { notEnoughData } from "./shared.js";

export const stockShortage = {
  itemKind: "stock",
  label: "confirmed",
  why: "The recorded stock and recorded use put the cover below the company's limit. The run-out date is a projection.",
  settings: {
    minimumDaysCover: { min: 0, max: 365 },
    averageOverDays: { min: 1, max: 90, whole: true },
    minimumDaysRecorded: { min: 1, max: 90, whole: true },
    staleAfterHours: { min: 1, max: 8760 },
  },

  evaluate({ rule, item, entries, now }) {
    const all = entriesAbout(entries, item.id, { until: now });
    const isStale = (entry) => now - Date.parse(entry.at) > rule.staleAfterHours * HOUR;

    const countAt = all.findLastIndex(({ type }) => type === "count");
    if (countAt < 0) return notEnoughData(`No stock count is recorded for ${item.name}.`);
    const count = all[countAt];
    if (isStale(count)) return notEnoughData(`The last stock count for ${item.name} is too old.`, [count]);

    // The last count, plus deliveries and minus use recorded after it.
    const later = all.slice(countAt + 1).filter(({ type }) => type !== "count");
    const onHand = later.reduce((left, { type, value }) => left + (type === "delivery" ? value : -value), count.value);
    if (onHand < 0) return notEnoughData(`More ${item.name} was used than was counted, so the records do not add up. Count the stock again.`, [count, ...later]);

    const use = all.filter(({ type, at }) => type === "use" && now - Date.parse(at) <= rule.averageOverDays * DAY);
    // Several records on one day are one day's use. A day with no record is unknown, not zero.
    const daysRecorded = new Set(use.map(({ at }) => at.slice(0, 10))).size;
    if (daysRecorded < rule.minimumDaysRecorded) {
      return notEnoughData(`Use of ${item.name} is recorded for ${daysRecorded} of the last ${rule.averageOverDays} days. The rule needs ${rule.minimumDaysRecorded}.`, use);
    }
    if (isStale(use.at(-1))) return notEnoughData(`The last recorded use of ${item.name} is too old.`, use);

    const perDay = use.reduce((sum, { value }) => sum + value, 0) / daysRecorded;
    const slowest = item.deliveries.reduce((a, b) => (b.days > a.days ? b : a));
    const evidence = [...new Set([count, ...later, ...use])].map(({ id }) => id);
    const facts = { onHand: round(onHand), perDay: round(perDay), daysRecorded, slowestDeliveryDays: slowest.days, minimumDaysCover: rule.minimumDaysCover };
    if (perDay === 0) return { state: "passes", reason: `No use of ${item.name} was recorded in the period.`, facts: { ...facts, daysCover: null }, evidence };

    const daysCover = onHand / perDay;
    const fails = daysCover <= slowest.days || daysCover < rule.minimumDaysCover;
    return {
      state: fails ? "fails" : "passes",
      reason: `${item.name}: ${round(onHand)} ${item.unit} last ${round(daysCover, 1)} days at ${round(perDay, 1)} a day. ${slowest.name} delivery takes ${slowest.days} days, and the minimum cover is ${rule.minimumDaysCover} days.`,
      facts: { ...facts, daysCover: round(daysCover) },
      urgencyDays: daysCover,
      evidence,
    };
  },
};
