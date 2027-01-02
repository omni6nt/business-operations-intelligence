// Asks a supplier's published agent actions for a quote or a delivery note, with no AI model involved.
//
// It finds the supplier the way the specification describes: the network URL leads to the
// site's agent-manifest.json, which names the network and its action bridge. The action then
// runs on the supplier's own origin.
import { useApproval } from "./approval.js";
import { noteProblem, quoteProblem } from "./core/quote.js";

/**
 * @param options.networkUrl The supplier's network, such as https://supplier.example/harbour_wholesale.
 * @param options.request Exactly { sku, quantity, deliveryType }. Nothing else is sent.
 * @param options.approval From approveRequest(), for exactly this supplier and request. Used up here.
 * @param options.Bridge The official runtime's ActionBridgeClient.
 */
export async function requestQuoteFromAgentSite({ request, ...options }) {
  const { sku, quantity, deliveryType } = request;
  const args = { sku, quantity, deliveryType };
  const answer = await ask({ ...options, request: args, action: "get_quote", missing: "The supplier does not share quotations with this site." });
  const problem = quoteProblem(answer.quote, args, Date.now());
  if (problem) throw new Error(problem);
  return answer.quote;
}

/** What the supplier says it delivered for one of its quotes. Only the quote's reference is sent. */
export async function requestDeliveryNote({ request: { quoteId }, quantity, ...options }) {
  const answer = await ask({ ...options, request: { quoteId }, action: "get_delivery_note", missing: "The supplier does not share delivery notes with this site." });
  const problem = noteProblem(answer.note, { quoteId, quantity });
  if (problem) throw new Error(problem);
  return answer.note;
}

/** One approved request to one shared, read-only action. */
async function ask({ networkUrl, request, approval, Bridge, fetchImpl = fetch, action: name, missing }) {
  useApproval(approval, { networkUrl, request });
  const { bridgeUrl, brand } = await discoverSupplier(networkUrl, fetchImpl);
  const bridge = await connect(() => new Bridge(bridgeUrl, brand));
  try {
    const catalog = await bridge.request("catalog");
    const action = Array.isArray(catalog) ? catalog.find((entry) => entry.name === name) : null;
    if (!action) throw new Error(missing);
    // Asking changes nothing. An action that says it does is not the one the owner approved.
    if (action.effect !== "read") throw new Error("The supplier's action is not read-only, so it was not used.");
    const answer = await bridge.request("execute", { name, args: request, requestId: crypto.randomUUID(), slyData: {} });
    if (answer?.ok !== true) throw new Error(String(answer?.reason ?? "The supplier gave no answer.").slice(0, 200));
    return answer;
  } finally {
    bridge.dispose();
  }
}

/** Connecting sends nothing about the request, so a slow first load gets one more try. */
async function connect(make) {
  for (const last of [false, true]) {
    const bridge = make();
    try {
      await bridge.connect();
      return bridge;
    } catch (error) {
      bridge.dispose();
      if (last) throw error;
    }
  }
}

async function discoverSupplier(networkUrl, fetchImpl) {
  const url = new URL(networkUrl);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new TypeError("Supplier requests require HTTPS outside local development.");
  }
  const base = new URL("./", url);
  const network = url.pathname.split("/").pop();
  // No redirects: the owner approved this site, not one that it points to.
  const response = await fetchImpl(new URL("agent-manifest.json", base).href, {
    credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("The supplier's agent manifest could not be read.");
  const manifest = await response.json();
  if (!manifest.networks?.some((entry) => entry.name === network)) {
    throw new Error(`The supplier does not publish a network named ${network}.`);
  }
  if (manifest.actions?.version !== 1 || !manifest.actions.bridge) throw new Error("The supplier shares no actions.");
  const bridge = new URL(manifest.actions.bridge, base);
  if (bridge.origin !== url.origin) throw new Error("The supplier's action bridge is not on its own site.");
  return { bridgeUrl: bridge.href, brand: String(manifest.brand ?? url.host) };
}
