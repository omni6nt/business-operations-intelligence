import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { investigateStockout } from "../engine.js";
import { changeCompany, companyProblems } from "./company.js";
import { detect } from "./detect.js";

const load = async (name) => JSON.parse(await readFile(new URL(`../../companies/${name}.json`, import.meta.url), "utf8"));
const supermarket = await load("supermarket");
const factory = await load("factory");
const HOUR = 3_600_000;

/** Run the engine on a changed copy of a company. */
function run(sample, change = () => {}, hoursLater = 0) {
  const { company, entries, startsAt } = structuredClone(sample);
  const data = { company, entries, now: Date.parse(startsAt) + hoursLater * HOUR };
  change(data);
  return detect(data);
}
const resultOf = (outcome, rule) => {
  assert.equal(outcome.ok, true, outcome.problems?.join(" "));
  return outcome.results.find((result) => result.rule === rule);
};
const ruleOf = ({ company }, id) => company.rules.find((rule) => rule.id === id);
const about = (data, item, type) => data.entries.filter((entry) => entry.item === item && (!type || entry.type === type));
const drop = (data, item, type) => { data.entries = data.entries.filter((entry) => !(entry.item === item && (!type || entry.type === type))); };
const shift = (list, hours) => { for (const entry of list) entry.at = new Date(Date.parse(entry.at) + hours * HOUR).toISOString(); };
const record = (id, item, type, at, value, more = {}) => ({ id, item, type, at, value, source: "typed", ...more });

describe("the two companies", () => {
  test("the supermarket has three findings of three different kinds", () => {
    const { findings } = run(supermarket);
    assert.deepEqual(findings.map(({ rule, type, label }) => [rule, type, label]), [
      ["cold-room-temperature", "rising_reading", "suspected"],
      ["rice-cover", "stock_shortage", "confirmed"],
      ["facilities-spending", "overspending", "confirmed"],
    ]);
  });
  test("the factory has two findings, and its budget is healthy on its own records", () => {
    const outcome = run(factory);
    assert.deepEqual(outcome.findings.map(({ rule, label }) => [rule, label]), [["motor-temperature", "suspected"], ["film-cover", "confirmed"]]);
    const budget = resultOf(outcome, "maintenance-spending");
    assert.equal(budget.state, "passes");
    assert.deepEqual([budget.private.spent, budget.private.limit], [610000, 900000]);
    // The same rule fails as soon as the records say so.
    const spent = run(factory, (data) => data.entries.push(record("x", "maintenance-budget", "expense", "2026-12-28T10:00:00+01:00", 290001, { note: "Pump" })));
    assert.equal(resultOf(spent, "maintenance-spending").state, "fails");
  });
  test("the figures are right", () => {
    const market = run(supermarket);
    assert.deepEqual(resultOf(market, "rice-cover").facts, { onHand: 24, perDay: 12, daysRecorded: 7, slowestDeliveryDays: 4, minimumDaysCover: 3, daysCover: 2 });
    assert.equal(resultOf(market, "facilities-spending").private.over, 63000);
    assert.deepEqual(resultOf(market, "cold-room-temperature").facts, { values: [4.1, 4.9, 5.6, 6.3], limit: 5, rise: 2.2 });
    assert.equal(resultOf(run(factory), "film-cover").facts.daysCover, 3.6);
  });
  test("the shortage rule agrees with the earlier rice engine", async () => {
    const old = JSON.parse(await readFile(new URL("../../data/sample-supermarket.json", import.meta.url), "utf8"));
    const before = investigateStockout(old);
    const { facts } = resultOf(run(supermarket), "rice-cover");
    assert.deepEqual([facts.onHand, facts.perDay, facts.daysCover, facts.slowestDeliveryDays],
      [before.currentStock, before.averageDailySales, before.daysUntilStockout, before.standardLeadTimeDays]);
  });
});

