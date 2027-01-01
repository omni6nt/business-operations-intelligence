// The Ask panel. Quick answers come from the records and always work. Below them is the AI
// chat, run by the official runtime in this browser, which this site pays for.
import { app, go, onChange, toast } from "./app.js";
import { guardConsent } from "./consent.js";
import { quickQuestions } from "./facts.js";
import { $, button, h } from "./parts.js";

const panel = $("#ask");
const opener = $("#ask-open");
function toggle(open) {
  document.body.toggleAttribute("data-asking", open);
  panel.inert = !open;
  opener.setAttribute("aria-expanded", String(open));
  if (open) { drawQuick(); $("#ask h2").setAttribute("tabindex", "-1"); $("#ask h2").focus({ preventScroll: true }); } else opener.focus({ preventScroll: true });
}
opener.addEventListener("click", () => toggle(!document.body.hasAttribute("data-asking")));
$("#ask-close").addEventListener("click", () => toggle(false));
panel.addEventListener("keydown", (event) => { if (event.key === "Escape") toggle(false); });

let asked = null;
function drawQuick() {
  if (!app.session) return;
  const [view, rule] = location.hash.slice(1).split("/");
  const questions = quickQuestions(app.session, view === "problem" ? rule : null);
  const current = questions.find(({ ask }) => ask === asked);
  $("#quick").replaceChildren(h("h3", {}, "Quick answers"), h("p", { class: "small" }, "Worked out from the records, with no AI."),
    h("div", { class: "chips" }, questions.map(({ ask }) => button(ask, () => { asked = asked === ask ? null : ask; drawQuick(); }, { "aria-pressed": String(ask === asked) }))),
    h("div", { class: "answer", role: "status" }, current ? current.answer().filter(Boolean).map((line) => h("p", {}, line)) : null));
}
onChange(drawQuick);

/** Start the official runtime. The rest of the page never waits for it. */
export async function startAssistant() {
  const status = $("#assistant-status");
  try {
    const { boot } = await import("./runtime/index.js");
    const { engine } = await boot("#agent-app", { originUrl: new URL("./", import.meta.url).href, sandboxWorkerUrl: new URL("./runtime/sandbox-worker.js", import.meta.url).href });
    guardConsent(engine, (reason) => toast(`The agents' request to the supplier was stopped, because ${reason}.`, "failed"));
    const ready = await fetch("./api/ai/status").then((response) => (response.ok ? response.json() : null)).catch(() => null);
    status.textContent = ready?.ready === false ? "The AI chat is resting. The quick answers above still work." : "Ask anything about this company. This site pays for the AI, so you need no key.";
  } catch (error) {
    status.textContent = "The AI chat could not load. The quick answers above still work.";
    console.error(error);
  }
  document.body.dataset.assistant = "";
}
export const openProblem = (rule) => go(`problem/${rule}`);
