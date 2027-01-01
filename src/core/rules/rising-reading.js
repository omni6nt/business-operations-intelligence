// Are readings at or above a limit, or climbing towards it? Works for any measured equipment.
// The readings are facts. What causes them is not known until somebody looks, so a failure
// here is only ever a suspicion.
import { entriesAbout } from "../entries.js";
import { DAY, HOUR, round } from "../values.js";
import { fits, notEnoughData, simulated, suggest } from "./shared.js";

export const risingReading = {
  itemKind: "equipment",
  label: "suspected",
  why: "The readings are recorded facts, but they do not show the cause. Somebody has to inspect it.",
  settings: {
    limit: { min: -100, max: 1000 },
    readingsInARow: { min: 2, max: 20, whole: true },
    risingBy: { min: 0.1, max: 500 },
    staleAfterHours: { min: 0.1, max: 720 },
  },

  evaluate({ rule, item, entries, now }) {
    const all = entriesAbout(entries, item.id, { until: now, types: ["reading"] });
    // Readings at one moment are one reading, however many times it was recorded.
    const moments = [...new Set(all.map(({ at }) => Date.parse(at)))].slice(-rule.readingsInARow);
    const recent = all.filter(({ at }) => moments.includes(Date.parse(at)));
    const readings = moments.map((moment) => recent.filter(({ at }) => Date.parse(at) === moment).reduce((a, b) => (b.value < a.value ? b : a)));
    const disagree = recent.some((entry) => entry.value !== readings[moments.indexOf(Date.parse(entry.at))].value);
    if (readings.length < rule.readingsInARow) {
      return notEnoughData(`The rule for ${item.name} needs ${rule.readingsInARow} readings and has ${readings.length}.`, readings);
    }
    const gapTooLong = (from, until) => until - Date.parse(from.at) > rule.staleAfterHours * HOUR;
    if (gapTooLong(readings.at(-1), now)) return notEnoughData(`The last reading for ${item.name} is too old.`, readings);
    if (readings.some((reading, index) => index > 0 && gapTooLong(readings[index - 1], Date.parse(reading.at)))) {
      return notEnoughData(`There is a gap in the recent readings for ${item.name}.`, readings);
    }

    // Readings at one moment disagree. If even the lowest are all too high, the finding is
    // still real. Anything better than that cannot be trusted.
    if (disagree && readings.some(({ value }) => value < rule.limit)) {
      return notEnoughData(`Readings for ${item.name} taken at the same time disagree. Take another reading.`, recent);
    }

    const values = readings.map(({ value }) => value);
    const rise = round(values.at(-1) - values[0]);
    const atLimit = values.filter((value) => value >= rule.limit).length;
    const climbing = rise >= rule.risingBy && values.every((value, index) => index === 0 || value > values[index - 1]);
    const listed = `${values.join(", ")} ${item.unit}`;
    const [state, reason] = atLimit === values.length
      ? ["fails", `The last ${values.length} readings for ${item.name} are at or above ${rule.limit} ${item.unit}: ${listed}.`]
      : climbing ? ["fails", `${item.name} rose by ${rise} ${item.unit} over the last ${values.length} readings: ${listed}.`]
        // Some readings are too high, but not enough of them to raise a problem. Not healthy either.
        : atLimit > 0 ? ["watching", `Some recent readings for ${item.name} are at or above ${rule.limit} ${item.unit}: ${listed}.`]
          : ["passes", `The last ${values.length} readings for ${item.name} are below ${rule.limit} ${item.unit}: ${listed}.`];
    return { state, reason, facts: { values, limit: rule.limit, rise }, urgencyDays: atLimit > 0 ? 0 : 1, evidence: recent.map(({ id }) => id) };
  },
  explain({ facts }, { rule, item }) {
    return {
      workings: [["Latest readings", facts.values.map((value) => `${value} ${item.unit}`).join(", "), "text"], ["Company's limit", facts.limit, "item"], ["Change over those readings", facts.rise, "item"], ["Rise that counts", rule.risingBy, "item"]],
      unknown: "The readings do not show the cause. Somebody has to inspect it.",
    };
  },

  responses({ rule, item, company, committed }) {
    const checks = item.checks.map(({ id, label, cost, hours, inspects }) => ({
      id, kind: "check", label, cost, days: hours / 24, inspects, ...fits(company, cost, committed), shouldWork: inspects,
      effect: inspects ? "Can find the cause." : "Does not find the cause, so it cannot close the problem on its own.",
      // The rule's own limit on how long the item may go without a reading.
      risk: !inspects ? ["high", "The cause stays unknown."] : hours > rule.staleAfterHours ? ["medium", "It could get worse while waiting."] : ["low", "It is looked at soon."],
    }));
    return suggest(checks, (a, b) => a.days - b.days || a.cost - b.cost);
  },

  proof({ rule, item, after, entries }) {
    const inspection = after.findLast(({ type }) => type === "inspection");
    const readings = after.filter(({ type, at }) => type === "reading" && (!inspection || Date.parse(at) > Date.parse(inspection.at)));
    const enough = new Set(readings.map(({ at }) => Date.parse(at))).size >= rule.readingsInARow;
    return {
      measured: enough,
      required: [
        { text: "A recorded inspection", met: Boolean(inspection) },
        { text: `${rule.readingsInARow} new readings after the inspection`, met: enough && Boolean(inspection) },
      ],
      // Readings from before the action say nothing about whether it worked.
      judge: entries.filter((entry) => entry.item !== item.id || entry.type !== "reading" || readings.includes(entry)),
    };
  },

  /** An inspection and the readings after it: back to normal, or still too high. */
  simulate({ rule, item, response, works, now }) {
    const start = now + response.days * DAY + HOUR / 2;
    const gap = Math.min(HOUR, (rule.staleAfterHours * HOUR) / 2);
    const readings = Array.from({ length: rule.readingsInARow }, (_, index) => {
      const step = rule.risingBy * (0.2 + 0.2 * index);
      return simulated(item, "reading", start + gap * (index + 1), works && response.inspects ? rule.limit - rule.risingBy * 0.2 - step : rule.limit + step);
    });
    return [...(response.inspects ? [simulated(item, "inspection", start, undefined, { note: works ? "Cause found and repaired" : "Looked at, but the cause was not found" })] : []), ...readings];
  },

  /** While time passes, the readings stay where they were. */
  idle({ rule, item, from, until, entries }) {
    const last = entriesAbout(entries, item.id, { until: from, types: ["reading"] }).at(-1);
    if (!last) return [];
    const gap = (rule.staleAfterHours * HOUR) / 2;
    return Array.from({ length: Math.floor((until - from) / gap) }, (_, index) => simulated(item, "reading", from + gap * (index + 1), last.value));
  },
};
