// Small SVG charts. No libraries; colors come from CSS classes (s0..s7, pos, neg, ...)
// so the page's security policy can stay strict. Every chart labels its own values.

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const f0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const usd = (n) => (n == null ? "—" : f0.format(n));
export const kusd = (n) => {
  const a = Math.abs(n);
  const s = a >= 1e6 ? `$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M` : a >= 1e3 ? `$${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}K` : `$${Math.round(a)}`;
  return n < 0 ? "−" + s : s;
};
const W = 340;
const svg = (h, body, label, w = W) => `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${body}</svg>`;
const T = (x, y, s, cls = "", anchor = "start") => `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor}">${esc(s)}</text>`;
const tip = (s) => `<title>${esc(s)}</title>`;

// Donut with a total in the middle and a legend on the right.
export function donut(parts, centerTop, centerValue, label = "Breakdown") {
  const sum = parts.reduce((s, p) => s + Math.max(0, p.value), 0);
  parts = parts.filter((p) => p.value >= sum * 0.005);
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0) || 1;
  const cx = 78, cy = 78, r = 64, w = 20, C = 2 * Math.PI * (r - w / 2);
  let off = 0;
  const rings = parts.map((p, i) => {
    const len = (Math.max(0, p.value) / total) * C;
    const seg = `<circle cx="${cx}" cy="${cy}" r="${r - w / 2}" class="ring s${p.color ?? i}" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 ${cx} ${cy})">${tip(`${p.label}: ${usd(p.value)}`)}</circle>`;
    off += len;
    return seg;
  }).join("");
  const rows = Math.max(parts.length, 1), lh = Math.min(22, 150 / rows);
  const legend = parts.map((p, i) => {
    const y = 78 - (rows * lh) / 2 + i * lh + lh / 2;
    return `<rect x="172" y="${y - 6}" width="10" height="10" rx="2" class="s${p.color ?? i}"/>`
      + T(188, y + 3, p.label, "lg") + T(W, y + 3, `${kusd(p.value)} · ${Math.round((100 * p.value) / total)}%`, "lgv", "end");
  }).join("");
  return svg(156, `<circle cx="${cx}" cy="${cy}" r="${r - w / 2}" class="ring track"/>${rings}`
    + T(cx, cy - 4, centerTop, "dc1", "middle") + T(cx, cy + 16, centerValue, "dc2", "middle") + legend, label);
}

// One horizontal 100% bar split into parts, labels underneath.
export function split(parts, label = "Split") {
  const total = parts.reduce((s, p) => s + Math.max(0, p.value), 0) || 1;
  let x = 0;
  const bars = parts.map((p, i) => {
    const w = (Math.max(0, p.value) / total) * W;
    const r = `<rect x="${x}" y="0" width="${Math.max(0, w - 2)}" height="22" rx="4" class="s${p.color ?? i}">${tip(`${p.label}: ${usd(p.value)}`)}</rect>`;
    x += w;
    return r;
  }).join("");
  const cols = parts.length, cw = W / cols;
  const labels = parts.map((p, i) => `<rect x="${i * cw}" y="34" width="8" height="8" rx="2" class="s${p.color ?? i}"/>`
    + T(i * cw + 12, 42, p.label, "lg") + T(i * cw, 62, usd(p.value), "lv")).join("");
  return svg(68, bars + labels, label);
}

// Monthly columns: two bars per month (in / out), each stacked from parts.
// months: [{label, inParts:[{v,color}], outParts:[{v,color}], partial}]
export function monthColumns(months, legend, label = "By month", w = W) {
  const top = 10, bottom = 150, left = 38, h = bottom - top;
  const max = Math.max(1, ...months.flatMap((m) => [m.inParts, m.outParts].map((ps) => ps.reduce((s, p) => s + p.v, 0))));
  const step = niceStep(max), ymax = Math.ceil(max / step) * step;
  const y = (v) => bottom - (v / ymax) * h;
  const grid = [];
  for (let v = 0; v <= ymax; v += step) grid.push(`<line x1="${left}" x2="${w}" y1="${y(v)}" y2="${y(v)}" class="grid"/>` + T(left - 4, y(v) + 3, kusd(v), "ax", "end"));
  const gw = (w - left) / months.length, bw = Math.min(22, gw / 2 - 3);
  const cols = months.map((m, i) => {
    const gx = left + i * gw + gw / 2;
    const stack = (ps, x, title) => {
      let base = 0;
      return ps.map((p) => {
        const r = `<rect x="${x}" y="${y(base + p.v)}" width="${bw}" height="${Math.max(0, y(base) - y(base + p.v))}" class="s${p.color}${m.partial ? " partial" : ""}">${tip(`${m.label} ${title}: ${usd(ps.reduce((s, q) => s + q.v, 0))}`)}</rect>`;
        base += p.v;
        return r;
      }).join("");
    };
    return stack(m.inParts, gx - bw - 1, "in") + stack(m.outParts, gx + 1, "out") + T(gx, bottom + 14, m.label, "ax", "middle");
  }).join("");
  const lw = Math.min(84, (w - left) / legend.length);
  const leg = legend.map((l, i) => `<rect x="${left + i * lw}" y="${bottom + 24}" width="8" height="8" rx="2" class="s${l.color}"/>` + T(left + i * lw + 12, bottom + 32, l.label, "lg")).join("");
  return svg(bottom + 38, grid.join("") + cols + leg, label, w);
}

