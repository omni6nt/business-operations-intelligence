const ALLOWED_DELIVERY_TYPES=new Set(["urgent","standard"]);
function assertSupplierOrigin(value){
  let url;
  try{url=new URL(value);}catch{throw new TypeError("A valid supplier website URL is required.");}
  const local=["localhost","127.0.0.1","[::1]"].includes(url.hostname);
  if(url.protocol!=="https:"&&!(local&&url.protocol==="http:")) throw new TypeError("Supplier requests require HTTPS outside local development.");
  if(url.username||url.password) throw new TypeError("Supplier URL must not contain credentials.");
  return url.origin;
}
export async function requestSupplierQuote({supplierOrigin,sku,quantity,deliveryType,approved=false,fetchImpl=fetch}){
  if(approved!==true) throw new Error("Supplier contact requires the owner's explicit approval.");
  const origin=assertSupplierOrigin(supplierOrigin);
  if(typeof sku!=="string"||sku.length>40) throw new TypeError("A valid product SKU is required.");
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>500) throw new RangeError("Quantity must be a whole number between 1 and 500.");
  if(!ALLOWED_DELIVERY_TYPES.has(deliveryType)) throw new TypeError("Delivery type must be urgent or standard.");
  const response=await fetchImpl(`${origin}/api/quote`,{
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({sku,quantity,deliveryType})
  });
  const payload=await response.json();
  if(!response.ok||payload?.ok!==true) throw new Error(payload?.reason||"Supplier quote request failed.");
  return checkSupplierQuote(payload.quote,{sku,quantity,deliveryType});
}

// Every quote passes this check, whether it came from the HTTP endpoint or from the supplier's agent.
export function checkSupplierQuote(q,{sku,quantity,deliveryType}) {
  if(!q||q.sku!==sku||q.quantity!==quantity||q.deliveryType!==deliveryType||q.currency!=="NGN"||q.orderPlaced!==false||q.synthetic!==true) {
    throw new Error("Supplier returned a quote that does not match the approved request.");
  }
  for(const key of ["unitPrice","subtotal","deliveryFee","total","leadTimeDays"]) {
    if(!Number.isFinite(q[key])||q[key]<0) throw new Error(`Supplier quote contains an invalid ${key}.`);
  }
  if(q.unitPrice<=0||q.leadTimeDays<=0) throw new Error("Supplier quote contains an invalid price or lead time.");
  if(q.subtotal!==q.unitPrice*quantity||q.total!==q.subtotal+q.deliveryFee) throw new Error("Supplier quote totals do not reconcile.");
  if(typeof q.quoteId!=="string"||typeof q.validUntil!=="string"||Number.isNaN(Date.parse(q.validUntil))) throw new Error("Supplier quote is missing its identity or expiry.");
  if(Date.parse(q.validUntil)<=Date.now()) throw new Error("Supplier quote has expired. Request a fresh quotation.");
  // Nobody holds a price for longer than this in the demonstration, so treat it as a fault.
  if(Date.parse(q.validUntil)>Date.now()+24*60*60*1000) throw new Error("Supplier quote has an implausible expiry.");
  if(!/^[A-Za-z0-9-]{1,40}$/.test(q.quoteId)) throw new Error("Supplier quote has an invalid reference.");
  return q;
}

export function assessQuoteAgainstFinance(quote, finance) {
  if(!quote||!Number.isFinite(quote.total)||quote.total<0) throw new TypeError("A valid supplier quote is required.");
  if(!finance||!Number.isFinite(finance.available_cash_for_replenishment)||!Number.isFinite(finance.approved_procurement_budget)) {
    throw new TypeError("Valid local finance limits are required.");
  }
  const affordableByCash=quote.total<=finance.available_cash_for_replenishment;
  const withinBudget=quote.total<=finance.approved_procurement_budget;
  return {total:quote.total,affordableByCash,withinBudget,eligible:affordableByCash&&withinBudget};
}
