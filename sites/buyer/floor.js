// Draws a company's floor from its setup file, and keeps it true to its records: stock is
// stacked as high as the last count, gauges show the last reading, desks show what was spent.
// It knows kinds of things (a stack, a room, a machine), never one company's things.
import { brief, calm, s, toneOf, TONES, wait } from "./parts.js";

const UNIT = 40;
const X = 0.866 * UNIT;
const Y = 0.5 * UNIT;
const point = (x, y, z = 0) => [(x - y) * X, (x + y) * Y - z * UNIT];
const path = (points) => points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("") + "Z";

/** Top, left and right face of each material. */
const PAINT = {
  plain: ["#ffffff", "#e7ebfa", "#d2d9f2"], goods: ["#ffeeb5", "#f9d873", "#ebc04a"], wood: ["#f3e2c6", "#e2c79c", "#cfae7c"],
  cold: ["#e9f7fb", "#cfeaf3", "#b4dcea"], steel: ["#eef0f7", "#c9d0e6", "#aab4d3"], trouble: ["#ffdbe4", "#ffb0c3", "#f3849f"], ink: ["#4353b4", "#2b3993", "#1c2a78"], fixed: ["#d3f2df", "#a6dfbd", "#7dca9c"],
};
function box(x, y, z, w, d, height, paint, extra = {}) {
  const [top, left, right] = PAINT[paint];
  const t = z + height;
  return s("g", extra,
    s("path", { d: path([point(x, y + d, z), point(x + w, y + d, z), point(x + w, y + d, t), point(x, y + d, t)]), fill: left }),
    s("path", { d: path([point(x + w, y, z), point(x + w, y + d, z), point(x + w, y + d, t), point(x + w, y, t)]), fill: right }),
    s("path", { d: path([point(x, y, t), point(x + w, y, t), point(x + w, y + d, t), point(x, y + d, t)]), fill: top }));
}
/** Text lying flat on the floor. */
const flat = (x, y, text, attributes = {}) => s("text", { transform: `matrix(.866 .5 -.866 .5 ${point(x, y).join(" ")})`, ...attributes }, text);

