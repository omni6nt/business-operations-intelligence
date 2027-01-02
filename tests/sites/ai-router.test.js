// The function that pays for visitors' AI.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answerChat, canAnswer, provider, resetLimits } from "../../sites/buyer/lib-ai-router.js";

const SITE = "https://countersign.example";
const body = { model: "anything/expensive", messages: [{ role: "user", content: "Hello" }], stream: true, max_tokens: 99999, temperature: 2 };
beforeEach(resetLimits);
async function call(change = {}) {
  const sent = [];
  const answer = await answerChat({ headers: { origin: SITE, "x-real-ip": "1.1.1.1", authorization: "Bearer visitor" }, body, origins: [SITE], env: { AI_GATEWAY_API_KEY: "site-key" },
    fetchImpl: async (url, options) => { sent.push({ url, options }); return change.reply ?? { ok: true, status: 200, body: "stream" }; }, ...change });
  return { answer, sent };
}
test("the model, length and key are the site's, whatever the browser asks for", async () => {
  const { answer, sent } = await call();
  assert.deepEqual(answer, { status: 200, stream: "stream" });
  const forwarded = JSON.parse(sent[0].options.body);
  assert.deepEqual(Object.keys(forwarded).sort(), ["max_tokens", "messages", "model", "stream"]);
  assert.deepEqual([forwarded.model, forwarded.max_tokens, sent[0].options.headers.authorization], ["alibaba/qwen3.8-flash", 900, "Bearer site-key"]);
});
test("it uses an Otari key first, then a gateway key, then the project's own identity", () => {
  assert.match(provider({}, { OTARI_API_KEY: "a", AI_GATEWAY_API_KEY: "b" }).url, /otari/);
  assert.equal(provider({ "x-vercel-oidc-token": "c" }, { AI_GATEWAY_API_KEY: "b" }).key, "b");
  assert.equal(provider({ "x-vercel-oidc-token": "c" }, {}).key, "c");
  assert.equal(provider({}, {}), null);
});
test("other sites, empty and oversized requests are refused before anything is paid for", async () => {
  for (const [change, status] of [[{ headers: { origin: "https://evil.example" } }, 403], [{ headers: {} }, 403], [{ env: {} }, 503], [{ body: null }, 400], [{ body: { messages: [] } }, 400], [{ body: { messages: [{ role: "user", content: "x".repeat(130_000) }] } }, 413]]) {
    const { answer, sent } = await call(change);
    assert.deepEqual([answer.status, sent.length], [status, 0]);
    assert.ok(!/key|token/i.test(answer.text.replace("your own key", "")));
  }
});
test("one visitor cannot use up the allowance, and it comes back", async () => {
  const now = 1_000_000_000;
  for (let index = 0; index < 60; index += 1) assert.equal((await call({ now })).answer.status, 200);
  assert.equal((await call({ now })).answer.status, 429);
  assert.equal((await call({ now, headers: { origin: SITE, "x-real-ip": "2.2.2.2" } })).answer.status, 200);
  assert.equal((await call({ now: now + 601_000 })).answer.status, 200);
});
test("a provider that refuses gives a plain message with none of its details", async () => {
  const { answer } = await call({ reply: { ok: false, status: 402, body: "secret account detail" } });
  assert.equal(answer.status, 502);
  assert.ok(!answer.text.includes("secret"));
});
test("an Otari key goes to the region it belongs to", () => {
  assert.equal(provider({}, { OTARI_API_KEY: "otk_v1_eu_abc" }).url, "https://eu.api.otari.ai/api/v1");
  assert.equal(provider({}, { OTARI_API_KEY: " otk_v1_abc\n" }).url, "https://api.otari.ai/api/v1");
  assert.equal(provider({}, { OTARI_API_KEY: " otk_v1_abc\n" }).key, "otk_v1_abc");
});
test("the chat only says it is ready when somebody can pay for it", async () => {
  const identity = { "x-vercel-oidc-token": "c" };
  const credit = (balance, ok = true) => async () => ({ ok, json: async () => ({ balance }) });
  assert.equal(await canAnswer({}, {}), false);
  assert.equal(await canAnswer({}, { OTARI_API_KEY: "otk_v1_a" }), true);
  assert.equal(await canAnswer(identity, {}, credit("4.20")), true);
  assert.equal(await canAnswer(identity, {}, credit("0")), false);
  assert.equal(await canAnswer(identity, {}, credit("5", false)), false);
  assert.equal(await canAnswer(identity, {}, async () => { throw new Error("offline"); }), false);
});
test("a Cloudflare account pays with its own model, and only when both parts are there", async () => {
  const env = { CLOUDFLARE_ACCOUNT_ID: "a".repeat(32), CLOUDFLARE_API_TOKEN: "token" };
  const paying = provider({}, env);
  assert.equal(paying.url, `https://api.cloudflare.com/client/v4/accounts/${"a".repeat(32)}/ai/v1`);
  const choice = async (model) => JSON.parse((await call({ env, body: { ...body, model } })).sent[0].options.body);
  assert.equal((await choice("@cf/openai/gpt-oss-120b")).model, paying.models[0]);
  assert.equal((await choice(paying.models[1])).model, paying.models[1]);
  assert.deepEqual((await choice("any")).chat_template_kwargs, { enable_thinking: false });
  assert.equal(provider({}, { ...env, CLOUDFLARE_ACCOUNT_ID: "../evil" }), null);
  assert.equal(provider({}, { CLOUDFLARE_API_TOKEN: "token" }), null);
  assert.equal(await canAnswer({}, env), true);
});
