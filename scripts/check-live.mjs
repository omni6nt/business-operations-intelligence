// Checks the published sites the way a visitor's browser meets them.
//
//   node scripts/check-live.mjs <Countersign address> <supplier address> <second supplier address> <third supplier address>
import { pathToFileURL } from "node:url";

export async function checkLive({ buyer, supplier, second, third }, { fetchImpl = fetch, log = console.log } = {}) {
  let good = true;
  const check = async (what, run, { needed = true } = {}) => {
    let problem;
    try { problem = await run(); } catch (error) { problem = error.message; }
    if (problem && needed) good = false;
    log(`${problem ? (needed ? "FAILED " : "NOTE   ") : "ok     "} ${what}${problem ? `: ${problem}` : ""}`);
  };
  const get = (url, options = {}) => fetchImpl(url, { redirect: "manual", signal: AbortSignal.timeout(45_000), ...options });
  for (const [name, origin] of Object.entries({ Countersign: buyer, "Harbour Wholesale": supplier, "Oakmere Foods": second, "Slippery Sam's": third })) {
    await check(`${name} opens without a sign-in`, async () => { const { status } = await get(`${origin}/`); return status === 200 ? null : `it answered ${status}. On vercel.com, open the project's Settings, then Deployment Protection, and make production public`; });
    await check(`${name} publishes its agents for other sites`, async () => {
      const answer = await get(`${origin}/agent-manifest.json`);
      const manifest = await answer.json();
      if (answer.headers.get("access-control-allow-origin") !== "*") return "other sites may not read agent-manifest.json";
      const network = await get(`${origin}/${manifest.networks[0].name}.network.json`);
      return network.ok && network.headers.get("access-control-allow-origin") === "*" ? null : "its network file cannot be read";
    });
  }
  for (const [name, origin, sku] of [["Harbour Wholesale", supplier, "RICE-001"], ["Oakmere Foods", second, "OAK-25"], ["Slippery Sam's", third, "SHORT-5"]]) {
    await check(`${name} quotes for Countersign`, async () => {
      const answer = await get(`${origin}/api/quote`, { method: "POST", headers: { origin: buyer, "content-type": "application/json" }, body: JSON.stringify({ sku, quantity: 40, deliveryType: "urgent" }) });
      return (await answer.json()).ok && answer.headers.get("access-control-allow-origin") === buyer ? null : `it answered ${answer.status}`;
    });
    await check(`${name} refuses other sites`, async () => { const { status } = await get(`${origin}/api/quote`, { method: "POST", headers: { origin: "https://example.com", "content-type": "application/json" }, body: "{}" }); return status === 403 ? null : `it answered ${status}`; });
  }
  const { llm_router: router } = await get(`${buyer}/agent-manifest.json`).then((answer) => answer.json()).catch(() => ({}));
  if (router && !router.publisher_funded) log("NOTE    The AI chat asks visitors to connect their own AI account. Everything else works without it.");
  else await check("The AI chat answers with no key", async () => {
    const answer = await get(`${buyer}/api/ai/v1/chat/completions`, { method: "POST", headers: { origin: buyer, "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: "Say the word ready." }] }) });
    const text = await answer.text();
    return answer.ok && /"content"/.test(text) ? null : `${text.slice(0, 200) || answer.status}. Everything else works without it. See "Turning on the AI chat" in docs/deploying.md`;
  }, { needed: false });
  log(good ? "\nAll four sites are live and working." : "\nSomething above needs fixing.");
  return good;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [buyer, supplier, second, third] = process.argv.slice(2).map((address) => new URL(address).origin);
  process.exitCode = (await checkLive({ buyer, supplier, second, third })) ? 0 : 1;
}
