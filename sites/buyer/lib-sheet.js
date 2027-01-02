// Fetches one shared Google Sheet as plain text, because Google does not let a page do it directly.
// It can reach nothing else, and keeps no copy.
const MOST_BYTES = 200_000;
const allowed = ({ protocol, hostname }) => protocol === "https:" && (hostname === "docs.google.com" || hostname.endsWith(".googleusercontent.com"));
const NOT_SHARED = "Google did not open that sheet. In Google Sheets, press Share, and set General access to \"Anyone with the link\".";

/** @returns {Promise<{ status: number, body: { ok: boolean, text?: string, reason?: string } }>} */
export async function readSheet(body, { fetchImpl = fetch } = {}) {
  const { id, gid = "0" } = body ?? {};
  if (!/^[\w-]{20,100}$/.test(id ?? "") || !/^\d{1,12}$/.test(gid)) return refuse(400, "That is not a link to a Google Sheet.");
  let url = new URL(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`);
  for (let hop = 0; hop < 4; hop += 1) {
    const reply = await fetchImpl(url, { redirect: "manual", signal: AbortSignal.timeout(12_000) }).catch(() => null);
    if (!reply) return refuse(502, "Google did not answer. Try again in a minute.");
    if (reply.status >= 300 && reply.status < 400) {
      url = new URL(reply.headers.get("location") ?? "", url);
      // A sheet that is not shared leads to Google's sign-in page.
      if (!allowed(url)) return refuse(403, NOT_SHARED);
      continue;
    }
    if (reply.status === 429) return refuse(429, "Google is busy. Try again in a few minutes.");
    if (!reply.ok || !/^text\/csv\b/.test(reply.headers.get("content-type") ?? "")) return refuse(403, NOT_SHARED);
    const text = await reply.text();
    return text.length > MOST_BYTES ? refuse(413, "That sheet is too large. Keep only the stock list on its own tab.") : { status: 200, body: { ok: true, text } };
  }
  return refuse(502, "Google did not open that sheet. Try again in a minute.");
}
const refuse = (status, reason) => ({ status, body: { ok: false, reason } });
