// The Ask panel. Quick answers come from the records and always work. Below them is the AI
// chat, run by the official runtime in this browser, which this site pays for.
import { app, go, onChange, toast } from "./app.js";
import { SITE_PAYS_FOR_AI } from "./config.js";
import { guardConsent } from "./consent.js";
import { factsToCheck, inPlainWords, quickQuestions } from "./facts.js";
import { nameOfHost, useEngine } from "./linked.js";
import { checkAnswer } from "./lib/core/check-answer.js";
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

/** Another part of the page can put a question to the agents, once the chat is ready. */
document.addEventListener("ask-agents", ({ detail }) => {
  toggle(true);
  const input = $("#ns-input");
  if (!input || $("#ns-send").textContent.trim() !== "Send") return toast("The agents are not ready yet. Try again in a moment.");
  return send(detail);
});
function send(question) {
  const input = $("#ns-input");
  input.value = question;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  $("#ns-send").click();
  $("#samples").hidden = true;
}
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

/** The network's own sample questions, as buttons that send them. */
async function drawSamples() {
  const { networks } = await fetch(new URL("./agent-manifest.json", import.meta.url)).then((response) => response.json());
  const place = $("#samples");
  place.replaceChildren(...networks[0].sample_queries.map((question) => button(question, () => send(question))));
  place.hidden = false;
}

/** Code reads every answer before the owner does, and leaves out what the records do not hold. */
function checkAnswers(engine) {
  const runTurn = engine.runTurn.bind(engine);
  engine.runTurn = async (question, options) => {
    document.body.dataset.chatting = "";
    const result = await runTurn(question, options).catch((error) => {
      // The quick answers come back, because they still work.
      delete document.body.dataset.chatting;
      throw error;
    });
    const { text, leftOut, figures } = checkAnswer(inPlainWords(app.session, result.text), factsToCheck(app.session));
    const last = engine.history.at(-1);
    if (last?.role === "assistant") last.content = last.content.replace(result.text, text);
    if (!text) delete document.body.dataset.chatting;
    const count = leftOut.length === 1 ? "1 sentence was" : `${leftOut.length} sentences were`;
    const note = leftOut.length ? `${count} left out: the records do not back ${leftOut.length === 1 ? "it" : "them"} up.` : figures ? "Its figures were checked against the records. The wording is the AI's own." : "";
    return { ...result, text: !text && leftOut.length ? "The AI's answer did not match the records, so it is not shown. Try again, or use the quick answers above." : [text, note && `*${note}*`].filter(Boolean).join("\n\n") };
  };
}

/** Start the official runtime. The rest of the page never waits for it. */
export async function startAssistant() {
  const status = $("#assistant-status");
  try {
    const { boot } = await import("./runtime/index.js");
    const { engine } = await boot("#agent-app", { originUrl: new URL("./", import.meta.url).href, sandboxWorkerUrl: new URL("./runtime/sandbox-worker.js", import.meta.url).href });
    guardConsent(engine, (reason) => toast(`The agents' request to the supplier was stopped, because ${reason}.`, "failed"), nameOfHost);
    useEngine(engine);
    checkAnswers(engine);
    [...document.querySelectorAll("#agent-app button")].find((node) => node.textContent.trim() === "New chat")?.addEventListener("click", () => { delete document.body.dataset.chatting; $("#samples").hidden = !SITE_PAYS_FOR_AI; });
    const hello = $("#agent-app .ns-msg.bot");
    if (hello && SITE_PAYS_FOR_AI) hello.textContent = "Ask why something is wrong, what could fix it, or what the supplier would charge. You will be asked before anything leaves this page.";
    if (!SITE_PAYS_FOR_AI) {
      status.textContent = "Optional: to talk with the agents in your own words, connect your own AI account below. The quick answers above need nothing.";
      document.body.dataset.assistant = "";
      return;
    }
    const ready = await fetch("./api/ai/status").then((response) => (response.ok ? response.json() : null)).catch(() => null);
    status.textContent = ready?.ready === false ? "The AI chat is resting. The quick answers above still work." : "Ask anything about this company. This site pays for the AI, so you need no key.";
    if (ready?.ready !== false) await drawSamples();
  } catch (error) {
    status.textContent = "The AI chat could not load. The quick answers above still work.";
    console.error(error);
  }
  document.body.dataset.assistant = "";
}
export const openProblem = (rule) => go(`problem/${rule}`);
