import test from "node:test";
import assert from "node:assert/strict";
import {requestSupplierQuote} from "./supplier-client.js";
const origin="https://supplier.example";
const validQuote={quoteId:"HW-123",supplier:"Harbour Wholesale (fictional)",sku:"RICE-001",productName:"25 kg bag of rice",quantity:30,deliveryType:"urgent",currency:"NGN",unitPrice:3200,subtotal:96000,deliveryFee:18000,total:114000,leadTimeDays:1,validUntil:"2026-12-29T12:10:00.000Z",synthetic:true,orderPlaced:false};
test("buyer sends only SKU, quantity and delivery type; never cash or budget",async()=>{
  let sent;
  const quote=await requestSupplierQuote({supplierOrigin:origin,sku:"RICE-001",quantity:30,deliveryType:"urgent",approved:true,fetchImpl:async(url,options)=>{sent={url,body:JSON.parse(options.body)};return{ok:true,json:async()=>({ok:true,quote:validQuote})};}});
  assert.deepEqual(sent.body,{sku:"RICE-001",quantity:30,deliveryType:"urgent"});
  assert.equal("cash" in sent.body,false);
  assert.equal("available_cash" in sent.body,false);
  assert.equal("budget" in sent.body,false);
  assert.equal(quote.total,114000);
});
test("buyer refuses to contact supplier without owner approval",async()=>{
  let called=false;
  await assert.rejects(()=>requestSupplierQuote({supplierOrigin:origin,sku:"RICE-001",quantity:30,deliveryType:"urgent",fetchImpl:async()=>{called=true;}}),/explicit approval/);
  assert.equal(called,false);
});
test("non-HTTPS supplier origins are rejected outside localhost",async()=>{
  await assert.rejects(()=>requestSupplierQuote({supplierOrigin:"http://supplier.example",sku:"RICE-001",quantity:1,deliveryType:"urgent",approved:true}),/HTTPS/);
});
test("invalid quantity and delivery choices are rejected before network call",async()=>{
  const fetchImpl=async()=>{throw new Error("must not call");};
  await assert.rejects(()=>requestSupplierQuote({supplierOrigin:origin,sku:"RICE-001",quantity:1.2,deliveryType:"urgent",approved:true,fetchImpl}),/whole number/);
  await assert.rejects(()=>requestSupplierQuote({supplierOrigin:origin,sku:"RICE-001",quantity:2,deliveryType:"express",approved:true,fetchImpl}),/Delivery type/);
});
test("buyer rejects a supplier response with mismatched quantity",async()=>{
  const mismatch={...validQuote,quantity:60};
  await assert.rejects(()=>requestSupplierQuote({supplierOrigin:origin,sku:"RICE-001",quantity:30,deliveryType:"urgent",approved:true,fetchImpl:async()=>({ok:true,json:async()=>({ok:true,quote:mismatch})})}),/does not match/);
});
test("buyer rejects arithmetic tampering in supplier quote",async()=>{
  const tampered={...validQuote,total:1};
  await assert.rejects(()=>requestSupplierQuote({supplierOrigin:origin,sku:"RICE-001",quantity:30,deliveryType:"urgent",approved:true,fetchImpl:async()=>({ok:true,json:async()=>({ok:true,quote:tampered})})}),/do not reconcile/);
});
