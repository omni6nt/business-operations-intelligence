/** The answer when records are missing, old or contradictory. It never counts as healthy. */
export const notEnoughData = (reason, entries = []) => ({ state: "not_enough_data", reason, evidence: entries.map(({ id }) => id) });
