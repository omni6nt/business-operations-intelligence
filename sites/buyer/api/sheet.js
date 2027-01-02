// Passes one shared Google Sheet through to this site's own page.
import { readSheet } from "../lib-sheet.js";

export default async function handler(request, response) {
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "POST") return response.status(405).json({ ok: false, reason: "Use POST." });
  // Other sites cannot use it: a browser always says where a request comes from.
  if (request.headers["sec-fetch-site"] !== "same-origin") return response.status(403).json({ ok: false, reason: "Only this site's own page can read sheets." });
  const { status, body } = await readSheet(request.body);
  return response.status(status).json(body);
}
