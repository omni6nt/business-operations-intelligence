// Starts the page. The whole journey works without an AI key. The assistant is separate, so
// the page still works if it cannot start.
import { guardConsent } from "./consent.js";
import { approveRequest } from "./lib/approval.js";
import { requestQuoteFromAgentSite } from "./lib/supplier-agent.js";
import { askOwner, openWorkspace, readOrder, receiveQuote, showMessage } from "./page.js";

let asking = false;

document.querySelector("#start").addEventListener("click", () => openWorkspace());
if (location.hash === "#sample") openWorkspace();

document.querySelector("#order-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const order = readOrder();
  if (asking || !order) return;
  asking = true;
  const { supplier, request } = order;
  const button = document.querySelector("#review");
  try {
    if (!(await askOwner(order))) {
      showMessage("cancelled", "You cancelled the request", `${supplier.name} was not contacted.`);
      return;
    }
    // Made here, from the button the owner pressed, and used up by the request below.
    const approval = approveRequest({ networkUrl: supplier.network, request });
    button.disabled = true;
    showMessage("waiting", `Asking ${supplier.name} for a quote`, "Waiting for its answer.");
    const { ActionBridgeClient } = await import("./runtime/action-transport.js");
    const quote = await requestQuoteFromAgentSite({ networkUrl: supplier.network, request, approval, Bridge: ActionBridgeClient });
    receiveQuote(request, quote, supplier.name);
  } catch (error) {
    showMessage("failed", "No usable quote", `${error.message} Nothing was ordered. You can review the request and try again.`);
  } finally {
    asking = false;
    button.disabled = false;
    const title = document.querySelector("#decision-title");
    title.scrollIntoView({ block: "start" });
    title.focus({ preventScroll: true });
  }
});

const status = document.querySelector("#assistant-status");
try {
  const { boot } = await import("./runtime/index.js");
  const { engine } = await boot("#agent-app", {
    originUrl: new URL("./", import.meta.url).href,
    sandboxWorkerUrl: new URL("./runtime/sandbox-worker.js", import.meta.url).href,
  });
  guardConsent(engine, (reason) => showMessage("blocked", "A request was stopped", `The assistant's request to the supplier was not sent, because ${reason}.`));
  status.textContent = "The assistant is ready.";
} catch (error) {
  status.textContent = "The assistant could not load. The rest of this page still works.";
  console.error(error);
}
