// The app: which company and view are open, and the one way any step is taken. Every button,
// and every agent's action, goes through act(), so all of them meet the same checks.
import { COMPANIES, SUPPLIERS } from "./config.js";
import { Floor } from "./floor.js";
import { Session } from "./lib/session.js";
import { isOpen, STATUS } from "./lib/workflow.js";
import { $, brief, button, h, toneOf, TONES, wait, when } from "./parts.js";
import { drawProblem, stepFor } from "./problem.js";
import { floorTools, followSheet } from "./shop-tools.js";
import { startStory } from "./story.js";
import { changedElsewhere, erase, forgetOwnCompany, isOurs, keepOwnCompany, keepOwnSheet, keepSteps, load, ownCompany, save } from "./store.js";
import { drawHistory, drawRecords, drawRules } from "./views.js";

const OWN = "own";
const samples = new Map();
const sessions = new Map();
const floor = new Floor($("#floor"), { onPick: (rule) => go(`problem/${rule}`) });
/** What is open now: { id, session, floor } */
export const app = { id: null, session: null };
let opening = 0;
let walking = false;
/** Which problem step the reader has gone back to, the response they are looking at, and the suppliers whose last answer was refused. */
export const ui = { step: null, picked: null, refused: [] };
const listeners = [];
/** Call something after each change, such as the quick answers. */
export const onChange = (listener) => listeners.push(listener);

/** A made-up company always says that it is a sample. */
const listed = () => [...COMPANIES.map((company) => ({ ...company, industry: `Sample ${company.industry.toLowerCase()}` })), ...(ownCompany() ? [{ id: OWN, name: ownCompany().company.name, industry: "Your own company" }] : [])];
export const go = (route) => { if (location.hash === `#${route}`) show(); else location.hash = route; };
const route = () => { const [view = "", rule = null] = location.hash.slice(1).split("/"); return { view: ["floor", "records", "history", "rules", "problem"].includes(view) ? view : "start", rule }; };

export function problemOf(rule) {
  const all = app.session.problems.filter((problem) => problem.rule === rule);
  const last = all.at(-1);
  // A closed problem speaks for its rule only while the rule still passes.
  const result = app.session.detect().results.find((entry) => entry.rule === rule);
  return last && (isOpen(last) || result.state !== "fails") ? last : null;
}

async function open(id) {
  const turn = (opening += 1);
  const entry = listed().find((company) => company.id === id) ?? COMPANIES[0];
  if (!samples.has(entry.id)) {
    if (entry.id === OWN) samples.set(OWN, ownCompany());
    else {
      const response = await fetch(new URL(entry.file, import.meta.url));
      if (!response.ok) throw new Error(`${entry.name} could not be loaded.`);
      samples.set(entry.id, await response.json());
    }
  }
  // The visitor may have chosen another company while this one was loading.
  if (turn !== opening) return false;
  let problem = null;
  if (!sessions.has(entry.id)) {
    const loaded = load(entry.id, samples.get(entry.id));
    sessions.set(entry.id, loaded.session);
    ({ problem } = loaded);
  }
  Object.assign(app, { id: entry.id, session: sessions.get(entry.id), plan: samples.get(entry.id).floor });
  Object.assign(ui, { step: null, picked: null });
  $("#company").replaceChildren(...listed().map(({ id: value, industry, name }) => h("option", { value, selected: value === entry.id }, `${name.replace(" (fictional)", "")}, ${industry.toLowerCase()}`)));
  const query = new URLSearchParams({ company: entry.id });
  history.replaceState(null, "", `?${query}${location.hash}`);
  floor.view = null;
  // A real business runs on the real clock, so look at its records as of now.
  if (app.session.live && app.session.act({ do: "look" }).ok) save(entry.id, app.session);
  refresh();
  if (problem) toast(problem, "failed");
  if (entry.id === OWN) followSheet();
  return true;
}

/** Draw everything again from the session. */
export function refresh({ keepView = false } = {}) {
  drawFloor();
  if (!keepView) show();
  for (const listener of listeners) listener();
}
function drawFloor() {
  const { session } = app;
  floor.draw({ company: session.company, floor: app.plan, results: session.detect().results, problemOf });
  $("#clock").textContent = `${session.live ? "As of" : "Sample day:"} ${when(session.stamp(session.now))}`;
  $("#clock").title = session.live ? "When these records were last checked." : "The sample's own clock. It moves when records are added.";
}