describe("one engine for any company", () => {
  test("the engine names no company, product, department or machine", async () => {
    const words = new Set(["supermarket", "factory", "cold", "naira", "NGN"]);
    for (const { company } of [supermarket, factory]) {
      for (const { id, name } of [...company.items, ...company.departments]) {
        for (const word of `${id} ${name}`.toLowerCase().match(/[a-z]{4,}/g)) words.add(word);
      }
      words.add(company.name.split(" ")[0].toLowerCase());
    }
    // Ordinary words that describe a kind of record, not a particular company.
    for (const word of ["stock", "budget", "bags", "line", "money"]) words.delete(word);
    const folder = fileURLToPath(new URL(".", import.meta.url));
    const files = (await readdir(folder, { recursive: true })).filter((file) => file.endsWith(".js") && !file.endsWith(".test.js"));
    assert.ok(files.length >= 7);
    for (const file of files) {
      const code = (await readFile(`${folder}/${file}`, "utf8")).toLowerCase();
      for (const word of words) assert.doesNotMatch(code, new RegExp(`\\b${word.toLowerCase()}\\b`), `${file} mentions "${word}"`);
    }
  });
  test("a company it has never seen works from setup alone", () => {
    const at = (day) => `2027-03-${day}T08:00:00Z`;
    const company = {
      name: "Test School", industry: "School", currency: "GHS", limits: { cash: 100, singleOrder: 100 },
      departments: [{ id: "office", name: "Office", contact: "Clerk" }],
      items: [
        { id: "paper", kind: "stock", name: "Exam paper", unit: "reams", deliveries: [{ id: "van", name: "Van", days: 2, fee: 1, unitCost: 1 }], orderOptions: [{ quantity: 5, delivery: "van" }] },
        { id: "boiler", kind: "equipment", name: "Boiler", unit: "bar", checks: [{ id: "look", label: "Look at it", cost: 0, hours: 1, inspects: true }] },
      ],
      rules: [
        { id: "paper-cover", type: "stock_shortage", item: "paper", department: "office", enabled: true, minimumDaysCover: 1, averageOverDays: 5, minimumDaysRecorded: 2, staleAfterHours: 48 },
        { id: "boiler-pressure", type: "rising_reading", item: "boiler", department: "office", enabled: true, limit: 3, readingsInARow: 2, risingBy: 1, staleAfterHours: 48 },
      ],
    };
    const entries = [
      record("a", "paper", "use", at("08"), 4), record("b", "paper", "use", at("09"), 6), record("c", "paper", "count", at("10"), 50),
      record("d", "boiler", "reading", at("09"), 3.1), record("e", "boiler", "reading", at("10"), 3.2),
    ];
    const outcome = detect({ company, entries, now: Date.parse(at("10")) });
    assert.deepEqual(outcome.results.map(({ rule, state }) => [rule, state]), [["paper-cover", "passes"], ["boiler-pressure", "fails"]]);
  });
  test("changing a company's name or industry changes no result", () => {
    const states = (outcome) => outcome.results.map(({ rule, state }) => [rule, state]);
    const renamed = run(supermarket, ({ company }) => { company.name = "Something else"; company.industry = "Small factory"; });
    assert.deepEqual(states(renamed), states(run(supermarket)));
  });
});

