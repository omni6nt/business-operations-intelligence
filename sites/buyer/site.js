// Starts the page. The quote button works without an AI key. The assistant is separate, so
// the page still works if it cannot start.
import { guardConsent } from "./consent.js";
import { SUPPLIER_NETWORK } from "./config.js";
import { requestQuoteFromAgentSite } from "./lib/supplier-agent.js";
import { askOwner, desk, showBrief, showQuote, showStatus } from "./page.js";

let asking = false;

async function askSupplier(optionId) {
  if (asking) return;
  asking = true;
  try {
    const request = desk.quoteRequest(optionId);
    const host = new URL(SUPPLIER_NETWORK).host;
    if (!(await askOwner(request, host))) {
      showStatus("Cancelled. The supplier was not contacted.");
      return;
    }
    showStatus(`Asking ${host} for a quote…`);
    const { ActionBridgeClient } = await import("./runtime/action-transport.js");
    const quote = await requestQuoteFromAgentSite({
      networkUrl: SUPPLIER_NETWORK, request, approved: true, Bridge: ActionBridgeClient,
    });
    showQuote(desk.assessQuote(optionId, quote));
  } catch (error) {
    showQuote({ ok: false, reason: error.message });
  } finally {
    asking = false;
  }
}

showBrief(askSupplier);

const status = document.querySelector("#assistant-status");
try {
  const { boot } = await import("./runtime/index.js");
  const { engine } = await boot("#agent-app", {
    originUrl: new URL("./", import.meta.url).href,
    sandboxWorkerUrl: new URL("./runtime/sandbox-worker.js", import.meta.url).href,
  });
  guardConsent(engine, (reason) => showStatus(`The assistant's request to the supplier was blocked because ${reason}. Nothing was sent.`));
  status.textContent = "The assistant is ready.";
} catch (error) {
  status.textContent = "The assistant could not load. The rest of this page still works.";
  console.error(error);
}
