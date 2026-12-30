// Will stock run out before more can arrive? Works for anything counted, used and delivered.
import { entriesAbout } from "../entries.js";
import { DAY, HOUR, round } from "../values.js";
import { fits, notEnoughData, suggest } from "./shared.js";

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
    const counts = entriesAbout(entries, item.id, { until: now, types: ["count"] });
    const latest = counts.filter(({ at }) => Date.parse(at) === Date.parse(counts.at(-1).at));
    const best = latest.reduce((a, b) => (b.value > a.value ? b : a), latest[0]);
    if (latest.every(({ value }) => value === best.value)) return this.evaluateFrom({ rule, item, entries, now });
    // Two counts disagree. A shortage that even the highest count shows is still real.
    // Anything better than that cannot be trusted.
    const others = latest.filter((entry) => entry !== best);
    const result = this.evaluateFrom({ rule, item, entries: entries.filter((entry) => !others.includes(entry)), now });
    if (result.state !== "fails") return notEnoughData(`Stock counts for ${item.name} made at the same time disagree. Count the stock again.`, latest);
    return { ...result, reason: `Stock counts made at the same time disagree. Using the highest: ${result.reason}`, evidence: [...result.evidence, ...others.map(({ id }) => id)] };
  },

  evaluateFrom({ rule, item, entries, now }) {
    const all = entriesAbout(entries, item.id, { until: now });
    const isStale = (entry) => now - Date.parse(entry.at) > rule.staleAfterHours * HOUR;

    const countAt = all.findLastIndex(({ type }) => type === "count");
    if (countAt < 0) return notEnoughData(`No stock count is recorded for ${item.name}.`);
    const count = all[countAt];
    if (isStale(count)) return notEnoughData(`The last stock count for ${item.name} is too old.`, [count]);

    // Nobody can tell whether the count already includes something recorded at its own moment.
    const sameMoment = all.filter((entry) => entry.type !== "count" && Date.parse(entry.at) === Date.parse(count.at));
    if (sameMoment.length) return notEnoughData(`Stock of ${item.name} was moved at the same time as it was counted, so the count is unclear. Count the stock again.`, [count, ...sameMoment]);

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
  /** How the result was worked out, and what the records cannot say. */
  explain({ facts }) {
    return {
      workings: [
        ["In stock now", facts.onHand, "item"], ["Average use a day", facts.perDay, "item"], ["Days recorded in that average", facts.daysRecorded, "number"],
        ["Stock lasts", facts.daysCover, "days"], ["Slowest delivery takes", facts.slowestDeliveryDays, "days"], ["Company's minimum cover", facts.minimumDaysCover, "days"],
      ],
      unknown: "The records do not say whether use will continue at this rate.",
    };
  },

  /** The company's own order options, and a supplier quote where it has a supplier page. */
  responses({ rule, item, company, result }) {
    const { onHand, perDay, slowestDeliveryDays } = result.facts;
    const orders = item.orderOptions.map(({ quantity, delivery }) => {
      const terms = item.deliveries.find(({ id }) => id === delivery);
      const cost = round(quantity * terms.unitCost + terms.fee);
      const inTime = terms.days < onHand / perDay;
      const cover = (Math.max(0, onHand - perDay * terms.days) + quantity) / perDay;
      const lasts = cover > slowestDeliveryDays && cover >= rule.minimumDaysCover;
      const spare = cover - Math.max(slowestDeliveryDays, rule.minimumDaysCover);
      return {
        id: `order-${quantity}-${delivery}`, kind: "order", label: `Order ${quantity} ${item.unit}, ${terms.name.toLowerCase()} delivery`,
        cost, days: terms.days, quantity, ...fits(company, cost), shouldWork: inTime && lasts,
        effect: `${inTime ? "Arrives before stock runs out" : "Arrives after stock runs out"}, and then lasts ${round(cover, 1)} days.`,
        risk: !inTime ? ["high", "Stock runs out first."] : !lasts ? ["high", "The rule would still fail."]
          : spare < 1 ? ["medium", "Less than a day to spare."] : ["low", "More than a day to spare."],
      };
    });
    const quote = item.supplierPage ? [{
      id: "supplier-quote", kind: "quote", label: "Ask the supplier for a quote", cost: 0, days: 0, ...fits(company, 0), shouldWork: false,
      effect: "A request for a price only. It is not an order or a payment, and it adds no stock.", risk: ["high", "Stock keeps falling until something is ordered."],
    }] : [];
    return [...suggest(orders, (a, b) => a.cost - b.cost), ...quote.map((response) => ({ ...response, suggested: false }))];
  },

  /** What must be recorded after the action. `measured` says whether the outcome can be judged. */
  proof({ item, response, after }) {
    const deliveries = after.filter(({ type }) => type === "delivery");
    const last = Math.max(0, ...deliveries.map(({ at }) => Date.parse(at)));
    const counted = after.some(({ type, at }) => type === "count" && Date.parse(at) > last);
    const received = deliveries.reduce((sum, { value }) => sum + value, 0);
    return {
      measured: counted,
      required: [
        response.kind === "order"
          ? { text: `A delivery of no more than the approved ${response.quantity} ${item.unit}`, met: received > 0 && received <= response.quantity }
          : { text: "An approved order and its delivery. A quote adds no stock", met: false },
        { text: "A stock count made after the delivery", met: counted && received > 0 },
      ],
    };
  },
};
