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

/** Press an option's quote button. No AI is involved. */
export async function pressAsk(page, optionId) {
  await page.run((id) => document.querySelector(`#options li[data-option="${id}"] button`).click(), optionId);
  return page.until(() => document.querySelector("#supplier-consent")?.innerText, "the approval dialog");
}

export const answerDialog = (page, value) =>
  page.run((choice) => document.querySelector(`#supplier-consent button[value="${choice}"]`).click(), value);

/** What the page shows about the supplier, once it is no longer waiting. */
export const shownQuote = (page) => page.until(() => {
  const box = document.querySelector("#quote");
  return box.dataset.state && !box.textContent.startsWith("Asking ") ? { state: box.dataset.state, text: box.textContent } : null;
}, "the quote");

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
