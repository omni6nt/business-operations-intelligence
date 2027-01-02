import assert from "node:assert/strict";
import { test } from "node:test";
import { Session } from "./session.js";
import { sheetFrom, updatesFrom } from "./sheet.js";
import { companyFromTable, phoneFrom } from "./stock-list.js";

const DAY = 86_400_000;
// Yesterday, by the real clock, because a real business runs on it.
const start = Date.now() - DAY;
const read = (rows, now = start) => companyFromTable(rows.map((row) => row.join(",")).join("\n"), { name: "Shop", currency: "NGN", cash: 900000, cover: 3 }, { now, zone: "+01:00" });
const head = ["Product", "In stock", "Delivery days", "Cost each"];
const first = [[...head, "Fri", "Sat", "Sun"], ["Rice", 30, 3, 9800, 7, 9, 8], ["Oil", 60, 2, 2900, 5, 6, 4]];

test("a sheet is found from any of its links, and nothing else is", () => {
  const id = "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms";
  assert.deepEqual(sheetFrom(`https://docs.google.com/spreadsheets/d/${id}/edit?usp=sharing`), { id, gid: "0" });
  assert.deepEqual(sheetFrom(` https://docs.google.com/spreadsheets/d/${id}/edit?gid=42#gid=42 `), { id, gid: "42" });
  for (const link of ["", "https://example.com", `http://docs.google.com/spreadsheets/d/${id}`, `https://docs.google.com.evil.com/spreadsheets/d/${id}/edit`, "https://docs.google.com/spreadsheets/d/short/edit"]) assert.equal(sheetFrom(link), null, link);
});

test("a new day in the sheet becomes dated records, and the rules see them", () => {
  const before = read(first);
  const session = new Session(before.sample);
  const now = start + DAY;
  const after = read([[...head, "Fri", "Sat", "Sun", "Mon"], ["Rice", 12, 3, 9800, 7, 9, 8, 18], ["Oil", 60, 2, 2900, 5, 6, 4, ""]], now);
  const { steps, notes } = updatesFrom({ session, before: before.table, after: after.table, now });
  assert.deepEqual(notes, []);
  assert.deepEqual(steps.map(({ item, type, value }) => [item, type, value]), [["product-1", "use", 18], ["product-1", "count", 12]]);
  for (const step of steps) assert.equal(session.act({ ...step }).ok, true, JSON.stringify(step));
  const rice = session.detect().results.find(({ item }) => item === "product-1");
  assert.equal(rice.state, "fails");
  assert.equal(rice.facts.onHand, 12);
  assert.equal(rice.facts.daysRecorded, 4, "a new day, not more on an old one");
});

test("old columns may be dropped, an unchanged sheet changes nothing, and what cannot be placed is said", () => {
  const before = read(first);
  const session = new Session(before.sample);
  const between = (rows) => updatesFrom({ session, before: before.table, after: read(rows, start + DAY).table, now: start + DAY });
  assert.deepEqual(between(first), { steps: [], notes: [] });
  const dropped = between([[...head, "Sat", "Sun", "Mon"], ["Rice", 20, 3, 9800, 9, 8, 10], ["Oil", 60, 2, 2900, 6, 4, 5]]);
  assert.deepEqual(dropped.steps.map(({ type, value }) => [type, value]), [["use", 10], ["count", 20], ["use", 5], ["count", 60]]);
  const lost = between([[...head, "Mon", "Tue", "Wed"], ["Rice", 20, 3, 9800, 9, 8, 10], ["Beans", 5, 2, 2900, 6, 4, 5]]);
  assert.deepEqual(lost.steps.map(({ type }) => type), ["count"]);
  assert.match(lost.notes.join(" "), /New in the sheet: Beans[\s\S]*No longer in the sheet: Oil[\s\S]*"Sun" is gone/);
});

