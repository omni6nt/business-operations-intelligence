// Who may use POST /api/quote. The request goes through the same adapter as `npm run dev`.
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

import { runFunction } from "../../../scripts/local-function.mjs";
import handler from "../api/quote.js";

const BUYER = "https://buyer.example";
const SUPPLIER = "https://supplier.example";
const quote = { sku: "RICE-001", quantity: 30, deliveryType: "urgent" };
afterEach(() => { delete process.env.BUYER_ORIGIN; delete process.env.VERCEL_ENV; });

async function call({ origin, host = "supplier.example", method = "POST", body = quote, buyers = BUYER, production = true }) {
  if (buyers) process.env.BUYER_ORIGIN = buyers;
  if (production) process.env.VERCEL_ENV = "production";
  const server = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    await runFunction(handler, request, response, Buffer.concat(chunks).toString());
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    return await new Promise((resolve, reject) => {
      const request = http.request({ port: server.address().port, host: "127.0.0.1", method, path: "/api/quote",
        headers: { host, "content-type": "application/json", ...(origin ? { origin } : {}) } }, async (response) => {
        let text = "";
        for await (const chunk of response) text += chunk;
        resolve({ status: response.statusCode, cors: response.headers["access-control-allow-origin"], vary: response.headers.vary, body: text ? JSON.parse(text) : null });
      });
      request.on("error", reject);
      request.end(method === "POST" ? JSON.stringify(body) : undefined);
    });
  } finally {
    server.close();
  }
}

test("the supplier's own form works in production, with or without a buyer set", async () => {
  for (const buyers of [BUYER, null]) {
    const answer = await call({ origin: SUPPLIER, buyers });
    assert.equal(answer.status, 200);
    assert.equal(answer.body.quote.quantity, 30);
    assert.equal(answer.cors, undefined, "same-origin requests need no CORS header");
  }
});
test("the supplier's own form works in local development", async () => {
  for (const host of ["127.0.0.1:8202", "localhost:4000"]) {
    assert.equal((await call({ origin: `http://${host}`, host, production: false })).status, 200);
  }
});
test("a configured buyer is allowed by its exact origin", async () => {
  const answer = await call({ origin: BUYER });
  assert.deepEqual([answer.status, answer.cors, answer.vary], [200, BUYER, "Origin"]);
  const preflight = await call({ origin: BUYER, method: "OPTIONS" });
  assert.deepEqual([preflight.status, preflight.cors], [204, BUYER]);
});
test("every other origin is refused, and never gets a CORS header", async () => {
  const others = [
    "https://evil.example", "http://buyer.example", "https://buyer.example.evil.example", "https://sub.buyer.example",
    "http://supplier.example", "https://supplier.example:8443", "https://supplier.example.evil.example", "null",
  ];
  for (const origin of others) {
    for (const method of ["POST", "OPTIONS"]) {
      const answer = await call({ origin, method });
      assert.deepEqual([answer.status, answer.cors], [403, undefined], `${method} from ${origin}`);
      assert.equal(answer.body.quote, undefined);
    }
  }
});
test("with no buyer configured in production, only the supplier's own page is allowed", async () => {
  assert.equal((await call({ origin: BUYER, buyers: null })).status, 403);
  assert.equal((await call({ origin: "http://localhost:3000", buyers: null })).status, 403);
});
test("private or unknown fields are refused, even from an allowed origin", async () => {
  for (const origin of [SUPPLIER, BUYER]) {
    assert.equal((await call({ origin, body: { ...quote, budget: 1 } })).status, 400);
  }
});
