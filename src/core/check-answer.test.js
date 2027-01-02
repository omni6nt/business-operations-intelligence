// The wrong sentences here were written by a real model on the live site, from true records.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkAnswer, knownFacts, sentenceProblem } from "./check-answer.js";

const known = knownFacts([{
  finding: "25 kg bags of rice: 24 bags last 2 days at 12 a day. Standard delivery takes 4 days, and the minimum cover is 3 days.",
  evidence: [{ at: "2026-12-29T06:00:00+01:00", value: 24 }, { value: 6.3 }, { value: 4.1 }], rose: "rose by 2.2 °C",
}], [
    { label: "Order 30 bags, urgent delivery", costNGN: 1206000, quantity: 30, time: "1 day", effect: "Arrives before stock runs out, and then lasts 3.5 days." },
    { label: "Order 40 bags, urgent delivery", costNGN: 1602000, quantity: 40, time: "1 day", effect: "lasts 4.3 days.", quoteId: "HW-RU40-95C8U" },
], [{ quoteId: "HW-RU40-95C8U", total: 1570000 }]);
const fine = (sentence) => assert.equal(sentenceProblem(sentence, known), null, sentence);
const wrong = (sentence, why = "figure") => assert.equal(sentenceProblem(sentence, known), why, sentence);

test("figures that are in the records pass, however they are written", () => {
  for (const sentence of [
    "Only 24 bags remain, at about 12 per day, so stock lasts roughly two days.",
    "Standard delivery takes four days and urgent delivery takes one day.",
    "Order 40 bags for ₦1,602,000, which then lasts 4.3 days.", "It costs about 1.602 million naira.",
    "There are 3 problems and 2 need you today.", "The cold room is at 6.3°C, up 2.2 °C from 4.1°C.",
    "It was counted on 29 December at 06:00.", "The reference is HW-RU40-95C8U.", "I cannot approve it: only you can.", "A person must approve the order.",
  ]) fine(sentence);
});
test("figures that a real model made up are caught", () => {
  for (const sentence of [
    "Order 30 bags (about a month of supply).", "That is above the three-month minimum.", "An order would leave a gap of 1–2 days.",
    "60 bags is about two months of supply.", "It costs ₦1,600,000.", "It runs out on 31 December.", "Delivery is at 14:30.", "The reference is HW-RU40-AAAAA.",
    "Use rose 40%.", "You have 48 bags.", "It reached 9.5 °C.",
  ]) wrong(sentence);
});
test("a true figure given to the wrong fix is caught", () => {
  fine("Order 30 bags, which then last 3.5 days.");
  fine("30 bags last 3.5 days and 40 bags last 4.3 days.");
  wrong("Order 30 bags, which then last 4.3 days.");
  wrong("Order 40 bags for ₦1,206,000.");
});
test("an estimate is never passed off as the supplier's price", () => {
  wrong("The supplier's price for the best fix is 1602000 NGN.");
  wrong("The supplier quoted ₦1,602,000.");
  fine("The supplier's price is ₦1,570,000.");
  fine("The supplier's price is ₦1,570,000, below the estimate of ₦1,602,000.");
});
test("raised and lowered digits are not shown", () => wrong("It takes ¹ day and costs ₆₀₂."));
test("a claim to have approved, ordered or closed something is never shown", () => {
  for (const sentence of ["I have approved the order.", "I've placed the order for you.", "We ordered 40 bags.", "The order has been placed."]) wrong(sentence, "action");
});
test("only the failing sentences go, and lists keep their shape", () => {
  const { text, leftOut, figures } = checkAnswer("Rice lasts 2 days. It is above the three-month minimum. Order 40 bags.\n\n- **Urgent:** 1 day.\n- Two months of supply.\n\n1. Check the 24 bags.", known);
  assert.equal(text, "Rice lasts 2 days. Order 40 bags.\n\n- **Urgent:** 1 day.\n\n1. Check the 24 bags.");
  assert.equal(leftOut.length, 2);
  assert.ok(figures >= 4);
});
test("decimals, codes and names do not split a sentence, and nothing passes as nothing", () => {
  assert.equal(checkAnswer("It rose by 2.2 °C. Look today.", known).text, "It rose by 2.2 °C. Look today.");
  assert.deepEqual(checkAnswer("", known), { text: "", leftOut: [], figures: 0 });
});
