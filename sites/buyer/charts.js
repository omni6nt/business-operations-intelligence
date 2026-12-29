// Two small charts, drawn as SVG with no library. Each has the same facts beside it as text
// or a table, so nothing depends on seeing or hovering over the chart.
const NS = "http://www.w3.org/2000/svg";

function svg(tag, attributes = {}, ...children) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}
const round = (value) => Math.round(value * 100) / 100;

/**
 * Stock over time, as straight lines between points: it falls with sales, stops at zero and
 * jumps when a delivery arrives.
 */
export function projectStock({ stock, perDay, horizon, arrivalDay = null, quantity = 0 }) {
  const points = [[0, stock]];
  const gaps = [];
  const sellFrom = (day, amount, until) => {
    const empty = day + amount / perDay;
    if (empty >= until) return points.push([until, amount - (until - day) * perDay]);
    points.push([empty, 0], [until, 0]);
    return gaps.push([empty, until]);
  };
  if (arrivalDay === null || arrivalDay >= horizon) {
    sellFrom(0, stock, horizon);
  } else {
    sellFrom(0, stock, arrivalDay);
    const after = points.at(-1)[1] + quantity;
    points.push([arrivalDay, after]);
    sellFrom(arrivalDay, after, horizon);
  }
  return { points: points.map(([day, left]) => [round(day), round(left)]), gaps };
}

/** Draw stock against days. `arrivals` are { day, label }. `compact` leaves out the words. */
export function drawStock(box, { projection, horizon, max, arrivals = [], label, compact = false }) {
  const width = Math.max(200, box.clientWidth || 200);
  const height = compact ? 84 : width < 560 ? 270 : 300;
  const pad = compact ? { top: 8, right: 6, bottom: 18, left: 6 } : { top: 58, right: 16, bottom: 44, left: 34 };
  const x = (day) => pad.left + (day / horizon) * (width - pad.left - pad.right);
  const y = (left) => height - pad.bottom - (left / max) * (height - pad.top - pad.bottom);
  const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, width, height, role: "img", "aria-label": label });
  const floor = y(0);

  for (const [from, to] of projection.gaps) {
    root.append(svg("rect", { class: "gap", x: x(from), y: pad.top, width: x(to) - x(from), height: floor - pad.top }));
  }
  if (!compact) {
    for (const tick of [max / 2, max]) {
      root.append(svg("line", { class: "grid", x1: pad.left, x2: width - pad.right, y1: y(tick), y2: y(tick) }));
      root.append(svg("text", { class: "tick", x: pad.left - 8, y: y(tick) + 4, "text-anchor": "end" }, String(tick)));
    }
    root.append(svg("text", { class: "tick", x: pad.left - 8, y: floor + 4, "text-anchor": "end" }, "0"));
  }
  root.append(svg("line", { class: "axis", x1: pad.left, x2: width - pad.right, y1: floor, y2: floor }));
  const step = compact ? Math.ceil(horizon / 3) : 1;
  for (let day = 0; day <= horizon; day += step) {
    root.append(svg("text", { class: "tick", x: x(day), y: floor + (compact ? 13 : 20), "text-anchor": day === 0 ? "start" : day === horizon ? "end" : "middle" },
      compact ? String(day) : day === 0 ? "Today" : width < 560 ? String(day) : `Day ${day}`));
  }
  if (!compact) root.append(svg("text", { class: "tick", x: pad.left, y: height - 6 }, "Bags on the shelf, if nothing is ordered"));

  const path = projection.points.map(([day, left], index) => `${index ? "L" : "M"}${round(x(day))} ${round(y(left))}`).join("");
  root.append(svg("path", { class: "area", d: `${path}L${round(x(projection.points.at(-1)[0]))} ${floor}L${round(x(0))} ${floor}Z` }));
  root.append(svg("path", { class: "line", d: path }));

  if (!compact) {
    arrivals.forEach(({ day, label: name }, index) => {
      // The later label may sit near the right edge, so it is set to the left of its line.
      const end = index > 0 && day / horizon > 0.6;
      root.append(svg("line", { class: "arrival", x1: x(day), x2: x(day), y1: pad.top - 8, y2: floor }));
      const [first, second] = [width < 560 ? name[0] : `${name[0]} delivery`, name[1]];
      const text = svg("text", { class: "mark", x: x(day) + (end ? 4 : -4), y: 20, "text-anchor": end ? "end" : "start" });
      text.append(svg("tspan", { x: x(day) + (end ? 4 : -4) }, first), svg("tspan", { x: x(day) + (end ? 4 : -4), dy: 17, class: "sub" }, second));
      root.append(text);
    });
    for (const [from, to] of projection.gaps) {
      const shown = Math.min(to, arrivals.at(-1)?.day ?? to);
      root.append(svg("text", { class: "gap-label", x: x((from + shown) / 2), y: y(max * 0.5) + 22, "text-anchor": "middle" }, "Empty shelf"));
      root.append(svg("circle", { class: "dot", cx: x(from), cy: floor, r: 5 }));
    }
    addReadout(root, box, { x, y, pad, width, floor, horizon, points: projection.points });
  }
  box.replaceChildren(root);
}

