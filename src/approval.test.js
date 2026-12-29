import test from "node:test";
import assert from "node:assert/strict";
import { approveRequest, useApproval } from "./approval.js";

const networkUrl = "https://supplier.example/harbour_wholesale";
const request = { sku: "RICE-001", quantity: 30, deliveryType: "urgent" };
const asked = { networkUrl, request };

test("an approval covers its exact request once", () => {
  const approval = approveRequest(asked);
  useApproval(approval, asked);
  assert.throws(() => useApproval(approval, asked), /explicit approval/);
});
test("an approval covers no other supplier, product, quantity or delivery type", () => {
  const others = [
    { networkUrl: "https://other.example/harbour_wholesale", request },
    ...[{ sku: "RICE-002" }, { quantity: 31 }, { deliveryType: "standard" }].map((change) => ({ networkUrl, request: { ...request, ...change } })),
  ];
  for (const other of others) assert.throws(() => useApproval(approveRequest(asked), other), /different request/);
});
test("nothing else counts as an approval", () => {
  for (const fake of [undefined, null, true, "yes", { ...approveRequest(asked) }]) {
    assert.throws(() => useApproval(fake, asked), /explicit approval/);
  }
});
test("changing the request after approval does not change what was approved", () => {
  const mutable = { ...request };
  const approval = approveRequest({ networkUrl, request: mutable });
  mutable.quantity = 500;
  assert.throws(() => useApproval(approval, { networkUrl, request: mutable }), /different request/);
});
test("an approval lapses after two minutes", () => {
  const approval = approveRequest(asked, 0);
  assert.throws(() => useApproval(approval, asked, 121_000), /expired/);
});