// Single line over months with dots and the latest value labelled.
export function line(points, label = "Trend", w = W) {
  const top = 14, bottom = 96, left = 34;
  const max = Math.max(1, ...points.map((p) => Math.max(p.v, p.plan || 0))), step = niceStep(max), ymax = Math.ceil(max / step) * step;
  const x = (i) => left + (i * (w - left - 12)) / Math.max(1, points.length - 1);
  const y = (v) => bottom - (v / ymax) * (bottom - top);
  const grid = [];
  for (let v = 0; v <= ymax; v += step) grid.push(`<line x1="${left}" x2="${w}" y1="${y(v)}" y2="${y(v)}" class="grid"/>` + T(left - 4, y(v) + 3, kusd(v), "ax", "end"));
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.v)}`).join("");
  const dots = points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="3" class="dot">${tip(`${p.label}: ${usd(p.v)}`)}</circle>` + T(x(i), bottom + 14, p.label, "ax", "middle")).join("");
  const plan = points.find((p) => p.plan) ? `<line x1="${left}" x2="${w}" y1="${y(points[0].plan)}" y2="${y(points[0].plan)}" class="planline"/>`
    + T(left + 4, y(points[0].plan) - 4, `budget ${kusd(points[0].plan)}`, "ax planl") : "";
  return svg(bottom + 20, grid.join("") + plan + `<path d="${path}" class="ln"/>` + dots, label, w);
}

// Horizontal bars, one per row; optional plan tick and click target (data-cat).
// rows: [{label, value, plan?, id?, sub?}]
export function hbars(rows, label = "Bars") {
  const lh = 34, labelW = 118;
  const max = Math.max(1, ...rows.map((r) => Math.max(r.value, r.plan || 0)));
  const bw = W - labelW - 86;
  const body = rows.map((r, i) => {
    const y = i * lh;
    const over = r.plan && r.value > r.plan;
    const w = (Math.max(0, r.value) / max) * bw;
    const tick = r.plan ? `<line x1="${labelW + (r.plan / max) * bw}" x2="${labelW + (r.plan / max) * bw}" y1="${y + 4}" y2="${y + 26}" class="tick"/>` : "";
    const val = r.plan ? `${kusd(r.value)} / ${kusd(r.plan)}` : kusd(r.value);
    return `<g${r.id ? ` data-cat="${esc(r.id)}" class="hit"` : ""}>${tip(`${r.label}: ${usd(r.value)}${r.plan ? ` of ${usd(r.plan)} planned` : ""}`)}`
      + `<rect x="0" y="${y}" width="${W}" height="${lh}" class="hitbox"/>`
      + T(0, y + 19, trim(r.label, 17), "lg")
      + `<rect x="${labelW}" y="${y + 8}" width="${bw}" height="14" rx="3" class="track"/>`
      + `<rect x="${labelW}" y="${y + 8}" width="${w}" height="14" rx="3" class="${over ? "neg" : r.cls || "s0"}"/>`
      + tick + T(W, y + 19, val, over ? "lv negt" : "lv", "end") + "</g>";
  }).join("");
  return svg(Math.max(lh, rows.length * lh), body, label);
}

