// The moving picture on the front page: one delivery of rice, from running low to proven. It is a
// drawing with made-up numbers, and says so. It stands still for anyone who asked for less motion.
import { $, button, calm, h, s } from "./parts.js";

/** What each moment says, and how long it stays, in seconds. The drawing follows data-step in the style sheet. */
const STEPS = [
  ["Your rice is running low.", 2.8],
  ["Your agent asks two suppliers’ websites.", 2.8],
  ["Two prices come back. The cheaper one is too late.", 4.2],
  ["You choose, and you sign.", 2.6],
  ["The supplier says 40. You count 38. It stays open.", 4.4],
  ["The last two bags come. Now it closes.", 4.6],
];

/** A crate seen from above, as on the floor. */
function crate(column, row, level, more = {}) {
  const [x, y] = [150 + (column - row) * 40, 236 + (column + row) * 22 - level * 40];
  const face = (points, shade) => s("polygon", { points: points.map(([a, b]) => `${x + a},${y + b}`).join(" "), class: shade });
  return s("g", more, face([[0, -22], [38, -1], [0, 20], [-38, -1]], "top"), face([[-38, -1], [0, 20], [0, 56], [-38, 35]], "left"), face([[38, -1], [0, 20], [0, 56], [38, 35]], "right"));
}
const words = (x, y, text, more = {}) => s("text", { x, y, ...more }, document.createTextNode(text));

function picture() {
  // Back to front, so that nearer crates cover the ones behind. The first three never leave.
  const places = [0, 1, 2].flatMap((level) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([column, row]) => [column, row, level]));
  const pallet = s("polygon", { class: "pallet", points: "150,236 246,288 150,340 54,288" });
  const crates = places.map(([column, row, level], index) => crate(column, row, level, { class: `crate ${index < 3 ? "left" : index < 10 ? "first" : "last"}`, style: `--n:${index}` }));
  const supplier = (kind, y, name, price, days) => s("g", { class: `supplier ${kind}`, transform: `translate(372 ${y})` },
    s("rect", { class: "card", width: 258, height: 112, rx: 8 }), words(20, 36, name, { class: "name" }),
    s("g", { class: "answer" }, words(20, 70, price, { class: "price" }), words(20, 97, days, { class: "days" })));
  const note = (kind) => s("g", { class: `note ${kind}` }, s("rect", { width: 50, height: 34, rx: 4 }), s("path", { d: "M3 5l22 15 22-15" }));
  const side = (x, label, count, more = {}) => s("g", { transform: `translate(${x} 0)`, ...more }, words(0, 32, label, { class: "label" }), count);
  return s("svg", { viewBox: "0 0 650 470", "aria-hidden": "true" },
    words(28, 40, "Your shop", { class: "name" }), words(372, 40, "Your suppliers", { class: "name" }),
    pallet, ...crates, s("g", { class: "pin" }, s("circle", { cx: 150, cy: 120, r: 25 }), words(150, 131, "!", { "text-anchor": "middle" })),
    supplier("soon", 58, "Harbour", "₦1,570,000", "comes in 1 day"), supplier("late", 184, "Oakmere", "₦1,460,000", "comes in 3 days"),
    note("one"), note("two"),
    s("g", { class: "signed", transform: "translate(580 74) rotate(-8)" }, s("rect", { x: -47, y: -22, width: 94, height: 44, rx: 5 }), words(0, 8, "Signed", { "text-anchor": "middle" })),
    s("g", { class: "tally" }, s("g", { transform: "translate(20 356)" }, s("rect", { width: 610, height: 104, rx: 8 }),
      side(26, "Supplier says", words(0, 78, "40 bags", { class: "count" })),
      s("g", { class: "differ" }, words(258, 76, "≠", { class: "sign", "text-anchor": "middle" })), s("g", { class: "agree" }, words(258, 76, "=", { class: "sign", "text-anchor": "middle" })),
      side(326, "You counted", s("g", {}, words(0, 78, "38 bags", { class: "count differ" }), words(0, 78, "40 bags", { class: "count agree" }))),
      s("g", { class: "closed", transform: "translate(552 52) rotate(-8)" }, s("rect", { x: -47, y: -22, width: 94, height: 44, rx: 5 }), words(0, 8, "Closed", { "text-anchor": "middle" })))));
}

export function startStory() {
  const place = $("#story");
  const caption = h("p", { class: "caption" });
  const dots = h("span", { class: "dots", "aria-hidden": "true" }, STEPS.map(() => h("i", {})));
  let step = 0;
  let timer = null;
  let paused = calm();
  const hold = button("", () => { paused = !paused; draw(); }, { class: "hold" });
  const shown = () => document.body.dataset.view === "start" && !document.hidden;
  function draw() {
    clearTimeout(timer);
    place.dataset.step = step;
    caption.textContent = STEPS[step][0];
    [...dots.children].forEach((dot, index) => dot.toggleAttribute("data-on", index <= step));
    hold.textContent = paused ? "Play" : "Pause";
    if (!paused && shown()) timer = setTimeout(() => { step = (step + 1) % STEPS.length; draw(); }, STEPS[step][1] * 1000);
  }
  // Somebody who wants no motion sees how it ends, and can still play it.
  if (paused) step = STEPS.length - 1;
  place.replaceChildren(picture(), caption, h("div", { class: "foot" }, dots, h("small", {}, "An example, with made-up numbers"), hold),
    h("p", { class: "visually-hidden" }, `How it works: ${STEPS.map(([text]) => text).join(" ")}`));
  caption.setAttribute("aria-hidden", "true");
  addEventListener("hashchange", () => setTimeout(draw));
  document.addEventListener("visibilitychange", draw);
  draw();
}
