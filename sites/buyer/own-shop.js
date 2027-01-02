// "Check your own stock": paste a table from a spreadsheet, or connect a Google Sheet to follow.
import { toast, useOwnCompany } from "./app.js";
import { sheetFrom } from "./lib/sheet.js";
import { companyFromTable, EXAMPLE } from "./lib/stock-list.js";
import { button, field, h, valuesOf } from "./parts.js";
import { fetchSheet, zone } from "./shop-tools.js";
import { ownCompany } from "./store.js";

const WAYS = [["paste", "Paste a table"], ["sheet", "Connect a Google Sheet"]];
const exampleFile = () => URL.createObjectURL(new Blob([EXAMPLE.split("\n").map((line) => line.split("\t").join(",")).join("\n")], { type: "text/csv" }));

export function openOwnShop() {
  const problems = h("div", { class: "problems", role: "alert" });
  const table = h("textarea", { name: "table", rows: "7", wrap: "off", spellcheck: "false", "aria-describedby": "own-help" });
  table.value = EXAMPLE;
  const link = field("Link to your sheet", "link", { inputmode: "url", maxlength: "300", required: false, placeholder: "https://docs.google.com/spreadsheets/d/…" });
  const parts = {
    paste: h("div", { class: "way" }, h("p", { id: "own-help" }, "Copy your table from Excel or Google Sheets and paste it over this example. The day columns are what you sold each day, oldest first, ending with yesterday. Leave a day empty if nobody wrote it down."), table),
    sheet: h("div", { class: "way" }, h("p", {}, "Countersign reads your sheet again by itself, so you only keep the sheet up to date."),
      h("ol", {}, h("li", {}, "Use the same columns as the example. Each day, add one column for what was sold, and correct \"In stock\". ", h("a", { href: exampleFile(), download: "stock-list-example.csv" }, "Get the example file"), "."), h("li", {}, "In Google Sheets, press Share, and set General access to \"Anyone with the link\"."), h("li", {}, "Paste the link here.")), link),
  };
  const choose = (way) => { for (const [name, part] of Object.entries(parts)) part.hidden = name !== way; };
  const form = h("form", { onsubmit: async (event) => {
    event.preventDefault();
    const { way, name, currency, cash, cover, table: pasted, link: address } = valuesOf(form);
    const about = { name, currency: currency.trim().toUpperCase(), cash: Number(cash), cover: Number(cover) };
    const refuse = (reasons) => problems.replaceChildren(h("strong", {}, "Nothing was loaded yet."), h("ul", {}, reasons.map((reason) => h("li", {}, reason))));
    const send = form.querySelector("[type=submit]");
    send.disabled = true;
    try {
      const where = way === "sheet" ? sheetFrom(address) : null;
      if (way === "sheet" && !where) return refuse(["Paste the link of a Google Sheet. It starts with https://docs.google.com/spreadsheets/."]);
      const made = companyFromTable(where ? await fetchSheet(where) : pasted, about, { now: Date.now(), zone: zone() });
      if (!made.ok) return refuse(made.problems);
      // A newer list keeps the suppliers that were added for the same products.
      const earlier = ownCompany()?.company.items ?? [];
      for (const item of made.sample.company.items) { const same = earlier.find((entry) => entry.name === item.name && entry.alsoSoldBy); if (same) item.alsoSoldBy = same.alsoSoldBy; }
      const now = new Date().toISOString();
      await useOwnCompany(made.sample, { sheet: where && { ...where, about, table: made.table, readAt: now, changedAt: now } });
      dialog.close();
      return toast(`${made.products} ${made.products === 1 ? "product" : "products"} checked, from ${made.days} days of sales.${made.ignored.length ? ` Not used: ${made.ignored.join(", ")}.` : ""}`);
    } catch (error) { return refuse([error.message]); } finally { send.disabled = false; }
  } },
  h("div", { class: "switch", role: "radiogroup", "aria-label": "Where your stock list is" }, WAYS.map(([value, label]) => h("label", {}, h("input", { type: "radio", name: "way", value, checked: value === "paste", onchange: () => choose(value) }), h("span", {}, label)))),
  parts.paste, parts.sheet,
  h("div", { class: "four" }, field("Business name", "name", { value: "My shop" }), field("Currency", "currency", { value: "NGN", maxlength: "3", pattern: "[A-Za-z]{3}" }),
    field("Money you can spend", "cash", { type: "number", min: "0", value: "1500000" }), field("Fewest days of stock to keep", "cover", { type: "number", min: "0", max: "365", value: "3" })),
  problems,
  h("p", { class: "small" }, "Your list stays in this browser. A connected sheet passes through this site, which keeps no copy. If you ask the AI chat, what it reads to answer goes to the AI service."),
  h("div", { class: "actions" }, h("button", { type: "submit", class: "primary" }, "Check my stock"), button("Cancel", () => dialog.close())));
  choose("paste");
  const dialog = h("dialog", { id: "own-shop", class: "consent", "aria-labelledby": "own-title" }, h("h2", { id: "own-title", tabindex: "-1", autofocus: true }, "Check your own stock"), form);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