describe("changed thresholds change the findings", () => {
  const cases = [
    [supermarket, "facilities-spending", "the approved limit", ({ company }) => { company.items.find(({ id }) => id === "facilities-budget").approvedLimit = 463000; }, "passes"],
    [supermarket, "promotions-spending", "a lower percentage", (data) => { ruleOf(data, "promotions-spending").failAbovePercent = 34; }, "fails"],
    [supermarket, "cold-room-temperature", "a higher limit and rise", (data) => Object.assign(ruleOf(data, "cold-room-temperature"), { limit: 8, risingBy: 3 }), "passes"],
    [supermarket, "rice-cover", "faster deliveries and a lower minimum", (data) => {
      ruleOf(data, "rice-cover").minimumDaysCover = 1;
      for (const delivery of data.company.items[0].deliveries) delivery.days = 1;
    }, "passes"],
    [factory, "film-cover", "faster deliveries and a lower minimum", (data) => {
      ruleOf(data, "film-cover").minimumDaysCover = 3;
      for (const delivery of data.company.items[0].deliveries) delivery.days = 2;
    }, "passes"],
    [factory, "maintenance-spending", "a lower percentage", (data) => { ruleOf(data, "maintenance-spending").failAbovePercent = 60; }, "fails"],
  ];
  for (const [sample, rule, what, change, expected] of cases) {
    test(`${rule}: ${what} makes it ${expected === "fails" ? "fail" : "pass"}`, () => {
      assert.notEqual(resultOf(run(sample), rule).state, expected);
      assert.equal(resultOf(run(sample, change), rule).state, expected);
    });
  }
  test("a rule that is turned off is not evaluated", () => {
    assert.equal(resultOf(run(supermarket, (data) => { ruleOf(data, "rice-cover").enabled = false; }), "rice-cover"), undefined);
  });
  test("each limit is exact", () => {
    const cover = (count) => resultOf(run(supermarket, (data) => { about(data, "rice", "count")[0].value = count; }), "rice-cover").state;
    // 12 a day and a four-day delivery: 48 bags run out as the delivery arrives.
    assert.deepEqual([cover(48), cover(49)], ["fails", "passes"]);
    const minimum = (count) => resultOf(run(supermarket, (data) => {
      about(data, "rice", "count")[0].value = count;
      ruleOf(data, "rice-cover").minimumDaysCover = 6;
    }), "rice-cover").state;
    assert.deepEqual([minimum(71), minimum(72)], ["fails", "passes"]);
    const spend = (extra) => resultOf(run(supermarket, (data) => { about(data, "promotions-budget")[0].value += extra; }), "promotions-spending").state;
    assert.deepEqual([spend(230000), spend(230001)], ["passes", "fails"]);
  });
});

