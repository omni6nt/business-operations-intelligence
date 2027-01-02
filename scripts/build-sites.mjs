// Builds the sites into dist/, one folder per origin.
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

import { PRODUCTS as SECOND_PRODUCTS } from "../sites/second/lib/pricing.js";
import { PRODUCTS as THIRD_PRODUCTS } from "../sites/third/lib/pricing.js";
import { PRICE_REFERENCE, PRODUCTS } from "../sites/supplier/lib/pricing.js";

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SITES = path.join(ROOT, "sites");
const SKILL = path.join(ROOT, "vendor/agentic-web/skills/agentify-website");
const ROUTER = "https://api.otari.ai/api/v1";
const PUBLIC_FILES = ["agent-manifest\\.json", "links\\.json", "agent-mcp\\.json"];

// A cruse block would let a model draw forms in the chat. It stays off.
// Link slots are for the suppliers that an owner adds. The page fills them, so the chat never asks for an address.
const EXPECTED_WARNINGS = ['WARNING: No "cruse" block. The render_cruse tool and generative UI context will be off.', "WARNING: link_slots makes the chat ask the visitor for a URL. Name the partner's full URL in tools instead."];

/** The demo's suppliers. Each is its own website, with its own products, agent and look. */
const SELLERS = [
  { site: "supplier", network: "harbour_wholesale", name: "Harbour Wholesale", frontMan: "quotation_agent", products: PRODUCTS, files: ["warehouse.js", "check-with-countersign.js"] },
  { site: "second", network: "oakmere_foods", name: "Oakmere Foods", frontMan: "sales_desk", products: SECOND_PRODUCTS, files: ["fonts/bowlby-one-latin.woff2", "fonts/LICENSE.txt"] },
  // Not one of the suppliers that Countersign starts with. An owner can add it by its address.
  { site: "third", network: "slippery_sams", name: "Slippery Sam's", frontMan: "sales_desk", products: THIRD_PRODUCTS, files: ["fonts/anton-latin.woff2", "fonts/LICENSE.txt"], lies: true },
];
/** How a supplier answers is the same code on every supplier's site, over its own prices. */
const SELLER_CODE = ["supplier.js", "assistant.js", "site-actions.js", "quote-action.js", "bridge/bridge-actions.js", "lib/quote.js", "api/quote.js", "package.json"];

