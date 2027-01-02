import assert from "node:assert/strict";
import { test } from "node:test";
import { readSheet } from "../../sites/buyer/lib-sheet.js";

const id = "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms";
const reply = (status, headers = {}, text = "") => new Response(status >= 300 && status < 400 ? null : text, { status, headers });
async function read(replies, body = { id, gid: "7" }) {
  const asked = [];
  const answer = await readSheet(body, { fetchImpl: async (url) => { asked.push(String(url)); return replies[asked.length - 1]; } });
  return { ...answer, asked };
}

test("a shared sheet comes back as text, through Google's own redirect", async () => {
  const { status, body, asked } = await read([reply(307, { location: "https://doc-0k-sheets.googleusercontent.com/export/x" }), reply(200, { "content-type": "text/csv; charset=utf-8" }, "Product,In stock")]);
  assert.deepEqual([status, body], [200, { ok: true, text: "Product,In stock" }]);
  assert.equal(asked[0], `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=7`);
});
test("a private sheet, and any other address, is never followed", async () => {
  for (const location of ["https://accounts.google.com/ServiceLogin", "http://docs.google.com/x", "https://evil.example/", "https://googleusercontent.com.evil.example/", "http://169.254.169.254/"]) {
    const { status, body, asked } = await read([reply(302, { location })]);
    assert.equal(status, 403);
    assert.match(body.reason, /Anyone with the link/);
    assert.equal(asked.length, 1);
  }
  assert.equal((await read([reply(200, { "content-type": "text/html" }, "<html>")])).status, 403);
});
test("only a sheet's id is accepted", async () => {
  for (const body of [null, {}, { id: "short" }, { id: `${id}/../x` }, { id, gid: "a" }]) {
    const { status, asked } = await read([], body);
    assert.deepEqual([status, asked], [400, []]);
  }
  assert.equal((await read([reply(200, { "content-type": "text/csv" }, "x".repeat(200_001))])).status, 413);
});
