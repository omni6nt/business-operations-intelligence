// One visitor's work on one sample company: the company's own records, and an ordered log of
// what the visitor did. Records, clock and problems are all worked out from that log, so there
// is one source of truth. Every verdict comes from detect(). Nothing here knows any one company.
import { detect } from "./core/detect.js";
import { entryProblems } from "./core/entries.js";
import { changeCompany } from "./core/company.js";
import { simulate, waysFor } from "./core/respond.js";
import { DAY, isObject, parseTime } from "./core/values.js";
import { costOf, isOpen, MOST_DAYS_AHEAD, openProblem, outcomeOf, responsesFor, settle, take } from "./workflow.js";

const VERSION = 1;
const MOST_STEPS = 5000;

export class Session {
  #sample;
  #company;
  #steps = [];
  #typed = [];
  #problems = [];
  #clock;

  constructor(sample) {
    this.#sample = structuredClone(sample);
    this.#company = this.#sample.company;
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

  get company() { return structuredClone(this.#company); }
  /** Records added to the sample: typed by the visitor, or simulated for them. */
  get typed() { return structuredClone(this.#typed); }
  /** Cash spent on, or promised to, approved responses. */
  get committed() { return this.#problems.reduce((sum, problem) => sum + costOf(problem), 0); }
  get problems() { return structuredClone(this.#problems); }
  /** The time zone of the sample, such as "+01:00". */
  get zone() { return /(Z|[+-]\d\d:\d\d)$/.exec(this.#sample.startsAt)[1]; }
  /** The sample's own moment, moved forward by any later record or action. */
  get now() { return this.#clock; }
  /** A real business, not a sample. Its clock is the real one: each step moves it to the time on the device. */
  get live() { return this.#sample.live === true; }

  detect() {
    return detect({ company: this.#company, entries: this.#entries, now: this.now });
  }
  /** The records behind some ids, such as those in a problem's history. All of them for null. */
  records(ids) { return structuredClone(this.#entries.filter(({ id }) => ids === null || ids.includes(id))); }
  /** The responses to compare for a rule. None when it does not fail. */
  responses(rule) {
    const problem = this.#problems.find((entry) => entry.rule === rule && isOpen(entry));
    const view = this.#view(rule, new Date().toISOString());
    return view.finding?.state === "fails" ? responsesFor(problem ?? { quotes: {} }, view) : [];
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
    [this.#steps, this.#typed, this.#problems, this.#company] = [[], [], [], this.#sample.company];
    this.#clock = Date.parse(this.#sample.startsAt);
  }

  get #entries() { return [...this.#sample.entries, ...this.#typed]; }
  #view(rule, device) {
    return { company: this.#company, entries: this.#entries, now: this.now, committed: this.committed, finding: this.detect().results.find((result) => result.rule === rule), addedCount: this.#typed.length, device };
  }

  #apply(step) {
    if (parseTime(step.device) === null) return refuse("The step has no time.");
    const before = this.#clock;
    if (this.live) this.#clock = Math.max(before, Date.parse(step.device));
    const answer = Object.hasOwn(this.#own, step.do) ? this.#own[step.do](step) : this.#work(step);
    if (!answer.ok) { this.#clock = before; return answer; }
    // Looking again leaves one mark, however often it happens.
    if (step.do === "look" && this.#steps.at(-1)?.do === "look") this.#steps.pop();
    this.#steps.push(step);
    // A record or a later moment can make a rule pass again.
    this.#problems = this.#problems.map((problem) => settle(problem, this.#view(problem.rule, step.device)));
    return structuredClone(answer);
  }

  /** Steps about the company as a whole. Every other step is about one problem. */
  #own = {
    record: (step) => this.#record(step),
    /** Check again at the real time, so that old records count as old. */
    look: () => (this.live ? { ok: true } : refuse("A sample keeps its own day.")),
    simulate: (step) => this.#simulate(step),
    setting: ({ rule, setting, value }) => this.#change(rule, (next) => {
      const found = next.rules.find(({ id }) => id === rule);
      if (found && Object.hasOwn(found, setting) && typeof found[setting] === "number") found[setting] = value;
      else next.rules = null;
    }),
    limit: ({ limit, value }) => this.#change(null, (next) => { if (Object.hasOwn(next.limits, limit)) next.limits[limit] = value; else next.limits = null; }),
  };

  /** A rule cannot change under a response that has been approved, or the goal would move. */
  #change(rule, edit) {
    if (this.#problems.some((problem) => isOpen(problem) && problem.approval && (rule === null || problem.rule === rule))) return refuse("A response is approved and not finished, so this cannot change until it is.");
    const answer = changeCompany(this.#company, edit);
    if (answer.ok) this.#company = answer.company;
    return answer.ok ? { ok: true } : answer;
  }

  /** Records for what follows an action, all marked as a simulation. They prove things the same way. */
  #simulate({ rule, works }) {
    const problem = this.#problems.find((entry) => entry.rule === rule && entry.status === "checking");
    if (!problem || !waysFor(this.#company, rule, problem.approval.response).includes(works)) return refuse("There is no recorded action to follow.");
    const missing = outcomeOf(problem, this.#view(rule)).missing;
    if (works === "rest" && !missing) return refuse("Nothing is missing from this delivery.");
    const busy = this.#problems.filter(({ status }) => status === "checking").map((entry) => entry.rule);
    const made = simulate({ company: this.#company, rule, response: problem.approval.response, works, entries: this.#entries, now: this.now, results: this.detect().results, busy, missing });
    for (const record of made) this.#typed.push({ id: `typed-${this.#typed.length + 1}`, ...record, at: this.stamp(record.at), source: "replay" });
    this.#clock = Math.max(this.#clock, ...made.map(({ at }) => at));
    return { ok: true, count: made.length };
  }

  /** A moment written in the sample's time zone. */
  stamp(time) {
    const [, sign, hours, minutes] = /([+-])(\d\d):(\d\d)/.exec(this.zone) ?? [null, "+", "0", "0"];
    const shift = (sign === "-" ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * 60_000;
    return `${new Date(Math.round(time / 1000) * 1000 + shift).toISOString().slice(0, 19)}${this.zone}`;
  }

  #record({ do: _, device: __, item, type, at, value, note, fromItem }) {
    const entry = {
      id: `typed-${this.#typed.length + 1}`, item, type, at, source: "typed",
      ...(value === undefined ? {} : { value }), ...(note ? { note } : {}), ...(fromItem ? { fromItem } : {}),
    };
    const time = parseTime(at);
    // The clock may move forward, but one mistyped year must not make every record old.
    if (time !== null && time > this.now + MOST_DAYS_AHEAD * DAY) return refuse(`The time is more than ${MOST_DAYS_AHEAD} days after the last record.`);
    const problems = entryProblems(this.#company, entry, Math.max(this.now, time ?? 0));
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
