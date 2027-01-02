// The path from a finding to a proven fix, on both sample companies.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { detect } from "./core/detect.js";
import { Session } from "./session.js";
import { isOpen, STATUS } from "./workflow.js";

const load = async (name) => JSON.parse(await readFile(new URL(`../companies/${name}.json`, import.meta.url), "utf8"));
const SAMPLES = { supermarket: await load("supermarket"), factory: await load("factory") };
const day = (date, time) => `2026-12-${date}T${time}:00+01:00`;
const ADA = { name: "Ada", role: "Owner" };

const ok = (answer) => { assert.deepEqual(answer.problems ?? [], []); assert.equal(answer.ok, true); return answer; };
/** The step is refused for this reason, and nothing changes. */
function refused(session, step, reason) {
  const before = [session.save(), session.problems, session.now];
  const answer = session.act(step);
  assert.equal(answer.ok, false, JSON.stringify(step));
  assert.match(answer.problems.join(" "), reason);
  assert.deepEqual([session.save(), session.problems, session.now], before);
}
const latest = (session, rule) => session.problems.findLast((problem) => problem.rule === rule);
const approveStep = (session, rule) => ({ do: "approve", rule, ...ADA, proposal: latest(session, rule).proposals, reviewed: latest(session, rule).proposed });
const actionStep = (rule, at = day(29, "08:00")) => ({ do: "action", rule, name: "Musa", note: "Did what was approved.", at });

/** Take a new session as far as one stage. */
function upTo(stage, sample, rule, response, at) {
  const session = new Session(sample);
  const steps = {
    investigated: () => ({ do: "investigate", rule }), awaiting: () => ({ do: "propose", rule, response }), approved: () => approveStep(session, rule),
    assigned: () => ({ do: "assign", rule, department: sample.company.departments[0].id }), checking: () => actionStep(rule, at),
  };
  for (const [status, step] of Object.entries(steps)) {
    ok(session.act(step()));
    assert.equal(latest(session, rule).status, status);
    if (status === stage) return session;
  }
  throw new Error(stage);
}

// One proven fix for every finding in both companies.
const FIXES = {
  "rice-cover": ["supermarket", "order-40-urgent", [["delivery", day(30, "08:00"), 40], ["count", day(30, "09:00"), 52]]],
  "facilities-spending": ["supermarket", "transfer-promotions-budget", [["transfer", day(29, "09:00"), 63000, { fromItem: "promotions-budget" }]]],
  "cold-room-temperature": ["supermarket", "inspect-today", [["inspection", day(29, "09:00"), undefined, { note: "Door seal replaced" }], ["reading", day(29, "10:00"), 4.4], ["reading", day(29, "11:00"), 3.9], ["reading", day(29, "12:00"), 3.6], ["reading", day(29, "13:00"), 3.5]]],
  "film-cover": ["factory", "order-20-express", [["use", day(29, "18:00"), 5], ["use", day(30, "18:00"), 5], ["delivery", day(31, "08:00"), 20], ["count", day(31, "09:00"), 28]]],
  "motor-temperature": ["factory", "inspect-now", [["inspection", day(29, "10:00"), undefined, { note: "Bearing greased" }], ["reading", day(29, "11:00"), 74], ["reading", day(29, "12:00"), 73], ["reading", day(29, "13:00"), 73]]],
};
const itemOf = (sample, rule) => sample.company.rules.find(({ id }) => id === rule).item;
const addAll = (session, item, records) => { for (const [type, at, value, more] of records) ok(session.add({ item, type, at, value, ...more })); };

test("every finding in both companies can go all the way to resolved", () => {
  const all = Object.values(SAMPLES).flatMap((sample) => new Session(sample).detect().findings.map(({ rule }) => rule));
  assert.deepEqual(all.sort(), Object.keys(FIXES).sort());
  for (const [rule, [company, response, records]] of Object.entries(FIXES)) {
    const session = upTo("checking", SAMPLES[company], rule, response);
    // Nothing short of the last record is enough.
    for (const record of records) {
      refused(session, { do: "check", rule }, /cannot be checked yet/);
      addAll(session, itemOf(SAMPLES[company], rule), [record]);
    }
    ok(session.act({ do: "check", rule }));
    const problem = latest(session, rule);
    assert.equal(problem.status, "resolved", rule);
    assert.equal(session.detect().results.find((result) => result.rule === rule).state, "passes", rule);
    assert.deepEqual(problem.history.map(({ what }) => what), ["Investigated", "Put forward for approval", "Approved", "Assigned", "Action recorded", "Check passed. Resolved"]);
    assert.deepEqual(problem.history.at(-1).evidence.length, records.length, rule);
  }
});