const KINDS = {
  /** A pallet, stacked with as many crates as the stock would last for. */
  stack({ x, y, w, d }, result) {
    const parts = [box(x, y, 0, w, d, 0.14, "wood")];
    const { onHand = 0, perDay = 1, slowestDeliveryDays = 3, minimumDaysCover = 3 } = result?.facts ?? {};
    const full = Math.max(1, perDay * (Math.max(slowestDeliveryDays, minimumDaysCover) + 3));
    const count = Math.min(27, Math.max(onHand > 0 ? 1 : 0, Math.round((onHand / full) * 27)));
    const cell = [w / 3, d / 3, 0.52];
    for (let index = 0; index < count; index += 1) {
      const level = Math.floor(index / 9);
      const [column, row] = [Math.floor((index % 9) / 3), index % 3];
      parts.push(box(x + column * cell[0] + 0.04, y + row * cell[1] + 0.04, 0.14 + level * cell[2], cell[0] - 0.08, cell[1] - 0.08, cell[2] - 0.05, "goods", { class: "crate", style: `--n:${index}` }));
    }
    return { parts, top: 0.3 + Math.ceil(count / 9) * 0.52 };
  },
  shelf({ x, y, w, d }) {
    const parts = [];
    for (const z of [0, 0.62, 1.24]) {
      parts.push(box(x, y, z, w, d, 0.08, "steel"));
      if (z < 1.2) for (let at = 0.1, n = 0; at < d - 0.4; at += 0.52, n += 1) if ((n * 7 + Math.round(z * 10) + Math.round(x * 3)) % 5) parts.push(box(x + 0.12, y + at, z + 0.08, w - 0.24, 0.4, 0.34 + ((n * 3) % 3) * 0.05, n % 3 ? "plain" : "goods"));
    }
    return { parts, top: 1.4 };
  },
  /** A walled room with a gauge, such as a chiller. */
  room({ x, y, w, d }, result) {
    const height = w > 2.5 ? 1.5 : 1.9;
    const parts = [box(x, y, 0, w, d, height, "cold")];
    const [dx, dw] = [x + w * 0.18, Math.min(1, w * 0.4)];
    parts.push(s("path", { d: path([point(dx, y + d, 0), point(dx + dw, y + d, 0), point(dx + dw, y + d, height * 0.78), point(dx, y + d, height * 0.78)]), fill: "#fff", opacity: ".75" }));
    return { parts: [...parts, ...gauge(x + w * 0.76, y + d, 0.25, height - 0.4, result)], top: height };
  },
  machine({ x, y, w, d }, result) {
    const parts = [box(x, y, 0, w, d, 0.9, "steel"), box(x + w * 0.2, y + d * 0.2, 0.9, w * 0.45, d * 0.5, 0.5, "ink")];
    return { parts: [...parts, ...(result ? gauge(x + w * 0.72, y + d, 0.1, 0.7, result) : [])], top: 1.45 };
  },
  belt({ x, y, w, d }) {
    const parts = [box(x, y, 0.3, w, d, 0.22, "ink")];
    for (let at = 0.5; at < w - 0.5; at += 1.5) parts.push(box(x + at, y + d * 0.25, 0.52, 0.55, d * 0.5, 0.4, "goods", { class: "riding" }));
    return { parts, top: 1 };
  },
  /** A desk with two columns: what was spent, beside the limit. */
  desk({ x, y, w, d }, result) {
    const parts = [box(x + 0.08, y + 0.08, 0, w - 0.16, d - 0.16, 0.56, "wood"), box(x, y, 0.56, w, d, 0.08, "plain")];
    const spent = result?.private;
    if (spent) {
      const scale = 0.85 / Math.max(spent.spent, spent.limit, 1);
      parts.push(box(x + 0.2, y + d * 0.3, 0.64, 0.34, 0.34, spent.limit * scale, "ink"), box(x + 0.75, y + d * 0.3, 0.64, 0.34, 0.34, Math.max(0.03, spent.spent * scale), spent.over > 0 ? "trouble" : "fixed"));
    } else parts.push(box(x + 0.3, y + 0.25, 0.64, 0.6, 0.45, 0.05, "goods"));
    return { parts, top: spent ? 1.5 : 0.8 };
  },
  counter({ x, y, w, d }) { return { parts: [box(x, y, 0, w, d, 0.72, "wood"), box(x - 0.04, y - 0.04, 0.72, w + 0.08, d + 0.08, 0.07, "plain"), box(x + w * 0.2, y + d * 0.25, 0.79, 0.34, 0.3, 0.3, "ink")], top: 1.1 }; },
  crates({ x, y, w, d }) { return { parts: [box(x, y, 0, w * 0.55, d, 0.5, "goods"), box(x + w * 0.6, y, 0, w * 0.4, d * 0.9, 0.36, "goods")], top: 0.6 }; },
  bed({ x, y, w, d }) { return { parts: [box(x, y, 0, w, 0.14, 0.75, "wood"), box(x, y + 0.14, 0, w, d - 0.14, 0.34, "plain"), box(x + 0.18, y + 0.24, 0.34, w - 0.36, 0.45, 0.14, "cold")], top: 0.9 }; },
};
/** A thermometer on a front wall. The mark is the company's limit. */
function gauge(x, y, z, height, result) {
  const { values, limit } = result?.facts ?? {};
  const level = values ? Math.max(0.08, Math.min(1, 0.65 + (values.at(-1) - limit) / (Math.abs(limit) * 0.9))) : 0;
  const bar = (from, to, width) => path([point(x - width, y, from), point(x + width, y, from), point(x + width, y, to), point(x - width, y, to)]);
  const hot = values && values.at(-1) >= limit;
  return [s("path", { d: bar(z, z + height, 0.13), fill: "#fff", stroke: "#1c2a78", "stroke-width": "1" }),
    s("path", { d: bar(z + 0.04, z + 0.04 + (height - 0.08) * level, 0.07), fill: hot ? "#c2184b" : "#1f7a50" }),
    s("path", { d: bar(z + height * 0.65, z + height * 0.65 + 0.03, 0.2), fill: "#1c2a78" })];
}

