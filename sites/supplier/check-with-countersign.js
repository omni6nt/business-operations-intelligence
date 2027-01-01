// Asks Countersign to check a company's records, from any other website, with no AI and no key.
// Copy this file to your own site. It needs the official runtime's ActionBridgeClient.
//
//   const answer = await checkWithCountersign({ network, company, records, now, Bridge: ActionBridgeClient });
//   // { ok: true, results: [{ rule, item, state, reason, evidence: [record ids] }] }
//
// The check runs in the visitor's browser, on Countersign's own origin. Nothing is stored.
export async function checkWithCountersign({ network, company, records, now, Bridge, fetchImpl = fetch }) {
  // The address of a network leads to the site's manifest, which names its action bridge.
  const site = new URL("./", network);
  const response = await fetchImpl(new URL("agent-manifest.json", site).href, { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error("Countersign's agent manifest could not be read.");
  const manifest = await response.json();
  const bridgeUrl = new URL(manifest.actions.bridge, site);
  if (bridgeUrl.origin !== site.origin) throw new Error("The action bridge is not on Countersign's own site.");
  const bridge = new Bridge(bridgeUrl.href, manifest.brand);
  try {
    await bridge.connect();
    return await bridge.request("execute", {
      name: "check_operations", requestId: crypto.randomUUID(), slyData: {},
      args: { company: JSON.stringify(company), records: JSON.stringify(records), now },
    });
  } finally {
    bridge.dispose();
  }
}
