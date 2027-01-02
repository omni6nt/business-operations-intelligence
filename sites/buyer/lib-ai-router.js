// Pays for visitors' AI, so that nobody needs a key. Follows "Paying for visitors' model calls"
// in the official guide: fixed model, fixed size, per-visitor limit, no key from the browser.
//
// It uses, in this order: an Otari key, a Cloudflare account's free daily allowance, a Vercel AI Gateway key, or the project's own Vercel
// identity, which needs no stored secret. With none of them it says that AI is resting, and
// everything else on the site still works.
const MODEL = "alibaba/qwen3.8-flash";
/** Small models inside Cloudflare's free daily allowance, at similar prices. The first one answers. */
const CLOUDFLARE_MODELS = ["@cf/google/gemma-4-26b-a4b-it", "@cf/zai-org/glm-4.7-flash"];
const OTARI = "https://api.otari.ai/api/v1";
const OTARI_EU = "https://eu.api.otari.ai/api/v1";
const GATEWAY = "https://ai-gateway.vercel.sh/v1";
const MOST_BYTES = 120_000;
const MOST_TOKENS = 900;
const WINDOW_MS = 10 * 60 * 1000;
/** One question takes about eight calls. */
const PER_VISITOR = 150;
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
  // Otari keeps its regions apart, and a key says which one it belongs to.
  const otari = env.OTARI_API_KEY?.trim();
  if (otari) return { url: otari.startsWith("otk_v1_eu_") ? OTARI_EU : OTARI, key: otari };
  const account = env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const token = env.CLOUDFLARE_API_TOKEN?.trim();
  if (token && /^[0-9a-f]{32}$/.test(account ?? "")) return { url: `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1`, key: token, models: CLOUDFLARE_MODELS };
  const key = env.AI_GATEWAY_API_KEY || headers["x-vercel-oidc-token"] || env.VERCEL_OIDC_TOKEN;
  return key ? { url: GATEWAY, key } : null;
}

/** Whether the chat can answer now. Vercel gives every project an identity, but it only pays once
 *  the account has credit, so having one is not enough to promise an answer. */
export async function canAnswer(headers, env, fetchImpl = fetch) {
  const paying = provider(headers, env);
  if (!paying) return false;
  if (paying.url !== GATEWAY) return true;
  const reply = await fetchImpl(`${GATEWAY}/credits`, { headers: { authorization: `Bearer ${paying.key}` }, signal: AbortSignal.timeout(5000) }).catch(() => null);
  const credit = reply?.ok ? await reply.json().catch(() => null) : null;
  return Number(credit?.balance) > 0;
}

/** The agents' instructions say this of a tool that must run before they answer. */
const READ_FIRST = "Always do this first";
/** Small models sometimes answer without reading the records. Until a tool has run, such an agent must call one. */
function mustRead({ messages, tools }) {
  const asked = messages.findLastIndex(({ role }) => role === "user");
  return Boolean(tools?.length) && messages.some(({ role, content }) => role === "system" && String(content).includes(READ_FIRST)) && !messages.slice(asked + 1).some(({ role }) => role === "tool");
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
  const send = (toolChoice) => fetchImpl(`${paying.url}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${paying.key}` },
    // Only these fields go on, so a visitor cannot choose a dearer model or a longer answer.
    // Without "thinking", a small model answers faster and does not spend its whole length on it.
    body: JSON.stringify({ model: paying.models ? paying.models.find((name) => name === body.model) ?? paying.models[0] : MODEL, ...(paying.models ? { chat_template_kwargs: { enable_thinking: false } } : {}), messages: body.messages, stream: true, max_tokens: MOST_TOKENS, ...(Array.isArray(body.tools) && body.tools.length ? { tools: body.tools, tool_choice: toolChoice } : {}) }),
  }).catch(() => null);
  const required = mustRead(body);
  let reply = await send(required ? "required" : "auto");
  // Not every provider accepts "required".
  if (required && [400, 422].includes(reply?.status)) reply = await send("auto");
  if (!reply?.ok || !reply.body) {
    console.error("AI provider refused:", reply?.status ?? "no answer");
    return say(reply?.status === 429 ? 429 : 502, reply?.status === 429 ? "The free AI is busy, or used up for today. The quick answers still work." : "The AI did not answer. The quick answers still work. Try again in a minute.");
  }
  return { status: 200, stream: reply.body };
}