const UNIFORMS = ["#1c2a78", "#0f7a74", "#a85a00", "#8a2f6b", "#4d6b1f"];
const SKIN = ["#8d5a3b", "#6f4429", "#a8714c", "#5b3825", "#936039"];
const person = (index) => s("g", { class: "person" }, s("ellipse", { rx: 9, ry: 4, fill: "#1c2a78", opacity: ".18" }),
  s("g", { class: "body" }, s("rect", { x: -6.5, y: -25, width: 13, height: 23, rx: 6.5, fill: UNIFORMS[index % 5] }), s("circle", { cy: -30, r: 6, fill: SKIN[index % 5] }), s("path", { d: "M-6.4-31a6.4 6.4 0 0 1 12.8 0z", fill: UNIFORMS[index % 5] })));

/** A floor from a file is only drawn when every part of it can be. */
function usable(floor, company) {
  const inRange = (...values) => values.every((value) => Number.isFinite(value) && value >= 0 && value <= 40);
  return Array.isArray(floor?.size) && inRange(...floor.size, floor.aisle) && Array.isArray(floor.zones) && floor.zones.every(({ x, y, w, d }) => inRange(x, y, w, d))
    && Array.isArray(floor.objects) && floor.objects.length <= 60 && floor.objects.every(({ kind, x, y, w, d }) => Object.hasOwn(KINDS, kind) && inRange(x, y, w, d))
    && company.rules.every(({ item }) => floor.objects.some((object) => object.item === item));
}
/** A layout for a company whose file has none: one thing per item, in rows. */
function arrange(company) {
  const kinds = { stock: "stack", budget: "desk", equipment: "machine" };
  const objects = company.items.map(({ id, kind }, index) => ({ kind: kinds[kind], item: id, x: 1 + (index % 4) * 3.4, y: 0.9 + Math.floor(index / 4) * 4.6, w: kind === "budget" ? 1.7 : 2.1, d: kind === "budget" ? 1.1 : 1.8 }));
  const rows = Math.ceil(company.items.length / 4);
  return { size: [14, Math.max(6, rows * 4.6 + 1)], aisle: 4, zones: [], objects };
}

export class Floor {
  /** @param onPick called with a rule's id when somebody presses its marker */
  constructor(svg, { onPick }) {
    Object.assign(this, { svg, onPick, turn: 0 });
  }

