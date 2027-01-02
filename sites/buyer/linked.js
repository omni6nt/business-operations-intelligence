// Suppliers that the owner added by their address. An address counts only once the owner has
// confirmed it on this device, and that is the only way the agents are allowed to reach it.
import { app } from "./app.js";
import { SUPPLIERS } from "./config.js";
import { sellersOf } from "./lib/core/respond.js";
import { confirmedSites } from "./store.js";

/** The agents' tools for them, as named in network.hocon. So many can be added for one product. */
export const SLOTS = ["linked_supplier", "second_linked_supplier"];
const FIELDS = [...new Set(["supplier_quote", ...SUPPLIERS.map(({ quoteField }) => quoteField)])];
export const QUOTE_FIELDS = FIELDS;

/** A supplier as the page uses it, from an item's own entry: one of the site's, or one that the owner added. */
export function supplierFrom(entry) {
  if (!entry) return null;
  if (!entry.network) return SUPPLIERS.find(({ id }) => id === entry.id) ?? null;
  const { origin, host } = new URL(entry.network);
  return { id: entry.id, name: entry.name, network: entry.network, link: `${origin}/`, host, linked: true };
}
export const linkedOn = (item) => (item.alsoSoldBy ?? []).filter(({ network }) => network);
export const isConfirmed = ({ network, linked }) => !linked || confirmedSites().includes(new URL(network).origin);
export const itemFor = (rule) => { const { items, rules } = app.session.company; return items.find(({ id }) => id === rules.find((entry) => entry.id === rule).item); };
export const suppliersFor = (rule) => sellersOf(itemFor(rule)).map((entry) => ({ entry, supplier: supplierFrom(entry) })).filter(({ supplier }) => supplier);
/** What an agent calls each supplier by. */
export const toolOf = (item, entry) => (entry.network ? SLOTS[linkedOn(item).findIndex(({ id }) => id === entry.id)] : entry.id);

/** Every supplier of the company on screen, by host, so that the agents can reach no other. */
export const nameOfHost = (host) => app.session.company.items.flatMap(sellersOf).map(supplierFrom).find((supplier) => supplier && new URL(supplier.network).host === host && isConfirmed(supplier))?.name ?? null;

let engine = null;
export function useEngine(started) {
  engine = started;
  // The page fills the slots. The chat never asks for an address, because an agent could be talked into one.
  engine.onLinkRequired = async () => null;
}
/** Point the agents' slots at the suppliers of one problem, and allow those confirmed addresses. Nothing else is opened. */
export function bindSlots(rule) {
  if (!engine?.top?.network) return;
  const { network, manifest } = engine.top;
  const own = new Set((manifest.allowed_peers ?? []).map((peer) => new URL(peer).origin));
  for (const origin of [...engine.runtimeAllowedPeers]) if (!own.has(origin)) engine.runtimeAllowedPeers.delete(origin);
  const linked = linkedOn(itemFor(rule)).map(supplierFrom).filter(isConfirmed);
  SLOTS.forEach((slot, index) => {
    const target = linked[index]?.network ?? null;
    try { for (const key of Object.keys(localStorage)) if (key.startsWith("nsdeploy-link-v1::") && key.endsWith(`::${slot}`)) localStorage.removeItem(key); } catch { /* nothing was kept */ }
    network.setLink(slot, target);
    if (target) engine.runtimeAllowedPeers.add(new URL(target).origin);
  });
}
