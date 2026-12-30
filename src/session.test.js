import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Session } from "./session.js";

const load = async (name) => JSON.parse(await readFile(new URL(`../companies/${name}.json`, import.meta.url), "utf8"));
const names = JSON.parse(await readFile(new URL("../companies/index.json", import.meta.url), "utf8"));
const market = await load("supermarket");
const state = (session, rule) => session.detect().results.find((result) => result.rule === rule).state;
const at = (time) => `2026-12-29T${time}:00+01:00`;

test("every listed company opens", async () => {
  for (const name of names) assert.equal(new Session(await load(name)).detect().ok, true, name);
});
test("a typed record is checked by the same engine and becomes evidence", () => {
  const session = new Session(market);
  assert.equal(state(session, "rice-cover"), "fails");
  assert.deepEqual(session.add({ item: "rice", type: "delivery", at: at("08:00"), value: 200 }).ok, true);
  assert.equal(state(session, "rice-cover"), "passes");
  const { evidence } = session.detect().results.find(({ rule }) => rule === "rice-cover");
  assert.deepEqual(evidence.find(({ id }) => id === "typed-1"), { id: "typed-1", item: "rice", type: "delivery", at: at("08:00"), source: "typed", value: 200 });
});
test("a typed record can create a problem too", () => {
  const session = new Session(market);
  session.add({ item: "promotions-budget", type: "expense", at: at("08:00"), value: 300000, note: "Television notice" });
  assert.equal(state(session, "promotions-spending"), "fails");
});
test("a contradictory typed record does not make a healthy result", () => {
  const session = new Session(market);
  session.add({ item: "rice", type: "count", at: at("06:00"), value: 900 });
  assert.equal(state(session, "rice-cover"), "not_enough_data");
});
test("a later record moves the clock, and an earlier one does not", () => {
  const session = new Session(market);
  const start = session.now;
  session.add({ item: "cold-room", type: "reading", at: at("05:00"), value: 6 });
  assert.equal(session.now, start);
  session.add({ item: "cold-room", type: "reading", at: at("09:00"), value: 6 });
  assert.equal(session.now, start + 2 * 3_600_000);
});
test("a refused record changes nothing and says why", () => {
  const session = new Session(market);
  const before = JSON.stringify([session.detect(), session.now]);
  const refused = [
    [{ item: "rice", type: "count", at: at("08:00"), value: -4 }, /amount/],
    [{ item: "rice", type: "count", at: at("08:00") }, /amount/],
    [{ item: "rice", type: "reading", at: at("08:00"), value: 4 }, /not a kind of record/],
    [{ item: "nothing", type: "count", at: at("08:00"), value: 4 }, /does not watch/],
    [{ item: "rice", type: "count", at: "later", value: 4 }, /date and time/],
    [{ item: "rice", type: "count", at: "2062-12-29T08:00:00+01:00", value: 4 }, /more than 7 days/],
    [{ item: "promotions-budget", type: "expense", at: at("08:00"), value: 4 }, /note/],
    [{ item: "promotions-budget", type: "transfer", at: at("08:00"), value: 4 }, /another budget/],
  ];
  for (const [fields, reason] of refused) {
    const result = session.add(fields);
    assert.equal(result.ok, false);
    assert.match(result.problems.join(" "), reason);
  }
  assert.equal(JSON.stringify([session.detect(), session.now]), before);
});
test("sessions do not share records, and reset brings the sample back", () => {
  const [one, two] = [new Session(market), new Session(market)];
  one.add({ item: "rice", type: "delivery", at: at("08:00"), value: 200 });
  assert.equal(state(two, "rice-cover"), "fails");
  one.reset();
  assert.deepEqual(one.detect(), two.detect());
  assert.equal(one.now, two.now);
});
