// Builds the two sites into dist/, one folder per origin.
//
//   node scripts/build-sites.mjs [--origins <file>] [--out <folder>]
//
// Each folder is ready to deploy: the pages, the unmodified official runtime, and network
// files made and checked by the official build_network.mjs.
import { execFile } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

import { PRICE_REFERENCE, PRODUCTS } from "../sites/supplier/lib/pricing.js";

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SITES = path.join(ROOT, "sites");
const SKILL = path.join(ROOT, "vendor/agentic-web/skills/agentify-website");
const ROUTER = "https://api.otari.ai/api/v1";
const PUBLIC_FILES = ["agent-manifest\\.json", "links\\.json", "agent-mcp\\.json"];

// A cruse block would let a model draw forms in the chat. It stays off.
const EXPECTED_WARNING = 'WARNING: No "cruse" block. The render_cruse tool and generative UI context will be off.';

/** @param funded whether this site pays for the AI chat. Without it, visitors may connect their own. */
export async function buildSites({ out = path.join(ROOT, "dist"), origins, funded = true } = {}) {
  const map = origins ?? JSON.parse(await readFile(path.join(SITES, "origins.json"), "utf8"));
  for (const site of ["buyer", "supplier"]) {
    if (!map[site] || new URL(map[site]).origin !== map[site]) {
      throw new Error(`origins: ${site} needs an exact origin such as https://${site}.example`);
    }
  }
  if (map.buyer === map.supplier) throw new Error("origins: the two sites need different origins");
  const values = { origin_buyer: map.buyer, origin_supplier: map.supplier };
  await rm(out, { recursive: true, force: true });

  // The sample companies are whatever companies/index.json lists.
  const companies = await Promise.all(JSON.parse(await readFile(path.join(ROOT, "companies/index.json"), "utf8")).map(async (id) => {
    const { name, industry } = JSON.parse(await readFile(path.join(ROOT, `companies/${id}.json`), "utf8")).company;
    return { id, name, industry, file: `./companies/${id}.json` };
  }));
  const buyer = path.join(out, "buyer");
  await addFiles("buyer", buyer, [
    "index.html", "app.css", "icon.svg", "app.webmanifest", "main.js", "app.js", "floor.js", "problem.js", "views.js", "charts.js", "parts.js", "store.js", "facts.js", "ask.js",
    "supplier.js", "own-shop.js", "shop-tools.js", "messages.js", "handoff.js", "lib-sheet.js", "api/sheet.js", "consent.js", "site-actions.js", "check-action.js", "bridge/bridge-actions.js", "lib-ai-router.js", "api/ai/status.js", "api/ai/v1/chat/completions.js",
  ], values);
  // Vercel reads the functions as modules only with this.
  await writeJson(path.join(buyer, "package.json"), { private: true, type: "module" });
  await cp(path.join(ROOT, "src/core"), path.join(buyer, "lib/core"), { recursive: true, filter: (file) => !file.endsWith(".test.js") });
  for (const { id } of companies) await copy(path.join(ROOT, `companies/${id}.json`), path.join(buyer, `companies/${id}.json`));
  for (const file of ["supplier-agent.js", "approval.js", "session.js", "workflow.js", "stock-list.js", "sheet.js"]) {
    await copy(path.join(ROOT, "src", file), path.join(buyer, "lib", file));
  }
  for (const size of [192, 512]) await copy(path.join(SITES, `buyer/icon-${size}.png`), path.join(buyer, `icon-${size}.png`));
  await cp(path.join(SITES, "buyer/fonts"), path.join(buyer, "fonts"), { recursive: true });
  const suppliers = [{ id: "harbour_wholesale", name: "Harbour Wholesale", link: `${map.supplier}/`, network: `${map.supplier}/harbour_wholesale` }];
  await writeFile(path.join(buyer, "config.js"),
    `// Written by scripts/build-sites.mjs. Do not edit.\nexport const SUPPLIERS = Object.freeze(${JSON.stringify(suppliers, null, 2)});\nexport const COMPANIES = Object.freeze(${JSON.stringify(companies, null, 2)});\nexport const SITE_PAYS_FOR_AI = ${funded};\n`);
  await buildNetwork("buyer", buyer, values, {
    network: "countersign", brand: "Countersign (demo)", frontMan: "floor_lead",
    peers: [map.supplier], actions: ["read_floor", "read_problem", "compare_fixes", "show_problem", "use_quote"], payer: map.buyer, funded,
    theme: { primary: "#1c2a78" },
  });

  const supplier = path.join(out, "supplier");
  // The supplier's page shows the same terms that its quotes use.
  values.reference_url = PRICE_REFERENCE.url;
  const naira = (value) => `₦${value.toLocaleString("en-NG")}`;
  values.products = Object.entries(PRODUCTS).map(([sku, { name, unit, bulk, deliveries }]) => `<article data-sku="${sku}"><h3>${name}</h3><p class="code">${sku}</p><table><thead><tr><th scope="col">Delivery</th><th scope="col">Each</th><th scope="col">Fee</th><th scope="col">Arrives</th></tr></thead><tbody>${Object.values(deliveries).map((terms) => `<tr><th scope="row">${terms.name}</th><td>${naira(terms.unitPrice)}</td><td>${naira(terms.deliveryFee)}</td><td>${terms.leadTimeDays} ${terms.leadTimeDays === 1 ? "day" : "days"}</td></tr>`).join("")}</tbody></table><p>From ${bulk.from} ${unit}: ${naira(bulk.unitPrice)} each.</p></article>`).join("");
  await addFiles("supplier", supplier, [
    "index.html", "styles.css", "supplier.js", "warehouse.js", "check-with-countersign.js", "assistant.js", "site-actions.js", "quote-action.js",
    "bridge/bridge-actions.js", "lib/quote.js", "lib/pricing.js", "api/quote.js", "package.json",
  ], values);
  await buildNetwork("supplier", supplier, values, {
    network: "harbour_wholesale", brand: "Harbour Wholesale (demo supplier)", frontMan: "quotation_agent", payer: map.buyer, funded,
    peers: [], frames: [map.buyer], actions: ["get_quote"],
  });
  return { out, origins: map };
}

