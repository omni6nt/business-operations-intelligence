// Uses the page as a person would.
export const TEST_KEY = "otk_test_not_a_real_key";

export async function openSite(chrome, url, { assistant = false } = {}) {
  const page = await chrome.open(url);
  await page.until(() => document.body.dataset.ready === "", "the app");
  if (assistant) {
    await page.until(() => document.body.dataset.assistant === "", "the assistant");
    await page.run(() => document.querySelector("#ask-open").click());
  }
  return page;
}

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