describe("missing, old or contradictory records are never called healthy", () => {
  const healthyRice = (data) => { about(data, "rice", "count")[0].value = 500; };
  const calmRoom = (data) => { for (const entry of about(data, "cold-room")) entry.value = 3; };
  const cases = [
    ["no stock count", "rice-cover", (data) => drop(data, "rice", "count"), /No stock count/],
    ["an old stock count", "rice-cover", (data) => { healthyRice(data); shift(about(data, "rice", "count"), -72); }, /count .* too old/],
    ["no recorded use", "rice-cover", (data) => { healthyRice(data); drop(data, "rice", "use"); }, /for 0 of the last 7 days/],
    ["too few days of use", "rice-cover", (data) => { healthyRice(data); const keep = about(data, "rice", "use").slice(-2); drop(data, "rice", "use"); data.entries.push(...keep); }, /for 2 of the last 7 days/],
    ["old use", "rice-cover", (data) => { healthyRice(data); const keep = about(data, "rice", "use").slice(0, 4); drop(data, "rice", "use"); data.entries.push(...keep); }, /last recorded use .* too old/],
    ["more used than counted", "rice-cover", (data) => data.entries.push(record("x", "rice", "use", "2026-12-29T06:30:00+01:00", 30)), /do not add up/],
    ["no spending recorded", "promotions-spending", (data) => drop(data, "promotions-budget"), /No expenses/],
    ["old spending", "promotions-spending", (data) => shift(about(data, "promotions-budget"), -96), /too old to say/],
    ["a budget period that has ended", "facilities-spending", (data) => { data.company.items[1].period = { from: "2026-11-01T00:00:00Z", to: "2026-12-01T00:00:00Z" }; }, /not current/],
    ["no readings", "cold-room-temperature", (data) => drop(data, "cold-room"), /needs 4 readings and has 0/],
    ["too few readings", "cold-room-temperature", (data) => { calmRoom(data); const keep = about(data, "cold-room").slice(-3); drop(data, "cold-room"); data.entries.push(...keep); }, /needs 4 readings and has 3/],
    ["old readings", "cold-room-temperature", (data) => { calmRoom(data); shift(about(data, "cold-room"), -24); }, /last reading .* too old/],
    ["a gap in the readings", "cold-room-temperature", (data) => { calmRoom(data); shift(about(data, "cold-room").slice(0, -1), -24); }, /gap/],
  ];
  const COUNTED = "2026-12-29T06:00:00+01:00";
  const noPromotions = (data) => drop(data, "promotions-budget");
  const credit = (value) => record("x", "promotions-budget", "credit", "2026-12-28T10:00:00+01:00", value, { note: "Refund" });
  cases.push(
    ["two different counts at one time", "rice-cover", (data) => data.entries.push(record("x", "rice", "count", COUNTED, 500)), /same time disagree/],
    ["two different counts at one time, written in different time zones", "rice-cover", (data) => data.entries.unshift(record("x", "rice", "count", "2026-12-29T05:00:00Z", 500)), /same time disagree/],
    ["a delivery at the moment of the count", "rice-cover", (data) => data.entries.push(record("x", "rice", "delivery", COUNTED, 500)), /count is unclear/],
    ["two different readings at one time, one of them too high", "cold-room-temperature", (data) => { calmRoom(data); data.entries.push(record("x", "cold-room", "reading", COUNTED, 9)); }, /same time disagree/],
    ["one reading recorded four times", "cold-room-temperature", (data) => { drop(data, "cold-room"); for (const id of "abcd") data.entries.push(record(id, "cold-room", "reading", COUNTED, 3)); }, /needs 4 readings and has 1/],
    ["credits with no expenses", "promotions-spending", (data) => { noPromotions(data); data.entries.push(credit(5000)); }, /No expenses/],
    ["a new credit beside old expenses", "promotions-spending", (data) => { shift(about(data, "promotions-budget"), -96); data.entries.push(credit(5000)); }, /too old to say/],
    ["more credited than spent", "promotions-spending", (data) => data.entries.push(credit(500000)), /do not add up/],
  );
  for (const [what, rule, change, reason] of cases) {
    test(what, () => {
      const result = resultOf(run(supermarket, change), rule);
      assert.equal(result.state, "not_enough_data");
      assert.match(result.reason, reason);
      assert.equal(result.label, undefined);
    });
  }
  test("records that disagree do not hide a problem that every one of them shows", () => {
    const counts = resultOf(run(supermarket, (data) => data.entries.push(record("x", "rice", "count", COUNTED, 30))), "rice-cover");
    assert.deepEqual([counts.state, counts.facts.onHand], ["fails", 30]);
    assert.match(counts.reason, /disagree/);
    assert.ok(counts.evidence.some(({ id }) => id === "rice-count-29") && counts.evidence.some(({ id }) => id === "x"));
    const hot = resultOf(run(supermarket, (data) => {
      for (const entry of about(data, "cold-room")) entry.value = 9;
      data.entries.push(record("x", "cold-room", "reading", COUNTED, 7));
    }), "cold-room-temperature");
    assert.equal(hot.state, "fails");
  });
  test("an exact repeat, or an older disagreement, changes nothing", () => {
    const repeat = run(supermarket, (data) => data.entries.push(record("x", "rice", "count", COUNTED, 24), record("y", "cold-room", "reading", COUNTED, 6.3)));
    assert.deepEqual(repeat.findings.map(({ rule }) => rule), run(supermarket).findings.map(({ rule }) => rule));
    assert.deepEqual(resultOf(repeat, "cold-room-temperature").facts.values, [4.1, 4.9, 5.6, 6.3]);
    const settled = run(supermarket, (data) => data.entries.push(record("x", "rice", "count", COUNTED, 500), record("y", "rice", "count", "2026-12-29T06:30:00+01:00", 480)));
    assert.equal(resultOf(settled, "rice-cover").state, "passes");
  });
  test("left alone for three weeks, neither company is called healthy", () => {
    for (const sample of [supermarket, factory]) {
      const states = run(sample, () => {}, 21 * 24).results.map(({ state }) => state);
      assert.ok(!states.includes("passes"), states.join());
    }
  });
  test("old records still prove overspending, because it has already happened", () => {
    assert.equal(resultOf(run(supermarket, (data) => shift(about(data, "facilities-budget"), -48), 0), "facilities-spending").state, "fails");
    const later = run(supermarket, (data) => { ruleOf(data, "facilities-spending").staleAfterDays = 1; });
    assert.equal(resultOf(later, "facilities-spending").state, "fails");
  });
  test("an unreadable record stops the check instead of being left out", () => {
    const bad = [
      [{ value: -1 }, /amount/], [{ value: NaN }, /amount/], [{ value: "24" }, /amount/], [{ at: "2026-12-29" }, /full date/], [{ at: "2026-02-30T06:00:00Z" }, /full date/],
      [{ at: "2027-01-05T06:00:00Z" }, /future/], [{ item: "unknown" }, /does not watch/], [{ type: "reading" }, /not a kind of record/], [{ type: "constructor" }, /not a kind of record/],
      [{ source: "guess" }, /known source/], [{ extra: 1 }, /not recognised/], [{ id: "rice-use-28" }, /same id/],
    ];
    for (const [change, reason] of bad) {
      const outcome = run(supermarket, (data) => Object.assign(about(data, "rice", "count")[0], change));
      assert.equal(outcome.ok, false, JSON.stringify(change));
      assert.match(outcome.problems.join(" "), reason);
      assert.equal(outcome.results, undefined);
    }
  });
});

