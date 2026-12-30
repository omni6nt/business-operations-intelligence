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

  // The path from a finding to a proven fix

  const box = (rule) => `[data-rule="${rule}"]`;
  const status = (rule) => page.run((where) => { const node = document.querySelector(where); return { status: node.dataset.status, state: node.dataset.state, notice: node.querySelector(".notice").textContent, text: node.innerText }; }, box(rule));
  const press = (rule, name) => page.run((where, text) => {
    const found = [...document.querySelectorAll(`${where} button`)].find((button) => button.textContent === text || button.getAttribute("aria-label") === text);
    if (!found) throw new Error(`No button: ${text}`);
    found.click();
  }, box(rule), name);
  /** Fill in one step's form as a person would, and submit it. */
  const fill = (rule, form, fields) => page.run((where, values) => {
    const node = document.querySelector(where);
    for (const [name, value] of Object.entries(values)) node.elements.namedItem(name).value = value;
    node.requestSubmit();
  }, `${box(rule)} form[data-step="${form}"]`, fields);
  const person = { name: "Ada", role: "Owner" };
  async function upToChecking(rule, choice, at = "2026-12-29T08:00") {
    await press(rule, "Investigate");
    await press(rule, `Choose: ${choice}`);
    await fill(rule, "approve", person);
    await fill(rule, "assign", {});
    await fill(rule, "action", { name: "Musa", note: "Called them in", at });
    assert.equal((await status(rule)).status, "checking");
  }
  const reload = async () => { await page.run(() => { document.querySelector("#summary").textContent = "old page"; location.reload(); }); await page.until(() => document.querySelector(".result") && document.querySelector("#summary").textContent !== "old page", "the page again"); };

  test("the supermarket's shortage goes from finding to resolved, and survives a reload", async () => {
    await open();
    const rule = "rice-cover";
    await press(rule, "Investigate");
    let view = await status(rule);
    assert.match(view.text, /How this was worked out[\s\S]*24 bags[\s\S]*12 bags[\s\S]*2 days[\s\S]*What the records cannot say/);
    assert.match(view.text, /not an order or a payment/);
    assert.match(view.text, /Over available cash and the limit for one order/);
    assert.equal(await page.run((where) => document.querySelectorAll(`${where} [data-response="order-60-urgent"] button`).length, box(rule)), 0);
    await press(rule, "Choose: Order 40 bags, urgent delivery");
    view = await status(rule);
    assert.equal(view.status, "awaiting");
    assert.match(view.text, /self-declared\. This page has no sign-in/);
    // The browser itself refuses an empty name.
    await fill(rule, "approve", { name: "", role: "Owner" });
    assert.equal((await status(rule)).status, "awaiting");
    await fill(rule, "approve", person);
    view = await status(rule);
    assert.match(view.text, /Approval 1[\s\S]*Order 40 bags, urgent delivery\. ₦1,602,000[\s\S]*Approved by Ada, Owner \(self-declared\)[\s\S]*Real time/);
    await reload();
    assert.equal((await status(rule)).status, "approved");
    assert.equal(await page.run((where) => document.querySelector(`${where} select[name=department]`).value, box(rule)), "stock");
    await fill(rule, "assign", { department: "buying" });
    assert.match((await status(rule)).text, /Assigned to Buying lead, Buying/);
    await fill(rule, "action", { name: "Musa", note: "Phoned the order in", at: "2026-12-29T08:00" });
    assert.equal(await page.run((where) => document.querySelector(`${where} .proof button`).disabled, box(rule)), true);
    await add({ item: "rice", type: "delivery", value: "40", at: "2026-12-30T08:00" });
    await add({ item: "rice", type: "count", value: "52", at: "2026-12-30T09:00" });
    // The rule passes, and the problem still stays open until it is checked.
    assert.deepEqual([(await status(rule)).status, (await status(rule)).state], ["checking", "passes"]);
    await reload();
    await press(rule, "Check the result");
    const closed = await page.run(() => { const node = document.querySelector("[data-closed]"); return { rule: node.dataset.closed, status: node.dataset.status, steps: [...node.querySelectorAll("li strong")].map((entry) => entry.textContent), proof: [...node.querySelectorAll("li:last-child [data-entry]")].map((row) => row.dataset.entry) }; });
    assert.deepEqual(closed, { rule, status: "resolved", steps: ["Investigated", "Put forward for approval", "Approved", "Assigned", "Action recorded", "Check passed. Resolved"], proof: ["typed-2", "typed-1"] });
    await reload();
    assert.equal(await page.run(() => document.querySelector("[data-closed]").dataset.status), "resolved");
  });

  test("the factory's failed fix reopens with its history, using the same screens", async () => {
    await open("?company=factory");
    const rule = "motor-temperature";
    await upToChecking(rule, "Stop the line and inspect the bearing");
    await add({ item: "line-motor", type: "inspection", note: "Greased", at: "2026-12-29T10:00" });
    for (const [time, value] of [["11:00", "95"], ["12:00", "96"], ["13:00", "97"]]) await add({ item: "line-motor", type: "reading", value, at: `2026-12-29T${time}` });
    await press(rule, "Check the result");
    const view = await status(rule);
    assert.deepEqual([view.status, view.notice], ["reopened", "Step saved. Reopened."]);
    const history = await page.run((where) => [...document.querySelectorAll(`${where} .history li`)].map((line) => line.textContent), box(rule));
    assert.equal(history.length, 6);
    assert.match(history[4], /Action recorded by Musa\. Called them in/);
    assert.match(history[5], /Check failed\. Reopened by The rule/);
    assert.ok(await page.run((where) => Boolean(document.querySelector(`${where} [data-response] button`)), box(rule)));
  });

  test("a rejection needs a reason, and goes back to comparing", async () => {
    await open();
    const rule = "facilities-spending";
    await press(rule, "Investigate");
    await press(rule, "Choose: Approve a higher limit");
    await press(rule, "Reject this response");
    assert.match((await status(rule)).notice, /Enter your name/);
    await page.run((where) => { const form = document.querySelector(`${where} form`); form.elements.namedItem("name").value = "Ada"; form.elements.namedItem("role").value = "Owner"; form.elements.namedItem("reason").value = "No new money"; }, box(rule));
    await press(rule, "Reject this response");
    const view = await status(rule);
    assert.equal(view.status, "investigated");
    assert.match(await page.run((where) => document.querySelector(`${where} .history`).textContent, box(rule)), /Rejected by Ada, Owner\. Approve a higher limit\. Reason: No new money\./);
  });

  test("two fast clicks give one approval", async () => {
    await open();
    await press("rice-cover", "Investigate");
    await press("rice-cover", "Choose: Order 40 bags, urgent delivery");
    await page.run(() => {
      const form = document.querySelector('form[data-step="approve"]');
      form.elements.namedItem("name").value = "Ada";
      form.elements.namedItem("role").value = "Owner";
      form.requestSubmit();
      // The old form is gone from the page. A late second click still reaches it.
      form.dispatchEvent(new Event("submit", { cancelable: true }));
    });
    assert.match((await status("rice-cover")).notice, /No response is waiting for approval/);
    assert.equal(await page.run(() => [...document.querySelectorAll(".history strong")].filter(({ textContent }) => textContent === "Approved").length), 1);
  });

  test("another tab's steps are noticed before anything is done", async () => {
    await open();
    await press("rice-cover", "Investigate");
    await press("rice-cover", "Choose: Order 40 bags, urgent delivery");
    const notice = await page.run(() => {
      const key = Object.keys(localStorage).find((name) => name.includes("session"));
      const saved = JSON.parse(localStorage.getItem(key));
      const [, chosen] = saved.steps;
      saved.steps.push({ do: "reject", rule: "rice-cover", name: "Bola", role: "Owner", reason: "Other tab", device: chosen.device });
      localStorage.setItem(key, JSON.stringify(saved));
      const form = document.querySelector('form[data-step="approve"]');
      form.elements.namedItem("name").value = "Ada";
      form.elements.namedItem("role").value = "Owner";
      form.requestSubmit();
      return document.querySelector(".notice:not(:empty)").textContent;
    });
    assert.match(notice, /another tab, so nothing was done/);
    assert.equal((await status("rice-cover")).status, "investigated");
  });

  test("saved data that was tampered with is not loaded", async () => {
    await open();
    await press("rice-cover", "Investigate");
    await page.run(() => {
      const key = Object.keys(localStorage).find((name) => name.includes("session"));
      const saved = JSON.parse(localStorage.getItem(key));
      saved.steps.push({ do: "assign", rule: "rice-cover", department: "stock", device: saved.steps[0].device });
      localStorage.setItem(key, JSON.stringify(saved));
    });
    await reload();
    assert.match((await shown()).message, /could not be checked, so they were not loaded/);
    assert.equal((await status("rice-cover")).status, "");
  });

  test("added records survive a reload, and erasing clears every company", async () => {
    await open();
    assert.match(await page.run(() => document.querySelector("#storage-notice").textContent), /this browser only.*not shared.*identity.*change or erase/);
    const before = (await shown()).results;
    await add({ item: "rice", type: "delivery", value: "200" });
    await press("facilities-spending", "Investigate");
    await switchTo("factory", "Kestrel");
    await press("film-cover", "Investigate");
    await reload();
    assert.equal((await status("film-cover")).status, "investigated");
    await switchTo("supermarket", "Northstar");
    assert.equal((await shown()).results["rice-cover"].state, "passes");
    await page.run(() => document.querySelector("#reset").click());
    assert.match((await shown()).message, /erased for every sample company/);
    assert.equal(await page.run(() => localStorage.length), 0);
    assert.deepEqual((await shown()).results, before);
    await switchTo("factory", "Kestrel");
    assert.equal((await status("film-cover")).status, "");
    await reload();
    assert.equal((await status("film-cover")).status, "");
  });

  test("a browser that cannot save says so, and still works", async () => {
    await open();
    await page.run(() => { Storage.prototype.setItem = () => { throw new Error("full"); }; });
    await press("rice-cover", "Investigate");
    assert.match((await status("rice-cover")).notice, /Investigated\. This browser is not saving/);
    assert.match((await add({ item: "rice", type: "use", value: "1" })).message, /This browser is not saving/);
  });

  test("an approved supplier quote leads to the working demo, and is never called an order", async () => {
    await open();
    await press("rice-cover", "Investigate");
    await press("rice-cover", "Choose: Ask the supplier for a quote");
    await fill("rice-cover", "approve", person);
    assert.match((await status("rice-cover")).text, /does not place an order, make a payment or contact anyone[\s\S]*asks for its own approval/);
    assert.ok(web.requests.every(({ host }) => host === buyer));
    await page.run(() => document.querySelector(".approved a").click());
    await page.until(() => document.querySelector("#workspace") && !document.querySelector("#workspace").hidden, "the supplier demo");
  });

  test("what a person types in a step is shown as plain text, and leaves the page nowhere", async () => {
    await open();
    await press("rice-cover", "Investigate");
    await press("rice-cover", "Choose: Order 40 bags, urgent delivery");
    await fill("rice-cover", "approve", { name: "<img src=x onerror=window.hacked=1>", role: "PrivateRole" });
    assert.ok((await status("rice-cover")).text.includes("<img src=x"));
    assert.deepEqual(await page.run(() => [document.images.length, window.hacked ?? null]), [0, null]);
    for (const { host, method, url, body } of web.requests) assert.ok(host === buyer && method === "GET" && body === "" && !url.includes("PrivateRole"));
  });

  test("a company file that cannot be used gives a clear message", async () => {
    web.override(`${origins.buyer}/companies/supermarket.json`, { status: 500 });
    page = await chrome.open(`${origins.buyer}/operations.html`);
    assert.match(await page.until(() => { const text = document.querySelector("#company-facts")?.textContent; return text || null; }, "the message"), /could not be loaded/);
  });
});

test("the page's own code names neither company's items", async () => {
  const files = ["operations.js", "operations-parts.js", "operations-steps.js", "operations-store.js"];
  const code = (await Promise.all(files.map((file) => readFile(new URL(`../../sites/buyer/${file}`, import.meta.url), "utf8")))).join("\n").toLowerCase();
  for (const word of ["rice", "cold", "film", "motor", "supermarket", "factory", "facilities", "promotions", "northstar", "kestrel"]) {
    assert.ok(!new RegExp(`\\b${word}\\b`).test(code), word);
  }
});