async function copy(from, to) {
  await mkdir(path.dirname(to), { recursive: true });
  await cp(from, to);
}

async function addFiles(site, dir, files, values) {
  for (const file of files) await render(path.join(SITES, site, file), path.join(dir, file), values);
  await cp(path.join(SKILL, "runtime"), path.join(dir, "runtime"), { recursive: true });
}

async function render(from, to, values) {
  const text = await readFile(from, "utf8");
  await mkdir(path.dirname(to), { recursive: true });
  await writeFile(to, text.replace(/\{\{(\w+)\}\}/g, (whole, key) => {
    if (!Object.hasOwn(values, key)) throw new Error(`${from}: no value for ${whole}`);
    return values[key];
  }));
}

const writeJson = (file, value) => writeFile(file, `${JSON.stringify(value, null, 2)}\n`);

async function buildNetwork(site, dir, values, { network, brand, frontMan, peers, frames = peers, actions, theme, payer, funded }) {
  const hocon = path.join(dir, `${network}.hocon`);
  const manifest = path.join(dir, "agent-manifest.json");
  await render(path.join(SITES, site, "network.hocon"), hocon, values);
  await writeJson(path.join(dir, "links.json"), { version: 1, networks: { [network]: {} } });
  const { parseHocon } = await import(pathToFileURL(path.join(SKILL, "runtime/hocon.js")).href);
  const { description, sample_queries } = parseHocon(await readFile(hocon, "utf8")).metadata;
  await writeJson(manifest, {
    brand,
    ...(theme ? { theme } : {}),
    networks: [{ name: network, front_man: frontMan, hocon: `./${network}.network.json`, description, sample_queries }],
    // The buyer's site pays for the chat on both sites, when it has credit. A visitor may always use their own.
    llm_router: funded ? { base_url: `${payer}/api/ai/v1`, publisher_funded: true, mock: false, byok_router: ROUTER } : { base_url: ROUTER, publisher_funded: false, mock: false, byok_router: ROUTER },
    allowed_peers: peers,
    peer_policy: {
      mode: "closed", deny_origins: [],
      note: peers.length ? "Calls only the sites in allowed_peers, after the visitor agrees each time." : "Its agents call no other site.",
    },
    agent_mcp: {
      protocol: "nsdeploy-agent-mcp/v1", network, front_man: frontMan, available: false,
      reason: "This is a static bundle; a public MCP facade requires an application host.",
    },
    linking: {
      protocol: "nsdeploy-link/v1",
      exports: [{ network, front_man: frontMan, aliases: [network, frontMan], url: network }],
      imports: [], link_updates: { mode: "browser-local" },
    },
    deployment: {
      mode: "static", self_contained_runtime: true, browser_mock: false,
      direct_byok: true, direct_mcp_requires_cors: true, public_mcp_facade: false,
    },
    actions: { version: 1, module: "./site-actions.js", bridge: "./bridge/action-bridge.html", agentTools: actions },
  });
  // The headers that the official "Static hosting" section asks for.
  const open = [{ key: "Access-Control-Allow-Origin", value: "*" }];
  const pageHeaders = [
    // A visitor may use their own AI provider, so connections are limited to HTTPS, not to one host.
    { key: "Content-Security-Policy", value: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https: ${[payer, ...peers].join(" ")}; frame-src ${["'self'", ...frames].join(" ")}; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'` },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }, { key: "X-Content-Type-Options", value: "nosniff" },
  ];
  await writeJson(path.join(dir, "vercel.json"), {
    headers: [
      { source: `/(${[...PUBLIC_FILES, `${network}\\.network\\.json`].join("|")})`, headers: open },
      { source: "/\\.well-known/(.*)", headers: open },
      ...["/", "/index.html"].map((source) => ({ source, headers: pageHeaders })),
      { source: "/runtime/sandbox-worker\\.js", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'" }] },
    ],
  });
  for (const extra of [[], ["--check"]]) {
    const args = [path.join(SKILL, "scripts/build_network.mjs"), hocon, "--manifest", manifest, ...extra];
    const { output, failed } = await run(process.execPath, args).then(
      ({ stdout, stderr }) => ({ output: stdout + stderr, failed: false }),
      (error) => ({ output: `${error.stdout}${error.stderr}`, failed: true }),
    );
    // Any warning but the expected one stops the build, so none goes unnoticed.
    const problems = output.split(/\r?\n/).filter((line) => /^(ERROR|WARNING):/.test(line) && line !== EXPECTED_WARNING);
    if (failed || problems.length > 0) throw new Error(`build_network.mjs ${extra.join(" ")} on ${network}:\n${output}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const option = (name) => {
    const at = process.argv.indexOf(name);
    return at > 0 ? path.resolve(process.argv[at + 1]) : undefined;
  };
  const file = option("--origins");
  const { out, origins } = await buildSites({ out: option("--out"), origins: file ? JSON.parse(await readFile(file, "utf8")) : undefined });
  console.log(`Built in ${out}:\n  buyer     ${origins.buyer}\n  supplier  ${origins.supplier}`);
}