describe("healthy conditions", () => {
  test("a healthy company has no findings", () => {
    const outcome = run(supermarket, (data) => {
      about(data, "rice", "count")[0].value = 200;
      data.entries.push(record("x", "facilities-budget", "credit", "2026-12-28T10:00:00+01:00", 63000, { note: "Refund" }));
      for (const entry of about(data, "cold-room")) entry.value = 3.5;
    });
    assert.deepEqual(outcome.findings, []);
    assert.ok(outcome.results.every(({ state }) => state === "passes"));
    assert.ok(outcome.results.every(({ label, why }) => label === undefined && why === undefined));
  });
  test("deliveries and use after the count are included", () => {
    const outcome = run(supermarket, (data) => data.entries.push(
      record("x", "rice", "delivery", "2026-12-29T06:20:00+01:00", 40), record("y", "rice", "use", "2026-12-29T06:40:00+01:00", 4)));
    assert.equal(resultOf(outcome, "rice-cover").facts.onHand, 60);
  });
  test("two records on one day count as one day of use", () => {
    const outcome = run(supermarket, (data) => {
      const [first] = about(data, "rice", "use");
      first.value = 4;
      data.entries.push(record("x", "rice", "use", "2026-12-22T09:00:00+01:00", 6));
    });
    assert.deepEqual([resultOf(outcome, "rice-cover").facts.perDay, resultOf(outcome, "rice-cover").facts.daysRecorded], [12, 7]);
  });
  test("a transfer raises one budget and lowers the other", () => {
    const outcome = run(supermarket, (data) => data.entries.push(record("x", "facilities-budget", "transfer", "2026-12-28T10:00:00+01:00", 63000, { fromItem: "promotions-budget" })));
    assert.equal(resultOf(outcome, "facilities-spending").state, "passes");
    assert.equal(resultOf(outcome, "promotions-spending").private.limit, 287000);
  });
});

describe("suspected problems", () => {
  const readings = (values, change = {}) => resultOf(run(supermarket, (data) => {
    drop(data, "cold-room");
    values.forEach((value, index) => data.entries.push(record(`r${index}`, "cold-room", "reading", `2026-12-29T0${index}:00:00+01:00`, value)));
    Object.assign(ruleOf(data, "cold-room-temperature"), change);
  }), "cold-room-temperature");

  test("a rise is suspected before the limit is reached", () => {
    const result = readings([1, 2, 3, 4]);
    assert.deepEqual([result.state, result.label], ["fails", "suspected"]);
    assert.match(result.reason, /rose by 3/);
  });
  test("staying at or above the limit is suspected, even without a rise", () => {
    assert.equal(readings([6, 6, 5.5, 5]).state, "fails");
  });
  test("one high reading is watched: not a finding, and not healthy", () => {
    const result = readings([3, 3, 3, 9]);
    assert.deepEqual([result.state, result.label], ["watching", undefined]);
  });
  test("a small or uneven rise below the limit is healthy", () => {
    assert.equal(readings([3, 3.1, 3.2, 3.3]).state, "passes");
    assert.equal(readings([1, 4, 2, 4]).state, "passes");
  });
  test("a finding never claims that equipment has failed, and says why it is only suspected", () => {
    for (const sample of [supermarket, factory]) {
      const finding = run(sample).findings.find(({ label }) => label === "suspected");
      assert.match(finding.why, /do not show the cause/);
      assert.doesNotMatch(`${finding.reason} ${finding.why}`, /broken|failed|failure|faulty|\d ?%/i);
    }
  });
});