// Semicircle gauge from 0 to max with the value in the middle.
export function gauge(value, max, caption, warnAt = 0.85, label = "Gauge") {
  const p = Math.max(0, Math.min(1.25, value / (max || 1)));
  const cx = W / 2, cy = 96, r = 80;
  const arc = (a0, a1) => {
    const p0 = [cx - r * Math.cos(a0 * Math.PI), cy - r * Math.sin(a0 * Math.PI)];
    const p1 = [cx - r * Math.cos(a1 * Math.PI), cy - r * Math.sin(a1 * Math.PI)];
    return `M${p0[0]},${p0[1]} A${r},${r} 0 0 1 ${p1[0]},${p1[1]}`;
  };
  const cls = p > 1 ? "neg" : p >= warnAt ? "warn" : "pos";
  return svg(122, `<path d="${arc(0, 1)}" class="garc track"/><path d="${arc(0, Math.min(1, p))}" class="garc ${cls}s"/>`
    + T(cx, cy - 18, usd(value), "dc2", "middle") + T(cx, cy + 2, caption, "dc1", "middle")
    + T(cx - r, cy + 18, "$0", "ax", "middle") + T(cx + r, cy + 18, kusd(max), "ax", "middle"), label);
}

// Ring showing progress toward a target.
export function ring(value, target, label = "Progress") {
  const p = Math.max(0, Math.min(1, value / (target || 1))), r = 26, C = 2 * Math.PI * r;
  return `<svg viewBox="0 0 64 64" class="ringsvg" role="img" aria-label="${esc(label)}"><circle cx="32" cy="32" r="${r}" class="ring2 track"/>`
    + `<circle cx="32" cy="32" r="${r}" class="ring2 pos" stroke-dasharray="${p * C} ${C}" transform="rotate(-90 32 32)"/>`
    + `<text x="32" y="36" text-anchor="middle" class="rp">${Math.round(p * 100)}%</text></svg>`;
}

// Tiles sized by amount (simple squarified-ish treemap, 2 levels of slicing).
export function treemap(items, label = "Treemap") {
  const H = 190;
  let list = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  if (list.length > 6) {  // keep tiles big enough to label: top 5 + the rest as "Other"
    const rest = list.slice(5).reduce((s, i) => s + i.value, 0);
    list = [...list.slice(0, 5), { label: "Everything else", value: rest }];
  }
  const total = list.reduce((s, i) => s + i.value, 0) || 1;
  const out = [];
  layout(list, 0, 0, W, H, total, out);
  // legend underneath so every tile is named, even ones too small for text
  const cw = W / 2, legend = out.map((t, i) => `<rect x="${(i % 2) * cw}" y="${H + 10 + Math.floor(i / 2) * 18}" width="8" height="8" rx="2" class="s${i % 8}"/>`
    + T((i % 2) * cw + 12, H + 18 + Math.floor(i / 2) * 18, trim(t.label, 16), "lg") + T((i % 2) * cw + cw - 10, H + 18 + Math.floor(i / 2) * 18, kusd(t.value), "lv", "end")).join("");
  return svg(H + 12 + Math.ceil(out.length / 2) * 18, legend + out.map((t, i) => {
    const big = t.w > 58 && t.h > 30;
    return `<g>${tip(`${t.label}: ${usd(t.value)}`)}<rect x="${t.x + 1}" y="${t.y + 1}" width="${Math.max(0, t.w - 2)}" height="${Math.max(0, t.h - 2)}" rx="4" class="s${i % 8} tm"/>`
      + (big ? T(t.x + 6, t.y + 16, trim(t.label, Math.floor(t.w / 6.5)), "tml") + T(t.x + 6, t.y + 30, kusd(t.value), "tmv") : "") + "</g>";
  }).join(""), label);
}
function layout(items, x, y, w, h, total, out) {
  if (!items.length) return;
  if (items.length === 1) { out.push({ ...items[0], x, y, w, h }); return; }
  // split so the first chunk is about half the area
  let acc = 0, k = 0;
  while (k < items.length - 1 && acc + items[k].value <= total / 2) acc += items[k++].value;
  if (k === 0) { acc = items[0].value; k = 1; }
  const a = items.slice(0, k), b = items.slice(k), f = acc / total;
  if (w >= h) { layout(a, x, y, w * f, h, acc, out); layout(b, x + w * f, y, w * (1 - f), h, total - acc, out); }
  else { layout(a, x, y, w, h * f, acc, out); layout(b, x, y + h * f, w, h * (1 - f), total - acc, out); }
}