/** @param funded whether this site pays for the AI chat. Without it, visitors may connect their own. */
export async function buildSites({ out = path.join(ROOT, "dist"), origins, funded = true } = {}) {
  const map = origins ?? JSON.parse(await readFile(path.join(SITES, "origins.json"), "utf8"));
  for (const site of ["buyer", ...SELLERS.map(({ site }) => site)]) {
    if (!map[site] || new URL(map[site]).origin !== map[site]) {
      throw new Error(`origins: ${site} needs an exact origin such as https://${site}.example`);
    }
  }
  if (new Set(Object.values(map)).size !== Object.keys(map).length) throw new Error("origins: the sites need different origins");
  const values = { origin_buyer: map.buyer, origin_supplier: map.supplier, origin_second: map.second, origin_third: map.third };
  await rm(out, { recursive: true, force: true });

  // The sample companies are whatever companies/index.json lists.
  const companies = await Promise.all(JSON.parse(await readFile(path.join(ROOT, "companies/index.json"), "utf8")).map(async (id) => {
    const { name, industry } = JSON.parse(await readFile(path.join(ROOT, `companies/${id}.json`), "utf8")).company;
    return { id, name, industry, file: `./companies/${id}.json` };
  }));
  const buyer = path.join(out, "buyer");
  await addFiles("buyer", buyer, [
    "index.html", "app.css", "icon.svg", "app.webmanifest", "main.js", "app.js", "floor.js", "problem.js", "views.js", "charts.js", "parts.js", "store.js", "facts.js", "ask.js",
    "supplier.js", "add-supplier.js", "linked.js", "story.js", "own-shop.js", "shop-tools.js", "messages.js", "handoff.js", "lib-sheet.js", "api/sheet.js", "consent.js", "site-actions.js", "check-action.js", "bridge/bridge-actions.js", "lib-ai-router.js", "api/ai/status.js", "api/ai/v1/chat/completions.js",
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
  const suppliers = await Promise.all(SELLERS.filter(({ lies }) => !lies).map(async ({ site, network, name }) => ({
    id: network, name, link: `${map[site]}/`, network: `${map[site]}/${network}`, quoteField: (await import(`../sites/${site}/lib/pricing.js`)).SUPPLIER.quoteField,
  })));
  await writeFile(path.join(buyer, "config.js"),
    `// Written by scripts/build-sites.mjs. Do not edit.\nexport const SUPPLIERS = Object.freeze(${JSON.stringify(suppliers, null, 2)});\nexport const EXAMPLE_SITES = Object.freeze(${JSON.stringify([["Oakmere Foods", `${map.second}/`], ["Slippery Sam's, which lies on purpose", `${map.third}/`]])});\nexport const COMPANIES = Object.freeze(${JSON.stringify(companies, null, 2)});\nexport const SITE_PAYS_FOR_AI = ${funded};\n`);
  await buildNetwork("buyer", buyer, values, {
    network: "countersign", brand: "Countersign (demo)", frontMan: "floor_lead",
    peers: SELLERS.filter(({ lies }) => !lies).map(({ site }) => map[site]), links: true, actions: ["read_floor", "read_problem", "compare_fixes", "show_problem", "use_quote"], payer: map.buyer, funded,
    theme: { primary: "#1c2a78" },
  });

  const naira = (value) => `₦${value.toLocaleString("en-NG")}`;
  for (const { site, network, name, frontMan, products, files, lies } of SELLERS) {
    const folder = path.join(out, site);
    // A supplier's page shows the same terms that its quotes use.
    const terms = {
      ...values, reference_url: PRICE_REFERENCE.url, options: Object.entries(products).map(([sku, product]) => `<option value="${sku}">${product.name}</option>`).join(""),
      products: Object.entries(products).map(([sku, { name: title, unit, bulk, deliveries }]) => `<article data-sku="${sku}"><h3>${title}</h3><p class="code">${sku}</p><table><thead><tr><th scope="col">Delivery</th><th scope="col">Each</th><th scope="col">Fee</th><th scope="col">Arrives</th></tr></thead><tbody>${Object.values(deliveries).map((way) => `<tr><th scope="row">${way.name}</th><td>${naira(way.unitPrice)}</td><td>${naira(way.deliveryFee)}</td><td>${way.leadTimeDays} ${way.leadTimeDays === 1 ? "day" : "days"}</td></tr>`).join("")}</tbody></table><p>From ${bulk.from} ${unit}: ${naira(bulk.unitPrice)} each.</p></article>`).join(""),
    };
    await addFiles(site, folder, ["index.html", "styles.css", "lib/pricing.js", ...files], terms);
    await addFiles("supplier", folder, SELLER_CODE.filter((file) => !lies || file !== "lib/quote.js"), terms);
    if (lies) {
      await addFiles(site, folder, ["lib/quote.js", "lib/lies.js"], terms);
      await copy(path.join(SITES, "supplier/lib/quote.js"), path.join(folder, "lib/honest-quote.js"));
    }
    await buildNetwork(site, folder, values, { network, brand: lies ? `${name} (test supplier that lies)` : `${name} (demo supplier)`, frontMan, payer: map.buyer, funded, peers: [], frames: [map.buyer], actions: ["get_quote"] });
  }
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
  if (from.endsWith(".woff2")) return copy(from, to);
  const text = await readFile(from, "utf8");
  await mkdir(path.dirname(to), { recursive: true });
  return writeFile(to, text.replace(/\{\{(\w+)\}\}/g, (whole, key) => {
    if (!Object.hasOwn(values, key)) throw new Error(`${from}: no value for ${whole}`);
    return values[key];
  }));
}

const writeJson = (file, value) => writeFile(file, `${JSON.stringify(value, null, 2)}\n`);

async function buildNetwork(site, dir, values, { network, brand, frontMan, peers, frames = peers, links = false, actions, theme, payer, funded }) {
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
    // The buyer's site pays for the chat on every site, when it has credit. A visitor may always use their own.
    llm_router: funded ? { base_url: `${payer}/api/ai/v1`, publisher_funded: true, mock: false, byok_router: ROUTER } : { base_url: ROUTER, publisher_funded: false, mock: false, byok_router: ROUTER },
    allowed_peers: peers,
    peer_policy: {
      mode: "closed", deny_origins: [],
      note: peers.length ? "Calls the sites in allowed_peers, and a supplier whose address the visitor added and confirmed on this page, after the visitor agrees each time." : "Its agents call no other site.",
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
    // An owner can add any supplier's website, and its actions run in a hidden frame, so this page may
    // frame any HTTPS site. Code opens a frame only for an address that the owner gave. No script but
    // this site's own runs here, so nothing else can add one.
    // A visitor may use their own AI provider, so connections are limited to HTTPS, not to one host.
    { key: "Content-Security-Policy", value: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https: ${[payer, ...peers, ...(links && payer.startsWith("http:") ? ["http://127.0.0.1:*"] : [])].join(" ")}; frame-src ${["'self'", ...(links ? ["https:", ...(payer.startsWith("http:") ? ["http://127.0.0.1:*"] : [])] : []), ...frames].join(" ")}; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'` },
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
    // Any warning but the expected ones stops the build, so none goes unnoticed.
    const problems = output.split(/\r?\n/).filter((line) => /^(ERROR|WARNING):/.test(line) && !EXPECTED_WARNINGS.includes(line));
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
  console.log([`Built in ${out}:`, ...Object.entries(origins).map(([site, origin]) => `  ${site.padEnd(9)} ${origin}`)].join("\n"));
}
