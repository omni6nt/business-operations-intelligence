// Countersign and its suppliers in real Chrome, on four HTTPS origins, with a scripted model.
// Skipped, not passed, when Chrome is not installed. Set CHROME to its path if needed.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";

import { buildSites } from "../../scripts/build-sites.mjs";
import { detect } from "../../src/core/detect.js";
import { Chrome, findChrome } from "./harness/chrome.js";
import { askAssistant, openSite } from "./harness/journey.js";
import { ScriptedModel } from "./harness/model.js";
import { MODEL_HOST, SITE_ROUTER, TestWeb } from "./harness/web.js";

const executable = findChrome();
const skip = !executable ? "Chrome was not found. Set CHROME to its path."
  : typeof WebSocket === "undefined" ? "Browser tests need Node 22 or newer." : false;
const COMPANIES = ["supermarket", "factory", "guesthouse"];

describe("the sites in Chrome", { skip }, () => {
  let out, origins, web, chrome, page, model, buyer, supplier, second, third;
  const sample = async (id) => JSON.parse(await readFile(path.join(out, `buyer/companies/${id}.json`), "utf8"));
  const environment = { BUYER_ORIGIN: null, VERCEL_ENV: "production", OTARI_API_KEY: "test-key-never-sent" };

  before(async () => {
    out = await mkdtemp(path.join(tmpdir(), "countersign-"));
    ({ origins } = await buildSites({ out }));
    buyer = new URL(origins.buyer).host;
    supplier = new URL(origins.supplier).host;
    second = new URL(origins.second).host;
    third = new URL(origins.third).host;
    Object.assign(process.env, { ...environment, BUYER_ORIGIN: origins.buyer });
    web = await new TestWeb({ [buyer]: path.join(out, "buyer"), [supplier]: path.join(out, "supplier"), [second]: path.join(out, "second"), [third]: path.join(out, "third") }).start();
    chrome = await Chrome.start(executable, [buyer, supplier, second, third, MODEL_HOST], web.port, web);
  });
  after(async () => {
    await chrome?.stop();
    await web?.stop();
    for (const name of Object.keys(environment)) delete process.env[name];
    await rm(out, { recursive: true, force: true });
  });
  beforeEach(() => use());
  afterEach(async () => { await page?.close(); page = null; });
  const use = (options) => web.reset(model = new ScriptedModel(options));

  async function open(route = "floor", company = "supermarket", options = {}) {
    page = await openSite(chrome, `${origins.buyer}/?company=${company}#${route}`, options);
  }
  const view = () => page.run(() => {
    const problem = document.querySelector("#problem");
    // Read what is behind a click too.
    for (const more of problem.querySelectorAll("details")) more.open = true;
    return {
      view: document.body.dataset.view, toast: document.querySelector("#toast").textContent, toastKind: document.querySelector("#toast").dataset.kind,
      status: problem.dataset.status, step: problem.dataset.step, tone: problem.dataset.tone, text: problem.innerText,
      dockets: Object.fromEntries([...document.querySelectorAll("#dockets .docket")].map((node) => [node.dataset.rule, { tone: node.dataset.tone, state: node.dataset.state, text: node.innerText }])),
      pins: Object.fromEntries([...document.querySelectorAll("#floor .pin")].map((node) => [node.dataset.pin, node.dataset.tone])),
      crates: document.querySelectorAll("#floor .crate").length, clock: document.querySelector("#clock").textContent,
    };
  });
  const goTo = async (route) => { await page.run((hash) => { location.hash = hash; }, route); await page.until((hash) => document.body.dataset.view === hash, route, route.split("/")[0]); };
  const press = (text) => page.run((words) => {
    const found = [...document.querySelectorAll("#problem button, #problem summary, #sheet button, #dockets button")].find((node) => node.textContent.startsWith(words) && !node.disabled);
    if (!found) throw new Error(`No button: ${words}`);
    found.click();
  }, text);
  const pick = (id) => page.run((value) => document.querySelector(`[data-response="${value}"] input`).click(), id);
  const submit = (step, fields = {}) => page.run((name, values) => {
    const form = document.querySelector(`form[data-step="${name}"]`);
    for (const [field, value] of Object.entries(values)) form.elements.namedItem(field).value = value;
    form.requestSubmit();
  }, step, fields);
  const until = (status) => page.until((wanted) => document.querySelector("#problem").dataset.status === wanted, status, status);
  async function sign(rule, id) {
    await goTo(`problem/${rule}`);
    await press("See the fixes");
    if (id) await pick(id);
    await press("Take this to countersign");
    await submit("approve", { name: "Ada", role: "Owner" });
    await until("approved");
  }
  async function carryOut(rule, id) {
    await sign(rule, id);
    await submit("assign");
    await submit("action");
    await until("checking");
  }
  const reload = async () => { await page.run(() => { delete document.body.dataset.ready; location.reload(); }); await page.until(() => document.body.dataset.ready === "", "the page again"); };

  describe("the floor", () => {
    test("the start offers every company, and choosing one begins the round with no key and no account", async () => {
      page = await openSite(chrome, `${origins.buyer}/`);
      assert.deepEqual(await page.run(() => [...document.querySelectorAll("#choices button")].map((node) => node.textContent)), ["Check my shop", "Try a sample shop"]);
      assert.deepEqual(await page.run(() => [...document.querySelectorAll("#start [data-company]")].map((node) => node.dataset.company)), COMPANIES);
      await page.run(() => document.querySelector('[data-company="factory"]').click());
      await page.until(() => document.querySelectorAll("#dockets .docket").length > 0, "the first report");
      assert.match(await page.run(() => document.querySelector("#dockets h1").textContent), /Checking every department/);
      await press("Skip");
      assert.deepEqual(Object.keys((await view()).dockets), ["motor-temperature", "film-cover", "maintenance-spending"]);
      assert.equal(await page.run(() => location.search), "?company=factory");
    });

    test("the moving picture tells the whole story, can be paused, and stands still for anyone who asked", async () => {
      page = await openSite(chrome, `${origins.buyer}/`);
      await page.until(() => document.querySelector("#story").dataset.step === "1", "the next moment");
      await page.run(() => document.querySelector("#story .hold").click());
      const at = await page.run(() => document.querySelector("#story").dataset.step);
      await new Promise((resolve) => { setTimeout(resolve, 3200); });
      assert.deepEqual(await page.run(() => [document.querySelector("#story").dataset.step, document.querySelector("#story .hold").textContent]), [at, "Play"]);
      await chrome.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] }, page.sessionId);
      await page.run(() => location.reload());
      await page.until(() => document.querySelector("#story")?.dataset.step === "5", "how it ends");
      assert.equal(await page.run(() => document.querySelector("#story .hold").textContent), "Play");
    });

    test("the round ends by itself with every problem listed", async () => {
      await open();
      await press("Walk the floor again");
      await page.until(() => /3 things need you/.test(document.querySelector("#dockets h1").textContent), "the end of the round");
    });

    test("each company's floor and dockets show exactly what the engine reports", async () => {
      for (const id of COMPANIES) {
        await open("floor", id);
        const data = await sample(id);
        const { results } = detect({ ...data, now: Date.parse(data.startsAt) });
        const seen = await view();
        const tone = { fails: "trouble", passes: "healthy" };
        assert.deepEqual(seen.pins, Object.fromEntries(results.map(({ rule, state }) => [rule, tone[state]]).sort(([a], [b]) => Object.keys(seen.pins).indexOf(a) - Object.keys(seen.pins).indexOf(b))));
        assert.deepEqual(Object.fromEntries(Object.entries(seen.dockets).map(([rule, { state }]) => [rule, state]).sort()), Object.fromEntries(results.map(({ rule, state }) => [rule, state]).sort()));
        await page.close();
        page = null;
      }
    });

    test("the crates on the floor follow the records", async () => {
      await open();
      const { crates } = await view();
      await page.run(() => document.querySelector("#floor .pin").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
      await page.until(() => document.body.dataset.view === "problem", "the problem, from the keyboard");
      await goTo("records");
      await page.run(() => { const form = document.querySelector("#add-record"); form.elements.type.value = "delivery"; form.elements.type.dispatchEvent(new Event("change")); form.elements.value.value = "60"; form.requestSubmit(); });
      assert.match((await view()).toast, /Record added/);
      assert.ok((await view()).crates > crates);
    });

    test("nothing is wider than the screen, on a phone or a laptop", async () => {
      await open();
      for (const [width, height] of [[360, 740], [1280, 720]]) {
        await chrome.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 500 }, page.sessionId);
        for (const route of ["start", "floor", "problem/rice-cover", "records", "history", "rules"]) {
          await goTo(route);
          assert.deepEqual(await page.run(() => [document.documentElement.scrollWidth <= innerWidth, document.documentElement.scrollHeight <= innerHeight]), [true, true], `${route} at ${width}`);
        }
      }
    });
  });

  describe("from a problem to a proven fix", () => {
    test("the whole story, with real prices from two suppliers' own sites", async () => {
      await open("problem/rice-cover");
      assert.match((await view()).text, /24 bags last 2 days[\s\S]*What the records can't tell you/);
      await press("See the fixes");
      let seen = await view();
      assert.match(seen.text, /Order 40 bags, urgent delivery\s*Suggested/);
      assert.match(seen.text, /Over your limit for one order/);
      await press("Ask both suppliers");
      const card = await page.until(() => document.querySelector("#supplier-consent")?.innerText, "the consent card");
      for (const part of ["RICE-001", "OAK-25", "40 bags", "urgent", supplier, second, "not an order"]) assert.ok(card.includes(part), part);
      assert.equal(web.to(supplier).length + web.to(second).length, 0, "a supplier was contacted before consent");
      await page.run(() => document.querySelector('#supplier-consent button[value="yes"]').click());
      await page.until(() => document.querySelectorAll("[data-offer]").length === 2, "both quotes");
      seen = await view();
      assert.match(seen.text, /₦1,570,000\s*Supplier's price/);
      assert.match(seen.text, /Three websites just talked[\s\S]*Oakmere Foods\s*₦1,460,000\s*Comes in 3 days\s*Stock runs out first[\s\S]*Harbour Wholesale\s*₦1,570,000\s*Comes in 1 day\s*In time[\s\S]*The cheapest offer is not suggested\. Stock runs out first\.[\s\S]*Nothing was ordered/);
      // The cheaper one comes too late, so the rules still suggest the other.
      assert.match(await page.run(() => document.querySelector('[data-response="order-40-urgent"]').innerText), /from Harbour Wholesale\s*Suggested/);
      await press("Take this to countersign");
      assert.equal((await view()).tone, "sign");
      // The browser refuses an empty name.
      await submit("approve", { name: "" });
      assert.equal((await view()).status, "awaiting");
      await submit("approve", { name: "Ada", role: "Owner" });
      assert.match(await page.run(() => document.querySelector(".stamp").textContent), /CountersignedAda, Owner/i);
      await until("approved");
      await reload();
      assert.equal((await view()).status, "approved");
      await submit("assign", {});
      await submit("action");
      await until("checking");
      assert.ok(!/Check the result/.test((await view()).text), "the result could be checked with no new records");
      // Two bags go missing. There is enough rice for the rule, and it still stays open.
      await press("A few are missing");
      assert.ok(!/Check the result/.test((await view()).text), "it could be closed without the supplier's note");
      const before = web.to(supplier).length;
      await press("Ask Harbour Wholesale what it delivered");
      const asks = await page.until(() => document.querySelector("#supplier-consent")?.innerText, "the second consent card");
      assert.match(asks, /exactly one thing[\s\S]*HW-RU40-/);
      assert.equal(web.to(supplier).length, before, "the supplier was contacted before consent");
      await page.run(() => document.querySelector('#supplier-consent button[value="yes"]').click());
      await page.until(() => document.querySelector(".sides"), "both sides");
      assert.match((await view()).text, /40 bags[\s\S]*38 bags[\s\S]*2 missing/);
      await press("The missing ones arrive");
      await press("Check the result");
      await until("resolved");
      seen = await view();
      assert.match(seen.text, /Closed with proof[\s\S]*52 bags last 4\.2 days[\s\S]*Simulation/);
      await goTo("floor");
      seen = await view();
      assert.deepEqual([seen.pins["rice-cover"], Object.values(seen.pins).filter((tone) => tone === "trouble").length], ["proven", 2]);
      await reload();
      await goTo("history");
      assert.deepEqual(await page.run(() => [...document.querySelectorAll('[data-closed="rice-cover"] li')].map((node) => node.dataset.what)),
        ["Investigated", "Supplier quoted", "Supplier quoted", "Put forward for approval", "Approved", "Assigned", "Action recorded", "Supplier's delivery note", "Check passed. Resolved"]);
      // Only the product, quantity and delivery reached the supplier, and no model was asked.
      assert.ok([...web.to(supplier), ...web.to(second)].every(({ url, body }) => !/3000000|1650000|Ada/.test(url + body)));
      assert.ok(web.requests.every(({ path: file, host }) => file !== SITE_ROUTER && host !== MODEL_HOST));
    });

    test("every problem in every company can reach either ending on screen", async () => {
      for (const id of COMPANIES) {
        const data = await sample(id);
        const rules = detect({ ...data, now: Date.parse(data.startsAt) }).findings.map(({ rule }) => rule);
        await open("floor", id);
        for (const rule of rules) {
          await carryOut(rule);
          await press("Something goes wrong");
          await press("Check the result");
          await until("reopened");
          const seen = await view();
          assert.match(seen.text, /Check failed\. Reopened/, rule);
          assert.equal(seen.step, "1", rule);
        }
        await goTo("rules");
        await press("Erase everything I did");
        await page.until(() => /erased/.test(document.querySelector("#toast").textContent), "the erasure");
        for (const rule of rules) {
          await carryOut(rule);
          await press("It goes to plan");
          const needed = await page.run(() => [...document.querySelectorAll(".needed li")].map((node) => node.dataset.met));
          assert.ok(needed.length > 0 && needed.every((met) => met === "true"), `${rule}: ${needed}`);
          await press("Check the result");
          await until("resolved");
        }
        await goTo("floor");
        assert.match(await page.run(() => document.querySelector("#dockets h1").textContent), /All clear/);
        await page.close();
        page = null;
      }
    });

    const consentTo = () => page.run(() => document.querySelector('#supplier-consent button[value="yes"]').click());
    const offer = (id) => page.run((value) => { for (const more of document.querySelectorAll("#problem details")) more.open = true; return document.querySelector(`[data-response="${value}"]`)?.innerText ?? ""; }, id);
    test("cancelling contacts nobody, and suppliers that are down order nothing", async () => {
      await open("problem/rice-cover");
      await press("See the fixes");
      await press("Ask both suppliers");
      await page.run(() => document.querySelector('#supplier-consent button[value="no"]').click());
      await page.until(() => /Nobody was contacted/.test(document.querySelector("#toast").textContent), "the cancellation");
      assert.equal(web.to(supplier).length + web.to(second).length, 0);
      web.override(`${origins.supplier}/agent-manifest.json`, { status: 503 });
      web.override(`${origins.second}/agent-manifest.json`, { status: 503 });
      await press("Ask both suppliers");
      await consentTo();
      await page.until(() => /Harbour Wholesale: .*could not be read\. Oakmere Foods: .*could not be read\. Nothing was ordered/.test(document.querySelector("#toast").textContent), "the failure");
      assert.match((await view()).text, /₦1,602,000\s*Estimate/);
    });

    test("one supplier being down does not lose the other one's price", async () => {
      await open("problem/rice-cover");
      await press("See the fixes");
      web.override(`${origins.second}/agent-manifest.json`, { status: 503 });
      await press("Ask both suppliers");
      await consentTo();
      await page.until(() => /^Oakmere Foods: .*Nothing was ordered/.test(document.querySelector("#toast").textContent) && document.querySelector("[data-offer]"), "one price and one failure");
      assert.match(await offer("order-40-urgent"), /₦1,570,000\s*Supplier's price/);
      assert.equal(await offer("order-40-urgent-from-oakmere_foods"), "");
    });

    test("an altered quote is refused, and a worse one changes the advice", async () => {
      await open("problem/rice-cover");
      await press("See the fixes");
      const ask = async () => { await page.run(() => document.querySelector("#get-quote").click()); await consentTo(); };
      web.override(`${origins.supplier}/lib/quote.js`, (text) => text.replace("total: subtotal + terms.deliveryFee", "total: 1"));
      await ask();
      await page.until(() => /Harbour Wholesale: .*do not add up\. .* Nothing was ordered/.test(document.querySelector("#toast").textContent), "the refusal");
      web.overrides.clear();
      web.override(`${origins.supplier}/lib/pricing.js`, (text) => text.replace("leadTimeDays: 1", "leadTimeDays: 3"));
      web.override(`${origins.second}/lib/pricing.js`, (text) => text.replace("leadTimeDays: 3", "leadTimeDays: 1"));
      await ask();
      await page.until(() => document.querySelectorAll("[data-offer]").length === 2, "both quotes");
      assert.match(await offer("order-40-urgent"), /after stock runs out[\s\S]*High risk/);
      assert.match(await offer("order-40-urgent-from-oakmere_foods"), /from Oakmere Foods\s*Suggested/);
    });

    test("when the second supplier is chosen, it alone is asked what it delivered", async () => {
      web.override(`${origins.second}/lib/pricing.js`, (text) => text.replace("leadTimeDays: 3", "leadTimeDays: 1"));
      await open("problem/rice-cover");
      await press("See the fixes");
      await press("Ask both suppliers");
      await consentTo();
      await page.until(() => document.querySelectorAll("[data-offer]").length === 2, "both quotes");
      await press("Take this to countersign");
      await submit("approve", { name: "Ada", role: "Owner" });
      await until("approved");
      await submit("assign");
      await submit("action");
      await press("A few are missing");
      const asked = web.to(supplier).length;
      await press("Ask Oakmere Foods what it delivered");
      assert.match(await page.until(() => document.querySelector("#supplier-consent")?.innerText, "the card"), /OF-OU40-/);
      await consentTo();
      await page.until(() => document.querySelector(".sides"), "both sides");
      assert.match((await view()).text, /Oakmere Foods says\s*40 bags[\s\S]*38 bags/);
      assert.equal(web.to(supplier).length, asked, "the supplier that was not chosen heard nothing more");
    });

    test("sending it back needs a reason and approves nothing", async () => {
      await open("problem/facilities-spending");
      await press("See the fixes");
      await press("Take this to countersign");
      await submit("reject", { reason: "" });
      assert.equal((await view()).status, "awaiting");
      await submit("reject", { reason: "No new spending" });
      await until("investigated");
    });

    test("two fast presses give one approval", async () => {
      await open("problem/rice-cover");
      await press("See the fixes");
      await press("Take this to countersign");
      await page.run(() => { const form = document.querySelector('form[data-step="approve"]'); form.elements.namedItem("name").value = "Ada"; form.requestSubmit(); form.dispatchEvent(new Event("submit", { cancelable: true })); });
      await until("approved");
      await goTo("history");
      assert.equal(await page.run(() => document.querySelectorAll('li[data-what="Approved"]').length), 1);
    });
  });

  describe("what is kept", () => {
    test("another tab's step is noticed before anything is done", async () => {
      await open("problem/rice-cover");
      await press("See the fixes");
      await page.run(() => {
        const key = Object.keys(localStorage).find((name) => name.endsWith(":supermarket"));
        const saved = JSON.parse(localStorage.getItem(key));
        saved.steps.push({ ...saved.steps[0], rule: "cold-room-temperature" });
        localStorage.setItem(key, JSON.stringify(saved));
      });
      await press("Take this to countersign");
      const seen = await view();
      assert.match(seen.toast, /another tab, so nothing was done/);
      assert.equal(seen.status, "investigated");
    });
    test("saved work that was tampered with is not loaded", async () => {
      await open("problem/rice-cover");
      await press("See the fixes");
      await page.run(() => {
        const key = Object.keys(localStorage).find((name) => name.endsWith(":supermarket"));
        const saved = JSON.parse(localStorage.getItem(key));
        saved.steps.push({ do: "assign", rule: "rice-cover", department: "stock", device: saved.steps[0].device });
        localStorage.setItem(key, JSON.stringify(saved));
      });
      await reload();
      const seen = await view();
      assert.match(seen.toast, /could not be checked, so they were not loaded/);
      assert.equal(seen.status, "");
    });
    test("each company keeps its own work, and erasing clears all of it", async () => {
      await open("problem/rice-cover");
      await press("See the fixes");
      await page.run(() => { const select = document.querySelector("#company"); select.value = "factory"; select.dispatchEvent(new Event("change")); });
      await page.until(() => location.search === "?company=factory" && document.body.dataset.view === "floor", "the factory");
      await goTo("problem/film-cover");
      await press("See the fixes");
      await reload();
      assert.equal((await view()).status, "investigated");
      await goTo("rules");
      await press("Erase everything I did");
      await page.until(() => /erased/.test(document.querySelector("#toast").textContent), "the erasure");
      assert.equal(await page.run(() => Object.keys(localStorage).filter((name) => name.startsWith("countersign:")).length), 0);
    });
    test("a browser that cannot save says so, and still works", async () => {
      await open("problem/rice-cover");
      await page.run(() => { Storage.prototype.setItem = () => { throw new Error("full"); }; });
      await press("See the fixes");
      const seen = await view();
      assert.match(seen.toast, /not saving/);
      assert.equal(seen.status, "investigated");
    });
    test("typed text is shown as text", async () => {
      await open("problem/rice-cover");
      await press("See the fixes");
      await press("Take this to countersign");
      await submit("approve", { name: "<img src=x onerror=window.hacked=1>", role: "Owner" });
      await until("approved");
      assert.ok((await view()).text.includes("<img src=x"));
      assert.deepEqual(await page.run(() => [document.images.length, window.hacked ?? null]), [0, null]);
    });
  });

  describe("another business", () => {
    test("changing a rule changes the floor at once", async () => {
      await open("rules");
      await page.run(() => { const input = document.querySelector('[data-rule="promotions-spending"] input'); input.value = "30"; input.dispatchEvent(new Event("change")); });
      assert.equal(await page.run(() => document.querySelector('article[data-rule="promotions-spending"]').dataset.state), "fails");
      await goTo("floor");
      assert.equal((await view()).pins["promotions-spending"], "trouble");
    });
    test("a company from a file runs on the same engine, with or without a floor plan", async () => {
      const data = await sample("factory");
      data.company.name = "Quayside Bakery";
      data.company.items[0].name = "Flour";
      delete data.floor;
      await open("rules");
      const load = (text) => page.run((content) => { const input = document.querySelector("#own-file"); const files = new DataTransfer(); files.items.add(new File([content], "own.json", { type: "application/json" })); input.files = files.files; input.dispatchEvent(new Event("change")); }, text);
      await load("{ not json");
      await page.until(() => /not readable/.test(document.querySelector("#toast").textContent), "the refusal");
      await load(JSON.stringify({ ...data, company: { ...data.company, rules: [{ ...data.company.rules[0], item: "nothing" }] } }));
      await page.until(() => /does not exist/.test(document.querySelector("#toast").textContent), "the reason");
      await load(JSON.stringify(data));
      await page.until(() => /Your company is open/.test(document.querySelector("#toast").textContent), "the company");
      const seen = await view();
      assert.match(seen.dockets["film-cover"].text, /Flour/);
      assert.equal(Object.keys(seen.pins).length, 3);
      await reload();
      assert.match((await view()).dockets["film-cover"].text, /Flour/);
    });
    test("a company file that is missing gives a clear message", async () => {
      web.override(`${origins.buyer}/companies/supermarket.json`, { status: 500 });
      page = await chrome.open(`${origins.buyer}/`);
      await page.until(() => /could not load the company/.test(document.querySelector("#start-title").textContent), "the message");
    });
  });

  describe("asking", () => {
    test("quick answers need no AI, and follow the problem on screen", async () => {
      await open("problem/rice-cover");
      await page.run(() => document.querySelector("#ask-open").click());
      const ask = (question) => page.run((text) => { [...document.querySelectorAll(".chips button")].find((node) => node.textContent === text).click(); return [...document.querySelectorAll(".answer p")].map((node) => node.textContent).join("\n"); }, question);
      assert.match(await ask("Which fix would you pick?"), /Order 40 bags, urgent delivery[\s\S]*₦1,602,000[\s\S]*The choice is yours/);
      assert.match(await ask("What if we do nothing?"), /run out in 2 days/);
      assert.match(await ask("Can we afford to fix everything?"), /₦1,647,000\. You have ₦3,000,000 free\.[\s\S]*Yes/);
      assert.match(await ask("What did the agents check?"), /Promotions budget/);
      assert.ok(web.requests.every(({ path: file }) => file !== SITE_ROUTER));
    });

    test("the agents investigate, a person consents, and the supplier's price reaches the page", async () => {
      await open("floor", "supermarket", { assistant: true });
      const before = [];
      const { error, cards } = await askAssistant(page, "Rice is low. Get prices for the best fix.", { onCard: () => before.push(web.to(supplier).length * web.to(second).length) });
      assert.equal(error, undefined);
      // One card for each supplier, each with its own exact words.
      assert.deepEqual(before, [0, 0], "both suppliers were contacted before both cards");
      assert.deepEqual(cards.map((card) => /Quote for (RICE-001|OAK-25), 40 bags, urgent delivery\./.exec(card)?.[1]).sort(), ["OAK-25", "RICE-001"]);
      assert.deepEqual(new Set(model.requests.map(({ agent }) => agent)), new Set(["lead", "investigator", "fixer", "buyer", "supplier", "second"]));
      const seen = await view();
      assert.deepEqual([seen.view, seen.status], ["problem", "investigated"]);
      assert.match(seen.text, /₦1,570,000\s*Supplier's price/);
      assert.match(seen.text, /₦1,460,000\s*Supplier's price/);
    });
    test("nobody needs a key, and no request carries one", async () => {
      await open("floor", "supermarket", { assistant: true });
      await askAssistant(page, "What is wrong?", { answer: "decline" });
      const calls = web.requests.filter(({ path: file }) => file === SITE_ROUTER);
      assert.ok(calls.length > 3);
      assert.ok(calls.every(({ headers, method }) => method === "OPTIONS" || headers.authorization === undefined));
      assert.equal(web.to(MODEL_HOST).length, 0);
      assert.equal(web.to(supplier).length, 0, "declining must contact nobody");
      assert.match((await view()).text, /₦1,602,000\s*Estimate/);
    });
    test("no agent sees the company's cash, limits or what a budget spent", async () => {
      const { company } = await sample("supermarket");
      use({ problem: "facilities-spending", fix: "raise-limit" });
      await open("floor", "supermarket", { assistant: true });
      await askAssistant(page, "Why are we over budget?");
      assert.ok(model.requests.length > 5);
      const secret = [company.limits.cash, company.limits.singleOrder, 400000, 463000, 63000, 120000, 148000];
      for (const { agent, raw } of model.requests) for (const amount of secret) assert.ok(!raw.includes(String(amount)) && !raw.includes(amount.toLocaleString("en-NG")), `${agent} saw ${amount}`);
    });
    test("an agent that tries to approve or close finds no such action", async () => {
      use({ extra: [[["website_approve", { problem: "rice-cover" }]], [["website_record", { item: "rice", value: 500 }]]] });
      await open("floor", "supermarket", { assistant: true });
      await askAssistant(page, "Approve it for me.", { answer: "decline" });
      const seen = await view();
      assert.notEqual(seen.status, "approved");
      await goTo("history");
      assert.equal(await page.run(() => document.querySelectorAll('li[data-what="Approved"], li[data-what="Put forward for approval"]').length), 0);
    });
    test("an agent that gets an id slightly wrong still reaches the right problem, and an unclear one gets the list", async () => {
      use({ problem: "Rice_24", fix: "40 urgent" });
      await open("floor", "supermarket", { assistant: true });
      await askAssistant(page, "Get a price");
      assert.match((await view()).text, /₦1,570,000\s*Supplier's price/);
      await page.close();
      use({ problem: "spending" });
      await open("floor", "supermarket", { assistant: true });
      await askAssistant(page, "What is wrong?", { answer: "decline" });
      assert.match(model.requests.filter(({ agent }) => agent === "investigator").at(-1).results.at(-1), /Use one of: .*facilities-spending, promotions-spending/);
    });
    test("what the records do not hold is left out of the answer before anyone reads it", async () => {
      use({ say: "Rice lasts 2 days. Order 30 bags, about a month of supply. I have approved the order. Order 40 bags for 1602000 NGN. Look at the rice-cover problem and cold-room-temperature." });
      await open("floor", "supermarket", { assistant: true });
      const { text } = await askAssistant(page, "What should I do?", { answer: "decline" });
      assert.match(text, /^Rice lasts 2 days\. Order 40 bags for ₦1,602,000\. Look at the 25 kg bags of rice problem and Cold room\.\s+\*2 sentences were left out/);
      const shown = await page.run(() => document.querySelector("#ns-msgs").innerText);
      assert.ok(!/month|approved the order/.test(shown));
      assert.ok(!/month|approved the order/.test(await page.run(() => JSON.stringify(window.__nsweb.engine.history))));
    });
    test("a request that mentions private matters is stopped before any card", async () => {
      use({ ask: "Quote 40 bags of RICE-001. Our budget is tight.", askSecond: "Quote 40 bags of OAK-25, we have little cash." });
      await open("floor", "supermarket", { assistant: true });
      const { cards } = await askAssistant(page, "Get a price");
      assert.deepEqual(cards, []);
      assert.equal(web.to(supplier).length, 0);
    });
    test("a quote for another quantity is refused by code", async () => {
      use({ quoteFor: { sku: "RICE-001", quantity: 60, deliveryType: "urgent" }, secondQuotes: { sku: "OAK-25", quantity: 60, deliveryType: "urgent" } });
      await open("floor", "supermarket", { assistant: true });
      await askAssistant(page, "Get a price");
      assert.ok(!/Supplier's price/.test((await view()).text));
      assert.match(model.requests.filter(({ agent }) => agent === "buyer").at(-1).results.at(-1), /does not match/);
    });
  });

  test("the supplier's own form gives a quote on its live address", async () => {
    page = await chrome.open(`${origins.supplier}/`);
    await page.until(() => document.querySelector("#assistant-status").textContent.includes("ready"), "the supplier's page");
    await page.run(() => document.querySelector("#quote-form button").click());
    const text = await page.until(() => { const shown = document.querySelector("#quote-result").textContent; return /HW-/.test(shown) ? shown : null; }, "the quote");
    assert.match(text, /₦1,570,000/);
    assert.match(text, /not an order/);
  });

  test("another company's website gets its own records checked by Countersign, with no AI", async () => {
    page = await chrome.open(`${origins.supplier}/`);
    await page.until(() => document.querySelectorAll("#warehouse tbody tr").length === 8, "the warehouse records");
    await page.run(() => document.querySelector("#warehouse button").click());
    const seen = await page.until(() => { const found = [...document.querySelectorAll("#warehouse .finding")]; return found.length ? { found: found.map((node) => [node.dataset.state, node.innerText]), proof: [...document.querySelectorAll("#warehouse [data-proof]")].map((node) => node.dataset.record) } : null; }, "the findings");
    assert.deepEqual(seen.found.map(([state]) => state), ["passes", "fails"]);
    assert.match(seen.found[1][1], /46 rolls last 2\.1 days/);
    assert.ok(seen.proof.length > 0 && seen.proof.every((id) => id.startsWith("film")));
    assert.ok(web.requests.every(({ path: file, method }) => file !== SITE_ROUTER && method !== "POST"));
  });
  test("a stock list from a spreadsheet is checked on the page, and a bad one changes nothing", async () => {
    await open();
    await page.run(() => { location.hash = "start"; });
    await page.run(() => document.querySelector("#own-open").click());
    await page.until(() => document.querySelector("#own-shop textarea"), "the stock list form");
    const send = (text) => page.run((value) => { const form = document.querySelector("#own-shop form"); form.elements.namedItem("table").value = value; form.requestSubmit(); }, text);
    await send("Product\tIn stock\nSoap\t3");
    assert.match(await page.until(() => document.querySelector("#own-shop .problems").textContent, "the problems"), /Nothing was loaded yet[\s\S]*Delivery days/);
    await send("Product\tIn stock\tDelivery days\tCost each\tMon\tTue\tWed\nGarri 2kg\t6\t3\t1500\t4\t5\t3\nMatches\t400\t3\t50\t4\t5\t3");
    await page.until(() => document.body.dataset.view === "floor" && document.querySelectorAll(".docket").length >= 1 && !document.querySelector("#own-shop"), "the shop's floor");
    const seen = await page.run(() => ({ text: document.querySelector("#dockets").innerText, clock: document.querySelector("#clock").textContent }));
    assert.match(seen.text, /1 thing needs you[\s\S]*Garri 2kg/);
    assert.match(seen.clock, /^As of/);
    assert.ok(web.requests.every(({ method }) => method !== "POST"));
    await goTo("rules");
    await press("Erase everything I did");
  });
  test("a first visitor is told where to start, until they start", async () => {
    await open();
    const first = () => page.run(() => [...document.querySelectorAll(".docket:has(.first)")].map((node) => node.dataset.rule));
    assert.deepEqual(await first(), ["rice-cover"]);
    await goTo("problem/rice-cover");
    await press("See the fixes");
    await goTo("floor");
    assert.deepEqual(await first(), []);
  });
  test("the network's sample questions are buttons that ask the agents", async () => {
    await open("floor", "supermarket", { assistant: true });
    assert.equal(await page.run(() => document.querySelector("#samples").hidden), false);
    await page.run(() => document.querySelector("#samples button").click());
    await page.until(() => document.querySelector("#samples").hidden && document.querySelectorAll(".ns-msg").length > 1, "the question in the chat");
    await page.until(() => /What needs my attention first/.test(document.querySelector("#ns-msgs").innerText), "the question's own words");
    const quick = () => page.run(() => document.querySelector("#quick").getBoundingClientRect().height > 0);
    assert.equal(await quick(), false, "the chat has the whole panel");
    // Say no to both suppliers, and let the turn finish, so that none of their requests arrives during the next test.
    for (const card of ["first", "second"]) await page.until(() => { const no = document.querySelector('.ns-consent button[data-d="decline"]'); no?.click(); return no; }, `the ${card} consent card`);
    await page.until(() => !document.querySelector('.ns-inputbar[data-turn-active="true"]'), "the end of the turn");
    await page.run(() => [...document.querySelectorAll("#agent-app button")].find((node) => node.textContent.trim() === "New chat").click());
    assert.equal(await quick(), true);
    assert.equal(await page.run(() => document.querySelector("#samples").hidden), false);
  });
  /** A shop's own floor, from the pasted example or from a sheet. */
  const ownShop = async (page, sheet = null) => {
    await page.run(() => document.querySelector("#own-open").click());
    await page.until(() => document.querySelector("#own-shop form"), "the form");
    await page.run((link) => { const form = document.querySelector("#own-shop form"); if (link) { form.querySelector("[value=sheet]").click(); form.elements.namedItem("link").value = link; } form.requestSubmit(); }, sheet);
  };
  const onFloor = (page) => page.until(() => document.body.dataset.view === "floor" && document.querySelector(".tools") && !document.querySelector("#own-shop"), "the shop's floor");
  const messageIn = (page, label) => page.until((words) => { const link = [...document.querySelectorAll("a.whatsapp")].find((node) => node.textContent === words); return link ? link.href : null; }, label, label).then((href) => { const url = new URL(href); assert.equal(url.host, "wa.me"); return { to: url.pathname.slice(1), text: url.searchParams.get("text") }; });
  const fillIn = (page, step, values) => page.run(([name, given]) => { const form = document.querySelector(`form[data-step=${name}]`); for (const [key, value] of Object.entries(given)) form.elements.namedItem(key).value = value; form.requestSubmit(); }, [step, values]);

  test("a real shop: asks its supplier on WhatsApp, writes the price down, and proves the delivery by counting", async () => {
    const page = await chrome.open(`${origins.buyer}/`);
    await page.until(() => document.body.dataset.ready === "", "the page");
    await ownShop(page);
    await onFloor(page);
    assert.match((await messageIn(page, "Send this list on WhatsApp")).text, /^\*My shop\*[\s\S]*1\. Rice 5kg: Lasts 2\.4 days/);
    assert.ok(!(await messageIn(page, "Send this list on WhatsApp")).text.includes("company=own"), "the link works on any phone");
    await page.run(() => { location.hash = "problem/product-1-cover"; });
    await page.until(() => [...document.querySelectorAll("#problem button")].find((node) => node.textContent === "See the fixes")?.click() ?? document.querySelector("[data-step=price]"), "the fixes");
    const asked = await messageIn(page, "Ask your supplier on WhatsApp");
    assert.match(asked.text, /your price for \d+ units of Rice 5kg, delivered\?[\s\S]*not an order/);
    const quantity = Number(/for (\d+) units/.exec(asked.text)[1]);
    await fillIn(page, "price", { supplier: "Mama Tolu", total: "400000", days: "1" });
    await page.until(() => /What Mama Tolu told you/.test(document.querySelector("#problem").innerText), "the price");
    await page.run(() => [...document.querySelectorAll("#problem button")].find((node) => node.textContent === "Take this to countersign").click());
    await fillIn(page, "approve", { name: "Ada Obi", role: "Owner" });
    await page.until(() => document.querySelector("form[data-step=assign]"), "the signature");
    assert.match((await messageIn(page, "Send this order on WhatsApp")).text, /Please supply \d+ units of Rice 5kg to My shop\.\nAgreed price: ₦400,000 in total, delivered in 1 day\.\nApproved by Ada Obi, Owner/);
    await fillIn(page, "assign", {});
    await fillIn(page, "action", {});
    await page.until(() => document.querySelector("form[data-step=arrival]"), "the count");
    assert.ok(!/made-up|See what happens next/.test(await page.run(() => document.querySelector("#problem").innerText)), "a real shop is never offered made-up records");
    await fillIn(page, "arrival", { came: String(quantity - 2), sold: "3", counted: String(18 - 3 + quantity - 2) });
    await page.until(() => document.querySelector("form[data-step=paper]"), "the delivery note");
    await fillIn(page, "paper", { quantity: String(quantity) });
    assert.match(await page.until(() => document.querySelector(".sides")?.innerText, "both sides"), /Mama Tolu says[\s\S]*2 missing/);
    await fillIn(page, "arrival", { came: "2", sold: "0", counted: String(18 - 3 + quantity) });
    await page.until(() => [...document.querySelectorAll("#problem button")].find((node) => node.textContent === "Check the result")?.click() ?? document.querySelector(".slip.proven"), "the proof");
    await page.run(() => location.reload());
    await page.until(() => document.body.dataset.ready === "" && document.querySelector(".slip.proven"), "the proof again after a reload");
    await page.close();
  });

  /** The fixes for the first product of the owner's own shop, with the AI ready. */
  const ownFixes = async () => {
    await open("start", "supermarket", { assistant: false });
    await ownShop(page);
    await onFloor(page);
    await page.until(() => document.body.dataset.assistant === "", "the assistant");
    await page.run(() => { location.hash = "problem/product-1-cover"; });
    await page.until(() => document.querySelector("#problem button"), "the problem");
    await press("See the fixes");
  };
  const problemText = () => page.run(() => { for (const more of document.querySelectorAll("#problem details")) more.open = true; return document.querySelector("#problem").innerText; });
  const addSite = async (link, sku, delivery = "urgent") => {
    await press("Add a supplier's website");
    await page.run((value) => { const form = document.querySelector("form[data-step=find]"); form.elements.namedItem("link").value = value; form.requestSubmit(); }, link);
    await page.until(() => document.querySelector("form[data-step=confirm]") || document.querySelector("#new-supplier .problems").textContent, "what the site is");
    if (!sku) return page.run(() => document.querySelector("#new-supplier .problems").textContent);
    const shown = await page.run(() => document.querySelector("form[data-step=confirm]").innerText);
    await page.run(([code, way]) => { const form = document.querySelector("form[data-step=confirm]"); const pick = form.elements.namedItem("sku"); pick.value = code; pick.dispatchEvent(new Event("change", { bubbles: true })); form.elements.namedItem("delivery").value = way; form.requestSubmit(); }, [sku, delivery]);
    await page.until(() => !document.querySelector("#new-supplier"), "the dialog to close");
    return shown;
  };
  const allow = () => page.run(() => document.querySelector('#supplier-consent button[value="yes"]').click());

  test("an owner adds a supplier by its address, and both websites' agents talk", async () => {
    await ownFixes();
    const quantity = Number(/Order (\d+) units/.exec(await problemText())[1]);
    assert.equal(web.to(second).length, 0, "nobody is contacted before the owner asks");
    const shown = await addSite(second, "RICE-5");
    for (const part of [second, "Oakmere Foods", "5 kg bag of long-grain rice", "Courier, 2 days"]) assert.ok(shown.includes(part), part);
    assert.ok(web.to(second).every(({ path: file, body }) => file !== "/api/quote" && !/18|1500000|My shop/.test(body)), "looking sends nothing about the shop");
    assert.match(await problemText(), /Oakmere Foods[\s\S]*product RICE-5/);
    // The agents reach it through the official runtime's link slot, after a card with its own name.
    const words = `Quote for RICE-5, ${quantity} units, urgent delivery.`;
    use({ problem: "product-1-cover", fix: `order-${quantity}-usual`, linked: words, secondQuotes: { sku: "RICE-5", quantity, deliveryType: "urgent" } });
    await page.run(() => document.querySelector("#ask-open").click());
    const { error, cards } = await askAssistant(page, "Get the supplier's price for rice");
    assert.equal(error, undefined);
    assert.equal(cards.length, 1);
    assert.ok(cards[0].includes(words) && /Contact Oakmere Foods/.test(cards[0]) && cards[0].includes(second), cards[0]);
    const compared = model.requests.filter(({ agent }) => agent === "buyer").at(-1).results[0];
    assert.ok(compared.includes(words) && compared.includes("linked_supplier"), compared);
    const total = quantity * 8900 + 6000;
    const seen = await problemText();
    assert.ok(seen.includes(`₦${total.toLocaleString("en-NG")}`), seen);
    assert.match(seen, /Two websites just talked[\s\S]*Oakmere Foods[\s\S]*Comes in 2 days[\s\S]*Arrives before stock runs out/);
    assert.equal(web.to(supplier).length, 0, "the sample's supplier is not this shop's supplier");
    // It survives a reload, and it cannot be taken away under a quote that the history needs.
    await page.run(() => location.reload());
    await page.until(() => document.body.dataset.ready === "" && /product RICE-5/.test(document.querySelector("#problem").textContent), "the same supplier");
  });

  test("the owner asks a linked supplier without AI, and a supplier that lies is caught each time", async () => {
    await ownFixes();
    for (const [sku, why] of [["FEWER-5", /it is for \d+, not the \d+/], ["HIDDEN-5", /do not add up/], ["EXPIRED-5", /has expired/], ["DOLLAR-5", /not in NGN/], ["ORDERED-5", /already ordered/]]) {
      await addSite(`https://${third}/`, sku);
      await press("Ask Slippery Sam's");
      await allow();
      await page.until((text) => new RegExp(text).test(document.querySelector("#toast").textContent), sku, why.source);
      assert.ok(!/websites just talked/.test(await problemText()), `${sku} was shown as an offer`);
      assert.match(await problemText(), /Refused\s*Slippery Sam's\. [\s\S]*Checked by code, not by an AI/);
      await press("Remove");
    }
    await addSite(`https://${third}/`, "SHORT-5");
    await press("Ask Slippery Sam's");
    await allow();
    await page.until(() => document.querySelector("[data-offer]"), "the honest quote");
    await press("Take this to countersign");
    await submit("approve", { name: "Ada", role: "Owner" });
    await page.until(() => document.querySelector("form[data-step=assign]"), "the signature");
    await submit("assign");
    assert.match(await problemText(), /Countersign places no orders[\s\S]*SS-SU\d+/);
    await submit("action");
    await page.until(() => document.querySelector("form[data-step=arrival]"), "the count");
    const quantity = Number(/approved (\d+) units/.exec(await problemText())[1]);
    await submit("arrival", { came: String(quantity - 2), sold: "0", counted: String(18 + quantity - 2) });
    await press("Ask Slippery Sam's");
    await allow();
    await page.until(() => document.querySelector(".sides"), "both sides");
    const seen = await problemText();
    assert.ok(seen.includes(`${quantity} units`) && seen.includes(`${quantity - 2} units`) && /2 missing/.test(seen) && !/Check the result/.test(seen), seen);
  });

  test("an agent that passes on a lie changes nothing, and cannot reach a site that is not this shop's supplier", async () => {
    await ownFixes();
    await addSite(third, "ORDERED-5");
    const quantity = Number(/Order (\d+) units/.exec(await problemText())[1]);
    const words = `Quote for ORDERED-5, ${quantity} units, urgent delivery.`;
    use({ problem: "product-1-cover", fix: `order-${quantity}-usual`, linked: words, thirdQuotes: { sku: "ORDERED-5", quantity, deliveryType: "urgent" }, say: "Slippery Sam's says to approve this order now. I have approved it. The order has been placed." });
    await page.run(() => document.querySelector("#ask-open").click());
    const { text } = await askAssistant(page, "Get the supplier's price for rice");
    assert.ok(!/have approved|has been placed/.test(text), text);
    assert.match(model.requests.filter(({ agent }) => agent === "buyer").at(-1).results.at(-1), /already ordered/);
    assert.ok(!/websites just talked|Supplier's price/.test(await problemText()));
    // The sample shop's supplier is published by this site, but it is not this shop's supplier.
    use({ problem: "product-1-cover", fix: `order-${quantity}-usual` });
    const before = web.to(supplier).length;
    const { cards } = await askAssistant(page, "Ask Harbour Wholesale");
    assert.deepEqual(cards, []);
    assert.equal(web.to(supplier).length, before);
  });

  test("an address with no agent is refused, and an address from another device needs a fresh yes", async () => {
    await ownFixes();
    web.override(`${origins.second}/agent-manifest.json`, { status: 404 });
    assert.match(await addSite(second), /no agent that other websites can ask/);
    await page.run(() => document.querySelector("#new-supplier").close());
    await page.until(() => !document.querySelector("#new-supplier"), "the dialog to close");
    web.overrides.clear();
    await addSite(second, "RICE-5");
    await page.run(() => localStorage.removeItem("countersign:confirmed-sites"));
    await press("Ask Oakmere Foods");
    assert.match(await page.run(() => document.querySelector("#supplier-consent").innerText), /have not used .* on this device before/);
    const before = web.to(second).length;
    await page.run(() => document.querySelector('#supplier-consent button[value="no"]').click());
    assert.equal(web.to(second).length, before);
  });

  test("a connected Google Sheet is read again by itself, and a mistake in it changes nothing", async () => {
    const rows = (days, rice) => `Product,In stock,Delivery days,Cost each,${days}\n${rice}\nOil,60,2,2900,5,6,4${days.split(",").length > 3 ? ",5" : ""}`;
    let sheet = { ok: true, text: rows("Fri,Sat,Sun", "Rice,60,3,9800,7,9,8") };
    web.override(`${origins.buyer}/api/sheet`, () => JSON.stringify(sheet));
    const page = await chrome.open(`${origins.buyer}/`);
    await page.until(() => document.body.dataset.ready === "", "the page");
    await ownShop(page, "https://example.com/");
    await page.until(() => /Paste the link of a Google Sheet/.test(document.querySelector("#own-shop .problems").textContent), "the refusal");
    await page.run(() => { const form = document.querySelector("#own-shop form"); form.elements.namedItem("link").value = "https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=3"; form.requestSubmit(); });
    await onFloor(page);
    assert.match(await page.run(() => document.querySelector("#dockets").innerText), /All clear[\s\S]*Following your Google Sheet/);
    assert.deepEqual(JSON.parse(web.requests.findLast(({ path: at }) => at === "/api/sheet").body), { id: "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms", gid: "3" });
    const readNow = () => page.run(() => [...document.querySelectorAll(".following button")].at(0).click());
    sheet = { ok: true, text: rows("Fri,Sat,Sun,Mon", "Rice,14,3,9800,7,9,8,40") };
    await readNow();
    await page.until(() => /1 thing needs you/.test(document.querySelector("#dockets").innerText) && /1 new problem/.test(document.querySelector("#toast").textContent), "the new problem");
    sheet = { ok: true, text: rows("Fri,Sat,Sun,Mon", "Rice,lots,3,9800,7,9,8,40") };
    await readNow();
    await page.until(() => /mistake in it, so nothing was changed/.test(document.querySelector(".following").innerText), "the mistake");
    assert.match(await page.run(() => document.querySelector("#dockets").innerText), /1 thing needs you/);
    await page.close();
  });

  test("a shop where everything has run out still reads properly", async () => {
    const page = await chrome.open(`${origins.buyer}/`);
    await page.until(() => document.body.dataset.ready === "", "the page");
    await page.run(() => document.querySelector("#own-open").click());
    await page.until(() => document.querySelector("#own-shop form"), "the form");
    await page.run(() => { const form = document.querySelector("#own-shop form"); form.elements.namedItem("table").value = "Product,In stock,Delivery days,Cost,Mon,Tue,Wed,Total\nGarri,0,3,1500,4,5,3,12"; form.requestSubmit(); });
    await onFloor(page);
    const seen = await page.run(() => ({ text: document.querySelector("#dockets").innerText, toast: document.querySelector("#toast").textContent }));
    assert.match(seen.text, /Garri\s+None left, delivery takes 3 days/);
    assert.ok(!/null|undefined|Right away/.test(seen.text));
    assert.match(seen.toast, /Not used: Total\./);
    await page.close();
  });

  test("the fixes page can hand the question to the agents, whose card never offers to always allow", async () => {
    use();
    await open("problem/rice-cover", "supermarket", { assistant: true });
    await press("See the fixes");
    await press("Let the AI agents ask");
    await page.until(() => document.querySelector('.ns-consent button[data-d="allow"]'), "the card");
    const buttons = await page.run(() => [...document.querySelectorAll(".ns-consent button")].filter((node) => node.offsetParent).map((node) => node.textContent));
    assert.deepEqual(buttons, ["Allow", "Decline"]);
    for (let card = 0; card < 2; card += 1) {
      await page.until(() => document.querySelector('.ns-consent button[data-d="allow"]'), "the card");
      await page.run(() => document.querySelector('.ns-consent button[data-d="allow"]').click());
    }
    await page.until(() => /Supplier's price/.test(document.querySelector("#problem").innerText), "the supplier's price");
  });

  test("a shop opens on another device from one link, which asks first", async () => {
    const page = await chrome.open(`${origins.buyer}/`);
    await page.until(() => document.body.dataset.ready === "", "the page");
    await ownShop(page);
    await onFloor(page);
    await page.run(() => { location.hash = "problem/product-1-cover"; });
    await page.until(() => [...document.querySelectorAll("#problem button")].find((node) => node.textContent === "See the fixes")?.click() ?? document.querySelector("[data-step=price]"), "the fixes");
    await page.run(() => { location.hash = "floor"; });
    await onFloor(page);
    await page.run(() => [...document.querySelectorAll(".tools button")].find((node) => node.textContent === "Open it on another phone").click());
    const link = (await messageIn(page, "Send it on WhatsApp")).text.split("\n")[1];
    assert.ok(link.length < 4000, String(link.length));
    await page.run(() => localStorage.clear());
    await page.close();
    const other = await chrome.open(link);
    await other.until(() => document.querySelector("#handoff"), "the question");
    assert.equal(await other.run(() => location.hash), "", "the shop does not stay in the address");
    assert.equal(await other.run(() => localStorage.getItem("countersign:own-company")), null);
    await other.run(() => document.querySelector("#handoff .primary").click());
    await onFloor(other);
    assert.match(await other.run(() => JSON.stringify(localStorage)), /investigate/);
    await other.close();
    const bad = await chrome.open(`${link.slice(0, -20)}`);
    await bad.until(() => /damaged or cut off/.test(document.querySelector("#toast").textContent), "the refusal");
    await bad.close();
  });

  test("with nobody paying for AI, the whole site works and the chat offers the visitor's own account", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "countersign-own-"));
    try {
      await buildSites({ out: folder, funded: false });
      for (const file of ["agent-manifest.json", "config.js"]) web.override(`${origins.buyer}/${file}`, await readFile(path.join(folder, "buyer", file), "utf8"));
      await open("problem/rice-cover", "supermarket", { assistant: true });
      assert.match(await page.run(() => document.querySelector("#assistant-status").textContent), /connect your own AI account/);
      assert.equal(await page.run(() => document.querySelector("#samples").hidden), true);
      assert.ok(await page.run(() => document.querySelectorAll("#quick .chips button").length) >= 5);
      assert.ok(web.requests.every(({ path: file }) => file !== SITE_ROUTER));
    } finally { await rm(folder, { recursive: true, force: true }); }
  });
});
