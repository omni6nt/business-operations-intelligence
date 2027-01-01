// The engine, offered to everyone. Any agentic site can send its own company setup and records
// and get back what fails, why, and which records show it. It runs in the caller's visitor's
// browser, on this site's origin. Nothing is stored or sent to a server.
import { detect } from "./lib/core/detect.js";
import { parseTime } from "./lib/core/values.js";

const MOST_RECORDS = 500;

export function checkAction(availability, callerOrigins = []) {
  return {
    name: "check_operations", availability, callerOrigins, effect: "read",
    description: "Check a company's own records against its own rules for stock running out, budgets going over and equipment readings rising. Give the setup, the records and the time. Returns each rule's result with its reason and the ids of the records behind it. Too few, old or contradictory records are never called healthy. Changes and stores nothing.",
    // The runtime's schemas must name every field of an object, so both files travel as JSON text.
    inputSchema: {
      type: "object", required: ["company", "records", "now"], additionalProperties: false,
      properties: {
        company: { type: "string", maxLength: 60_000, description: "JSON text: departments, items, rules and limits. The format is in docs/company-file.md of this site's repository." },
        records: { type: "string", maxLength: 65_000, description: `JSON text: a list of at most ${MOST_RECORDS} dated records about the items.` },
        now: { type: "string", maxLength: 40, description: "The moment to check at, such as 2026-12-29T07:00:00+01:00." },
      },
    },
    execute: ({ company: setup, records, now }) => {
      let company, entries;
      try { [company, entries] = [JSON.parse(setup), JSON.parse(records)]; } catch { return { ok: false, problems: ["company and records must be JSON text."] }; }
      const at = parseTime(now);
      if (at === null) return { ok: false, problems: ["now must be a full date and time with a time zone."] };
      if (!Array.isArray(entries) || entries.length > MOST_RECORDS) return { ok: false, problems: [`Send at most ${MOST_RECORDS} records.`] };
      const answer = detect({ company, entries, now: at });
      if (!answer.ok) return { ok: false, problems: answer.problems.slice(0, 20) };
      return { ok: true, results: answer.results.map(({ rule, item, department, state, label, reason, evidence }) => ({ rule, item, department, state, ...(label ? { certainty: label } : {}), reason, evidence: evidence.map(({ id }) => id) })) };
    },
  };
}