  /** @param results the engine's results. @param problemOf finds the open or latest problem of a rule */
  draw({ company, floor, results, problemOf }) {
    this.turn += 1;
    Object.assign(this, { company, plan: usable(floor, company) ? floor : arrange(company), results, problemOf });
    const { size: [w, d], zones, objects } = this.plan;
    const wall = 1.15;
    this.full = [point(0, d)[0] - 26, point(0, 0, wall)[1] - 74, point(w, 0)[0] - point(0, d)[0] + 52, point(w, d)[1] - point(0, 0, wall)[1] + 116];
    const ground = s("g", {},
      s("path", { d: path([point(0, 0), point(w, 0), point(w, d), point(0, d)]), fill: "#ffffff" }),
      s("path", { d: path([point(0, d), point(w, d), point(w, d, -0.25), point(0, d, -0.25)]), fill: "#c3cbe8" }), s("path", { d: path([point(w, 0), point(w, d), point(w, d, -0.25), point(w, 0, -0.25)]), fill: "#aab4db" }),
      s("path", { d: path([point(0, 0), point(w, 0), point(w, 0, wall), point(0, 0, wall)]), fill: "#f1f4fd" }), s("path", { d: path([point(0, 0), point(0, d), point(0, d, wall), point(0, 0, wall)]), fill: "#c9d2ef" }),
      zones.map(({ x, y, w: zw, d: zd }, index) => s("path", { d: path([point(x + 0.12, y + 0.12), point(x + zw - 0.12, y + 0.12), point(x + zw - 0.12, y + zd - 0.12), point(x + 0.12, y + zd - 0.12)]), fill: index % 2 ? "#f3f5fd" : "#eef1fc", stroke: "#c9d1ee", "stroke-width": "1", "stroke-dasharray": "3 4" })),
      zones.map(({ x, y, d: zd, department }) => flat(x + 0.35, y + zd - 0.28, company.departments.find(({ id }) => id === department)?.name ?? "", { class: "zone" })));
    const ordered = [...objects].sort((a, b) => a.x + a.y + (a.w + a.d) / 2 - (b.x + b.y + (b.w + b.d) / 2));
    this.pins = s("g", {});
    this.spots = new Map();
    const things = ordered.map((object) => {
      const result = results.find(({ item }) => item === object.item);
      const { parts, top } = KINDS[object.kind](object, result);
      const tone = result ? toneOf(result, this.problemOf(result.rule)) : null;
      const group = s("g", { class: "thing", "data-tone": tone }, parts);
      if (result) {
        this.spots.set(result.rule, { object, top });
        if (tone === "trouble" || tone === "sign") group.prepend(s("path", { class: "glow", d: path([point(object.x - 0.25, object.y - 0.25), point(object.x + object.w + 0.25, object.y - 0.25), point(object.x + object.w + 0.25, object.y + object.d + 0.25), point(object.x - 0.25, object.y + object.d + 0.25)]) }));
        this.pins.append(this.pin(result, object, top, tone));
      }
      return group;
    });
    this.people = s("g", {});
    this.staff = company.departments.map(({ id }, index) => {
      const zone = zones.find(({ department }) => department === id) ?? { x: 1 + index * 2, y: this.plan.aisle - 1, w: 1, d: 1 };
      const figure = person(index);
      const home = [Math.min(w - 0.5, zone.x + zone.w * 0.84), Math.min(d - 0.5, zone.y + zone.d + 0.25)];
      const member = { id, figure, at: home, home };
      place(member);
      this.people.append(figure);
      return member;
    });
    this.talk = s("g", { class: "talk" });
    this.svg.replaceChildren(ground, ...things, this.people, this.pins, this.talk);
    this.view ??= this.full;
    this.svg.setAttribute("viewBox", this.view.join(" "));
  }

