// Pays for visitors' AI, so that nobody needs a key. Follows "Paying for visitors' model calls"
// in the official guide: fixed model, fixed size, per-visitor limit, no key from the browser.
//
// It uses, in this order: an Otari key, a Vercel AI Gateway key, or the project's own Vercel
// identity, which needs no stored secret. With none of them it says that AI is resting, and
// everything else on the site still works.
const MODEL = "alibaba/qwen3.8-flash";
const OTARI = "https://api.otari.ai/api/v1";
const GATEWAY = "https://ai-gateway.vercel.sh/v1";
const MOST_BYTES = 120_000;
const MOST_TOKENS = 900;
const WINDOW_MS = 10 * 60 * 1000;
const PER_VISITOR = 60;
const PER_INSTANCE = 1500;

/** Calls per visitor in this window. It lives in one server instance, so it slows abuse. The
 *  hard cap is the provider account's own credit, which has no card behind it. */
const calls = new Map();
let windowStart = 0;
let total = 0;

function overLimit(visitor, now) {
  if (now - windowStart > WINDOW_MS) { calls.clear(); total = 0; windowStart = now; }
  const used = (calls.get(visitor) ?? 0) + 1;
  calls.set(visitor, used);
  total += 1;
  return used > PER_VISITOR || total > PER_INSTANCE;
}
export function resetLimits() { calls.clear(); total = 0; windowStart = 0; }

/** Where to send a call, or null when nobody is paying. */
export function provider(headers, env) {
  if (env.OTARI_API_KEY) return { url: OTARI, key: env.OTARI_API_KEY };
  const key = env.AI_GATEWAY_API_KEY || headers["x-vercel-oidc-token"] || env.VERCEL_OIDC_TOKEN;
  return key ? { url: GATEWAY, key } : null;
}

export async function answerChat({ headers, body, origins, env, now = Date.now(), fetchImpl = fetch }) {
  const say = (status, text) => ({ status, text });
  // Browsers send Origin with every POST. This stops other sites, not scripts, so the limits below count.
  if (!origins.includes(headers.origin)) return say(403, "This AI is only for visitors of this site.");
  const paying = provider(headers, env);
  if (!paying) return say(503, "The AI is resting. The quick answers still work, and you can add your own key in the AI settings.");
  if (!body || !Array.isArray(body.messages) || body.messages.length === 0) return say(400, "The request has no messages.");
  if (JSON.stringify(body).length > MOST_BYTES) return say(413, "This conversation is too long. Start a new chat.");
  const visitor = String(headers["x-real-ip"] ?? headers["x-forwarded-for"] ?? "unknown").split(",")[0].trim();
  if (overLimit(visitor, now)) return say(429, "This site's free AI allowance is used up for now. The quick answers still work. Try again in ten minutes, or add your own key in the AI settings.");
  const reply = await fetchImpl(`${paying.url}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${paying.key}` },
    // Only these fields go on, so a visitor cannot choose a dearer model or a longer answer.
    body: JSON.stringify({ model: MODEL, messages: body.messages, stream: true, max_tokens: MOST_TOKENS, ...(Array.isArray(body.tools) && body.tools.length ? { tools: body.tools, tool_choice: "auto" } : {}) }),
  }).catch(() => null);
  if (!reply?.ok || !reply.body) {
    console.error("AI provider refused:", reply?.status ?? "no answer");
    return say(reply?.status === 429 ? 429 : 502, "The AI did not answer. The quick answers still work. Try again in a minute.");
  }
  return { status: 200, stream: reply.body };
}