// Next 30 days as a line with dots sized by amount.
export function timeline(items, start, days = 30, label = "Upcoming", w = W) {
  const left = 8, right = w - 8, y = 46, d0 = new Date(start + "T12:00:00");
  const x = (iso) => left + ((new Date(iso + "T12:00:00") - d0) / 864e5 / days) * (right - left);
  const max = Math.max(1, ...items.map((i) => i.amount));
  const ticks = [0, 7, 14, 21, 28].map((d) => {
    const dt = new Date(d0.getTime() + d * 864e5);
    const xx = left + (d / days) * (right - left);
    return `<line x1="${xx}" x2="${xx}" y1="${y - 4}" y2="${y + 4}" class="axl"/>` + T(xx, y + 20, dt.toLocaleDateString("en-US", { month: "short", day: "numeric" }), "ax", "middle");
  }).join("");
  const top = [...items].sort((a, b) => b.amount - a.amount).slice(0, 4).map((i) => i.key);
  const dots = items.map((i) => {
    const r = 3 + 11 * Math.sqrt(i.amount / max);
    return `<circle cx="${x(i.date)}" cy="${y}" r="${r}" class="tdot">${tip(`${i.date}: ${i.name} ${usd(i.amount)}`)}</circle>`;
  }).join("");
  const labels = items.filter((i) => top.includes(i.key)).map((i, n) => T(x(i.date), n % 2 ? 84 : 14, `${trim(i.name, 12)} ${kusd(i.amount)}`, "lg", "middle")).join("");
  return svg(92, `<line x1="${left}" x2="${right}" y1="${y}" y2="${y}" class="axl"/>` + ticks + dots + labels, label, w);
}

