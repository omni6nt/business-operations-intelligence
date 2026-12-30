// Runs a company's rules against its records. Plain calculation, with no AI: the same setup,
// records and time always give the same result.
//
//   passes            recent records show that the rule is met
//   fails             the rule is broken: this is a finding
//   watching          a warning sign, but too little to raise a finding
//   not_enough_data   records are missing, old or contradictory
import { companyProblems, RULE_TYPES } from "./company.js";
import { entryProblems } from "./entries.js";

/**
 * @returns {{ ok: false, problems: string[] } | { ok: true, results: object[], findings: object[] }}
 *   results: one for every enabled rule. findings: the failures, most urgent first.
 */
export function detect({ company, entries, now }) {
  const problems = companyProblems(company);
  if (problems.length) return { ok: false, problems };
  if (!Number.isFinite(now)) return { ok: false, problems: ["The time to check at is missing."] };
  if (!Array.isArray(entries)) return { ok: false, problems: ["The records are not readable."] };
  // One bad record refuses the whole run. Leaving it out quietly could hide a problem.
  const seen = new Set();
  for (const entry of entries) {
    const wrong = entryProblems(company, entry, now);
    if (seen.has(entry?.id)) wrong.push("Another record has the same id.");
    seen.add(entry?.id);
    problems.push(...wrong.map((problem) => `Record ${String(entry?.id).slice(0, 60)}: ${problem}`));
  }
  if (problems.length) return { ok: false, problems };

  const results = company.rules.filter(({ enabled }) => enabled).map((rule) => evaluateRule(company, rule, entries, now));
  const findings = results.filter(({ state }) => state === "fails").sort((a, b) => a.urgencyDays - b.urgencyDays);
  return { ok: true, results, findings };
}

function evaluateRule(company, rule, entries, now) {
  const type = RULE_TYPES[rule.type];
  const item = company.items.find(({ id }) => id === rule.item);
  const { evidence, ...result } = type.evaluate({ rule, item, entries, now });
  return {
    rule: rule.id,
    type: rule.type,
    item: item.id,
    department: rule.department,
    ...result,
    // Only a finding is confirmed or suspected, and it says why.
    ...(result.state === "fails" ? { label: type.label, why: type.why } : {}),
    settings: Object.fromEntries(Object.keys(type.settings).map((name) => [name, rule[name]])),
    // The records themselves, so that every finding can be traced.
    evidence: evidence.map((id) => structuredClone(entries.find((entry) => entry.id === id))),
  };
}
