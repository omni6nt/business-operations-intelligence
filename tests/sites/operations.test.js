// The operations page in real Chrome, on the buyer's HTTPS origin.
// Skipped, not passed, when Chrome is not installed. Set CHROME to its path if needed.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";

import { buildSites } from "../../scripts/build-sites.mjs";
import { detect } from "../../src/core/detect.js";
import { Chrome, findChrome } from "./harness/chrome.js";
import { TestWeb } from "./harness/web.js";

const executable = findChrome();
const skip = !executable ? "Chrome was not found. Set CHROME to its path."
  : typeof WebSocket === "undefined" ? "Browser tests need Node 22 or newer." : false;

describe("the operations page in Chrome", { skip }, () => {
  let out, origins, web, chrome, page, buyer;
  const sample = async (id) => JSON.parse(await readFile(path.join(out, `buyer/companies/${id}.json`), "utf8"));

  before(async () => {
    out = await mkdtemp(path.join(tmpdir(), "business-ops-page-"));
    ({ origins } = await buildSites({ out }));
    buyer = new URL(origins.buyer).host;
    web = await new TestWeb({ [buyer]: path.join(out, "buyer"), [new URL(origins.supplier).host]: path.join(out, "supplier") }).start();
    chrome = await Chrome.start(executable, [buyer, new URL(origins.supplier).host], web.port, web);
  });
  after(async () => {
    await chrome?.stop();
    await web?.stop();
    await rm(out, { recursive: true, force: true });
  });
  beforeEach(() => web.reset(null));
  afterEach(() => page?.close());

  async function open(query = "") {
    page = await chrome.open(`${origins.buyer}/operations.html${query}`);
    await page.until(() => document.querySelector(".result"), "the results");
  }
  const shown = () => page.run(() => ({
    name: document.querySelector("#company-name").textContent,
    summary: document.querySelector("#summary").textContent,
    message: document.querySelector("#message").textContent,
    results: Object.fromEntries([...document.querySelectorAll(".result")].map((box) => [box.dataset.rule, {
      state: box.dataset.state, label: box.dataset.label ?? null, text: box.innerText,
      evidence: [...box.querySelectorAll("[data-entry]")].map((row) => row.dataset.entry),
    }])),
  }));
  /** Fill in the form as a visitor would, and press the button. */
  async function add(fields) {
    await page.run((values) => {
      const form = document.querySelector("#add-record");
      for (const name of ["item", "type", "value", "fromItem", "note", "at"]) {
        if (values[name] === undefined) continue;
        const field = document.getElementById(name);
        field.value = values[name];
        field.dispatchEvent(new Event("change", { bubbles: true }));
      }
      form.querySelector("button[type=submit]").click();
    }, fields);
    return shown();
  }
  const switchTo = async (id, name) => {
    await page.run((value) => document.querySelector(`#companies input[value="${value}"]`).click(), id);
    await page.until((text) => document.querySelector("#company-name").textContent.includes(text), name, name);
  };

  test("the landing page leads to each company", async () => {
    page = await chrome.open(`${origins.buyer}/`);
    const links = await page.until(() => { const list = [...document.querySelectorAll(".samples a")].map((link) => link.getAttribute("href")); return list.length ? list : null; }, "the links");
    assert.deepEqual(links, ["./operations.html?company=supermarket", "./operations.html?company=factory"]);
  });

  test("each company shows exactly what the engine reports, with all of its evidence", async () => {
    for (const [id, summary] of [["supermarket", "3 problems found"], ["factory", "2 problems found"]]) {
      await open(`?company=${id}`);
      const data = await sample(id);
      const { results } = detect({ ...data, now: Date.parse(data.startsAt) });
      const view = await shown();
      assert.equal(view.name, data.company.name);
      assert.equal(view.summary, summary);
      assert.deepEqual(Object.keys(view.results).sort(), results.map(({ rule }) => rule).sort());
      for (const result of results) {
        const box = view.results[result.rule];
        assert.deepEqual([box.state, box.label], [result.state, result.label ?? null]);
        assert.ok(box.text.includes(result.reason), result.rule);
        assert.deepEqual([...box.evidence].sort(), result.evidence.map(({ id: entry }) => entry).sort());
      }
      await page.close();
    }
    page = null;
  });

  test("switching company changes everything, and each keeps its own added records", async () => {
    await open();
    await add({ item: "rice", type: "delivery", value: "200" });
    assert.equal((await shown()).summary, "2 problems found");
    await switchTo("factory", "Kestrel");
    const factory = await shown();
    assert.equal(factory.summary, "2 problems found");
    assert.ok(!JSON.stringify(factory.results).toLowerCase().includes("rice"));
    assert.deepEqual(await page.run(() => [...document.querySelector("#item").options].map(({ value }) => value)), ["packaging-film", "maintenance-budget", "line-motor"]);
    assert.equal(await page.run(() => location.search), "?company=factory");
    await switchTo("supermarket", "Northstar");
    assert.equal((await shown()).results["rice-cover"].state, "passes");
  });

  test("a new record is checked at once, and appears as evidence from the visitor", async () => {
    await open();
    const view = await add({ item: "rice", type: "delivery", value: "200" });
    assert.match(view.message, /25 kg bags of rice is now "Within its rule"/);
    assert.equal(view.results["rice-cover"].state, "passes");
    assert.ok(view.results["rice-cover"].evidence.includes("typed-1"));
    assert.match(await page.run(() => document.querySelector('[data-entry="typed-1"]').textContent), /Delivery received200 bagsAdded by you/);
  });

  test("a new record can break a healthy rule in the factory", async () => {
    await open("?company=factory");
    const view = await add({ item: "maintenance-budget", type: "expense", value: "300000", note: "New pump" });
    assert.equal(view.summary, "3 problems found");
    assert.deepEqual([view.results["maintenance-spending"].state, view.results["maintenance-spending"].label], ["fails", "confirmed"]);
    assert.match(view.results["maintenance-spending"].text, /₦910,000 spent of ₦900,000\. ₦10,000 over/);
  });

  test("a contradictory count shows as not enough data, never as healthy", async () => {
    await open();
    const view = await add({ item: "rice", type: "count", value: "900", at: "2026-12-29T06:00" });
    assert.equal(view.results["rice-cover"].state, "not_enough_data");
    assert.match(view.results["rice-cover"].text, /Not enough data/);
    assert.match(view.results["rice-cover"].text, /same time disagree/);
  });

  test("the form offers only what each item can have, and a transfer names its source", async () => {
    await open();
    const fieldsFor = (item, type) => page.run((id, kind) => {
      const field = (name) => document.getElementById(name);
      const set = (name, value) => { field(name).value = value; field(name).dispatchEvent(new Event("change", { bubbles: true })); };
      set("item", id);
      if (kind) set("type", kind);
      return { types: [...field("type").options].map(({ value }) => value), shown: ["value", "note", "fromItem"].filter((name) => !field(name).hidden) };
    }, item, type);
    assert.deepEqual(await fieldsFor("cold-room", "inspection"), { types: ["reading", "inspection"], shown: ["note"] });
    assert.deepEqual((await fieldsFor("facilities-budget", "transfer")).shown, ["value", "fromItem"]);
    const view = await add({ item: "facilities-budget", type: "transfer", value: "63000", fromItem: "promotions-budget" });
    assert.equal(view.results["facilities-spending"].state, "passes");
    assert.match(view.results["promotions-spending"].text, /₦287,000/);
  });

  test("a refused record changes nothing and says why", async () => {
    await open();
    const before = (await shown()).results;
    const view = await add({ item: "rice", type: "count", value: "-5" });
    assert.match(view.message, /amount must be from 0/);
    assert.deepEqual(view.results, before);
  });

  test("text that looks like a page is shown as plain text", async () => {
    await open();
    const note = '<img src=x onerror="window.hacked=1">';
    await add({ item: "facilities-budget", type: "expense", value: "1", note });
    const seen = await page.run(() => ({ text: document.querySelector('[data-entry="typed-1"]').textContent, images: document.images.length, hacked: window.hacked ?? null }));
    assert.ok(seen.text.includes(note));
    assert.deepEqual([seen.images, seen.hacked], [0, null]);
  });

  test("removing the visitor's records brings the sample back", async () => {
    await open();
    const before = (await shown()).results;
    await add({ item: "rice", type: "delivery", value: "200" });
    await page.run(() => document.querySelector("#reset").click());
    assert.deepEqual((await shown()).results, before);
  });

  test("nothing a visitor types leaves the page", async () => {
    await open();
    await add({ item: "facilities-budget", type: "expense", value: "987654", note: "Private note" });
    assert.ok(web.requests.length > 0);
    for (const { host, method, url, body } of web.requests) {
      assert.deepEqual([host, method, body], [buyer, "GET", ""]);
      assert.ok(!/987654|Private/.test(url));
    }
  });

  test("a company the page has never seen works from its file alone", async () => {
    const data = await sample("factory");
    data.company.name = "Quayside Bakery";
    data.company.items[0].name = "Flour";
    web.override(`${origins.buyer}/companies/factory.json`, JSON.stringify(data));
    await open("?company=factory");
    const view = await shown();
    assert.equal(view.name, "Quayside Bakery");
    assert.match(view.results["film-cover"].text, /^Flour/);
  });

  test("the supplier link appears only where the company has one, and opens the working demo", async () => {
    await open("?company=factory");
    assert.equal(await page.run(() => document.querySelectorAll(".result a").length), 0);
    await switchTo("supermarket", "Northstar");
    assert.match((await shown()).results["rice-cover"].text, /its own earlier sample figures/);
    await page.run(() => document.querySelector('[data-rule="rice-cover"] a').click());
    await page.until(() => document.querySelector("#workspace") && !document.querySelector("#workspace").hidden, "the supplier demo");
    assert.match(await page.run(() => document.querySelector("#alert-title").textContent), /may run out in 2 days/);
  });

  test("a company file that cannot be used gives a clear message", async () => {
    web.override(`${origins.buyer}/companies/supermarket.json`, { status: 500 });
    page = await chrome.open(`${origins.buyer}/operations.html`);
    assert.match(await page.until(() => { const text = document.querySelector("#company-facts")?.textContent; return text || null; }, "the message"), /could not be loaded/);
  });
});

test("the page's own code names neither company's items", async () => {
  const code = (await readFile(new URL("../../sites/buyer/operations.js", import.meta.url), "utf8")).toLowerCase();
  for (const word of ["rice", "cold", "film", "motor", "supermarket", "factory", "facilities", "promotions", "northstar", "kestrel"]) {
    assert.ok(!new RegExp(`\\b${word}\\b`).test(code), word);
  }
});
