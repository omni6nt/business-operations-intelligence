// Opens the same shop on another device, from one link. The link itself holds the shop, after
// the #, which a browser never sends to any server. The other device checks all of it again.
import { app, currentSample, toast, useOwnCompany } from "./app.js";
import { button, h } from "./parts.js";
import { whatsApp } from "./messages.js";
import { ownSheet } from "./store.js";

const MARK = "#open=";
/** Longer links get cut off by some apps. */
const LONGEST = 16_000;

async function through(stream, bytes) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }
async function pack(value) {
  const bytes = await through(new CompressionStream("deflate-raw"), new TextEncoder().encode(JSON.stringify(value)));
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
async function unpack(text) {
  const bytes = Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (letter) => letter.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(await through(new DecompressionStream("deflate-raw"), bytes)));
}

function ask(title, words, actions) {
  const dialog = h("dialog", { class: "consent", id: "handoff", "aria-labelledby": "handoff-title" }, h("h2", { id: "handoff-title", tabindex: "-1", autofocus: true }, title), words.map((line) => h("p", {}, line)), h("div", { class: "actions" }, actions(() => dialog.close()), button("Cancel", () => dialog.close())));
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

export async function handOver() {
  const { company } = app.session;
  const link = `${location.origin}${location.pathname}${MARK}${await pack({ sample: currentSample(), steps: app.session.save(), sheet: ownSheet() })}`;
  if (link.length > LONGEST) return toast("This shop has too many records for one link. Connect a Google Sheet on the other phone, or use Download this company, under Rules.", "failed");
  return ask("Open this shop on another phone", [
    `This link holds a copy of ${company.name}: its stock, its sales, its spending limit and what was done so far. Anyone who has the link can see them, so send it only to somebody you trust.`,
    ownSheet() ? "Both phones will follow the same Google Sheet. Approvals made on one phone do not appear on the other." : "It is a copy. What is done on one phone does not appear on the other.",
  ], (close) => [whatsApp("Send it on WhatsApp", `${company.name} on Countersign. Keep this link private:\n${link}`), button("Copy the link", async () => { const copied = await navigator.clipboard.writeText(link).then(() => true, () => false); close(); toast(copied ? "Copied. Send it only to somebody you trust." : "This browser did not let the page copy it.", copied ? "" : "failed"); })]);
}

/** When the page was opened from such a link, ask before anything is replaced. */
export async function receive() {
  if (!location.hash.startsWith(MARK)) return;
  const text = location.hash.slice(MARK.length);
  history.replaceState(null, "", location.pathname);
  try {
    const { sample, steps, sheet } = await unpack(text);
    const name = String(sample.company.name).slice(0, 60);
    ask(`Open ${name} on this device?`, ["Somebody sent you a copy of this shop. It stays in this browser, and replaces any shop of your own that is open here."], (close) => button("Open it", async () => {
      close();
      try { await useOwnCompany(sample, { steps, sheet }); toast(`${name} is open. Every rule was checked again on this device.`); } catch (error) { toast(error.message, "failed"); }
    }, { class: "primary" }));
  } catch { toast("That link is damaged or cut off. Ask for it again.", "failed"); }
}
