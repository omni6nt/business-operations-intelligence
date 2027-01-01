import { randomUUID } from "node:crypto";
import { createQuote } from "../lib/quote.js";

// Filled in by the build. BUYER_ORIGIN, when it is set, replaces it.
const BUYER = "{{origin_buyer}}";

function allowedOrigins() {
  const configured = (process.env.BUYER_ORIGIN || (BUYER.startsWith("http") ? BUYER : ""))
    .split(",").map(value => value.trim()).filter(Boolean);
  if (configured.length) return new Set(configured);
  if (process.env.VERCEL_ENV === "production") return new Set();
  return new Set([
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173"
  ]);
}

// The supplier's own page. Browsers send an Origin header with its form too, and page code
// cannot change that header or Host, so equal hosts mean the request came from this site.
function isOwnPage(origin, host) {
  let url;
  try { url = new URL(origin); } catch { return false; }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  return url.origin === origin && url.host === host && (url.protocol === "https:" || (local && url.protocol === "http:"));
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const origin = req.headers.origin;
  const allowed = allowedOrigins();
  res.setHeader("Vary", "Origin");
  if (origin && allowed.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  } else if (origin && !isOwnPage(origin, req.headers.host)) {
    return res.status(403).json({ ok: false, reason: "This origin is not authorised to request demo quotes." });
  }

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return res.status(405).json({ ok: false, reason: "Use POST to request a quotation." });
  }

  const body = req.body && typeof req.body === "object" ? req.body : {};
  const allowedKeys = new Set(["sku", "quantity", "deliveryType"]);
  if (Object.keys(body).some(key => !allowedKeys.has(key))) {
    return res.status(400).json({ ok: false, reason: "Only SKU, quantity and delivery type may be sent to this supplier." });
  }

  const result = createQuote(body, { id: `HW-${randomUUID().slice(0, 8).toUpperCase()}` });
  if (!result.ok) return res.status(result.status).json(result);
  return res.status(200).json(result);
}
