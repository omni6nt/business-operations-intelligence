// Will stock run out before more can arrive? Works for anything counted, used and delivered.
import { entriesAbout } from "../entries.js";
import { DAY, HOUR, round } from "../values.js";
import { fits, notEnoughData, simulated, suggest } from "./shared.js";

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

  /** The company's own order options. A supplier's quote replaces the estimate for its order. */
  responses({ rule, item, company, result, committed, quotes }) {
    const { onHand, perDay, slowestDeliveryDays } = result.facts;
    const offer = ({ quantity, delivery }, quote, other) => {
      const option = `order-${quantity}-${delivery}`;
      const terms = item.deliveries.find((entry) => entry.id === delivery);
      const cost = quote ? quote.total : round(quantity * terms.unitCost + terms.fee);
      const arrives = quote ? quote.leadTimeDays : terms.days;
      const inTime = arrives < onHand / perDay;
      const cover = (Math.max(0, onHand - perDay * arrives) + quantity) / perDay;
      const lasts = cover > slowestDeliveryDays && cover >= rule.minimumDaysCover;
      const spare = cover - Math.max(slowestDeliveryDays, rule.minimumDaysCover);
      // With several suppliers, an offer says whose it is.
      const from = quote && item.alsoSoldBy?.length ? String(quote.supplier ?? "").replace(/\s*\(.*\)$/, "") : "";
      return {
        id: other ? `${option}-from-${other.id}` : option, kind: "order", label: `Order ${quantity} ${item.unit}, ${terms.name.toLowerCase()} delivery${from ? `, from ${from}` : ""}`,
        cost, days: arrives, quantity, delivery, ...(other ? { option, supplierId: other.id } : {}), ...(quote ? { quoteId: quote.quoteId } : {}), ...fits(company, cost, committed), shouldWork: inTime && lasts,
        effect: `${inTime ? "Arrives before stock runs out" : "Arrives after stock runs out"}, and then lasts ${round(cover, 1)} days.`,
        risk: !inTime ? ["high", "Stock runs out first."] : !lasts ? ["high", cover <= slowestDeliveryDays ? "Runs low again before a normal delivery could come." : "Less than your minimum cover."]
          : spare < 1 ? ["medium", "Less than a day to spare."] : ["low", "More than a day to spare."],
      };
    };
    const orders = item.orderOptions.flatMap((terms) => {
      const option = `order-${terms.quantity}-${terms.delivery}`;
      const others = (item.alsoSoldBy ?? []).filter(({ id }) => quotes[`${option}-from-${id}`]);
      return [offer(terms, quotes[option]), ...others.map((other) => offer(terms, quotes[`${option}-from-${other.id}`], other))];
    });
    return suggest(orders, (a, b) => a.cost - b.cost);
  },

  /**
   * What must be recorded after the action. `measured` says whether the outcome can be judged.
   * A supplier that quoted must also say what it delivered, and the company's own counts must
   * show that much. Neither side's word is enough.
   */
  proof({ item, response, after, entries, since, now, claim }) {
    const deliveries = after.filter(({ type }) => type === "delivery");
    const last = Math.max(0, ...deliveries.map(({ at }) => Date.parse(at)));
    const counted = after.findLast(({ type, at }) => type === "count" && Date.parse(at) > last);
    const received = deliveries.reduce((sum, { value }) => sum + value, 0);
    const arrived = counted && received > 0 ? arrivedBy({ item, entries, since, now, counted, received }) : null;
    const missing = claim && arrived !== null ? round(Math.max(0, claim.quantity - arrived)) : 0;
    return {
      measured: Boolean(counted),
      required: [
        { text: `A delivery of no more than the approved ${response.quantity} ${item.unit}`, met: received > 0 && received <= response.quantity },
        { text: "A stock count made after the delivery", met: Boolean(counted) && received > 0 },
        ...(response.quoteId ? [
          { text: claim ? `${claim.supplier} says it delivered ${claim.quantity} ${item.unit}` : "The supplier's own delivery note", met: Boolean(claim) },
          { text: arrived === null || !claim ? "Your count agrees with it" : `Your own count shows that ${arrived} ${item.unit} arrived`, met: Boolean(claim) && arrived !== null && missing === 0 },
        ] : []),
      ],
      missing,
      gap: !response.quoteId ? null : !claim ? "The records look right. Now ask the supplier what it delivered, so that the two can be compared."
        : missing ? `${claim.supplier} says it delivered ${claim.quantity} ${item.unit}, but your count shows that ${arrived} arrived. ${missing} ${missing === 1 ? "is" : "are"} missing, so this stays open.` : null,
    };
  },

  ways: ({ quoteId, quantity }) => (quoteId && quantity > 1 ? ["short", "rest"] : []),
  /**
   * Plausible records for what follows an action: as planned, with half the order missing, a few
   * short, or the rest of a short delivery.
   */
  simulate({ item, response, works, now, missing, result }) {
    const { onHand, perDay } = result.facts;
    if (works === "rest") return [simulated(item, "delivery", now + HOUR, missing), simulated(item, "count", now + 2 * HOUR, onHand + missing)];
    const arrives = now + response.days * DAY;
    const received = works === true ? response.quantity : works === "short" ? response.quantity - Math.max(1, Math.round(response.quantity * 0.05)) : Math.max(1, Math.floor(response.quantity / 2));
    const used = [];
    let left = onHand;
    for (let at = now + DAY; at <= arrives; at += DAY) {
      const amount = Math.min(left, Math.round(perDay));
      left -= amount;
      used.push(simulated(item, "use", at - HOUR, amount));
    }
    return [...used, simulated(item, "delivery", arrives, received), simulated(item, "count", arrives + HOUR, left + received)];
  },

  /** What is normally recorded while time passes: daily use, and a count each morning. */
  idle({ item, from, until, result }) {
    if (!result.facts) return [];
    let left = result.facts.onHand;
    const records = [];
    for (let at = from + DAY; at <= until; at += DAY) {
      const amount = Math.min(left, Math.round(result.facts.perDay));
      left -= amount;
      records.push(simulated(item, "use", at - 2 * HOUR, amount), simulated(item, "count", at - HOUR, left));
    }
    return records;
  },
};

/** How much really came in, from the company's own counts either side of it. A typed delivery is only believed when there is no earlier count. */
function arrivedBy({ item, entries, since, now, counted, received }) {
  const all = entriesAbout(entries, item.id, { until: now });
  const before = all.findLast(({ type, at }) => type === "count" && Date.parse(at) <= since);
  if (!before) return received;
  const between = ({ type, at }) => type === "use" && Date.parse(at) > Date.parse(before.at) && Date.parse(at) <= Date.parse(counted.at);
  return round(Math.max(0, counted.value - before.value + all.filter(between).reduce((sum, { value }) => sum + value, 0)));
}
