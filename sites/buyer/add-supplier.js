// "Add a supplier's website": the owner pastes an address, sees what the site is and what it sells,
// and confirms it for one product. Only then can this page's agents ask it anything.
import { changeOwn, toast } from "./app.js";
import { EXAMPLE_SITES } from "./config.js";
import { inspectSupplier } from "./lib/supplier-agent.js";
import { button, duration, field, h, valuesOf } from "./parts.js";
import { confirmSite } from "./store.js";

const FORMAT = "https://github.com/omni6nt/business-operations-intelligence/blob/main/docs/supplier-format.md";

export function openAddSupplier({ item, company }) {
  const place = h("div", { class: "found" });
  const says = h("div", { class: "problems", role: "alert" });
  const look = h("form", { "data-step": "find", onsubmit: async (event) => {
    event.preventDefault();
    const send = look.querySelector("[type=submit]");
    send.disabled = true;
    send.textContent = "Looking…";
    says.replaceChildren();
    place.replaceChildren();
    try {
      const { ActionBridgeClient } = await import("./runtime/action-transport.js");
      const site = await inspectSupplier(valuesOf(look).link, { Bridge: ActionBridgeClient, own: location.origin });
      if (site.currency !== company.currency) says.replaceChildren(h("p", {}, `It sells in ${site.currency || "another currency"}, and your shop uses ${company.currency}, so its prices would be refused.`));
      place.replaceChildren(confirm(site));
      place.querySelector("select").focus();
    } catch (error) { says.replaceChildren(h("p", {}, error.message), h("p", { class: "small" }, h("a", { href: FORMAT, target: "_blank", rel: "noopener" }, "See the supplier format"))); }
    send.disabled = false;
    send.textContent = "Look at this website";
  } },
  h("p", {}, "Paste the address of a supplier whose website has an agent. This opens the site to see what it sells. Nothing about your shop is sent."),
  field("The supplier's website", "link", { inputmode: "url", maxlength: "300", placeholder: "supplier.example" }),
  h("p", { class: "small" }, "To try it: ", EXAMPLE_SITES.flatMap(([name, address], index) => [index ? " or " : "", button(name, () => { look.elements.namedItem("link").value = address; look.requestSubmit(); }, { class: "link" })]), "."),
  h("div", { class: "actions" }, h("button", { type: "submit", class: "primary" }, "Look at this website"), button("Cancel", () => dialog.close())));

  function confirm(site) {
    const ways = h("select", { name: "delivery", required: true });
    const show = () => { const { deliveries } = site.products.find(({ sku }) => sku === form.elements.namedItem("sku").value) ?? site.products[0]; ways.replaceChildren(...deliveries.map(({ id, name, days }) => h("option", { value: id }, days ? `${name}, ${duration(days)}` : name))); };
    const form = h("form", { "data-step": "confirm", onsubmit: (event) => {
      event.preventDefault();
      const { sku, delivery } = valuesOf(form);
      try {
        changeOwn(({ items }) => {
          const mine = items.find(({ id }) => id === item.id);
          const others = mine.alsoSoldBy ?? [];
          // Two sites can use one name for their networks.
          const id = others.some((entry) => entry.id === site.id) ? `${site.id.slice(0, 38)}_${others.length + 1}` : site.id;
          mine.alsoSoldBy = [...others, { id, sku, delivery, name: site.name, network: site.network }];
        });
        confirmSite(new URL(site.network).origin);
        dialog.close();
        toast(`${site.name} was added for ${item.name}. You are asked each time before anything is sent to it.`);
      } catch (error) { says.replaceChildren(h("p", {}, error.message)); }
    } },
    h("dl", {}, h("dt", {}, "It calls itself"), h("dd", {}, site.calls), h("dt", {}, "Address"), h("dd", {}, site.host)),
    h("label", {}, h("span", {}, `Which of its products is ${item.name}?`), h("select", { name: "sku", required: true, onchange: show }, site.products.map(({ sku, name }) => h("option", { value: sku }, name)))),
    h("label", {}, h("span", {}, "Which delivery?"), ways),
    h("p", { class: "small" }, `Check that it is the same size as yours. Anybody can call a website anything, so add it only if you know this address.${site.sharesNotes ? "" : " It does not share delivery notes, so a fix from it cannot be closed here yet."}`),
    h("div", { class: "actions" }, h("button", { type: "submit", class: "primary" }, "Use this supplier")));
    // Start on the product whose name is most like the shop's own. The owner still has to agree.
    const words = (text) => new Set(text.toLowerCase().replace(/(\d)\s+(?=kg|g|l|ml|cl)/g, "$1").split(/[^a-z0-9]+/).filter(Boolean));
    const mine = words(item.name);
    const alike = ({ name }) => [...words(name)].filter((word) => mine.has(word)).length;
    form.elements.namedItem("sku").value = site.products.reduce((best, product) => (alike(product) > alike(best) ? product : best)).sku;
    show();
    return form;
  }
  const dialog = h("dialog", { id: "new-supplier", class: "consent", "aria-labelledby": "supplier-title" }, h("h2", { id: "supplier-title", tabindex: "-1", autofocus: true }, `Add a supplier's website for ${item.name}`), look, says, place);
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

export function removeSupplier(item, id) {
  try {
    changeOwn(({ items }) => {
      const mine = items.find((entry) => entry.id === item.id);
      mine.alsoSoldBy = mine.alsoSoldBy.filter((entry) => entry.id !== id);
      if (!mine.alsoSoldBy.length) delete mine.alsoSoldBy;
    });
    toast("Removed. It cannot be asked any more.");
  } catch { toast("It has already quoted for this product, and the history needs it. Erase your work under Rules to start again.", "failed"); }
}
