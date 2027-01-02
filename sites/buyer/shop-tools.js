// What a real shop needs from day to day: its Google Sheet read again by itself, the list of
// problems ready to send, a reminder, and the same shop on another phone.
import { act, app, refresh, toast } from "./app.js";
import { updatesFrom } from "./lib/sheet.js";
import { companyFromTable } from "./lib/stock-list.js";
import { morningList, reminder, whatsApp } from "./messages.js";
import { button, h, realTime, when } from "./parts.js";
import { keepOwnSheet, ownSheet } from "./store.js";

const EVERY = 5 * 60_000;
const OWN = "own";

/** This device's offset from UTC, such as "+01:00". */
export function zone() {
  const minutes = -new Date().getTimezoneOffset();
  const two = (number) => String(number).padStart(2, "0");
  return `${minutes < 0 ? "-" : "+"}${two(Math.floor(Math.abs(minutes) / 60))}:${two(Math.abs(minutes) % 60)}`;
}
/** The sheet's text now. Throws, in plain words, when there is none. */
export async function fetchSheet({ id, gid }) {
  const response = await fetch(new URL("./api/sheet", import.meta.url), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, gid }) }).catch(() => null);
  const answer = await response?.json().catch(() => null);
  if (!answer?.ok) throw new Error(answer?.reason ?? "The sheet could not be reached. Check your connection.");
  return answer.text;
}

let reading = false;
let trouble = null;
/** Read the sheet again, and add what changed as dated records. */
export async function readAgain({ asked = false } = {}) {
  const sheet = ownSheet();
  if (!sheet || reading || app.id !== OWN) return;
  reading = true;
  try {
    const text = await fetchSheet(sheet);
    const made = companyFromTable(text, sheet.about, { now: Date.now(), zone: zone() });
    if (!made.ok) throw new Error(`The sheet has a mistake in it, so nothing was changed. ${made.problems[0]}`);
    // The visitor may have gone to another company meanwhile.
    if (app.id !== OWN) return;
    const failing = () => new Set(app.session.detect().findings.map(({ rule }) => rule));
    const before = failing();
    const { steps, notes } = updatesFrom({ session: app.session, before: sheet.table, after: made.table, now: Date.now() });
    for (const step of steps) if (!act(step, { quiet: true }).ok) return;
    act({ do: "look" }, { quiet: true });
    const now = new Date().toISOString();
    keepOwnSheet({ ...sheet, table: made.table, readAt: now, changedAt: steps.length ? now : sheet.changedAt });
    trouble = notes.join(" ") || null;
    const fresh = [...failing()].filter((rule) => !before.has(rule)).length;
    if (steps.length) toast(`Your sheet changed, so every product was checked again. ${fresh ? `${fresh} new ${fresh === 1 ? "problem" : "problems"}.` : "No new problems."}`);
    else if (asked) toast("Nothing has changed in your sheet.");
  } catch (error) {
    trouble = error.message;
    if (asked) toast(error.message, "failed");
  } finally {
    reading = false;
    // Never redraw a form that somebody is filling in.
    if (app.id === OWN) refresh({ keepView: Boolean(document.activeElement?.closest?.("form, dialog")) });
  }
}
let following = false;
/** From now on, read it whenever the page is opened or looked at again, and every few minutes. */
export function followSheet() {
  if (!following) {
    following = true;
    setInterval(() => { if (!document.hidden) readAgain(); }, EVERY);
    document.addEventListener("visibilitychange", () => { const { readAt } = ownSheet() ?? {}; if (!document.hidden && readAt && Date.now() - Date.parse(readAt) > 60_000) readAgain(); });
  }
  const { readAt } = ownSheet() ?? {};
  if (readAt && Date.now() - Date.parse(readAt) > 30_000) readAgain();
}

/** Somebody else's phone does not hold this shop, so its link only opens the front page. */
const address = () => `${location.origin}${location.pathname}${app.id === OWN ? "" : `?company=${app.id}#floor`}`;
export function floorTools(needs) {
  const { session } = app;
  const sheet = app.id === OWN ? ownSheet() : null;
  return h("div", { class: "tools" },
    sheet && h("div", { class: "following", "data-trouble": Boolean(trouble) }, h("p", {}, h("strong", {}, "Following your Google Sheet")), h("p", { class: "small" }, trouble ?? `Read ${realTime(sheet.readAt)}. Last change ${realTime(sheet.changedAt)}. It is read again every 5 minutes while this page is open.`),
      button("Read it now", () => readAgain({ asked: true }))),
    h("details", {}, h("summary", {}, "Share or update"), h("div", { class: "actions" },
      whatsApp("Send this list on WhatsApp", morningList({ session, when, needs, address: address() })),
      session.live && h("a", { class: "button", href: reminder({ name: session.company.name, address: address() }), target: "_blank", rel: "noopener" }, "Remind me every morning"),
      session.live && button("Open it on another phone", async () => { const { handOver } = await import("./handoff.js"); handOver(); }),
      session.live && !sheet && button("Load a newer list", async () => { const { openOwnShop } = await import("./own-shop.js"); openOwnShop(); }))));
}