test("every finding is explained and has at least two responses to compare", () => {
  for (const sample of Object.values(SAMPLES)) {
    const session = new Session(sample);
    for (const { rule } of session.detect().findings) {
      const responses = session.responses(rule);
      assert.ok(responses.length >= 2, rule);
      assert.ok(responses.filter(({ suggested }) => suggested).length <= 1, rule);
      for (const { cost, days, risk, withinCash, withinOrderLimit, effect, label } of responses) {
        assert.ok([cost, days].every(Number.isFinite) && ["low", "medium", "high"].includes(risk[0]) && risk[1] && effect && label);
        assert.ok([withinCash, withinOrderLimit].every((value) => typeof value === "boolean"));
      }
    }
  }
});
test("responses use the company's own terms and limits", () => {
  const session = new Session(SAMPLES.supermarket);
  const rice = Object.fromEntries(session.responses("rice-cover").map((response) => [response.id, response]));
  assert.deepEqual([rice["order-40-urgent"].cost, rice["order-40-urgent"].suggested, rice["order-40-urgent"].shouldWork], [1602000, true, true]);
  // Thirty bags arrive in time but leave 3.5 days, and the slowest delivery takes 4.
  assert.deepEqual([rice["order-30-urgent"].shouldWork, rice["order-30-urgent"].risk[0]], [false, "high"]);
  assert.deepEqual([rice["order-60-urgent"].withinCash, rice["order-60-urgent"].withinOrderLimit], [true, false]);
  assert.match(rice["order-60-standard"].effect, /after stock runs out/);
  assert.equal(session.responses("facilities-spending")[0].amount, 63000);
});

