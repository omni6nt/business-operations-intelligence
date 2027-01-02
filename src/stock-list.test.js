import assert from "node:assert/strict";
import { test } from "node:test";

import { Session } from "./session.js";
import { cellsOf, companyFromTable, EXAMPLE } from "./stock-list.js";

const ABOUT = { name: "Ada's shop", currency: "NGN", cash: 500000, cover: 3 };
const WHEN = { now: Date.parse("2027-01-05T09:30:00+01:00"), zone: "+01:00" };
const read = (text, about = {}) => companyFromTable(text, { ...ABOUT, ...about }, WHEN);
const states = ({ sample }) => Object.fromEntries(new Session(sample).detect().results.map(({ item, state }) => [sample.company.items.find(({ id }) => id === item).name, state]));

test("the example finds the products that will run out", () => {
  const made = read(EXAMPLE);
  assert.deepEqual([made.ok, made.products, made.days], [true, 3, 4]);
  assert.deepEqual(states(made), { "Rice 5kg": "fails", "Cooking oil 1L": "passes", "Sugar 1kg": "fails" });
  assert.equal(made.sample.startsAt, "2027-01-05T09:30:00+01:00");
  const [sugar] = new Session(made.sample).responses("product-3-cover");
  assert.equal(sugar.kind, "order");
});
test("commas, semicolons, quotes, currency signs and thousands are read", () => {
  assert.deepEqual(cellsOf('a,"b, c","say ""hi"""'), [["a", "b, c", 'say "hi"']]);
  const comma = read('Item,Stock,Lead time,Price,D1,D2,D3\n"Milk, tin","1,200",3,"₦9,800",5,6,7');
  assert.equal(comma.sample.company.items[0].deliveries[0].unitCost, 9800);
  assert.equal(comma.sample.entries.at(-1).value, 1200);
  assert.equal(read("Product;In stock;Delivery days;Cost;A;B;C\nSoap;12;2;450.50;1;2;3").sample.company.items[0].deliveries[0].unitCost, 450.5);
});
test("an empty day is unknown, not zero", () => {
  const made = read("Product\tIn stock\tDelivery days\tCost\tA\tB\tC\tD\nSoap\t30\t2\t450\t4\t\t6\t5");
  assert.equal(made.sample.entries.filter(({ type }) => type === "use").length, 3);
  const thin = read("Product\tIn stock\tDelivery days\tCost\tA\tB\tC\nSoap\t30\t2\t450\t4\t\t");
  assert.deepEqual(states(thin), { Soap: "not_enough_data" });
});
test("what is missing or unreadable is named, and nothing is loaded", () => {
  const problems = (text, about) => { const made = read(text, about); assert.equal(made.ok, false); return made.problems.join(" "); };
  assert.match(problems("Product\tA\nSoap\t1"), /no "In stock" column[\s\S]*at least 3 columns/);
  assert.match(problems(""), /no "Product" column/);
  assert.match(problems("Product\tIn stock\tDelivery days\tCost\tA\tB\tC\nSoap\tmany\t2\t450\t1\t2\tx"), /Row 2 \(Soap\): "In stock" must be a number[\s\S]*"C" must be a number/);
  assert.match(problems("Product\tIn stock\tDelivery days\tCost\tA\tB\tC\nSoap\t-4\t0\t450\t1\t2\t3"), /"In stock"[\s\S]*"Delivery days"/);
  assert.match(problems(EXAMPLE, { currency: "N" }), /Currency/);
  assert.match(problems(EXAMPLE, { cash: NaN }), /cash/i);
});
