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
  const problem = quoteProblem(answer.quote, { ...args, currency: request.currency }, Date.now());
  if (problem) throw Object.assign(new Error(problem), { refused: true });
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

/**
 * Look at a website that somebody pasted the address of: does it have an agent that quotes, and what does it sell?
 * It sends nothing about the company. Everything that comes back is checked and cut short, because anybody can write it.
 */
export async function inspectSupplier(link, { Bridge, own, fetchImpl = fetch }) {
  const text = String(link).trim();
  let url;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`); } catch { throw new Error("That is not a website address."); }
  if (url.username || url.password) throw new Error("That address holds a name or password. Use the plain address.");
  if (url.origin === own) throw new Error("That is this website. Paste your supplier's address.");
  const wanted = `${url.origin}${url.pathname}`;
  const { bridgeUrl, brand, network, base } = await readSite(wanted, (list) => list.find(({ name }) => name === url.pathname.split("/").pop()) ?? list[0], fetchImpl)
    .catch((error) => { throw error instanceof TypeError && /HTTPS/.test(error.message) ? error : new Error("That website has no agent that other websites can ask. Most don't have one yet. You can still ask this supplier by message."); });
  const cannot = new Error("That website has an agent, but it doesn't share prices in a way that Countersign can read. Send its developer the supplier format.");
  const bridge = await connect(() => new Bridge(bridgeUrl, brand)).catch(() => { throw cannot; });
  try {
    const catalog = await bridge.request("catalog");
    const shares = (name) => Array.isArray(catalog) && catalog.some((entry) => entry.name === name && entry.effect === "read");
    if (!shares("get_quote") || !shares("list_products")) throw cannot;
    const answer = await bridge.request("execute", { name: "list_products", args: {}, requestId: crypto.randomUUID(), slyData: {} });
    const products = productsIn(answer);
    if (!products.length) throw cannot;
    return { id: idFrom(network), name: short(brand.replace(/\s*\([^()]*\)\s*$/, ""), 60) || url.host, calls: short(brand, 90) || url.host, network: `${base}${network}`, host: url.host, currency: short(answer.currency, 3), sharesNotes: shares("get_delivery_note"), products };
  } finally {
    bridge.dispose();
  }
}
const short = (text, most) => (typeof text === "string" ? text.replace(/[\p{Cc}\p{Cf}]/gu, " ").trim().slice(0, most) : "");
const idFrom = (network) => `s_${network.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`.slice(0, 40);
function productsIn(answer) {
  const list = answer?.ok === true && Array.isArray(answer.products) ? answer.products.slice(0, 100) : [];
  return list.filter((product) => /^[A-Z0-9-]{1,40}$/.test(product?.sku ?? "") && short(product.name, 80) && Array.isArray(product.deliveries)).map(({ sku, name, unit, deliveries }) => ({
    sku, name: short(name, 80), unit: short(unit, 20),
    deliveries: deliveries.slice(0, 10).filter((way) => /^[a-z][a-z0-9_-]{0,39}$/.test(way?.id ?? "")).map(({ id, name: title, leadTimeDays }) => ({ id, name: short(title, 40) || id, days: Number.isFinite(leadTimeDays) && leadTimeDays > 0 ? leadTimeDays : null })),
  })).filter((product) => product.deliveries.length);
}

const discoverSupplier = (networkUrl, fetchImpl) => readSite(networkUrl, (list, asked) => list.find(({ name }) => name === asked), fetchImpl);

/** @param choose picks the network from the ones that the site publishes */
async function readSite(address, choose, fetchImpl) {
  const url = new URL(address);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new TypeError("Supplier requests require HTTPS outside local development.");
  }
  const base = new URL("./", url);
  const asked = url.pathname.split("/").pop();
  // No redirects: the owner approved this site, not one that it points to.
  const response = await fetchImpl(new URL("agent-manifest.json", base).href, {
    credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("The supplier's agent manifest could not be read.");
  const manifest = await response.json();
  const network = (Array.isArray(manifest.networks) && manifest.networks.length ? choose(manifest.networks, asked) : null)?.name;
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(network ?? "")) throw new Error(`The supplier does not publish a network named ${asked}.`);
  if (manifest.actions?.version !== 1 || !manifest.actions.bridge) throw new Error("The supplier shares no actions.");
  const bridge = new URL(manifest.actions.bridge, base);
  if (bridge.origin !== url.origin) throw new Error("The supplier's action bridge is not on its own site.");
  return { bridgeUrl: bridge.href, brand: String(manifest.brand ?? url.host), network, base: base.href };
}
