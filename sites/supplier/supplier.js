const form=document.querySelector("#quote-form");
const output=document.querySelector("#quote-result");
const money=value=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format(value);
form.addEventListener("submit",async event=>{
  event.preventDefault();
  const button=form.querySelector("button");
  button.disabled=true;button.textContent="Preparing quote…";
  output.textContent="Requesting a sample quotation from the supplier endpoint.";
  try{
    const quantity=Number(form.elements.quantity.value);
    const deliveryType=form.elements.deliveryType.value;
    const response=await fetch("/api/quote",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({sku:"RICE-001",quantity,deliveryType})});
    const result=await response.json();
    if(!response.ok||!result.ok) throw new Error(result.reason||"The supplier could not prepare a quotation.");
    const q=result.quote;
    output.textContent=`Quote ${q.quoteId}: ${q.quantity} bags at ${money(q.unitPrice)} each. Product subtotal ${money(q.subtotal)} + delivery ${money(q.deliveryFee)} = ${money(q.total)}. Estimated delivery: ${q.leadTimeDays} day(s). Valid until ${new Date(q.validUntil).toLocaleTimeString()}. This is a quote only; no order was placed.`;
  }catch(error){output.textContent=error.message;}
  finally{button.disabled=false;button.textContent="Generate quotation";}
});
