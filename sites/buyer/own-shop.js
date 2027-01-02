// "Use your own stock list": paste a table from a spreadsheet and see what needs attention.
import { toast, useOwnCompany } from "./app.js";
import { companyFromTable, EXAMPLE } from "./lib/stock-list.js";
import { button, field, h, valuesOf } from "./parts.js";

/** This device's offset from UTC, such as "+01:00". */
function zone() {
  const minutes = -new Date().getTimezoneOffset();
  const two = (number) => String(number).padStart(2, "0");
  return `${minutes < 0 ? "-" : "+"}${two(Math.floor(Math.abs(minutes) / 60))}:${two(Math.abs(minutes) % 60)}`;
}

export function openOwnShop() {
  const problems = h("div", { class: "problems", role: "alert" });
  const table = h("textarea", { name: "table", rows: "7", wrap: "off", spellcheck: "false", required: true, "aria-describedby": "own-help" });
  table.value = EXAMPLE;
  const form = h("form", { onsubmit: async (event) => {
    event.preventDefault();
    const { name, currency, cash, cover, table: text } = valuesOf(form);
    const made = companyFromTable(text, { name, currency: currency.trim().toUpperCase(), cash: Number(cash), cover: Number(cover) }, { now: Date.now(), zone: zone() });
    if (!made.ok) return problems.replaceChildren(h("strong", {}, "Nothing was loaded yet."), h("ul", {}, made.problems.map((problem) => h("li", {}, problem))));
    try { await useOwnCompany(made.sample); } catch (error) { return problems.replaceChildren(error.message); }
    dialog.close();
    return toast(`${made.products} ${made.products === 1 ? "product" : "products"} checked, from ${made.days} days of sales.`);
  } },
  h("p", { id: "own-help" }, "Copy your table from Excel or Google Sheets and paste it over this example. The day columns are what you sold each day, oldest first, ending with yesterday. Leave a day empty if nobody wrote it down."),
  table,
  h("div", { class: "four" }, field("Business name", "name", { value: "My shop" }), field("Currency", "currency", { value: "NGN", maxlength: "3", pattern: "[A-Za-z]{3}" }),
    field("Money you can spend", "cash", { type: "number", min: "0", value: "1500000" }), field("Fewest days of stock to keep", "cover", { type: "number", min: "0", max: "365", value: "3" })),
  problems,
  h("p", { class: "small" }, "It stays in this browser. Nothing is sent anywhere."),
  h("div", { class: "actions" }, h("button", { type: "submit", class: "primary" }, "Check my stock"), button("Cancel", () => dialog.close())));
  const dialog = h("dialog", { id: "own-shop", class: "consent", "aria-labelledby": "own-title" }, h("h2", { id: "own-title", tabindex: "-1", autofocus: true }, "Check your own stock"), form);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
