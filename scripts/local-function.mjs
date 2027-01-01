// Runs a Vercel-style function, such as api/quote.js, on Node's own HTTP server. For local
// development and tests only.
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** The function behind an address such as /api/quote, or null. */
export async function findFunction(folder, pathname) {
  if (!/^\/api\/[a-z0-9/-]+$/.test(pathname)) return null;
  const file = path.join(folder, `${pathname}.js`);
  return existsSync(file) ? (await import(pathToFileURL(file).href)).default : null;
}

export async function runFunction(handler, request, response, bodyText) {
  let body;
  if (bodyText && /^application\/json\b/.test(request.headers["content-type"] ?? "")) {
    try {
      body = JSON.parse(bodyText);
    } catch {
      response.writeHead(400, { "content-type": "application/json" });
      return response.end('{"ok":false,"reason":"Invalid JSON"}');
    }
  }
  const res = Object.assign(Object.create(response), {
    setHeader: (name, value) => { response.setHeader(name, value); return res; },
    status: (code) => { response.statusCode = code; return res; },
    json: (value) => { response.setHeader("Content-Type", "application/json; charset=utf-8"); response.end(JSON.stringify(value)); return res; },
    send: (text) => { response.end(text); return res; },
    writeHead: (code, headers) => { response.writeHead(code, headers); return res; },
    write: (part) => response.write(part),
    end: (text) => { response.end(text); return res; },
  });
  await handler({ method: request.method, headers: request.headers, body }, res);
}
