import test from "node:test";
import assert from "node:assert/strict";
import { createQuote } from "../lib/quote.js";

test("urgent quote calculates subtotal, delivery and total from supplier-owned prices",()=>{
  const result=createQuote({sku:"RICE-001",quantity:30,deliveryType:"urgent"},{now:new Date("2026-12-29T12:00:00Z"),id:"HW-TEST"});
  assert.equal(result.ok,true);
  assert.equal(result.quote.subtotal,1188000);
  assert.equal(result.quote.deliveryFee,18000);
  assert.equal(result.quote.total,1206000);
  assert.equal(result.quote.leadTimeDays,1);
  assert.equal(result.quote.orderPlaced,false);
  assert.equal(result.quote.synthetic,true);
});
test("larger orders get the supplier's bulk price, with standard terms",()=>{
  const result=createQuote({sku:"RICE-001",quantity:60,deliveryType:"standard"});
  assert.equal(result.quote.subtotal,2328000);
  assert.equal(result.quote.deliveryFee,8000);
  assert.equal(result.quote.total,2336000);
  assert.equal(result.quote.leadTimeDays,4);
});
test("packaging film has its own price, deliveries and largest quantity",()=>{
  assert.deepEqual([createQuote({sku:"FILM-002",quantity:20,deliveryType:"express"}).quote.total,createQuote({sku:"FILM-002",quantity:25,deliveryType:"express"}).quote.unitPrice],[1255000,57500]);
  assert.equal(createQuote({sku:"FILM-002",quantity:20,deliveryType:"urgent"}).ok,false);
  assert.equal(createQuote({sku:"FILM-002",quantity:201,deliveryType:"road"}).ok,false);
});
test("odd product codes and deliveries are refused",()=>{
  for(const sku of ["__proto__","toString",null,7]) assert.equal(createQuote({sku,quantity:2,deliveryType:"urgent"}).ok,false);
  assert.equal(createQuote({sku:"RICE-001",quantity:2,deliveryType:"constructor"}).ok,false);
});
test("unknown products are refused",()=>assert.equal(createQuote({sku:"UNKNOWN",quantity:2,deliveryType:"urgent"}).status,404));
test("fractional, zero and excessive quantities are refused",()=>{
  for(const quantity of [0,1.5,501,-1]) assert.equal(createQuote({sku:"RICE-001",quantity,deliveryType:"urgent"}).ok,false);
});
test("unknown delivery type is refused",()=>assert.equal(createQuote({sku:"RICE-001",quantity:10,deliveryType:"overnight"}).ok,false));
test("quote expires ten minutes after creation",()=>{
  const result=createQuote({sku:"RICE-001",quantity:1,deliveryType:"urgent"},{now:new Date("2026-12-29T12:00:00Z")});
  assert.equal(result.quote.validUntil,"2026-12-29T12:10:00.000Z");
});

test("every reference reads back as its own order line, and a mistyped one is refused", async () => {
  const { createDeliveryNote, referenceFor } = await import("../lib/quote.js");
  for (const [sku, { deliveries }] of Object.entries((await import("../lib/pricing.js")).PRODUCTS)) for (const deliveryType of Object.keys(deliveries)) for (const quantity of [1, 40, 200]) {
    const quoteId = referenceFor({ sku, quantity, deliveryType });
    const { ok, note } = createDeliveryNote({ quoteId });
    assert.deepEqual([ok, note?.sku, note?.quantity, note?.quoteId], [true, sku, quantity, quoteId]);
    assert.equal(createDeliveryNote({ quoteId: quoteId.replace(`${quantity}-`, `${quantity + 1}-`) }).ok, false);
  }
  for (const quoteId of [undefined, "", "HW-1", "HW-RU999-AAAAA", "<b>"]) assert.equal(createDeliveryNote({ quoteId }).ok, false);
});