function niceStep(max) {
  const raw = max / 4, mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
}
function trim(s, n) { s = String(s ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

// Month pace: spending so far (solid), an even pace to the plan (dashed),
// and where this pace ends the month (dotted). cum[i] = total spent by day i+1.
export function pace(cum, days, plan, projected, label = "Month pace", w = W, mine = null) {
  const top = 16, bottom = 118, left = 38, right = w - 52;
  const max = Math.max(1, plan || 0, projected || 0, ...cum);
  const step = niceStep(max), ymax = Math.ceil(max / step) * step;
  const x = (d) => left + ((d) / days) * (right - left);
  const y = (v) => bottom - (v / ymax) * (bottom - top);
  const grid = [];
  for (let v = 0; v <= ymax; v += step) grid.push(`<line x1="${left}" x2="${right}" y1="${y(v)}" y2="${y(v)}" class="grid"/>` + T(left - 4, y(v) + 3, kusd(v), "ax", "end"));
  const today = cum.length;
  const line = (arr, cls) => `<path d="M${x(0)},${y(0)} ` + arr.map((v, i) => `L${x(i + 1)},${y(v)}`).join(" ") + `" class="${cls}"/>`;
  const now = cum[today - 1] || 0;
  const planL = plan ? `<line x1="${x(0)}" y1="${y(0)}" x2="${x(days)}" y2="${y(plan)}" class="evenline"/>` + T(right + 4, y(plan) + 3, `budget ${kusd(plan)}`, "ax evenl") : "";
  const proj = projected != null ? `<line x1="${x(today)}" y1="${y(now)}" x2="${x(days)}" y2="${y(projected)}" class="projline"/>`
    + T(right + 4, y(projected) + (Math.abs(y(projected) - y(plan || 0)) < 12 ? 14 : 3), `pace ${kusd(projected)}`, "ax projl") : "";
  const mineL = mine ? line(mine, "mineline") : "";
  const ticks = [1, 8, 15, 22, days].map((d) => T(x(d), bottom + 14, String(d), "ax", "middle")).join("");
  return svg(bottom + 20, grid.join("") + planL + proj + mineL + line(cum, "ln2")
    + `<circle cx="${x(today)}" cy="${y(now)}" r="4" class="nowdot">${tip(`Spent so far: ${usd(now)}`)}</circle>`
    + T(x(today) - 6, y(now) - 8, `now ${kusd(now)}`, "lv", "end") + ticks, label, w);
}

// Thin bar: spent vs plan, with the month-end projection as a faint extension.
export function minibar(spent, plan, projected) {
  const max = Math.max(1, spent, plan || 0, projected || 0), w = 300;
  const sx = (Math.min(spent, max) / max) * w, px = ((projected || spent) / max) * w, tx = plan ? (plan / max) * w : null;
  const over = plan && spent > plan;
  return `<svg viewBox="0 0 ${w} 10" class="mini" aria-hidden="true"><rect x="0" y="2" width="${w}" height="6" rx="3" class="track"/>`
    + (px > sx ? `<rect x="0" y="2" width="${px}" height="6" rx="3" class="projbar"/>` : "")
    + `<rect x="0" y="2" width="${sx}" height="6" rx="3" class="${over ? "neg" : "s0"}"/>`
    + (tx != null ? `<line x1="${tx}" x2="${tx}" y1="0" y2="10" class="tick"/>` : "") + "</svg>";
}

// Gap chart: per row a plan dot and a typical-month dot joined by a line.
// Red when the typical month is above plan. rows: [{label, plan, typical, id}]
export function gapChart(rows, label = "Typical month vs plan", w = W) {
  const lh = 26, labelW = 116, right = w - 64, top = 18;
  const max = Math.max(1, ...rows.flatMap((r) => [r.plan || 0, r.typical]));
  const step = niceStep(max), xmax = Math.ceil(max / step) * step;
  const x = (v) => labelW + (v / xmax) * (right - labelW);
  const axis = [];
  for (let v = 0; v <= xmax; v += step) axis.push(`<line x1="${x(v)}" x2="${x(v)}" y1="${top - 4}" y2="${top + rows.length * lh}" class="grid"/>` + T(x(v), top - 7, kusd(v), "ax", "middle"));
  const body = rows.map((r, i) => {
    const y = top + i * lh + lh / 2, over = r.typical > (r.plan || 0);
    const a = x(Math.min(r.plan || 0, r.typical)), b = x(Math.max(r.plan || 0, r.typical));
    return `<g${r.id ? ` data-cat="${esc(r.id)}" class="hit"` : ""}>${tip(`${r.label}: typical ${usd(r.typical)}/mo, plan ${usd(r.plan)}`)}`
      + `<rect x="0" y="${y - lh / 2}" width="${w}" height="${lh}" class="hitbox"/>`
      + T(0, y + 4, trim(r.label, 17), "lg")
      + `<line x1="${a}" x2="${b}" y1="${y}" y2="${y}" class="${over ? "gapbad" : "gapok"}"/>`
      + `<circle cx="${x(r.plan || 0)}" cy="${y}" r="4.5" class="plandot"/>`
      + `<circle cx="${x(r.typical)}" cy="${y}" r="5" class="${over ? "typbad" : "typok"}"/>`
      + T(w, y + 4, over ? `+${kusd(r.typical - (r.plan || 0))}` : "ok", over ? "lv negt" : "lv", "end") + "</g>";
  }).join("");
  return svg(top + rows.length * lh + 4, axis.join("") + body, label, w);
}

// Tiny trend line of monthly amounts, with the plan as a dashed line.
export function spark(series, plan) {
  const w = 120, h = 28, max = Math.max(1, plan || 0, ...series);
  const x = (i) => (i * w) / Math.max(1, series.length - 1), y = (v) => h - 2 - (v / max) * (h - 4);
  const path = series.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join("");
  return `<svg viewBox="0 0 ${w} ${h}" class="spark" aria-hidden="true">`
    + (plan ? `<line x1="0" x2="${w}" y1="${y(plan)}" y2="${y(plan)}" class="evenline"/>` : "")
    + `<path d="${path}" class="ln2"/><circle cx="${x(series.length - 1)}" cy="${y(series[series.length - 1] || 0)}" r="2.5" class="nowdot"/></svg>`;
}

// Emergency fund over the coming months at several saving rates, with the target line.
// rates: [{label, per_month, cls}]
export function goalChart(have, target, rates, months = 36, label = "Emergency fund timeline", w = W) {
  const top = 14, bottom = 120, left = 40, right = w - 70;
  const ymax = Math.ceil(Math.max(target, have) * 1.1 / 5000) * 5000;
  const x = (m) => left + (m / months) * (right - left), y = (v) => bottom - (Math.max(0, Math.min(v, ymax)) / ymax) * (bottom - top);
  const grid = [];
  for (let v = 0; v <= ymax; v += ymax / 4) grid.push(`<line x1="${left}" x2="${right}" y1="${y(v)}" y2="${y(v)}" class="grid"/>` + T(left - 4, y(v) + 3, kusd(v), "ax", "end"));
  const goal = `<line x1="${left}" x2="${right}" y1="${y(target)}" y2="${y(target)}" class="goalline"/>` + T(right + 4, y(target) + 3, `goal ${kusd(target)}`, "ax goall");
  const lines = rates.map((r) => {
    if (r.per_month <= 0) return "";
    const reach = Math.max(0, (target - have) / r.per_month);
    const endM = Math.min(months, reach), endV = have + r.per_month * endM;
    const lbl = reach <= months ? `<circle cx="${x(reach)}" cy="${y(target)}" r="4" class="${r.cls}dot">${tip(`${r.label}: ${Math.ceil(reach)} months`)}</circle>` : "";
    return `<path d="M${x(0)},${y(have)} L${x(endM)},${y(endV)}${reach < months ? ` L${x(months)},${y(target)}` : ""}" class="gl ${r.cls}"/>` + lbl;
  }).join("");
  const ticks = [0, 6, 12, 18, 24, 30, 36].filter((m) => m <= months).map((m) => T(x(m), bottom + 14, m ? `${m} mo` : "now", "ax", "middle")).join("");
  return svg(bottom + 20, grid.join("") + goal + lines + ticks, label, w);
}

// Bars above / below zero, one per month.
export function posneg(rows, label = "By month", w = W) {
  const top = 10, bottom = 120, left = 40;
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.v))), step = niceStep(max), lim = Math.ceil(max / step) * step;
  const mid = (top + bottom) / 2, y = (v) => mid - (v / lim) * (mid - top);
  const gw = (w - left) / rows.length, bw = Math.min(26, gw - 6);
  const grid = [-lim, 0, lim].map((v) => `<line x1="${left}" x2="${w}" y1="${y(v)}" y2="${y(v)}" class="${v ? "grid" : "axl"}"/>` + T(left - 4, y(v) + 3, kusd(v), "ax", "end")).join("");
  const bars = rows.map((r, i) => {
    const cx = left + i * gw + gw / 2, y0 = y(Math.max(0, r.v)), h = Math.abs(y(r.v) - y(0));
    return `<rect x="${cx - bw / 2}" y="${y0}" width="${bw}" height="${h}" rx="2" class="${r.v >= 0 ? "posbar" : "neg"}">${tip(`${r.label}: ${usd(r.v)}`)}</rect>`
      + T(cx, bottom + 14, r.label, "ax", "middle");
  }).join("");
  return svg(bottom + 20, grid + bars, label, w);
}