describe("evidence", () => {
  test("every finding carries the records behind it, unchanged", () => {
    for (const sample of [supermarket, factory]) {
      for (const finding of run(sample).findings) {
        assert.ok(finding.evidence.length >= 3, finding.rule);
        for (const entry of finding.evidence) assert.deepEqual(entry, sample.entries.find(({ id }) => id === entry.id));
        assert.ok(finding.reason && finding.why && Object.keys(finding.settings).length);
      }
    }
  });
  test("the evidence alone gives the same finding", () => {
    for (const sample of [supermarket, factory]) {
      for (const finding of run(sample).findings) {
        const again = resultOf(run(sample, (data) => { data.entries = finding.evidence; }), finding.rule);
        assert.deepEqual(again, finding);
      }
    }
  });
  test("amounts of money appear only in the private part of a result", () => {
    const { results } = run(supermarket);
    const { private: amounts, evidence, ...open } = results.find(({ rule }) => rule === "facilities-spending");
    for (const amount of Object.values(amounts)) assert.ok(!JSON.stringify(open).includes(String(amount)));
  });
  test("the same input gives the same result, in any order, and is never changed", () => {
    const before = JSON.stringify(supermarket);
    const first = run(supermarket);
    const reversed = run(supermarket, (data) => data.entries.reverse());
    assert.deepEqual(reversed.results.map(({ rule, state, facts }) => [rule, state, facts]), first.results.map(({ rule, state, facts }) => [rule, state, facts]));
    assert.equal(JSON.stringify(supermarket), before);
  });
});

describe("company setup", () => {
  test("both companies are valid", () => {
    for (const { company } of [supermarket, factory]) assert.deepEqual(companyProblems(company), []);
  });
  test("a wrong setup is refused with a reason, and the check does not run", () => {
    const cases = [
      [({ rules }) => { rules[0].minimumDaysCover = -1; }, /minimumDaysCover must be from 0/],
      [({ rules }) => { rules[0].minimumDaysCover = "3"; }, /minimumDaysCover must be a number/],
      [({ rules }) => { delete rules[0].staleAfterHours; }, /staleAfterHours/],
      [({ rules }) => { rules[0].type = "toString"; }, /type is not recognised/],
      [({ rules }) => { rules[0].item = "cold-room"; }, /cannot watch Cold room/],
      [({ rules }) => { rules[0].item = "nothing"; }, /does not exist/],
      [({ rules }) => { rules[0].department = "nobody"; }, /department does not exist/],
      [({ rules }) => { rules[0].enabled = "yes"; }, /on or off/],
      [({ rules }) => { rules[0].secret = 1; }, /not a setting/],
      [({ rules }) => { rules[1].id = rules[0].id; }, /all be different/],
      [({ departments }) => { departments[1].name = " sales "; }, /all be different/],
      [({ departments }) => { departments[0].contact = ""; }, /filled in/],
      [({ items }) => { items[0].deliveries = []; }, /at least one/],
      [({ items }) => { items[1].period.to = items[1].period.from; }, /start before its end/],
      [(company) => { company.rules = []; }, /at least one/],
    ];
    for (const [change, reason] of cases) {
      const changed = changeCompany(supermarket.company, change);
      assert.equal(changed.ok, false, String(change));
      assert.match(changed.problems.join(" "), reason);
      assert.equal(run(supermarket, ({ company }) => change(company)).ok, false);
    }
  });
  test("an accepted change gives a new setup and leaves the old one alone", () => {
    const changed = changeCompany(supermarket.company, ({ rules }) => { rules[0].minimumDaysCover = 9; });
    assert.equal(changed.company.rules[0].minimumDaysCover, 9);
    assert.equal(supermarket.company.rules[0].minimumDaysCover, 3);
  });
});
