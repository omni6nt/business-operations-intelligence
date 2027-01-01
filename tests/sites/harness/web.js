// One HTTPS server that plays every site and the model provider, told apart by host name.
// Chrome is started so that these are the only hosts that exist.
import { readFile } from "node:fs/promises";
import https from "node:https";
import path from "node:path";

import { findFunction, runFunction } from "../../../scripts/local-function.mjs";
import { makeCertificate } from "./certificate.js";

export const MODEL_HOST = "api.otari.ai";
export const SITE_ROUTER = "/api/ai/v1/chat/completions";

const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml" };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

export class TestWeb {
  /** @param sites Folder by host name. */
  constructor(sites) {
    this.sites = sites;
    this.model = null;
    this.requests = [];
    this.overrides = new Map();
  }

  async start() {
    const { cert, key, fingerprint } = makeCertificate();
    this.fingerprint = fingerprint;
    this.server = https.createServer({ cert, key }, (request, response) => {
      this.answer(request, response).catch((error) => response.destroy(error));
    });
    await new Promise((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    this.port = this.server.address().port;
    // Send exactly the headers that each site's vercel.json asks for.
    this.rules = {};
    for (const [host, folder] of Object.entries(this.sites)) {
      const { headers } = JSON.parse(await readFile(path.join(folder, "vercel.json"), "utf8"));
      this.rules[host] = headers.map(({ source, headers: sent }) => ({ matches: new RegExp(`^${source}$`), sent }));
    }
    return this;
  }

  stop() {
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(resolve));
  }

  reset(model) {
    this.model = model;
    this.requests = [];
    this.overrides.clear();
  }

  /**
   * Serve something else at one address: text, (text) => text, or {status, headers, body}.
   * Functions given for the same address all apply, in order.
   */
  override(url, value) {
    const earlier = this.overrides.get(url);
    const both = typeof value === "function" && typeof earlier === "function";
    this.overrides.set(url, both ? (text) => value(earlier(text)) : value);
  }

  to(host) {
    return this.requests.filter((request) => request.host === host);
  }

  async answer(request, response) {
    const host = request.headers.host.replace(/:\d+$/, "");
    const pathname = decodeURIComponent(new URL(request.url, "https://x").pathname).replace(/\/$/, "/index.html");
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    this.requests.push({ host, path: pathname, method: request.method, headers: request.headers, url: request.url, body });

    // The model plays the provider, whether the site or the visitor is paying.
    if (host === MODEL_HOST || (this.model && pathname === SITE_ROUTER)) {
      return this.answerAsModel(request, response, pathname, body);
    }
    const handler = this.sites[host] && !this.overrides.has(`https://${host}${pathname}`) ? await findFunction(this.sites[host], pathname) : null;
    if (handler) return runFunction(handler, request, response, body);
    if (pathname.endsWith(".woff2") && this.sites[host]) {
      response.writeHead(200, { "content-type": "font/woff2" });
      return response.end(await readFile(path.join(this.sites[host], pathname)));
    }
    let text = null;
    if (this.sites[host] && !pathname.includes("..")) {
      text = await readFile(path.join(this.sites[host], pathname), "utf8").catch(() => null);
    }
    const override = this.overrides.get(`https://${host}${pathname}`);
    if (typeof override === "object") {
      response.writeHead(override.status ?? 200, { ...CORS, ...override.headers });
      return response.end(override.body ?? "");
    }
    if (override !== undefined) {
      text = typeof override === "function" ? override(text) : override;
    }
    response.writeHead(text === null ? 404 : 200, {
      "content-type": TYPES[path.extname(pathname)] ?? "text/plain",
      "cache-control": "no-store",
      ...Object.fromEntries((this.rules[host] ?? []).filter(({ matches }) => matches.test(pathname))
        .flatMap(({ sent }) => sent.map(({ key, value }) => [key, value]))),
    });
    response.end(text ?? "Not found");
  }

  answerAsModel(request, response, pathname, body) {
    if (request.method === "OPTIONS") {
      response.writeHead(204, CORS);
      return response.end();
    }
    if (!pathname.endsWith("/chat/completions")) {
      response.writeHead(200, { ...CORS, "content-type": "application/json" });
      return response.end(JSON.stringify({ data: [{ id: "alibaba/qwen3.8-flash" }] }));
    }
    const { calls, text } = this.model.reply(JSON.parse(body));
    const delta = calls
      ? {
          role: "assistant",
          tool_calls: calls.map(([name, args], index) => ({
            index, id: `call_${this.requests.length}_${index}`, type: "function",
            function: { name, arguments: JSON.stringify(args) },
          })),
        }
      : { role: "assistant", content: text };
    const event = (choice) => `data: ${JSON.stringify({ id: "test", object: "chat.completion.chunk", created: 1, model: "test", choices: [{ index: 0, ...choice }] })}\n\n`;
    response.writeHead(200, { ...CORS, "content-type": "text/event-stream" });
    response.end(`${event({ delta, finish_reason: null })}${event({ delta: {}, finish_reason: calls ? "tool_calls" : "stop" })}data: [DONE]\n\n`);
  }
}