/** Follow the pointer and say how much stock is left at that time. */
function addReadout(root, box, { x, y, pad, width, floor, horizon, points }) {
  const line = svg("line", { class: "cursor", y1: pad.top, y2: floor, visibility: "hidden" });
  const tip = Object.assign(document.createElement("div"), { className: "tip", hidden: true });
  root.append(line);
  root.addEventListener("pointermove", (event) => {
    const at = root.getBoundingClientRect();
    const day = Math.min(horizon, Math.max(0, Math.round((((event.clientX - at.left) - pad.left) / (width - pad.left - pad.right)) * horizon * 4) / 4));
    const next = Math.max(1, points.findIndex(([when]) => when >= day));
    const [[d0, s0], [d1, s1]] = [points[next - 1], points[next]];
    const left = d1 === d0 ? s1 : s0 + ((day - d0) / (d1 - d0)) * (s1 - s0);
    line.setAttribute("x1", x(day));
    line.setAttribute("x2", x(day));
    line.setAttribute("visibility", "visible");
    tip.replaceChildren(Object.assign(document.createElement("strong"), { textContent: `${Math.round(left)} bags` }), ` on day ${day}`);
    tip.hidden = false;
    tip.style.left = `${Math.min(x(day) + 10, width - 130)}px`;
    tip.style.top = `${Math.max(pad.top, y(left) - 44)}px`;
  });
  root.addEventListener("pointerleave", () => {
    line.setAttribute("visibility", "hidden");
    tip.hidden = true;
  });
  queueMicrotask(() => box.append(tip));
}

/** Units sold each day, with the average as a reference line. */
export function drawSales(box, { daily, average }) {
  const width = Math.max(240, box.clientWidth || 240);
  const height = 150;
  const pad = { top: 22, right: 8, bottom: 22, left: 8 };
  const max = Math.max(average, ...daily.map(({ units }) => units));
  const y = (units) => height - pad.bottom - (units / max) * (height - pad.top - pad.bottom);
  const slot = (width - pad.left - pad.right) / daily.length;
  const bar = Math.min(24, slot * 0.55);
  const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, width, height, role: "img", "aria-label": `Bags sold on each of ${daily.length} days, average ${round(average)}. The table below has every value.` });
  daily.forEach(({ date, units }, index) => {
    const left = pad.left + slot * index + (slot - bar) / 2;
    const top = y(units);
    const r = Math.min(4, (height - pad.bottom - top) / 2);
    const base = height - pad.bottom;
    const column = svg("path", { class: "bar", d: `M${left} ${base}V${top + r}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}V${base}Z` });
    column.append(svg("title", {}, `${shortDate(date)}: ${units} bags`));
    root.append(column);
    root.append(svg("text", { class: "tick", x: left + bar / 2, y: height - 6, "text-anchor": "middle" }, shortDate(date)));
  });
  root.append(svg("line", { class: "axis", x1: pad.left, x2: width - pad.right, y1: height - pad.bottom, y2: height - pad.bottom }));
  root.append(svg("line", { class: "average", x1: pad.left, x2: width - pad.right, y1: y(average), y2: y(average) }));
  root.append(svg("text", { class: "tick", x: width - pad.right, y: 11, "text-anchor": "end" }, `Average ${round(average)}`));
  box.replaceChildren(root);
}

export const shortDate = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
