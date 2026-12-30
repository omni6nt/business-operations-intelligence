// Are readings at or above a limit, or climbing towards it? Works for any measured equipment.
// The readings are facts. What causes them is not known until somebody looks, so a failure
// here is only ever a suspicion.
import { entriesAbout } from "../entries.js";
import { HOUR, round } from "../values.js";
import { notEnoughData } from "./shared.js";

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
};