  pin(result, object, top, tone) {
    const item = this.company.items.find(({ id }) => id === result.item);
    const [x, y] = point(object.x + object.w / 2, object.y + object.d / 2, top + 0.35);
    const marks = { trouble: "!", sign: "✎", moving: "…", proven: "✓", healthy: "✓", watching: "~", unknown: "?", cleared: "–" };
    const open = () => this.onPick(result.rule);
    return s("g", { class: "pin", "data-pin": result.rule, "data-tone": tone, transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})`, role: "button", tabindex: "0", "aria-label": `${item.name}: ${TONES[tone]}. ${brief(this.company, item, result)}`,
      onclick: open, onkeydown: (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); } } },
    s("g", { class: "pin-body" }, s("path", { d: "M0 0L-6-11H6Z" }), s("circle", { cy: -24, r: 15 }), s("text", { y: -18.5, "text-anchor": "middle" }, marks[tone])));
  }

  /** Move the camera to one rule's thing, or back to the whole floor. */
  async look(rule) {
    const turn = (this.turn += 1);
    const spot = rule && this.spots.get(rule);
    let goal = this.full;
    if (spot) {
      const { object, top } = spot;
      const [cx, cy] = point(object.x + object.w / 2, object.y + object.d / 2, top / 2);
      const ratio = this.svg.clientHeight / Math.max(1, this.svg.clientWidth);
      const width = Math.max(300, (object.w + object.d) * 84);
      goal = [cx - width / 2, cy - (width * ratio) / 2 - 20, width, width * ratio];
    }
    const from = this.view;
    const started = performance.now();
    const length = calm() ? 1 : 700;
    await new Promise((resolve) => {
      const frame = (now) => {
        if (turn !== this.turn) return resolve();
        const part = Math.min(1, Math.max(0, now - started) / length);
        const eased = 1 - (1 - part) ** 3;
        this.view = goal.map((value, index) => from[index] + (value - from[index]) * eased);
        this.svg.setAttribute("viewBox", this.view.join(" "));
        return part < 1 ? requestAnimationFrame(frame) : resolve();
      };
      requestAnimationFrame(frame);
    });
  }

  /** Each department goes to its own things and says what it found. */
  async walk(onReport) {
    const turn = (this.turn += 1);
    const pins = [...this.pins.children];
    if (!calm()) for (const pin of pins) pin.classList.add("waiting");
    for (const result of this.results) {
      if (turn !== this.turn) break;
      const member = this.staff.find(({ id }) => id === result.department);
      const spot = this.spots.get(result.rule);
      if (member && spot) await this.go(member, [spot.object.x + spot.object.w * 0.5, spot.object.y + spot.object.d + 0.45], turn);
      if (turn !== this.turn) break;
      pins.find((pin) => pin.dataset.pin === result.rule)?.classList.remove("waiting");
      const item = this.company.items.find(({ id }) => id === result.item);
      if (member) this.say(member, `${brief(this.company, item, result)}.`);
      onReport(result);
      await wait(1150);
    }
    for (const pin of pins) pin.classList.remove("waiting");
    this.talk.replaceChildren();
    if (turn === this.turn) for (const member of this.staff) this.go(member, member.home, turn);
    return turn === this.turn;
  }
  stop() { this.turn += 1; this.talk?.replaceChildren(); for (const pin of this.pins?.children ?? []) pin.classList.remove("waiting"); }

  say(member, text) {
    const [x, y] = point(...member.at);
    const width = text.length * 6.7 + 26;
    const left = Math.max(this.full[0] + 6, Math.min(this.full[0] + this.full[2] - width - 6, x - width / 2));
    this.talk.replaceChildren(s("g", { transform: `translate(${left.toFixed(1)} ${(y - 84).toFixed(1)})` }, s("rect", { width: width.toFixed(1), height: 30, rx: 6 }), s("path", { d: `M${(x - left - 6).toFixed(1)} 29h12l-6 9z` }), s("text", { x: width / 2, y: 20, "text-anchor": "middle" }, text)));
  }

  /** Along the aisle, so nobody walks through a shelf. */
  async go(member, to, turn) {
    const { aisle } = this.plan;
    const stops = Math.abs(member.at[0] - to[0]) < 0.2 ? [to] : [[member.at[0], aisle], [to[0], aisle], to];
    if (calm()) { member.at = to; return place(member); }
    member.figure.classList.add("walking");
    for (const stop of stops) {
      const from = member.at;
      const length = Math.hypot(stop[0] - from[0], stop[1] - from[1]) * 105;
      const started = performance.now();
      await new Promise((resolve) => {
        const frame = (now) => {
          if (turn !== this.turn) return resolve();
          const part = length < 1 ? 1 : Math.min(1, Math.max(0, now - started) / length);
          member.at = [from[0] + (stop[0] - from[0]) * part, from[1] + (stop[1] - from[1]) * part];
          place(member);
          return part < 1 ? requestAnimationFrame(frame) : resolve();
        };
        requestAnimationFrame(frame);
      });
    }
    member.figure.classList.remove("walking");
    return undefined;
  }
}
const place = ({ figure, at }) => figure.setAttribute("transform", `translate(${point(...at).map((value) => value.toFixed(1)).join(" ")})`);
