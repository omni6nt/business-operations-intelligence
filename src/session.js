// One visitor's work on one sample company: the company's own records, and an ordered log of
// what the visitor did. Records, clock and problems are all worked out from that log, so there
// is one source of truth. Every verdict comes from detect(). Nothing here knows any one company.
import { detect } from "./core/detect.js";
import { entryProblems } from "./core/entries.js";
import { responsesTo } from "./core/respond.js";
import { DAY, isObject, parseTime } from "./core/values.js";
import { isOpen, MOST_DAYS_AHEAD, openProblem, outcomeOf, settle, take } from "./workflow.js";

const VERSION = 1;
const MOST_STEPS = 5000;

export class Session {
  #sample;
  #steps = [];
  #typed = [];
  #problems = [];
  #clock;

  constructor(sample) {
    this.#sample = structuredClone(sample);
    this.#clock = Date.parse(this.#sample.startsAt);
    const { ok, problems } = this.detect();
    if (!ok) throw new Error(problems.join(" "));
  }

  /**
   * Rebuild a session from saved text. Every step passes the same checks as when it was taken,
   * so a saved result is never believed. Throws if any step is refused.
   */
  static restore(sample, text) {
    const session = new Session(sample);
    const saved = JSON.parse(text);
    if (!isObject(saved) || saved.version !== VERSION || !Array.isArray(saved.steps) || saved.steps.length > MOST_STEPS) throw new Error("The saved data is not readable.");
    for (const step of saved.steps) {
      const { ok, problems } = isObject(step) ? session.#apply(step) : { ok: false, problems: ["A saved step is not readable."] };
      if (!ok) throw new Error(problems.join(" "));
    }
    return session;
  }
  /** Only what the visitor did. No status and no result is saved. */
  save() { return JSON.stringify({ version: VERSION, steps: this.#steps }); }

  get company() { return structuredClone(this.#sample.company); }
  get typed() { return structuredClone(this.#typed); }
  get problems() { return structuredClone(this.#problems); }
  /** The time zone of the sample, such as "+01:00". */
  get zone() { return /(Z|[+-]\d\d:\d\d)$/.exec(this.#sample.startsAt)[1]; }
  /** The sample's own moment, moved forward by any later record or action. */
  get now() { return this.#clock; }

  detect() {
    return detect({ company: this.#sample.company, entries: this.#entries, now: this.now });
  }
  /** The records behind some ids, such as those in a problem's history. */
  records(ids) { return structuredClone(this.#entries.filter(({ id }) => ids.includes(id))); }
  /** The responses to compare for a rule. None when it does not fail. */
  responses(rule) {
    const { finding, ...view } = this.#view(rule);
    return finding?.state === "fails" ? responsesTo({ ...view, finding }) : [];
  }
  /** What a check still needs. Null unless an action is waiting for one. */
  outcome(rule) {
    const problem = this.#problems.find((entry) => entry.rule === rule && entry.status === "checking");
    return problem ? structuredClone(outcomeOf(problem, this.#view(rule))) : null;
  }

  /**
   * Add a typed record and check every rule again.
   * @param fields { item, type, at, value?, note?, fromItem? }
   */
  add(fields) { return this.act({ ...fields, do: "record" }); }

  /** Take one step, such as { do: "approve", rule, name, role, proposal, reviewed }. */
  act(step) { return this.#apply(structuredClone({ ...step, device: new Date().toISOString() })); }

  /** Forget everything the visitor did. */
  reset() {
    [this.#steps, this.#typed, this.#problems] = [[], [], []];
    this.#clock = Date.parse(this.#sample.startsAt);
  }

  get #entries() { return [...this.#sample.entries, ...this.#typed]; }
  #view(rule, device) {
    return { company: this.#sample.company, entries: this.#entries, now: this.now, finding: this.detect().results.find((result) => result.rule === rule), addedCount: this.#typed.length, device };
  }

  #apply(step) {
    if (parseTime(step.device) === null) return refuse("The step has no time.");
    const answer = step.do === "record" ? this.#record(step) : this.#work(step);
    if (!answer.ok) return answer;
    this.#steps.push(step);
    // A record or a later moment can make a rule pass again.
    this.#problems = this.#problems.map((problem) => settle(problem, this.#view(problem.rule, step.device)));
    return structuredClone(answer);
  }

  #record({ do: _, device: __, item, type, at, value, note, fromItem }) {
    const entry = {
      id: `typed-${this.#typed.length + 1}`, item, type, at, source: "typed",
      ...(value === undefined ? {} : { value }), ...(note ? { note } : {}), ...(fromItem ? { fromItem } : {}),
    };
    const time = parseTime(at);
    // The clock may move forward, but one mistyped year must not make every record old.
    if (time !== null && time > this.now + MOST_DAYS_AHEAD * DAY) return refuse(`The time is more than ${MOST_DAYS_AHEAD} days after the last record.`);
    const problems = entryProblems(this.#sample.company, entry, Math.max(this.now, time ?? 0));
    if (problems.length) return { ok: false, problems };
    this.#typed.push(entry);
    this.#clock = Math.max(this.#clock, time);
    return { ok: true, entry };
  }

  #work(step) {
    const view = this.#view(step.rule, step.device);
    if (!view.finding) return refuse("There is no such rule.");
    const at = this.#problems.findIndex((problem) => problem.rule === step.rule && isOpen(problem));
    if (step.do === "investigate") {
      if (at >= 0) return refuse("This problem is already being worked on.");
      if (view.finding.state !== "fails") return refuse("The rule does not fail, so there is no problem to investigate.");
      this.#problems.push(openProblem(`problem-${this.#problems.length + 1}`, view));
      return { ok: true, problem: this.#problems.at(-1) };
    }
    if (at < 0) return refuse("Investigate the problem first.");
    const answer = take(this.#problems[at], step, view);
    if (!answer.ok) return answer;
    this.#problems[at] = answer.problem;
    if (step.do === "action") this.#clock = Math.max(this.#clock, answer.problem.action.at);
    return answer;
  }
}

const refuse = (reason) => ({ ok: false, problems: [reason] });
