import { round } from "../values.js";

/** Whether a cost fits the company's private limits, after money already promised elsewhere. */
export const fits = ({ limits }, cost, committed = 0) => ({ withinCash: cost <= limits.cash - committed, withinOrderLimit: cost <= limits.singleOrder });

/** Mark the first response, in the given order, that fits the limits and should work. */
export function suggest(responses, order) {
  const best = responses.filter((response) => response.shouldWork && response.withinCash && response.withinOrderLimit).sort(order)[0];
  return responses.map((response) => ({ ...response, suggested: response === best }));
}

/** A simulated record. `at` is in milliseconds. */
export const simulated = (item, type, at, value, more = {}) => ({ item: item.id, type, at, ...(value === undefined ? {} : { value: round(value) }), ...more });

/** The answer when records are missing, old or contradictory. It never counts as healthy. */
export const notEnoughData = (reason, entries = []) => ({ state: "not_enough_data", reason, evidence: entries.map(({ id }) => id) });