test("no step can be skipped, whatever stage a problem is at", () => {
  const rule = "rice-cover";
  const stages = ["investigated", "awaiting", "approved", "assigned", "checking"];
  const allowed = { investigated: ["propose"], awaiting: ["propose", "approve", "reject"], approved: ["assign", "stop"], assigned: ["action", "stop"], checking: ["stop"] };
  const steps = {
    propose: { response: "order-40-urgent" }, approve: { ...ADA, proposal: 1, reviewed: new Session(SAMPLES.supermarket).responses(rule).find(({ id }) => id === "order-40-urgent") },
    reject: { ...ADA, reason: "Too dear" }, assign: { department: "stock" }, action: { name: "Musa", note: "Ordered", at: day(29, "08:00") }, check: {}, stop: { ...ADA, reason: "Changed plan" },
  };
  for (const stage of stages) {
    for (const [name, fields] of Object.entries(steps)) {
      const session = upTo(stage, SAMPLES.supermarket, rule, "order-40-urgent");
      const step = { do: name, rule, ...fields };
      if (allowed[stage].includes(name)) ok(session.act(step));
      else refused(session, step, /./);
    }
  }
  for (const [name, fields] of Object.entries(steps)) refused(new Session(SAMPLES.supermarket), { do: name, rule, ...fields }, /Investigate the problem first/);
});
test("there is no way to ask for resolved", () => {
  const session = upTo("checking", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  for (const name of ["resolve", "resolved", "close", "status", "toString", "constructor", "__proto__", undefined]) refused(session, { do: name, rule: "rice-cover", status: "resolved" }, /not a step/);
  // A copy can be changed. The session cannot.
  session.problems[0].status = "resolved";
  assert.equal(session.problems[0].status, "checking");
  refused(session, { do: "check", rule: "rice-cover", outcome: "passed", status: "resolved" }, /cannot be checked yet/);
});

test("an approval records who, what and when", () => {
  const session = upTo("approved", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  const { approval, history } = latest(session, "rice-cover");
  assert.deepEqual([approval.number, approval.name, approval.role, approval.response.id, approval.at], [1, "Ada", "Owner", "order-40-urgent", Date.parse(day(29, "07:00"))]);
  assert.ok(Math.abs(Date.now() - Date.parse(approval.device)) < 60_000);
  assert.deepEqual([history.at(-1).by, history.at(-1).response.cost], ["Ada, Owner", 1602000]);
});
test("an approval needs a name, a role and the exact response that was shown", () => {
  const session = upTo("awaiting", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  const step = approveStep(session, "rice-cover");
  refused(session, { ...step, name: " " }, /your name/);
  refused(session, { ...step, role: undefined }, /your role/);
  refused(session, { ...step, reviewed: undefined }, /has changed/);
  refused(session, { ...step, reviewed: { ...step.reviewed, cost: 1 } }, /has changed/);
  refused(session, { ...step, reviewed: { ...step.reviewed, quantity: 60 } }, /has changed/);
  refused(session, { ...step, reviewed: session.responses("rice-cover")[0] }, /has changed/);
});
test("a response over the company's limits cannot be put forward", () => {
  const session = upTo("investigated", SAMPLES.supermarket, "rice-cover");
  refused(session, { do: "propose", rule: "rice-cover", response: "order-60-urgent" }, /over the company's limits/);
  refused(session, { do: "propose", rule: "rice-cover", response: "order-9000" }, /not one of the responses/);
});
test("a rejection approves nothing, needs a reason, and stays in the history", () => {
  const session = upTo("awaiting", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  refused(session, { do: "reject", rule: "rice-cover", ...ADA }, /reason/);
  ok(session.act({ do: "reject", rule: "rice-cover", ...ADA, reason: "Too dear" }));
  const problem = latest(session, "rice-cover");
  assert.deepEqual([problem.status, problem.approval, problem.proposed], ["investigated", undefined, null]);
  assert.match(problem.history.at(-1).text, /Order 40 bags.*Too dear/);
  refused(session, { do: "assign", rule: "rice-cover", department: "stock" }, /approved response/);
});
test("one approval covers one action, however often it is sent", () => {
  const session = upTo("awaiting", SAMPLES.supermarket, "facilities-spending", "transfer-promotions-budget");
  const old = approveStep(session, "facilities-spending");
  ok(session.act(old));
  refused(session, old, /No response is waiting/);
  ok(session.act({ do: "assign", rule: "facilities-spending", department: "stock" }));
  refused(session, { do: "assign", rule: "facilities-spending", department: "buying" }, /Only an approved/);
  ok(session.act(actionStep("facilities-spending")));
  refused(session, actionStep("facilities-spending", day(29, "08:30")), /only be recorded once/);
  // The same response, put forward again, still needs a new approval.
  ok(session.act({ do: "stop", rule: "facilities-spending", ...ADA, reason: "Supplier closed" }));
  refused(session, old, /No response is waiting/);
  refused(session, actionStep("facilities-spending", day(29, "08:30")), /only be recorded once, after/);
  ok(session.act({ do: "propose", rule: "facilities-spending", response: "transfer-promotions-budget" }));
  refused(session, old, /earlier proposal/);
  ok(session.act(approveStep(session, "facilities-spending")));
  assert.equal(latest(session, "facilities-spending").approval.number, 2);
});
test("an approval for one problem does not touch another", () => {
  const session = upTo("awaiting", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  ok(session.act({ do: "investigate", rule: "facilities-spending" }));
  ok(session.act({ do: "propose", rule: "facilities-spending", response: "raise-limit" }));
  refused(session, { ...approveStep(session, "rice-cover"), rule: "facilities-spending" }, /has changed/);
  ok(session.act(approveStep(session, "rice-cover")));
  assert.equal(latest(session, "facilities-spending").status, "awaiting");
});
test("records that change after a response is put forward stop the approval", () => {
  const session = upTo("awaiting", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  const step = approveStep(session, "rice-cover");
  ok(session.add({ item: "rice", type: "use", at: day(29, "07:30"), value: 9 }));
  refused(session, step, /has changed/);
  const old = upTo("awaiting", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  ok(old.add({ item: "cold-room", type: "reading", at: day(31, "09:00"), value: 4 }));
  refused(old, approveStep(old, "rice-cover"), /too old/);
});

test("an action needs a name, a description and a time after the approval", () => {
  const session = upTo("assigned", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  const step = actionStep("rice-cover");
  refused(session, { ...step, name: "" }, /name of the person/);
  refused(session, { ...step, note: "" }, /Describe what was done/);
  refused(session, { ...step, at: "yesterday" }, /date and time/);
  refused(session, { ...step, at: day(29, "07:00") }, /after the approval/);
  refused(session, { ...step, at: day(28, "07:00") }, /after the approval/);
  refused(session, { ...step, at: "2027-03-01T08:00:00+01:00" }, /more than 7 days/);
});
test("records from before the action never count as proof", () => {
  const [, response, records] = FIXES["cold-room-temperature"];
  const rule = "cold-room-temperature";
  // Added before the action was recorded, and dated after it.
  const early = upTo("assigned", SAMPLES.supermarket, rule, response);
  addAll(early, "cold-room", records);
  ok(early.act(actionStep(rule, day(29, "07:30"))));
  assert.ok(early.outcome(rule).required.every(({ met }) => !met));
  refused(early, { do: "check", rule }, /cannot be checked yet/);
  // Added after the action was recorded, and dated before it, or at the same moment.
  const backdated = upTo("checking", SAMPLES.supermarket, rule, response, day(29, "13:00"));
  addAll(backdated, "cold-room", records);
  assert.ok(backdated.outcome(rule).required.every(({ met }) => !met));
  refused(backdated, { do: "check", rule }, /cannot be checked yet/);
});
test("good readings typed before the action cannot hide bad ones taken after it", () => {
  const rule = "cold-room-temperature";
  const session = upTo("assigned", SAMPLES.supermarket, rule, "inspect-today");
  addAll(session, "cold-room", ["14:00", "15:00", "16:00", "17:00"].map((time) => ["reading", day(29, time), 3]));
  ok(session.act(actionStep(rule, day(29, "08:00"))));
  addAll(session, "cold-room", [["inspection", day(29, "09:00"), undefined, { note: "Seal cleaned" }], ...["10:00", "11:00", "12:00", "13:00"].map((time) => ["reading", day(29, time), 7])]);
  ok(session.act({ do: "check", rule }));
  assert.ok(latest(session, rule).history.some(({ what }) => what === "Check failed. Reopened"));
  assert.notEqual(latest(session, rule).status, "resolved");
});
test("a healthy result alone does not prove the approved response worked", () => {
  // A delivery larger than approved.
  const large = upTo("checking", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  addAll(large, "rice", [["delivery", day(30, "08:00"), 200], ["count", day(30, "09:00"), 212]]);
  refused(large, { do: "check", rule: "rice-cover" }, /do not show that the approved response did it/);
  // A count with no delivery, and a count from before the delivery.
  const none = upTo("checking", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  addAll(none, "rice", [["count", day(29, "09:00"), 500]]);
  refused(none, { do: "check", rule: "rice-cover" }, /cannot be checked yet/);
  addAll(none, "rice", [["delivery", day(29, "10:00"), 40]]);
  refused(none, { do: "check", rule: "rice-cover" }, /New records are needed/);
  // A different change from the one approved.
  const other = upTo("checking", SAMPLES.supermarket, "facilities-spending", "transfer-promotions-budget");
  addAll(other, "facilities-budget", [["limit_change", day(29, "09:00"), 63000, { note: "Not approved" }]]);
  refused(other, { do: "check", rule: "facilities-spending" }, /cannot be checked yet/);
  addAll(other, "facilities-budget", [["transfer", day(29, "10:00"), 63000, { fromItem: "promotions-budget" }]]);
  refused(other, { do: "check", rule: "facilities-spending" }, /cannot be checked yet/);
  // The transfer pushed the other budget over.
  const pushed = upTo("checking", SAMPLES.supermarket, "facilities-spending", "transfer-promotions-budget");
  addAll(pushed, "facilities-budget", FIXES["facilities-spending"][2]);
  addAll(pushed, "promotions-budget", [["expense", day(29, "10:00"), 200000, { note: "Posters" }]]);
  refused(pushed, { do: "check", rule: "facilities-spending" }, /cannot be checked yet/);
  // Good readings, but nobody inspected it.
  const readings = FIXES["cold-room-temperature"][2].slice(1);
  const uninspected = upTo("checking", SAMPLES.supermarket, "cold-room-temperature", "check-door");
  addAll(uninspected, "cold-room", readings);
  refused(uninspected, { do: "check", rule: "cold-room-temperature" }, /cannot be checked yet/);
});
test("old, thin or contradictory proof is not enough", () => {
  const [, response, records] = FIXES["cold-room-temperature"];
  const rule = "cold-room-temperature";
  const thin = upTo("checking", SAMPLES.supermarket, rule, response);
  addAll(thin, "cold-room", [...records.slice(0, 2), records[1], records[1], records[1]]);
  refused(thin, { do: "check", rule }, /New records are needed/);
  const stale = upTo("checking", SAMPLES.supermarket, rule, response);
  addAll(stale, "cold-room", records);
  ok(stale.add({ item: "rice", type: "use", at: day(30, "21:00"), value: 12 }));
  refused(stale, { do: "check", rule }, /too old/);
  const clash = upTo("checking", SAMPLES.supermarket, rule, response);
  addAll(clash, "cold-room", [...records, ["reading", day(29, "13:00"), 9]]);
  refused(clash, { do: "check", rule }, /disagree/);
  const oldUse = upTo("checking", SAMPLES.factory, "film-cover", "order-20-express");
  addAll(oldUse, "packaging-film", [["delivery", day(31, "08:00"), 20], ["count", day(31, "09:00"), 28]]);
  refused(oldUse, { do: "check", rule: "film-cover" }, /last recorded use.*too old/);
});

test("a failed check reopens the problem and keeps the whole history", () => {
  for (const [company, rule, response, records, fix] of [
    ["supermarket", "cold-room-temperature", "inspect-today", [["inspection", day(29, "09:00"), undefined, { note: "Seal cleaned" }], ["reading", day(29, "10:00"), 6.1], ["reading", day(29, "11:00"), 6.3], ["reading", day(29, "12:00"), 6.4], ["reading", day(29, "13:00"), 6.6]]],
    ["factory", "motor-temperature", "inspect-now", [["inspection", day(29, "10:00"), undefined, { note: "Greased" }], ["reading", day(29, "11:00"), 95], ["reading", day(29, "12:00"), 96], ["reading", day(29, "13:00"), 96]]],
  ]) {
    const session = upTo("checking", SAMPLES[company], rule, response);
    const item = itemOf(SAMPLES[company], rule);
    addAll(session, item, records);
    ok(session.act({ do: "check", rule }));
    const problem = latest(session, rule);
    assert.deepEqual([problem.status, problem.approval, problem.action, problem.assigned], ["reopened", undefined, undefined, undefined]);
    assert.deepEqual(problem.history.map(({ what }) => what).slice(-3), ["Assigned", "Action recorded", "Check failed. Reopened"]);
    assert.equal(problem.history.at(-2).text, "Did what was approved.");
    assert.deepEqual(problem.history.at(-1).evidence, session.typed.map(({ id }) => id));
    refused(session, { do: "check", rule }, /nothing to check/);
    // It can be worked on again, and only a new approval and new records resolve it.
    ok(session.act({ do: "propose", rule, response }));
    ok(session.act(approveStep(session, rule)));
    ok(session.act({ do: "assign", rule, department: SAMPLES[company].company.departments[0].id }));
    ok(session.act(actionStep(rule, day(29, "14:00"))));
    refused(session, { do: "check", rule }, /New records are needed/);
    addAll(session, item, [["inspection", day(29, "15:00"), undefined, { note: "Part replaced" }], ...["16:00", "17:00", "18:00", "19:00"].map((time) => ["reading", day(29, time), 3])]);
    ok(session.act({ do: "check", rule }));
    const fixed = latest(session, rule);
    assert.equal(fixed.status, "resolved");
    assert.equal(session.problems.length, 1);
    assert.equal(fixed.history.filter(({ what }) => what === "Approved").length, 2);
    assert.ok(fixed.history.some(({ what }) => what === "Check failed. Reopened"));
  }
});
test("a late delivery fails only once it was due", () => {
  const session = upTo("checking", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  addAll(session, "rice", [["count", day(29, "09:00"), 22]]);
  refused(session, { do: "check", rule: "rice-cover" }, /not due to finish yet/);
  addAll(session, "rice", [["count", day(30, "08:00"), 12]]);
  ok(session.act({ do: "check", rule: "rice-cover" }));
  assert.equal(latest(session, "rice-cover").status, "reopened");
});
test("a pause never resolves anything", () => {
  const pause = upTo("checking", SAMPLES.supermarket, "facilities-spending", "pause");
  addAll(pause, "facilities-budget", [["expense", day(29, "09:00"), 500, { note: "Bulbs" }]]);
  ok(pause.act({ do: "check", rule: "facilities-spending" }));
  assert.equal(latest(pause, "facilities-spending").status, "reopened");
});
const QUOTE = (over = {}) => ({ quoteId: "HW-1", sku: "RICE-001", quantity: 40, deliveryType: "urgent", unitPrice: 38800, subtotal: 1552000, deliveryFee: 18000, total: 1570000, leadTimeDays: 1, validUntil: new Date(Date.now() + 600_000).toISOString(), synthetic: true, orderPlaced: false, ...over });
const quoteStep = (quote, response = "order-40-urgent") => ({ do: "quote", rule: "rice-cover", response, supplier: "Harbour Wholesale", quote });
test("a supplier's quote replaces the estimate, orders nothing, and needs a new choice", () => {
  const session = upTo("awaiting", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  const old = approveStep(session, "rice-cover");
  ok(session.act(quoteStep(QUOTE())));
  assert.equal(latest(session, "rice-cover").status, "investigated");
  refused(session, old, /No response is waiting/);
  const order = session.responses("rice-cover").find(({ id }) => id === "order-40-urgent");
  assert.deepEqual([order.cost, order.quoteId], [1570000, "HW-1"]);
  ok(session.act({ do: "propose", rule: "rice-cover", response: "order-40-urgent" }));
  ok(session.act(approveStep(session, "rice-cover")));
  assert.equal(latest(session, "rice-cover").approval.response.cost, 1570000);
  refused(session, quoteStep(QUOTE()), /already been approved/);
  assert.deepEqual(Session.restore(SAMPLES.supermarket, session.save()).problems, session.problems);
});
test("a quote that is wrong in any way is refused", () => {
  const session = upTo("investigated", SAMPLES.supermarket, "rice-cover");
  for (const [over, reason] of [[{ total: 1 }, /add up/], [{ quantity: 41 }, /match/], [{ sku: "OTHER" }, /match/], [{ orderPlaced: true }, /orders nothing/], [{ quoteId: "<b>" }, /reference/],
    [{ validUntil: "2020-01-01T00:00:00Z" }, /expired/], [{ validUntil: "2099-01-01T00:00:00Z" }, /believable/], [{ leadTimeDays: 0 }, /delivery time/]]) refused(session, quoteStep(QUOTE(over)), reason);
  refused(session, { ...quoteStep(QUOTE()), response: "order-9" }, /no supplier/);
  refused(session, { ...quoteStep(QUOTE()), supplier: "" }, /name is missing/);
});
test("a quote that has expired cannot be approved", () => {
  const session = upTo("investigated", SAMPLES.supermarket, "rice-cover");
  ok(session.act(quoteStep(QUOTE())));
  ok(session.act({ do: "propose", rule: "rice-cover", response: "order-40-urgent" }));
  ok(session.act(approveStep(session, "rice-cover")));
  // The same steps, with the approval given eleven minutes later.
  const saved = JSON.parse(session.save());
  saved.steps.at(-1).device = new Date(Date.now() + 660_000).toISOString();
  assert.throws(() => Session.restore(SAMPLES.supermarket, JSON.stringify(saved)), /has changed/);
});
test("cash promised to one response is not available to another", () => {
  const sample = structuredClone(SAMPLES.supermarket);
  sample.company.limits.cash = 1640000;
  const session = upTo("approved", sample, "rice-cover", "order-40-urgent");
  assert.equal(session.committed, 1602000);
  ok(session.act({ do: "investigate", rule: "cold-room-temperature" }));
  refused(session, { do: "propose", rule: "cold-room-temperature", response: "inspect-today" }, /over the company's limits/);
  ok(session.act({ do: "propose", rule: "cold-room-temperature", response: "inspect-tomorrow" }));
  // Stopped before anything was done, so the cash is free again.
  ok(session.act({ do: "stop", rule: "rice-cover", ...ADA, reason: "Supplier closed" }));
  assert.equal(session.committed, 0);
});
test("cash stays spent when a response was carried out and failed", () => {
  const session = upTo("checking", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  ok(session.act({ do: "simulate", rule: "rice-cover", works: false }));
  ok(session.act({ do: "check", rule: "rice-cover" }));
  assert.deepEqual([latest(session, "rice-cover").status, session.committed], ["reopened", 1602000]);
});
test("a simulation is marked as one, and both endings work for every finding", () => {
  for (const [rule, [company, response]] of Object.entries(FIXES)) {
    for (const works of [true, false]) {
      const session = upTo("checking", SAMPLES[company], rule, response);
      ok(session.act({ do: "simulate", rule, works }));
      assert.ok(session.typed.length > 0 && session.typed.every(({ source }) => source === "replay"));
      ok(session.act({ do: "check", rule }));
      assert.equal(latest(session, rule).status, works ? "resolved" : "reopened", `${rule} ${works}`);
      // Every other problem is still there, whatever time has passed.
      const others = new Session(SAMPLES[company]).detect().findings.map((finding) => finding.rule).filter((id) => id !== rule).sort();
      assert.deepEqual(session.detect().findings.map((finding) => finding.rule).filter((id) => id !== rule).sort(), others, `${rule} ${works}`);
      assert.deepEqual(Session.restore(SAMPLES[company], session.save()).problems, session.problems);
    }
  }
});
test("a simulation cannot be started without a recorded action, or make up proof for another problem", () => {
  refused(upTo("assigned", SAMPLES.supermarket, "rice-cover", "order-40-urgent"), { do: "simulate", rule: "rice-cover", works: true }, /no recorded action/);
  const session = upTo("checking", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  refused(session, { do: "simulate", rule: "rice-cover", works: "yes" }, /no recorded action/);
  ok(session.act({ do: "investigate", rule: "cold-room-temperature" }));
  ok(session.act({ do: "propose", rule: "cold-room-temperature", response: "inspect-today" }));
  ok(session.act(approveStep(session, "cold-room-temperature")));
  ok(session.act({ do: "assign", rule: "cold-room-temperature", department: "facilities" }));
  ok(session.act(actionStep("cold-room-temperature", day(29, "08:10"))));
  ok(session.act({ do: "simulate", rule: "rice-cover", works: true }));
  assert.ok(session.typed.every(({ item }) => item !== "cold-room"));
  refused(session, { do: "check", rule: "cold-room-temperature" }, /New records are needed/);
});
test("the company's own limits can be changed, but not under an approved response", () => {
  const session = new Session(SAMPLES.supermarket);
  ok(session.act({ do: "setting", rule: "promotions-spending", setting: "failAbovePercent", value: 30 }));
  assert.equal(session.detect().results.find(({ rule }) => rule === "promotions-spending").state, "fails");
  ok(session.act({ do: "limit", limit: "singleOrder", value: 2500000 }));
  assert.equal(session.responses("rice-cover").find(({ id }) => id === "order-60-urgent").withinOrderLimit, true);
  for (const step of [{ setting: "limit", value: 1 }, { setting: "id", value: 3 }, { setting: "failAbovePercent", value: 900 }, { setting: "__proto__", value: 1 }]) refused(session, { do: "setting", rule: "promotions-spending", ...step }, /./);
  refused(session, { do: "limit", limit: "other", value: 1 }, /./);
  const busy = upTo("approved", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  refused(busy, { do: "setting", rule: "rice-cover", setting: "minimumDaysCover", value: 0 }, /cannot change/);
  refused(busy, { do: "limit", limit: "cash", value: 9e9 }, /cannot change/);
  assert.deepEqual(Session.restore(SAMPLES.supermarket, session.save()).company, session.company);
  session.reset();
  assert.deepEqual(session.company, new Session(SAMPLES.supermarket).company);
});
test("stopping a response reopens the problem, and never resolves it", () => {
  for (const stage of ["approved", "assigned", "checking"]) {
    const session = upTo(stage, SAMPLES.supermarket, "rice-cover", "order-40-urgent");
    refused(session, { do: "stop", rule: "rice-cover", ...ADA, reason: "" }, /reason/);
    ok(session.act({ do: "stop", rule: "rice-cover", ...ADA, reason: "Supplier closed" }));
    assert.equal(latest(session, "rice-cover").status, "reopened");
  }
  const healthy = upTo("checking", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  addAll(healthy, "rice", [["delivery", day(30, "08:00"), 200], ["count", day(30, "09:00"), 212]]);
  ok(healthy.act({ do: "stop", rule: "rice-cover", ...ADA, reason: "Wrong amount" }));
  assert.equal(latest(healthy, "rice-cover").status, "cleared");
});
test("a rule that passes again before approval closes the problem, but not as resolved", () => {
  const session = upTo("awaiting", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  ok(session.add({ item: "rice", type: "delivery", at: day(29, "08:00"), value: 200 }));
  const problem = latest(session, "rice-cover");
  assert.deepEqual([problem.status, isOpen(problem), STATUS[problem.status]], ["cleared", false, "No longer detected"]);
  refused(session, { do: "investigate", rule: "rice-cover" }, /does not fail/);
});
test("a problem that comes back is a new problem", () => {
  const session = upTo("checking", SAMPLES.supermarket, "facilities-spending", "transfer-promotions-budget");
  addAll(session, "facilities-budget", FIXES["facilities-spending"][2]);
  ok(session.act({ do: "check", rule: "facilities-spending" }));
  addAll(session, "facilities-budget", [["expense", day(29, "10:00"), 9000, { note: "Locks" }]]);
  ok(session.act({ do: "investigate", rule: "facilities-spending" }));
  assert.deepEqual(session.problems.map(({ id, status }) => [id, status]), [["problem-1", "resolved"], ["problem-2", "investigated"]]);
});

test("saved work comes back exactly, at every stage", () => {
  for (const [rule, [company, response, records]] of Object.entries(FIXES)) {
    const session = upTo("checking", SAMPLES[company], rule, response);
    const same = () => {
      const back = Session.restore(SAMPLES[company], session.save());
      assert.deepEqual([back.problems, back.typed, back.now, back.detect(), back.save()], [session.problems, session.typed, session.now, session.detect(), session.save()]);
    };
    same();
    addAll(session, itemOf(SAMPLES[company], rule), records);
    ok(session.act({ do: "check", rule }));
    same();
  }
});
test("saved work holds steps, not results, and a forged shortcut is refused", () => {
  const sample = SAMPLES.supermarket;
  const session = upTo("checking", sample, "rice-cover", "order-40-urgent");
  const saved = JSON.parse(session.save());
  assert.deepEqual(Object.keys(saved).sort(), ["steps", "version"]);
  assert.ok(!session.save().includes('"status"'));
  const restore = (change) => () => { const copy = structuredClone(saved); change(copy.steps, copy); return Session.restore(sample, JSON.stringify(copy)); };
  assert.equal(restore(() => {})().problems[0].status, "checking");
  assert.throws(restore((steps) => steps.splice(2, 1)), /approved response/);
  assert.throws(restore((steps) => { steps[2].reviewed.cost = 1; }), /has changed/);
  assert.throws(restore((steps) => steps.push({ do: "check", rule: "rice-cover", device: steps[0].device })), /cannot be checked yet/);
  assert.throws(restore((steps) => steps.push({ do: "resolve", rule: "rice-cover", device: steps[0].device })), /not a step/);
  assert.throws(restore((steps) => steps.push(null)), /not readable/);
  assert.throws(restore((steps) => { delete steps[0].device; }), /no time/);
  assert.throws(restore((_, copy) => { copy.version = 2; }), /not readable/);
  assert.throws(() => Session.restore(sample, "{"), SyntaxError);
  assert.throws(() => Session.restore(SAMPLES.factory, session.save()), /no such rule/);
});
test("a reset forgets everything", () => {
  const session = upTo("checking", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  session.reset();
  const fresh = new Session(SAMPLES.supermarket);
  assert.deepEqual([session.save(), session.problems, session.typed, session.now, session.detect()], [fresh.save(), [], [], fresh.now, fresh.detect()]);
});
test("problems hold record ids, not copies of the records", () => {
  const session = upTo("checking", SAMPLES.supermarket, "rice-cover", "order-40-urgent");
  const { evidence } = session.problems[0].history[0];
  assert.deepEqual(evidence, detect({ ...SAMPLES.supermarket, now: session.now }).results[0].evidence.map(({ id }) => id));
});
test("the workflow's code names neither company, and no agent can reach it", async () => {
  const read = (file) => readFile(new URL(file, import.meta.url), "utf8");
  const code = (await Promise.all(["workflow.js", "session.js", "core/respond.js"].map(read))).join("\n").toLowerCase();
  for (const sample of Object.values(SAMPLES)) {
    for (const { id, name } of [...sample.company.items, ...sample.company.departments, ...sample.company.rules]) for (const word of [id, name].filter(Boolean)) assert.ok(!new RegExp(`\\b${word.toLowerCase()}\\b`).test(code), word);
  }
  const agents = (await read("../sites/buyer/site-actions.js")) + (await read("../sites/buyer/network.hocon"));
  for (const step of ["propose", "approve", "reject", "assign", "action", "check", "stop", "record", "simulate", "setting", "limit"]) assert.ok(!agents.includes(`do: "${step}"`), step);
});
/** An order at a supplier's own price, up to the recorded action. */
function quoted() {
  const session = upTo("investigated", SAMPLES.supermarket, "rice-cover");
  ok(session.act(quoteStep(QUOTE())));
  ok(session.act({ do: "propose", rule: "rice-cover", response: "order-40-urgent" }));
  ok(session.act(approveStep(session, "rice-cover")));
  ok(session.act({ do: "assign", rule: "rice-cover", department: "stock" }));
  ok(session.act(actionStep("rice-cover", day(29, "08:10"))));
  return session;
}
const NOTE = (over = {}) => ({ do: "note", rule: "rice-cover", supplier: "Harbour Wholesale", note: { noteId: "DN-1", quoteId: "HW-1", quantity: 40, synthetic: true, ...over } });
test("a supplier that quoted must say what it delivered before anything closes", () => {
  const session = quoted();
  ok(session.act({ do: "simulate", rule: "rice-cover", works: true }));
  refused(session, { do: "check", rule: "rice-cover" }, /ask the supplier what it delivered/);
  ok(session.act(NOTE()));
  ok(session.act({ do: "check", rule: "rice-cover" }));
  assert.equal(latest(session, "rice-cover").status, "resolved");
  assert.deepEqual(Session.restore(SAMPLES.supermarket, session.save()).problems, session.problems);
});
test("a short delivery stays open until the company's own count shows the rest", () => {
  const session = quoted();
  ok(session.act({ do: "simulate", rule: "rice-cover", works: "short" }));
  ok(session.act(NOTE()));
  // There is enough rice for the rule to pass, and still it does not close.
  assert.equal(session.detect().results.find(({ rule }) => rule === "rice-cover").state, "passes");
  refused(session, { do: "check", rule: "rice-cover" }, /says it delivered 40 bags, but your count shows that 38 arrived. 2 are missing/);
  ok(session.act({ do: "simulate", rule: "rice-cover", works: "rest" }));
  assert.equal(session.outcome("rice-cover").missing, 0);
  refused(session, { do: "simulate", rule: "rice-cover", works: "rest" }, /Nothing is missing/);
  ok(session.act({ do: "check", rule: "rice-cover" }));
  assert.equal(latest(session, "rice-cover").status, "resolved");
  assert.deepEqual(Session.restore(SAMPLES.supermarket, session.save()).problems, session.problems);
});
test("writing down a full delivery does not hide that fewer arrived", () => {
  const session = quoted();
  // 24 bags were counted before. Writing 40 delivered but counting 58, with 4 sold, means 38 came.
  addAll(session, "rice", [["use", day(29, "12:00"), 4], ["delivery", day(30, "08:30"), 40], ["count", day(30, "09:00"), 58]]);
  ok(session.act(NOTE()));
  assert.equal(session.outcome("rice-cover").missing, 2);
});
test("a delivery note is refused when it is wrong, early, or nobody quoted", () => {
  const session = quoted();
  for (const [over, reason] of [[{ quoteId: "HW-2" }, /different quote/], [{ quantity: 41 }, /more than was approved/], [{ quantity: 0 }, /usable quantity/], [{ synthetic: false }, /demonstration/], [{ noteId: "<b>" }, /reference/]]) refused(session, NOTE(over), reason);
  refused(upTo("checking", SAMPLES.supermarket, "rice-cover", "order-40-urgent"), NOTE(), /No supplier quoted/);
  refused(upTo("assigned", SAMPLES.supermarket, "rice-cover", "order-40-urgent"), NOTE(), /once an action is recorded/);
  refused(upTo("checking", SAMPLES.supermarket, "rice-cover", "order-40-urgent"), { do: "simulate", rule: "rice-cover", works: "short" }, /no recorded action/);
});