/** Put the current route on screen. */
function show() {
  if (!app.session) return;
  const { view, rule } = route();
  const known = view !== "problem" || app.session.company.rules.some(({ id, enabled }) => id === rule && enabled);
  if (!known) { go("floor"); return; }
  if (document.body.dataset.view !== view || ui.rule !== rule) Object.assign(ui, { step: null, picked: null, refused: [], rule });
  const moved = document.body.dataset.view !== view;
  document.body.dataset.view = view;
  for (const link of document.querySelectorAll(".bar nav a")) {
    if (link.hash === `#${view}` || (view === "problem" && link.hash === "#floor")) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current");
  }
  if (view !== "start") document.title = `${view === "problem" ? itemOf(rule).name : view[0].toUpperCase() + view.slice(1)} | Countersign`;
  if (view === "start") drawStart();
  if (view === "floor" && !walking) drawDockets();
  if (view === "problem") { drawProblem($("#problem"), rule); walking = false; }
  if (view === "records") drawRecords($("#sheet"));
  if (view === "history") drawHistory($("#sheet"));
  if (view === "rules") drawRules($("#sheet"));
  if (view === "problem") floor.look(rule);
  else if (moved || view === "floor") { if (!walking) floor.look(null); }
  for (const listener of listeners) listener();
}
export const itemOf = (rule) => { const { company } = app.session; return company.items.find(({ id }) => id === company.rules.find((entry) => entry.id === rule).item); };

/** Every docket, most urgent first, then the healthy checks. */
function dockets() {
  const { results, findings } = app.session.detect();
  const open = results.filter((result) => result.state !== "fails" && problemOf(result.rule) && isOpen(problemOf(result.rule)));
  const needs = [...findings, ...open];
  return { needs, rest: results.filter((result) => !needs.includes(result)) };
}
/** For a first visit: the first problem that another company's website can help with. */
const firstToTry = () => (app.session.problems.length ? null : app.session.detect().findings.find(({ rule }) => itemOf(rule).supplier)?.rule);
function docket(result) {
  const { company } = app.session;
  const item = itemOf(result.rule);
  const problem = problemOf(result.rule);
  const tone = toneOf(result, problem);
  return h("a", { class: "docket", href: `#problem/${result.rule}`, "data-rule": result.rule, "data-tone": tone, "data-state": result.state },
    result.rule === firstToTry() && h("span", { class: "first" }, "New here? Start with this one"),
    h("span", { class: "from" }, company.departments.find(({ id }) => id === result.department).name), h("strong", {}, item.name), h("span", { class: "said" }, brief(company, item, result)),
    h("span", { class: "tone" }, tone === "trouble" && result.label === "suspected" ? "Suspected. Needs you" : problem?.status === "reopened" ? "Reopened. Needs you" : TONES[tone]));
}
function headline(needs) {
  const waiting = needs.filter((result) => ["trouble", "sign"].includes(toneOf(result, problemOf(result.rule)))).length;
  return waiting === 0 ? (needs.length ? "Nothing needs you right now" : "All clear") : waiting === 1 ? "1 thing needs you" : `${waiting} things need you`;
}
function drawDockets() {
  const { needs, rest } = dockets();
  $("#dockets").replaceChildren(h("h1", {}, headline(needs)), h("div", { class: "list" }, needs.map(docket)),
    ...(rest.length ? [h("details", { class: "fine", open: needs.length === 0 }, h("summary", {}, `${rest.length} ${rest.length === 1 ? "check is" : "checks are"} fine`), h("div", { class: "list" }, rest.map(docket)))] : []),
    button("Walk the floor again", walk, { class: "quiet" }), floorTools(needs));
}

/** The agents go round, and each docket arrives as it is reported. */
async function walk() {
  walking = true;
  const list = h("div", { class: "list" });
  $("#dockets").replaceChildren(h("h1", {}, "Checking every department"), h("p", { class: "small" }, "Fixed rules find the problems, so nothing is guessed. The AI agents explain them, and ask suppliers for prices, when you say so."), list, button("Skip", () => { floor.stop(); walking = false; if (route().view === "floor") drawDockets(); }, { class: "quiet" }));
  await floor.look(null);
  const finished = await floor.walk((result) => { if (result.state !== "passes") list.append(docket(result)); });
  if (!finished && !walking) return;
  walking = false;
  if (route().view === "floor") drawDockets();
}

const ELSEWHERE = "This company was changed in another tab, so nothing was done. You now see the latest. Try again.";
/**
 * Take one step. Returns the session's answer, and draws the result.
 * @param quiet do not draw, because the caller will
 */
export function act(step, { quiet = false } = {}) {
  const { id } = app;
  if (changedElsewhere(id)) {
    sessions.set(id, load(id, samples.get(id)).session);
    app.session = sessions.get(id);
    refresh();
    toast(ELSEWHERE, "failed");
    return { ok: false, problems: [ELSEWHERE] };
  }
  const answer = app.session.act(step);
  if (answer.ok) $("#toast").textContent = "";
  if (!answer.ok) { toast(answer.problems.join(" "), "failed"); return answer; }
  const saved = save(id, app.session);
  if (quiet) drawFloor(); else { ui.step = null; refresh(); }
  if (!saved) toast("This browser is not saving, so this will be lost when you reload.", "failed");
  return answer;
}