test("a real business runs on the real clock, so its records grow old", () => {
  const session = new Session(read(first).sample);
  assert.equal(session.live, true);
  const text = session.save();
  const restored = Session.restore(read(first).sample, text);
  assert.equal(restored.act({ do: "look" }).ok, true);
  assert.equal(restored.act({ do: "look" }).ok, true);
  assert.equal(JSON.parse(restored.save()).steps.length, 1);
  assert.ok(Math.abs(restored.now - Date.now()) < 5000);
  assert.equal(new Session({ ...read(first).sample, live: false }).act({ do: "look" }).ok, false);
});

test("a real shop: a told price, a paper delivery note, and a count that has to agree", () => {
  const session = new Session(read(first).sample);
  const step = (fields) => session.act({ rule: "product-1-cover", ...fields });
  const does = (fields) => { const answer = step(fields); assert.deepEqual(answer.problems ?? [], []); return answer; };
  const at = (minutes) => session.stamp(Date.now() + minutes * 60_000);
  session.act({ do: "record", item: "product-1", type: "count", at: at(0), value: 18 });
  does({ do: "investigate" });
  const [order] = session.responses("product-1-cover");
  assert.equal(step({ do: "price", response: order.id, supplier: " ", total: 100, days: 1 }).ok, false);
  assert.equal(step({ do: "price", response: order.id, supplier: "Mama Tolu", total: 0, days: 1 }).ok, false);
  assert.equal(step({ do: "price", response: "order-1-none", supplier: "Mama Tolu", total: 100, days: 1 }).ok, false);
  does({ do: "price", response: order.id, supplier: "Mama Tolu", total: 400000, days: 1 });
  const told = session.responses("product-1-cover").find(({ id }) => id === order.id);
  assert.deepEqual([told.cost, told.days, told.quoteId], [400000, 1, "TOLD-1"]);
  does({ do: "propose", response: told.id });
  const { proposals, proposed } = session.problems[0];
  does({ do: "approve", name: "Ada", role: "Owner", proposal: proposals, reviewed: proposed });
  does({ do: "assign", department: "stock" });
  does({ do: "action", name: "Ada", note: "Ordered", at: at(1) });
  const record = (type, minutes, value) => assert.equal(session.act({ do: "record", item: "product-1", type, at: at(minutes), value }).ok, true);
  record("use", 2, 5);
  record("delivery", 3, told.quantity - 2);
  record("count", 4, 18 - 5 + told.quantity - 2);
  assert.equal(session.outcome("product-1-cover").outcome, "waiting");
  assert.equal(step({ do: "paper", quantity: told.quantity + 1 }).ok, false);
  does({ do: "paper", quantity: told.quantity });
  assert.equal(session.outcome("product-1-cover").missing, 2, "the paper does not decide");
  assert.equal(step({ do: "check" }).ok, false);
  record("delivery", 5, 2);
  record("count", 6, 18 - 5 + told.quantity);
  does({ do: "check" });
  assert.equal(session.problems[0].status, "resolved");
  assert.deepEqual(Session.restore(read(first).sample, session.save()).problems.map(({ status }) => status), ["resolved"]);
});

test("a supplier with its own website is never priced by hand", async () => {
  const { readFile } = await import("node:fs/promises");
  const session = new Session(JSON.parse(await readFile(new URL("../companies/supermarket.json", import.meta.url), "utf8")));
  session.act({ do: "investigate", rule: "rice-cover" });
  const answer = session.act({ do: "price", rule: "rice-cover", response: "order-40-urgent", supplier: "Someone", total: 1, days: 1 });
  assert.match(answer.problems.join(" "), /no price to write down/);
});

test("phone numbers get a country code only where that is certain", () => {
  assert.equal(phoneFrom("0803 123 4567", "NGN"), "2348031234567");
  assert.equal(phoneFrom("+234 803 123 4567", "NGN"), "2348031234567");
  assert.equal(phoneFrom("8031234567", "NGN"), "2348031234567");
  assert.equal(phoneFrom("0712345678", "KES"), null);
  assert.equal(phoneFrom("", "NGN"), null);
});