// Where to cut: one bar per category. Blue = budget, red = the normal month above it.
// rows: [{label, typical, budget, save_year, top, id}]
export function cutBars(rows, label = "Normal month against budget", w = W) {
  const lh = 58, labelW = 0, right = w - 4;
  const max = Math.max(1, ...rows.map((r) => Math.max(r.typical, r.budget || 0)));
  const x = (v) => labelW + (v / max) * (right - labelW);
  return svg(rows.length * lh, rows.map((r, i) => {
    const y = i * lh, b = r.budget || 0, over = r.typical > b;
    return `<g${r.id ? ` data-cat="${esc(r.id)}" class="hit"` : ""}>${tip(`${r.label}: normal ${usd(r.typical)}/mo, budget ${usd(b)}/mo`)}`
      + `<rect x="0" y="${y}" width="${w}" height="${lh}" class="hitbox"/>`
      + T(0, y + 13, r.label, "lv") + (r.top ? T(0, y + 13, "", "") : "")
      + T(right, y + 13, over ? `cut ${usd(r.typical - b)}/mo · ${kusd(r.save_year)}/yr` : "on budget", over ? "lv post2" : "lv", "end")
      + `<rect x="${labelW}" y="${y + 21}" width="${right - labelW}" height="14" rx="3" class="track"/>`
      + `<rect x="${labelW}" y="${y + 21}" width="${x(Math.min(b, r.typical)) - labelW}" height="14" rx="3" class="s0"/>`
      + (over ? `<rect x="${x(b)}" y="${y + 21}" width="${x(r.typical) - x(b)}" height="14" rx="3" class="neg"/>` : "")
      + `<line x1="${x(b)}" x2="${x(b)}" y1="${y + 18}" y2="${y + 38}" class="tick"/>`
      + T(0, y + 50, `budget ${usd(b)} · normal ${usd(r.typical)}${r.top ? ` · biggest: ${r.top}` : ""}`, "ax")
      + "</g>";
  }).join(""), label, w);
}
