// One small chart for each kind of rule. A chosen response is drawn on the same chart, so the
// reader sees what it would change.
import { duration, money, plain, s } from "./parts.js";

const [W, H] = [640, 210];
const text = (x, y, words, attributes = {}) => s("text", { x, y, ...attributes }, words);
const line = (points, attributes) => s("polyline", { points: points.map((point) => point.map((value) => value.toFixed(1)).join(",")).join(" "), ...attributes });
const frame = (label, ...children) => s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": label }, ...children);

function stock({ item, result, response }) {
  const { onHand, perDay, slowestDeliveryDays, minimumDaysCover, daysCover } = result.facts;
  const arrives = response?.kind === "order" ? response.days : null;
  const horizon = Math.max(6, Math.ceil(Math.max(slowestDeliveryDays, arrives ?? 0) + 3));
  const level = (day) => {
    const before = Math.max(0, onHand - perDay * Math.min(day, arrives ?? day));
    return arrives === null || day < arrives ? before : Math.max(0, before + response.quantity - perDay * (day - arrives));
  };
  const most = Math.max(onHand, arrives === null ? 0 : level(arrives)) * 1.18;
  const x = (day) => 46 + (day / horizon) * (W - 66);
  const y = (value) => H - 34 - (value / most) * (H - 62);
  const days = [...new Set([...Array.from({ length: horizon * 10 + 1 }, (_, index) => index / 10), daysCover ?? 0])].filter((day) => day <= horizon).sort((a, b) => a - b);
  const course = days.flatMap((day) => (day === arrives ? [[x(day), y(Math.max(0, onHand - perDay * day))], [x(day), y(level(day))]] : [[x(day), y(level(day))]]));
  const empty = days.filter((day) => level(day) === 0);
  const gaps = empty.length ? [[empty[0], arrives !== null && empty[0] < arrives ? arrives : horizon]] : [];
  const ticks = Array.from({ length: horizon + 1 }, (_, day) => day).filter((day) => horizon <= 9 || day % 2 === 0);
  return frame(`${plain(onHand)} ${item.unit} now. ${arrives === null ? `They run out in ${duration(daysCover)}.` : `With this response, ${response.effect.toLowerCase()}`}`,
    s("line", { x1: x(0), x2: x(horizon), y1: y(0), y2: y(0), class: "axis" }),
    ticks.map((day) => text(x(day), H - 14, day === 0 ? "Today" : `Day ${day}`, { "text-anchor": "middle", class: "tick" })),
    gaps.map(([from, to]) => s("rect", { x: x(from), y: y(0) - 7, width: Math.max(2, x(to) - x(from)), height: 7, class: "bad-area" })),
    gaps.filter(([from, to]) => x(to) - x(from) > 74).map(([from, to]) => text((x(from) + x(to)) / 2, y(0) - 14, "Nothing left", { "text-anchor": "middle", class: "bad-text" })),
    line([...course, [x(horizon), y(0)], [x(0), y(0)]], { class: "area" }), line(course, { class: "course" }),
    text(x(0) + 8, y(onHand) - 10, `${plain(onHand)} ${item.unit}`, { class: "strong" }),
    arrives === null ? [s("line", { x1: x(slowestDeliveryDays), x2: x(slowestDeliveryDays), y1: 18, y2: y(0), class: "mark" }), text(x(slowestDeliveryDays) + 8, 30, "Normal delivery arrives", { class: "note" })]
      : [s("circle", { cx: x(arrives), cy: y(level(arrives)), r: 5, class: "dot" }), text(x(arrives) + 10, y(level(arrives)) + 4, `+${response.quantity} ${item.unit}`, { class: "strong" })],
    minimumDaysCover ? null : null);
}

function readings({ item, result }) {
  const { evidence, settings: { limit } } = result;
  const values = [...evidence].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const all = [...values.map(({ value }) => value), limit];
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const pad = Math.max(0.5, (high - low) * 0.35);
  const x = (index) => 60 + (index / Math.max(1, values.length - 1)) * (W - 130);
  const y = (value) => H - 38 - ((value - low + pad) / (high - low + pad * 2)) * (H - 60);
  return frame(`Readings: ${values.map(({ value }) => `${value} ${item.unit}`).join(", ")}. The limit is ${limit} ${item.unit}.`,
    s("rect", { x: 30, y: 12, width: W - 50, height: Math.max(0, y(limit) - 12), class: "over-zone" }),
    s("line", { x1: 30, x2: W - 20, y1: y(limit), y2: y(limit), class: "limit" }), text(W - 24, y(limit) - 7, `Limit ${limit} ${item.unit}`, { "text-anchor": "end", class: "bad-text" }),
    line(values.map(({ value }, index) => [x(index), y(value)]), { class: "course" }),
    values.map(({ value, at }, index) => [s("circle", { cx: x(index), cy: y(value), r: 5.5, class: value >= limit ? "dot bad" : "dot" }), text(x(index), y(value) + 24, `${value}`, { "text-anchor": "middle", class: "strong" }), text(x(index), H - 8, at.slice(11, 16), { "text-anchor": "middle", class: "tick" })]));
}

function budget({ company, item, result, response }) {
  const { spent, limit } = result.private;
  const extra = response?.amount ?? 0;
  const most = Math.max(spent, limit + extra) * 1.06;
  const x = (value) => 20 + (value / most) * (W - 40);
  const over = spent > limit + extra;
  return frame(`${money(company, spent)} spent. The limit is ${money(company, limit)}${extra ? `, and ${money(company, limit + extra)} with this response` : ""}.`,
    text(20, 42, `Spent ${money(company, spent)}`, { class: "strong" }),
    s("rect", { x: x(0), y: 56, width: x(Math.min(spent, limit + extra)) - x(0), height: 40, class: "spent" }),
    over ? s("rect", { x: x(limit + extra), y: 56, width: x(spent) - x(limit + extra), height: 40, class: "bad-area" }) : null,
    over ? text(x(spent), 42, `${money(company, spent - limit - extra)} over`, { "text-anchor": "end", class: "bad-text" }) : null,
    s("rect", { x: x(0), y: 112, width: x(limit) - x(0), height: 22, class: "allowed" }),
    extra ? s("rect", { x: x(limit), y: 112, width: x(limit + extra) - x(limit), height: 22, class: "gain" }) : null,
    text(20, 158, `Limit ${money(company, limit)}${extra ? ` + ${money(company, extra)}` : ""}`, { class: "strong" }), text(20, 180, item.name, { class: "tick" }));
}

const DRAW = { stock_shortage: stock, rising_reading: readings, overspending: budget };
/** @param about { company, item, result, response? } */
export const chart = (about) => (about.result.facts ? DRAW[about.result.type](about) : null);
