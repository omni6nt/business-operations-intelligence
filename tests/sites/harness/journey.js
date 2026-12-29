// Uses the buyer's page as its owner would.
export const TEST_KEY = "otk_test_not_a_real_key";

const ready = () =>
  !window.__beforeKey && document.querySelector("#assistant-status")?.textContent === "The assistant is ready.";

export async function openSite(chrome, url, { key = null } = {}) {
  const page = await chrome.open(url);
  await page.until(ready, "the assistant");
  if (key) {
    await page.run((value) => {
      window.__beforeKey = true;
      for (const details of document.querySelectorAll("details")) details.open = true;
      document.querySelector("#ns-key").value = value;
      document.querySelector("#ns-key").dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector("#ns-apply").click();
    }, key);
    // Saving a key reloads the page, so wait for the new page, not the old one.
    await page.until(ready, "the page to reload with the key");
  }
  return page;
}

/** Open the sample business, as the owner does. */
export async function openSample(page) {
  await page.run(() => document.querySelector("#start").click());
  await page.until(() => !document.querySelector("#workspace").hidden, "the sample business");
}

/** Set out an order in the form and press Review. Returns the text of the approval dialog. */
export async function reviewOrder(page, { quantity, deliveryType }) {
  await page.run((order) => {
    const form = document.querySelector("#order-form");
    form.elements.quantity.value = order.quantity;
    form.elements.deliveryType.value = order.deliveryType;
    form.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector("#review").click();
  }, { quantity, deliveryType });
  return page.until(() => document.querySelector("#supplier-consent")?.innerText, "the approval dialog");
}

export const answerDialog = (page, value) =>
  page.run((choice) => document.querySelector(`#supplier-consent button[value="${choice}"]`).click(), value);

/** What the page tells the owner, once it is no longer waiting for the supplier. */
export const shownDecision = (page) => page.until(() => {
  const box = document.querySelector("#decision");
  return ["none", "waiting"].includes(box.dataset.state) ? null : { state: box.dataset.state, text: box.innerText };
}, "the answer");

/** Each option card: its cost, basis and whether it is recommended. */
export const shownOptions = (page) => page.run(() => Object.fromEntries([...document.querySelectorAll(".option")].map((card) => [card.dataset.option, {
  cost: card.querySelector(".cost").textContent,
  basis: card.querySelector(".cost + .small").textContent,
  recommended: card.dataset.recommended === "true",
  passed: [...card.querySelectorAll(".check")].map((check) => check.dataset.passed === "true"),
}])));

/** Send the assistant one message and answer its consent cards. */
export async function askAssistant(page, message, { answer = "allow", onCard = () => {} } = {}) {
  await page.run((text) => {
    const { engine } = window.__nsweb;
    if (!engine.__watched) {
      engine.__watched = true;
      const runTurn = engine.runTurn.bind(engine);
      engine.runTurn = async (...args) => {
        try {
          const result = await runTurn(...args);
          window.__turn = { text: result.text };
          return result;
        } catch (error) {
          window.__turn = { error: String(error) };
          throw error;
        }
      };
    }
    window.__turn = null;
    const input = document.querySelector("#ns-input");
    input.value = text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
  }, message);
  const cards = [];
  for (;;) {
    const state = await page.until(() => {
      if (window.__turn) return { turn: window.__turn };
      const card = document.querySelector('.ns-consent button[data-d="allow"]')?.closest(".ns-consent");
      return card ? { card: card.innerText } : null;
    }, "a consent card or the end of the turn");
    if (state.turn) return { ...state.turn, cards };
    cards.push(state.card);
    await onCard();
    await page.run((decision) => document.querySelector(`.ns-consent button[data-d="${decision}"]`).click(), answer);
  }
}
