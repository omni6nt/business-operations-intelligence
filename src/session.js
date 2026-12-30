// One visitor's work on one sample company: the company's own records, the records they add,
// and the clock. Every answer comes from detect(). Nothing here knows about any one company.
import { detect } from "./core/detect.js";
import { entryProblems } from "./core/entries.js";
import { DAY, parseTime } from "./core/values.js";

/** A typed record may be dated at most this far after the session's clock. */
const MOST_DAYS_AHEAD = 7;

export class Session {
  #sample;
  #typed = [];

  constructor(sample) {
    this.#sample = structuredClone(sample);
    const { ok, problems } = this.detect();
    if (!ok) throw new Error(problems.join(" "));
  }

  get company() { return structuredClone(this.#sample.company); }
  get typed() { return structuredClone(this.#typed); }
  /** The time zone of the sample, such as "+01:00". */
  get zone() { return /(Z|[+-]\d\d:\d\d)$/.exec(this.#sample.startsAt)[1]; }
  /** The sample's own moment, moved forward by any later record the visitor adds. */
  get now() { return Math.max(Date.parse(this.#sample.startsAt), ...this.#typed.map(({ at }) => Date.parse(at))); }

  detect() {
    return detect({ company: this.#sample.company, entries: [...this.#sample.entries, ...this.#typed], now: this.now });
  }

  /**
   * Add a typed record and check every rule again.
   * @param fields { item, type, at, value?, note?, fromItem? }
   */
  add({ item, type, at, value, note, fromItem }) {
    const entry = {
      id: `typed-${this.#typed.length + 1}`, item, type, at, source: "typed",
      ...(value === undefined ? {} : { value }), ...(note ? { note } : {}), ...(fromItem ? { fromItem } : {}),
    };
    const time = parseTime(at);
    // The clock may move forward, but one mistyped year must not make every record old.
    if (time !== null && time > this.now + MOST_DAYS_AHEAD * DAY) {
      return { ok: false, problems: [`The time is more than ${MOST_DAYS_AHEAD} days after the last record.`] };
    }
    const problems = entryProblems(this.#sample.company, entry, Math.max(this.now, time ?? 0));
    if (problems.length) return { ok: false, problems };
    this.#typed.push(entry);
    return { ok: true, entry: structuredClone(entry) };
  }

  /** Forget the records the visitor added. */
  reset() { this.#typed = []; }
}
