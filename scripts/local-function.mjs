// Runs a Vercel-style function, such as api/quote.js, on Node's own HTTP server. For local
// development and tests only.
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
    end: (text) => { response.end(text); return res; },
  });
  await handler({ method: request.method, headers: request.headers, body }, res);
}