let toastTimer = null;
let toastAt = 0;
export function toast(text, kind = "") {
  const place = $("#toast");
  place.textContent = text;
  place.dataset.kind = kind;
  toastAt = performance.now();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { place.textContent = ""; }, 7000);
}

export function eraseAll() {
  const erased = erase([...COMPANIES.map(({ id }) => id), OWN]);
  sessions.clear();
  samples.delete(OWN);
  forgetOwnCompany();
  return open(app.id === OWN ? COMPANIES[0].id : app.id).then(() => toast(erased ? "Everything you did was erased, in every company." : "This browser did not let the page erase its data. Clear this site's data in the browser's settings.", erased ? "" : "failed"));
}
/**
 * Use a company from a file, a table or another device. The session checks all of it before anything is kept.
 * @param sheet the Google Sheet it follows
 * @param steps what was already done with it, as saved text
 */
export async function useOwnCompany(sample, { sheet = null, steps = null } = {}) {
  if (steps) Session.restore(sample, steps); else new Session(sample);
  erase([OWN]);
  sessions.delete(OWN);
  samples.set(OWN, sample);
  if (!keepOwnCompany(sample)) throw new Error("This browser did not let the page keep the file.");
  keepOwnSheet(sheet);
  if (steps) keepSteps(OWN, steps);
  await open(OWN);
  go("floor");
}
/**
 * Change one thing about the visitor's own company, such as who supplies a product. Everything done
 * so far is checked again against the changed company, and nothing changes when it no longer fits.
 */
export function changeOwn(edit) {
  const sample = structuredClone(samples.get(OWN));
  edit(sample.company);
  const steps = app.session.save();
  const session = Session.restore(sample, steps);
  if (!keepOwnCompany(sample)) throw new Error("This browser did not let the page keep the change.");
  samples.set(OWN, sample);
  sessions.set(OWN, session);
  app.session = session;
  save(OWN, session);
  refresh();
}
export const currentSample = () => samples.get(app.id);

/** The start: the visitor's own shop first, then the samples, then the suppliers' own websites. */
function drawStart() {
  const [first, ...others] = COMPANIES;
  const own = ownCompany()?.company.name;
  const sample = (text, { id }, attributes) => button(text, () => enter(id).catch(fail), { "data-company": id, ...attributes });
  const openNew = async () => { const { openOwnShop } = await import("./own-shop.js"); openOwnShop(); };
  $("#choices").replaceChildren(...[
    own && button(`Open ${own}`, () => enter(OWN).catch(fail), { id: "own-back", class: "main" }),
    button(own ? "Start with a new list" : "Check my shop", openNew, { id: "own-open", class: own ? "" : "main" }),
    sample("Try a sample shop", first, {})].filter(Boolean));
  const between = (list, last) => list.flatMap((node, index) => [index === 0 ? "" : index === list.length - 1 ? ` ${last} ` : ", ", node]);
  $("#also").replaceChildren("It also works for ", ...between(others.map((company) => sample(`a ${company.industry.toLowerCase()}`, company, { class: "link" })), "or"), ".",
    h("br"), "The sample’s suppliers have their own websites: ", ...between(SUPPLIERS.map(({ name, link }) => h("a", { href: link, target: "_blank", rel: "noopener" }, name)), "and"), ".");
}
async function enter(id) {
  if (!(await open(id))) return;
  walking = true;
  go("floor");
  await wait(60);
  walk();
}

const fail = (error) => { document.body.dataset.view = "start"; $("#start-title").textContent = "This page could not load the company."; toast(error.message, "failed"); console.error(error); };
$("#company").addEventListener("change", (event) => { const { view } = route(); open(event.target.value).then(() => go(view === "problem" || view === "start" ? "floor" : view)).catch(fail); });
addEventListener("hashchange", () => { if (performance.now() - toastAt > 500) $("#toast").textContent = ""; floor.stop(); if (route().view !== "floor") walking = false; show(); });
addEventListener("storage", ({ key }) => {
  if (!isOurs(key) || !app.id) return;
  sessions.clear();
  sessions.set(app.id, load(app.id, samples.get(app.id)).session);
  app.session = sessions.get(app.id);
  refresh();
});
addEventListener("resize", () => { const { view, rule } = route(); if (app.session && !walking) floor.look(view === "problem" ? rule : null); });

export const ready = (async () => {
  drawStart();
  startStory();
  await open(new URLSearchParams(location.search).get("company") ?? COMPANIES[0].id);
  document.body.dataset.ready = "";
})().catch(fail);
export { floor, stepFor };
