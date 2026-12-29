// Builds both sites and serves them on this computer, quotation endpoint included.
//
//   npm run dev
//
// The two sites use different host names, so the browser treats them as separate websites.
import { readFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { buildSites } from "./build-sites.mjs";
import { runFunction } from "./local-function.mjs";

const origins = { buyer: "http://localhost:8201", supplier: "http://127.0.0.1:8202" };
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".woff2": "font/woff2" };

const { out } = await buildSites({ out: path.resolve("dist-local"), origins });
process.env.BUYER_ORIGIN = origins.buyer;

for (const [site, origin] of Object.entries(origins)) {
  const folder = path.join(out, site);
  const { headers } = JSON.parse(await readFile(path.join(folder, "vercel.json"), "utf8"));
  const rules = headers.map(({ source, headers: sent }) => ({ matches: new RegExp(`^${source}$`), sent }));
  const quote = site === "supplier" ? (await import(pathToFileURL(path.join(folder, "api/quote.js")).href)).default : null;
  http.createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, origin).pathname).replace(/\/$/, "/index.html");
      if (quote && pathname === "/api/quote") {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        return await runFunction(quote, request, response, Buffer.concat(chunks).toString());
      }
      const file = path.join(folder, pathname);
      const body = file.startsWith(folder + path.sep) ? await readFile(file).catch(() => null) : null;
      for (const { matches, sent } of rules) if (matches.test(pathname)) for (const { key, value } of sent) response.setHeader(key, value);
      response.writeHead(body ? 200 : 404, { "content-type": TYPES[path.extname(file)] ?? "text/plain", "cache-control": "no-store" });
      response.end(body ?? "Not found");
    } catch (error) {
      response.destroy(error);
    }
  }).listen(Number(new URL(origin).port), "127.0.0.1", () => console.log(`${site.padEnd(9)} ${origin}`));
}
console.log("Press Ctrl+C to stop.");
