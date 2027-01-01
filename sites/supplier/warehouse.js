// Harbour Wholesale's own problem, checked by another company's website. Its records are its
// own and made up. Nothing is sent until the button is pressed.
import { checkWithCountersign } from "./check-with-countersign.js";

const NETWORK = "{{origin_buyer}}/countersign";
const NOW = "2026-12-29T07:00:00+01:00";
const supply = (unitCost) => ({ deliveries: [{ id: "truck", name: "Truck", days: 3, fee: 15000, unitCost }], orderOptions: [{ quantity: 200, delivery: "truck" }] });
export const company = {
  name: "Harbour Wholesale (fictional)", industry: "Wholesale", currency: "NGN", limits: { cash: 9000000, singleOrder: 9000000 },
  departments: [{ id: "warehouse", name: "Warehouse", contact: "Warehouse lead" }],
  items: [{ id: "rice", kind: "stock", name: "25 kg bags of rice", unit: "bags", ...supply(36000) }, { id: "film", kind: "stock", name: "Rolls of packaging film", unit: "rolls", ...supply(9000) }],
  rules: ["rice", "film"].map((item) => ({ id: `${item}-cover`, type: "stock_shortage", item, department: "warehouse", enabled: true, minimumDaysCover: 4, averageOverDays: 3, minimumDaysRecorded: 3, staleAfterHours: 36 })),
};
const days = ["2026-12-26", "2026-12-27", "2026-12-28"];
export const records = [["rice", 900, [95, 110, 104]], ["film", 46, [22, 19, 25]]].flatMap(([item, count, used]) => [
  ...days.map((day, index) => ({ id: `${item}-out-${index + 1}`, item, type: "use", at: `${day}T18:00:00+01:00`, value: used[index], source: "sample" })),
  { id: `${item}-count`, item, type: "count", at: "2026-12-29T06:30:00+01:00", value: count, source: "sample" },
]);
export const now = NOW;

const place = globalThis.document?.querySelector("#warehouse");
if (place) {
  const node = (tag, text = "", attributes = {}) => { const made = document.createElement(tag); made.textContent = text; for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value); return made; };
  const find = (id) => company.items.find((item) => item.id === id);
  const body = place.querySelector("tbody");
  body.replaceChildren(...records.map(({ id, item, type, at, value }) => { const row = node("tr", "", { "data-record": id }); row.append(node("td", `${Number(at.slice(8, 10))} Dec, ${at.slice(11, 16)}`), node("td", find(item).name), node("td", type === "count" ? "Counted" : "Sent out"), node("td", `${value} ${find(item).unit}`)); return row; }));
  const button = place.querySelector("button");
  const result = place.querySelector("[role=status]");
  button.addEventListener("click", async () => {
    button.disabled = true;
    result.replaceChildren(node("p", "Asking Countersign…"));
    try {
      const { ActionBridgeClient } = await import("./runtime/action-transport.js");
      const answer = await checkWithCountersign({ network: NETWORK, company, records, now: NOW, Bridge: ActionBridgeClient });
      if (!answer?.ok) throw new Error(answer?.problems?.[0] ?? "Countersign gave no answer.");
      const proof = new Set(answer.results.filter(({ state }) => state === "fails").flatMap(({ evidence }) => evidence));
      for (const row of body.children) row.toggleAttribute("data-proof", proof.has(row.dataset.record));
      result.replaceChildren(...answer.results.map(({ item, state, reason }) => { const card = node("div", "", { class: "finding", "data-state": state }); card.append(node("strong", `${find(item).name}: ${{ fails: "needs attention", passes: "fine", watching: "keep watching", not_enough_data: "not enough records" }[state]}`), node("p", reason)); return card; }), node("p", "Countersign worked this out. The marked records are the ones behind it."));
    } catch (error) {
      result.replaceChildren(node("p", `${error.message} Try again in a minute.`));
    }
    button.disabled = false;
  });
}
