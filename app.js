import { unlock, loadSavedKey, decryptEnvelope, logout } from "./crypto.js";
import { usd, kusd, donut, split, monthColumns, line, hbars, gauge, ring, treemap, timeline, pace, minibar, gapChart, spark, goalChart, posneg, cutBars } from "./charts.js";
import { pushCard, paintPushCard } from "./push.js";

const TABS = ["cut", "save", "overview", "subscriptions", "investments", "alerts"];
const VIEWS = ["Arash", "Kelsey", "Household"];
const STALE_HOURS = 36;
// Drawing width for full-width charts: narrow on phones so text stays readable, wider on big screens.
const wideW = () => (window.innerWidth < 700 ? 340 : 760);
const $ = (s) => document.querySelector(s);

let env = null, data = null, base = null, drill = null;

// ---------- URL state: ?tab=budgets&who=kelsey&category=<id> ----------
// Filters live in the address so a view can be bookmarked or shared, and Back works.
const TAB_PUBLIC = { cut: "budgets" };                    // internal id -> name in the URL
const TAB_INTERNAL = { budgets: "cut", today: "cut" };     // name in the URL -> internal id
let tabState = "cut";
function readURL() {
  const q = new URLSearchParams(location.search);
  const hash = location.hash.includes("=") ? "" : location.hash.slice(1); // old #tab links still work
  const t = (q.get("tab") || hash || "").toLowerCase();
  tabState = TABS.includes(TAB_INTERNAL[t] || t) ? (TAB_INTERNAL[t] || t) : "cut";
  const who = (q.get("who") || "").toLowerCase();
  const match = VIEWS.find((v) => v.toLowerCase() === who);
  if (match) view = match;
  drill = q.get("category") || null;
  const cq = q.get("cut"), ct = parseFloat(cq);
  cutTarget = cq === "off" ? "off" : Number.isFinite(ct) && ct >= 0 ? ct : null;
}
function writeURL(push = true) {
  const q = new URLSearchParams();
  q.set("tab", TAB_PUBLIC[tabState] || tabState);
  q.set("who", view.toLowerCase());
  if (drill) q.set("category", drill);
  if (cutTarget != null && tabState === "cut" && view !== "Household") q.set("cut", cutTarget === "off" ? "off" : String(Math.round(cutTarget)));
  const keep = location.hash.includes("key=") ? location.hash : "";
  const url = `${location.pathname}?${q}${keep}`;
  if (url !== location.pathname + location.search + keep) history[push ? "pushState" : "replaceState"](null, "", url);
}
function go(changes) {
  if ("tab" in changes) tabState = changes.tab;
  if ("view" in changes) { view = changes.view; writePref("view", view); }
  if ("drill" in changes) drill = changes.drill;
  if ("cutTarget" in changes) cutTarget = changes.cutTarget;
  if ("draftShares" in changes) draftShares = changes.draftShares;
  if ("tab" in changes || "view" in changes) { cutTarget = null; draftShares = null; }   // leaving the page drops an unsaved preview
  writeURL(!changes.quiet);
  render();
}
let view = readPref("view", "Household");

function readPref(k, d) { try { return localStorage.getItem(k) || d; } catch { return d; } }
function writePref(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } }

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const f2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });
const cents = (n) => (n == null ? "—" : f2.format(n));
const signed = (n) => (n == null ? "—" : `${n > 0 ? "+" : n < 0 ? "−" : ""}${usd(Math.abs(n))}`);
const day = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const mon = (ym) => new Date(ym + "-15").toLocaleDateString("en-US", { month: "short" });
const SHORT = { "Restaurants & Bars": "Dining", "Travel & Vacation": "Travel", "Entertainment & Recreation": "Entertainment" };
const nice = (n) => String(n ?? "").replace(/^[^·]+?(?=\s*·|$)/, (m) => SHORT[m.trim()] || m);
const owns = (owner) => view === "Household" || owner === view;
const FREQ = { weekly: "Weekly", biweekly: "2 weeks", semimonthly: "2× month", monthly: "Monthly", bimonthly: "2 months", quarterly: "Quarterly", semiyearly: "6 months", yearly: "Yearly" };

// ---------- building blocks ----------
const tile = (label, value, sub = "", cls = "") =>
  `<div class="tile ${cls}"><div class="tl">${esc(label)}</div><div class="tv">${value}</div>${sub ? `<div class="ts">${sub}</div>` : ""}</div>`;
const card = (title, body, cls = "") => `<div class="card ${cls}"><div class="ct">${esc(title)}</div>${body}</div>`;
const table = (head, rows) => `<table class="tbl"><thead><tr>${head.map((h, i) => `<th${i ? ' class="r"' : ""}>${h}</th>`).join("")}</tr></thead>`
  + `<tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="r"' : ""}>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const empty = (s) => `<div class="empty">${esc(s)}</div>`;

// ---------- startup ----------
// On your own computer (localhost) the app reads a plain data.json, if one is there,
// and skips the passphrase. The published site never has data.json, only the
// encrypted file, so it always asks.
const LOCAL = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);

// Magic link: https://.../money/#key=<passphrase>. The part after # never leaves the
// device (browsers don't send it to the server), so the data stays encrypted for anyone
// without the link.
// A Home Screen app starts at the manifest's start_url, so it never sees the #key= and
// asks to unlock once. keyFrom() means you can paste the whole link into that box.
const keyFrom = (text) => {
  const t = text.trim();
  const at = t.indexOf("#key=");
  return at < 0 ? t : decodeURIComponent(t.slice(at + 5).split("&")[0]);
};
const MAGIC = new URLSearchParams(location.hash.slice(1)).get("key");

async function start() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  if (LOCAL && !MAGIC) {
    try {
      const res = await fetch("data.json", { cache: "no-store" });
      if (res.ok) { data = await res.json(); $("#logout").hidden = true; return showApp(); }
    } catch { /* no local file: fall back to the encrypted one */ }
  }
  try {
    const res = await fetch("data.enc.json", { cache: "no-store" });
    if (!res.ok) throw new Error(res.status);
    env = await res.json();
  } catch {
    showLock("Couldn't load the data file. Check your connection and reload.");
    $("#unlock-btn").disabled = true;
    return;
  }
  if (MAGIC) {
    try { data = await unlock(env, MAGIC); return showApp(); }
    catch { return showLock("This link doesn't open the current data. Ask for a new link."); }
  }
  try {
    const key = await loadSavedKey(env);
    if (key) { data = await decryptEnvelope(env, key); return showApp(); }
  } catch { /* saved key no longer fits */ }
  showLock();
}

function showLock(msg = "") {
  $("#app").hidden = true; $("#lock").hidden = false;
  $("#lock-msg").textContent = msg; $("#pass").focus();
}

$("#lock-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("#unlock-btn");
  btn.disabled = true; btn.textContent = "Unlocking…";
  try {
    data = await unlock(env, keyFrom($("#pass").value));
    $("#pass").value = "";
    showApp();
  } catch (err) {
    $("#lock-msg").textContent = err.message === "Wrong passphrase." ? "Wrong passphrase. Try again." : "Couldn't unlock this file.";
  } finally { btn.disabled = false; btn.textContent = "Unlock"; }
});

$("#logout").addEventListener("click", async () => {
  await logout(); data = null; base = null; $("#content").innerHTML = ""; showLock("Logged out.");
});
// Profile pictures from Monarch (shipped inside the encrypted data); initials if missing.
function paintAvatar(el, who) {
  if (!el) return;
  const photos = data?.photos || {};
  el.dataset.who = who;
  el.classList.toggle("pair", who === "Household" && Object.keys(photos).length > 0);
  if (who === "Household") {
    const ppl = data?.people || ["Arash", "Kelsey"];
    el.innerHTML = Object.keys(photos).length
      ? ppl.map((p) => (photos[p] ? `<img src="${photos[p]}" alt="">` : `<i>${esc(p[0])}</i>`)).join("")
      : "H";
  } else {
    el.innerHTML = photos[who] ? `<img src="${photos[who]}" alt="">` : esc(who[0]);
  }
}

// Person picker (custom dropdown)
const ddBtn = $("#who-btn"), ddMenu = $("#who-menu");
function openMenu(open) {
  ddMenu.hidden = !open;
  ddBtn.setAttribute("aria-expanded", String(open));
  if (open) (ddMenu.querySelector('[aria-selected="true"]') || ddMenu.firstElementChild).focus();
}
function pick(v) { openMenu(false); ddBtn.focus(); go({ view: v, drill: null, cutTarget: null }); }
ddBtn.addEventListener("click", (e) => { e.stopPropagation(); openMenu(ddMenu.hidden); });
ddMenu.querySelectorAll("li").forEach((li) => {
  li.tabIndex = -1;
  li.addEventListener("click", () => pick(li.dataset.view));
});
ddMenu.addEventListener("keydown", (e) => {
  const items = [...ddMenu.querySelectorAll("li")], i = items.indexOf(document.activeElement);
  if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (i >= 0) pick(items[i].dataset.view); }
  else if (e.key === "Escape") { openMenu(false); ddBtn.focus(); }
});
document.addEventListener("click", (e) => { if (!$("#who-dd").contains(e.target)) openMenu(false); });
window.addEventListener("popstate", () => { readURL(); render(); });
document.querySelectorAll(".tabs a[data-tab]").forEach((a) => a.addEventListener("click", (e) => {
  e.preventDefault(); go({ tab: a.dataset.tab, drill: null }); window.scrollTo(0, 0);
}));
let lastWide = wideW();
window.addEventListener("resize", () => { if (wideW() !== lastWide) { lastWide = wideW(); render(); } });

function showApp() {
  base = data;
  loadCuts().then(render);
  readURL(); writeURL(false); $("#lock").hidden = true; $("#app").hidden = false; render(); }

// ---------- render ----------
function currentTab() { return tabState; }

function render() {
  if (!data || !base) return;
  data = withCuts(base, activeCuts());
  if (!VIEWS.includes(view)) view = "Household";
  const tab = currentTab();
  document.querySelectorAll(".tabs a").forEach((a) => (a.dataset.tab === tab ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  $("#who-name").textContent = view;
  paintAvatar($("#who-avatar"), view);
  ddMenu.querySelectorAll("li").forEach((li) => paintAvatar(li.querySelector(".avatar"), li.dataset.view));
  ddMenu.querySelectorAll("li").forEach((li) => li.setAttribute("aria-selected", String(li.dataset.view === view)));
  $("#page-title").textContent = { cut: "Budgets", save: "Save", overview: "Overview", investments: "Investments", alerts: "Alerts" }[tab] || "";

  const gen = new Date(data.generated_at);
  $("#updated").textContent = `${gen.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;
  const notes = [];
  if ((Date.now() - gen) / 36e5 > STALE_HOURS) notes.push(`Data is from ${gen.toLocaleDateString("en-US", { month: "long", day: "numeric" })}. The daily sync may have failed.`);
  if (data.warnings?.length) notes.push(`Missing: ${data.warnings.map(esc).join("; ")}`);
  $("#banner").hidden = !notes.length;
  $("#banner").innerHTML = notes.join("<br>");

  const alerts = (data.alerts || []).filter((a) => owns(a.owner) || a.owner === "Household");
  $("#alert-count").hidden = !alerts.length;
  $("#alert-count").textContent = alerts.length;

  const v = data.views[view];
  const html = drill ? categoryDetail(drill) : tab === "cut" ? cut(v) : tab === "save" ? save(v) : tab === "overview" ? overview(v) : tab === "spending" ? spending(v)
    : tab === "subscriptions" ? subscriptions(v) : tab === "investments" ? investments(v) : alertsTab(alerts);
  const c = $("#content");
  c.innerHTML = html;
  if (tab === "alerts") paintPushCard();   // fills in whether this device already gets alerts
  // Group the number tiles into one titled panel at the top of each tab.
  const monthName = new Date(data.month + "-15").toLocaleDateString("en-US", { month: "long" });
  const PANEL = { cut: "Summary", save: "Summary", overview: "Summary", investments: "Summary", alerts: "Summary" };
  c.querySelectorAll(":scope > .tiles").forEach((t) => {
    const p = document.createElement("section");
    p.className = "panel";
    p.innerHTML = `<div class="ph">${esc(drill ? "This category" : PANEL[tab] || "")}</div>`;
    t.replaceWith(p);
    p.appendChild(t);
  });
  c.querySelectorAll("[data-cat]").forEach((g) => {
    const open = (e) => {
      go({ drill: g.dataset.cat }); window.scrollTo(0, 0);
    };
    g.addEventListener("click", open);
    if (g.tagName === "DIV") g.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === g) open(e); });
  });
  c.querySelector("[data-back]")?.addEventListener("click", () => go({ drill: null }));
  const ci = c.querySelector("#cut-input");
  if (ci) {
    let t;
    // an empty box counts as a $0 cut, so the page always matches what's typed
    const amount = () => { const n = parseFloat(ci.value.replace(/[^0-9.]/g, "")); return Number.isFinite(n) && n >= 0 ? n : 0; };
    ci.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const typed = ci.value, fromEnd = typed.length - ci.selectionStart;   // keep the cursor where it was (usually the end)
        go({ cutTarget: amount(), quiet: true });
        const again = $("#cut-input");
        if (typed.trim() === "") again.value = "";            // leave it empty while typing
        const pos = Math.max(0, again.value.length - fromEnd);
        again.focus(); again.setSelectionRange(pos, pos);
      }, 350);
    });
    // leaving the box: apply right away, and show 0 instead of an empty box
    ci.addEventListener("blur", () => {
      clearTimeout(t);
      const n = amount();
      if (n !== cutTarget && ci.value !== String(Math.round(cutTarget ?? -1))) go({ cutTarget: n, quiet: true });
      else if (ci.value.trim() === "") ci.value = "0";
    });
  }
  c.querySelector("#cut-reset")?.addEventListener("click", () => go({ cutTarget: "off", draftShares: null, quiet: true }));
  c.querySelector("#cut-cancel")?.addEventListener("click", () => go({ cutTarget: null, draftShares: null, quiet: true }));
  c.querySelector("#cut-save")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true; btn.innerHTML = '<span class="spin" aria-label="Saving"></span>';
    const saved = { ...readCuts() };
    const next = activeCuts()[view];
    if (cutTarget === "off" || !next) delete saved[view]; else saved[view] = { cut: Math.round(next.cut), shares: next.shares };
    if (await writeCuts(saved)) go({ cutTarget: null, draftShares: null, quiet: true });
    else { btn.disabled = false; btn.textContent = "Retry"; btn.closest(".tile").querySelector(".ts").textContent = "couldn't save, check the connection"; }
  });
  if (tab === "save" && !drill) wireWhatIf(v);
}

// Monthly columns for in (work, rental) vs out (personal, rental, put away).
function monthsChart(d) {
  const ms = d.months.slice(-12).map((m) => ({
    label: mon(m.month), partial: m.month === data.month,
    inParts: [{ v: m.work_in, color: 0 }, { v: m.rental_in, color: 1 }],
    outParts: [{ v: m.personal_out, color: 3 }, { v: m.rental_out, color: 4 }, { v: Math.max(0, m.saving), color: 2 }],
  }));
  return monthColumns(ms, [{ label: "Salary", color: 0 }, { label: "Rent received", color: 1 }, { label: "Personal", color: 3 }, { label: "Rental costs", color: 4 }, { label: "Saved", color: 2 }],
    "Money in (left bar) and out (right bar) by month", wideW());
}

// ---------- Today: safe to spend and stop signals ----------

function dailyCumulative(filter) {
  const days = data.views.Household.today.day, cum = new Array(days).fill(0);
  data.transactions.filter((t) => t.kind === "expense" && t.area === "personal" && filter(t)).forEach((t) => {
    const d = Number(t.date.slice(8, 10));
    if (d >= 1 && d <= days) cum[d - 1] += t.amount;
  });
  for (let i = 1; i < cum.length; i++) cum[i] += cum[i - 1];
  return cum;
}

function signalRow(r) {
  const drivers = r.drivers.length ? `<div class="ts">${r.drivers.map((m) => `${esc(m.name)} ${usd(m.amount)}`).join(" · ")}</div>` : "";
  const msg = r.signal === "stop" ? `<b class="negt2">${usd(r.note_amount)} over</b>`
    : r.signal === "slow" ? `<b class="warnt">pace ${usd(r.projected)}</b> · ${usd(r.note_amount)}/day left`
    : r.bill ? (r.spent < 0.5 ? "bill not paid yet" : "bill paid")
    : `${usd(r.note_amount)}/day left`;
  return `<div class="sig" role="button" tabindex="0" data-cat="${esc(r.id)}"><div class="sigtop"><span class="sn">${esc(nice(r.name))}</span>`
    + `<span class="sv">${usd(r.spent)}<span class="muted"> / ${usd(r.plan)}</span></span></div>`
    + minibar(r.spent, r.plan, r.projected) + `<div class="sigmsg">${msg}</div>${drivers}</div>`;
}

// This month's budget progress, shared by Overview (pace) and Cut (pause / on track).
// With a what-if cut, this month's lists use the new budgets too (same split as the bars).
function whatIfToday(v) { return v.today; }

// This month with new per-person budgets. plans = {"Arash|<catId>": $}; a household row adds both people.
function replanToday(t, plans) {
  const daysLeft = t.days_left || 1;
  const owners = {};
  (t.budget_pairs || []).forEach(([o, c]) => { (owners[c] ||= []).push(o); });
  const signals = t.signals.map((r) => {
    const who = owners[r.id];
    if (!who || !who.some((o) => `${o}|${r.id}` in plans)) return r;
    const plan = who.reduce((a, o) => a + (plans[`${o}|${r.id}`] ?? 0), 0), left = plan - r.spent - (r.bills_due || 0);
    let signal = "ok", note = r.bill ? null : Math.max(0, left) / daysLeft;
    if (r.spent > plan) { signal = "stop"; note = r.spent - plan; }
    else if (!r.bill && r.projected > plan * 1.05) signal = "slow";
    return { ...r, plan, signal, note_amount: note };
  });
  const order = { stop: 0, slow: 1, ok: 2 };
  signals.sort((a, b) => order[a.signal] - order[b.signal] || (b.spent - (b.plan || 0)) - (a.spent - (a.plan || 0)));
  const plan = signals.reduce((a, r) => a + (r.plan || 0), 0), left = plan - t.spent - (t.bills_due || 0);
  return { ...t, signals, plan, left, per_day: Math.max(0, left) / daysLeft };
}

// ---------- Saved cuts ----------
// Arash and Kelsey each set one monthly cut on the Budgets tab. It's spread over their budgeted
// categories (see spreadCut) and applied to every tab; Household is always the two added up.
// Saved on this device. cutTarget is an unsaved preview for the person on screen.
// Shared through cuts.csv in a small private repo (data.settings has its address and a key
// that can only touch that repo). This device keeps a copy in case GitHub can't be reached.
let sharedCuts = null, cutsSha = null;
const asCut = (o) => (typeof o === "number" ? { cut: o, shares: {} } : { cut: o.cut || 0, shares: o.shares || {} });
function readCuts() {
  let c = sharedCuts;
  if (!c) { try { c = JSON.parse(localStorage.getItem("savedCuts")) || {}; } catch { c = {}; } }
  return Object.fromEntries(Object.entries(c).map(([p, o]) => [p, asCut(o)]));
}
function keepLocal(c) { try { localStorage.setItem("savedCuts", JSON.stringify(c)); } catch { /* private mode */ } }
// cuts.csv:  person,item,value   e.g.  Kelsey,cut,200  and  Kelsey,Groceries,10  (10% of her cut)
function parseCuts(csv) {
  const lines = csv.trim().split(/\r?\n/), head = lines.shift() || "", out = {};
  lines.forEach((l) => {
    const f = l.split(","), p = f[0]?.trim(), val = parseFloat(f[f.length - 1]);
    if (!p || !Number.isFinite(val)) return;
    if (head.startsWith("person,cut")) { out[p] = { cut: val, shares: {} }; return; }   // first, older format
    const item = f.slice(1, -1).join(",").trim(), o = (out[p] ||= { cut: 0, shares: {} });
    if (item === "cut") o.cut = val; else if (item) o.shares[item] = val;
  });
  return out;
}
const cutsCsv = (c) => "person,item,value\n" + Object.entries(c).flatMap(([p, o]) => [`${p},cut,${Math.round(o.cut)}`,
  ...Object.entries(o.shares || {}).map(([k, v]) => `${p},${k},${Math.round(v)}`)]).join("\n") + "\n";
function settingsApi(init = {}) {
  const s = base?.settings;
  if (!s?.token) return null;
  return fetch(`https://api.github.com/repos/${s.repo}/contents/cuts.csv`, { cache: "no-store", ...init,
    headers: { Authorization: `Bearer ${s.token}`, Accept: "application/vnd.github+json", ...(init.headers || {}) } })
    .catch(() => null);   // offline or blocked: treated as "couldn't save"
}
async function loadCuts() {
  try {
    const res = await settingsApi();
    if (!res?.ok) return;
    const j = await res.json();
    cutsSha = j.sha; sharedCuts = parseCuts(atob(j.content.replace(/\n/g, ""))); keepLocal(sharedCuts);
  } catch { /* offline: this device's copy */ }
}
async function writeCuts(c) {
  keepLocal(c);
  if (!base?.settings?.token) { sharedCuts = null; return true; }
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!cutsSha || attempt) await loadCuts();
    const res = await settingsApi({ method: "PUT", body: JSON.stringify({
      message: `${view} cut: ${c[view] == null ? "Monarch budgets" : "$" + Math.round(c[view].cut)}`,
      content: btoa(cutsCsv(c)), sha: cutsSha || undefined }) });
    if (res?.ok) { cutsSha = (await res.json()).content.sha; sharedCuts = c; return true; }
    if (res?.status !== 409) break;   // 409: someone else saved first, so fetch and try once more
  }
  return false;
}
let draftShares = null;   // unsaved % edits for the person on screen: {Groceries: 10, Gas: null (= back to auto)}
function activeCuts() {
  const c = readCuts();
  if (view === "Household" || (cutTarget == null && !draftShares)) return c;
  if (cutTarget === "off") { delete c[view]; return c; }
  const cur = c[view] || { cut: 0, shares: {} }, shares = { ...cur.shares, ...draftShares };
  Object.keys(shares).forEach((k) => shares[k] == null && delete shares[k]);
  c[view] = { cut: cutTarget ?? cur.cut, shares };
  return c;
}

function withCuts(b, cuts) {
  const people = (b.people || ["Arash", "Kelsey"]).filter((p) => cuts[p] != null && b.views[p]?.cut?.focus);
  if (!people.length) return b;
  const views = { ...b.views }, plans = {}, gapOf = (rows) => rows.reduce((a, r) => a + Math.max(0, r.typical - (r.plan || 0)), 0);
  const recut = (c, rows) => {
    rows = rows.map((r) => ({ ...r, save_year: Math.max(0, r.typical - (r.plan || 0)) * 12 })).sort((x, y) => y.save_year - x.save_year);
    return { ...c, categories: rows, plan: rows.reduce((a, r) => a + (r.plan || 0), 0), save_year_to_plan: gapOf(rows) * 12,
      save_year_top3: rows.slice(0, 3).reduce((a, r) => a + r.save_year, 0) };
  };
  people.forEach((p) => spreadCut(b.views[p].cut.categories, cuts[p].cut, cuts[p].shares).forEach((r) => { plans[`${p}|${r.id}`] = r.plan; }));
  Object.keys(views).forEach((name) => {
    const v = views[name], who = name === "Household" ? b.people || ["Arash", "Kelsey"] : [name];
    if (!who.some((p) => people.includes(p)) || !v.cut) return;
    const rows = v.cut.categories.map((r) => { const k = `${r.owner || name}|${r.id}`; return k in plans ? { ...r, plan: plans[k] } : r; });
    const c = recut(v.cut, rows);
    const s = v.save, free = s.typical_free;
    const rate = (m) => ({ ...s.goal.plan, per_month: free + m });
    views[name] = { ...v, cut: c, today: replanToday(v.today, plans),
      save: { ...s, goal: { ...s.goal, top3: rate(c.save_year_top3 / 12), plan: rate(c.save_year_to_plan / 12) } } };
  });
  return { ...b, views };
}

function monthParts(v) {
  const t = whatIfToday(v);
  const stop = t.signals.filter((r) => r.signal === "stop"), slow = t.signals.filter((r) => r.signal === "slow");
  const ok = t.signals.filter((r) => r.signal === "ok");
  const pairs = t.budget_pairs ? new Set(t.budget_pairs.map(([o, c]) => `${o}|${c}`)) : null;
  const cum = dailyCumulative((x) => owns(x.owner) && (!pairs || pairs.has(`${x.owner}|${x.category_id}`)));
  const monthName = new Date(data.month + "-15").toLocaleDateString("en-US", { month: "long" });
  return { t, stop, slow, ok, cum, monthName };
}

function paceCard(v) {
  const { t, cum, monthName } = monthParts(v);
  return card(`Spending vs budget · day ${t.day} of ${t.days_in_month}`, pace(cum, t.days_in_month, t.plan, t.projected, "Budgeted spending so far against an even pace", wideW())
    + `<div class="key"><i class="k ln2k"></i>spent so far<i class="k evenk"></i>on-budget pace<i class="k projk"></i>where you'll end</div>`, "wide");
}

function thisMonthGroup(v) {
  const { stop, slow, ok, monthName } = monthParts(v);
  const row = (r) => signalRow(r);
  return `<section class="panel group"><div class="ph">This month</div><div class="cards inner">
    ${card(`Over budget (${stop.length})`, stop.length ? `<div class="sigs">${stop.map(row).join("")}</div>` : empty("Nothing over budget"))}
    ${slow.length ? card(`Heading over budget (${slow.length})`, `<div class="sigs">${slow.map(row).join("")}</div>`) : ""}
    ${card(`Under budget (${ok.length})`, ok.length ? `<div class="sigs">${ok.map(row).join("")}</div>` : empty("—"))}
  </div></section>`;
}

// ---------- Cut: where the plan and real life part ways ----------

function cutRow(r) {
  const trend = r.trend_pct == null ? "" : r.trend_pct > 10 ? ` · <span class="negt2">rising ${Math.round(r.trend_pct)}%</span>`
    : r.trend_pct < -10 ? ` · <span class="post">falling ${Math.round(-r.trend_pct)}%</span>` : "";
  const drivers = r.drivers.length ? `<div class="ts">${r.drivers.map((m) => `${esc(m.name)} ${usd(m.per_month)}/mo`).join(" · ")}</div>` : "";
  return `<button class="sig cutrow" data-cat="${esc(r.id)}"><div class="cutmain"><div class="sigtop"><span class="sn">${esc(nice(r.name))}</span>`
    + `<span class="sv save">${usd(r.save_year)}<span class="muted">/yr</span></span></div>`
    + `<div class="sigmsg">typical ${usd(r.typical)}/mo vs budget ${usd(r.plan)} · over ${r.months_over} of ${r.months.length} months${trend}</div>`
    + `${drivers}</div>${spark(r.months, r.plan)}</button>`;
}

// What-if: change the monthly cut, starting from the budgets you already have.
// The default cut is "normal month minus budget" over all categories. Only the difference moves:
//  - a bigger cut takes the extra from each category by its "room" (normal month minus its best
//    recent month: money you've already shown you can go without). Budgets set above the normal
//    month are first brought down to it, since they don't save anything. Never below $0.
//  - a smaller cut gives money back in proportion to what each category is already cutting.
// So raising the cut can only lower a budget, never raise it.
let cutTarget = null; // $/month from the Cut tile (and ?cut= in the URL); null = saved budgets
// shares: an optional % per category name that locks its part of the extra cut.
function spreadCut(rows, total, shares = {}) {
  const room = rows.map((r) => Math.max(0, r.typical - Math.min(...r.months.map((m) => Math.max(0, m)))));
  const start = rows.map((r) => r.plan ?? r.typical);
  const owed = rows.map((r, i) => Math.max(0, r.typical - start[i]));   // what each already cuts
  const gap0 = owed.reduce((a, b) => a + b, 0), delta = total - gap0;
  let plans = start;
  if (delta < -0.5 && gap0 > 0) {
    const back = Math.min(-delta, gap0);
    plans = start.map((s, i) => s + (back * owed[i]) / gap0);
  } else if (delta > 0.5) {
    const capped = start.map((s, i) => Math.min(s, rows[i].typical));
    const pin = rows.map((r) => shares?.[r.name]);
    const pinSum = pin.reduce((a, x) => a + (x ?? 0), 0), scale = pinSum > 100 ? 100 / pinSum : 1;
    const free = Math.max(0, 100 - pinSum);
    const freeRoom = room.reduce((a, x, i) => a + (pin[i] == null ? x : 0), 0);
    const freeSize = rows.reduce((a, r, i) => a + (pin[i] == null ? r.typical : 0), 0) || 1;
    const w = rows.map((r, i) => (pin[i] != null ? (pin[i] * scale) / 100
      : (free / 100) * (freeRoom ? room[i] / freeRoom : r.typical / freeSize)));
    plans = capped.map((s, i) => Math.max(0, s - delta * w[i]));
  }
  return rows.map((r, i) => ({ ...r, plan: plans[i], cutAmt: r.typical - plans[i], room: room[i] }));
}

function cut(v) {
  const c = v.cut;
  if (!c.months.length) return empty("Needs at least one full month of history.");
  const saved = readCuts(), people = data.people || ["Arash", "Kelsey"];
  const house = view === "Household", preview = !house && (cutTarget != null || draftShares != null) && c.focus;
  const own = house ? people.some((p) => saved[p] != null) : saved[view] != null;
  const span = `${mon(c.months[0])}–${mon(c.months[c.months.length - 1])}`;
  const fix = c.categories.filter((r) => r.save_year > 0);
  const gapRows = c.categories.filter((r) => r.typical > 0 || r.plan).slice(0, 12)
    .map((r) => ({ label: nice(r.name), plan: r.plan, typical: r.typical, id: r.id }));
  const totals = c.months.map((m, i) => ({ label: mon(m), v: c.monthly_totals[i], plan: c.plan || null }));
  return `
  <div class="tiles">
    ${(() => {
      // all four tiles come from the same per-category numbers, so they add up
      const spend = c.categories.reduce((x, r) => x + r.typical, 0), budget = c.categories.reduce((x, r) => x + (r.plan || 0), 0);
      const gap = c.categories.reduce((x, r) => x + Math.max(0, r.typical - (r.plan || 0)), 0);
      const shown = preview && cutTarget !== "off" ? cutTarget ?? gap : gap;
      const cutTile = house || !c.focus
        ? tile("Cut", `${usd(gap)}<span class="unit">/mo</span>`, house ? people.join(" + ") : "to hit budget", gap > 0 ? "down" : "up")
        : `<div class="tile ${gap > 0 ? "down" : "up"} cutedit${preview ? " previewing" : ""}"><div class="tl">Cut <span class="edit-hint">✎ edit</span></div>`
          + `<div class="tv"><span class="cur">$</span><input id="cut-input" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="${Math.round(shown)}" aria-label="Monthly cut"><span class="unit">/mo</span></div>`
          + (preview
            ? `<div class="ts">preview</div><div class="cutbtns"><button class="btn primary" id="cut-save">Save</button><button class="btn" id="cut-cancel">Cancel</button></div>`
            : `<div class="ts">${own ? `saved · <button class="reset" id="cut-reset">use Monarch budgets</button>` : "to hit budget"}</div>`)
          + `</div>`;
      return tile("Spending", `${usd(spend)}<span class="unit">/mo</span>`, "normal month")
        + tile("Budget", `${usd(budget)}<span class="unit">/mo</span>`, preview ? "preview" : own ? "from your cut" : "goal")
        + cutTile
        + tile("Save", `${usd(gap * 12)}<span class="unit">/yr</span>`, "if you cut", "up");
    })()}
  </div>
  ${thisMonthGroup(v)}
  <section class="panel group"><div class="ph">Where to cut</div><div class="cards inner">
    ${card("Normal month vs budget", fix.length ? cutBars(fix.map((r) => ({
        label: nice(r.name), typical: r.typical, budget: r.plan, save_year: r.save_year, id: r.id,
        top: r.drivers[0] && r.average ? `${r.drivers[0].name} ${Math.round((100 * r.drivers[0].per_month) / r.average)}%` : null,
      })), "Normal month against budget per category", wideW())
      + '<div class="key"><i class="kb s0b"></i>budget<i class="kb negb"></i>over budget (the part to cut) · tap a bar to see purchases</div>'
      : empty("Every category is at or under budget"), "wide")}
    ${c.focus ? "" : card(`Steady spending, no budget (${usd(c.unplanned_typical)}/mo)`, c.unplanned.length
      ? hbars(c.unplanned.map((r) => ({ label: r.name, value: r.typical, id: r.id, cls: "s5" })), "Typical month with no budget")
        + '<div class="key">typical month · add a budget for these in Monarch</div>' : empty("None"))}
    ${c.focus ? "" : card("Fixed bills (hard to cut)", c.bills.length ? table(["Bill", "Typical", "Plan"], c.bills.map((r) =>
      [esc(r.name), usd(r.typical), r.plan ? `<span class="${r.typical > r.plan ? "negt2" : ""}">${usd(r.plan)}</span>` : '<span class="muted">none</span>'])) : empty("None"))}
  </div></section>
  <section class="panel group"><div class="ph">Over time</div><div class="cards inner">
    ${card(`Spending per month · ${c.focus ? "budgeted categories" : "personal"}`, line(totals, "Personal spending by month against plan", wideW()), "wide")}
  </div></section>`;
}

// ---------- Save: free cash, emergency fund date, what-if ----------

const monthYear = (iso) => (iso ? new Date(iso + "T12:00:00").toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "never");
function reachText(rate, need) {
  if (need <= 0) return "reached";
  if (rate <= 0) return "never at this pace";
  const m = Math.ceil(need / rate), d = new Date(data.as_of + "T12:00:00");
  d.setDate(1); d.setMonth(d.getMonth() + m);
  return `${monthYear(d.toISOString().slice(0, 10))} · ${m} months`;
}

function save(v) {
  const s = v.save, g = s.goal, c = v.cut;
  const quick = s.cancel_yearly + s.cards.reduce((a, x) => a + x.interest_year, 0);
  const levers = [...c.categories.filter((r) => r.typical > 0), ...c.unplanned].sort((a, b) => b.typical - a.typical).slice(0, 6);
  const rates = [
    { label: "As you are", per_month: s.typical_free, cls: "gnow" },
    { label: "Top 3 to plan", per_month: g.top3.per_month, cls: "gtop" },
    { label: "Everything to plan", per_month: g.plan.per_month, cls: "gplan" },
  ];
  return `
  <div class="tiles">
    ${tile("Left each month", signed(s.typical_free), `in ${usd(s.typical_in)} − out ${usd(s.typical_out)}`, s.typical_free < 0 ? "down" : "up")}
    ${tile("Left, with bonuses", signed(s.average_free), "average month", s.average_free < 0 ? "down" : "")}
    ${tile("Emergency fund full", g.now.date ? monthYear(g.now.date) : "Never", g.now.date ? `in ${g.now.months} months` : "at this rate", g.now.date ? "" : "down")}
    ${tile("Easy savings", `${usd(quick)}<span class="unit">/yr</span>`, "cancel + card interest", quick ? "up" : "")}
  </div>
  <section class="panel group"><div class="ph">Emergency fund</div><div class="cards inner">
    ${card(`Saved ${usd(g.have)} of ${usd(g.target)}`, `<div id="goalchart">${goalChart(g.have, g.target, rates, 36, "Emergency fund over the next 36 months", wideW())}</div>`
      + `<div class="key"><i class="k gnowk"></i>now: ${reachText(s.typical_free, g.need)}<i class="k gtopk"></i>top 3 on budget: ${reachText(g.top3.per_month, g.need)}<i class="k gplank"></i>all on budget: ${reachText(g.plan.per_month, g.need)}</div>`, "wide")}
    ${card("Try spending less on…", `<div class="whatif">${levers.map((r, i) => `<label class="lever"><span class="ln">${esc(r.name)}<span class="muted"> ${usd(r.typical)}/mo</span></span>`
      + `<input type="range" min="0" max="60" step="5" value="0" data-i="${i}" aria-label="Cut ${esc(r.name)} by percent"><b data-out="${i}">0%</b></label>`).join("")}</div>`
      + `<div class="wiresult" id="wiresult"></div>`, "tall")}
  </div></section>
  <section class="panel group"><div class="ph">Money left over</div><div class="cards inner">
    ${card("Left over each month", posneg(s.monthly_free.map((m) => ({ label: mon(m.month), v: m.free })), "Money left over each month after spending"))}
  </div></section>
  <section class="panel group"><div class="ph">Easy savings</div><div class="cards inner">
    ${card(`Subscriptions to cancel (${usd(s.cancel_yearly)}/yr)`, s.cancel.length ? table(["Charge", "Per year"], s.cancel.map((x) =>
      [`${esc(x.name)}<div class="ts">${esc(x.category || "")} · ${FREQ[x.frequency] || esc(x.frequency)}</div>`, usd(x.yearly)])) : empty("No subscriptions to cancel"))}
    ${card("Cards charging interest", s.cards.length ? table(["Card", "Owed", "Interest/yr"], s.cards.map((x) =>
      [`${esc(x.name.replace(/\s*\(\.\.\.\d+\)/, ""))}<div class="ts">${x.rate}% APR · pay this first</div>`, usd(x.owed), `<span class="negt2">${usd(x.interest_year)}</span>`])) : empty("No high-interest balances"))}
  </div></section>`;
}

function wireWhatIf(v) {
  const box = document.querySelector(".whatif");
  if (!box) return;
  const s = v.save, c = v.cut, g = s.goal;
  const levers = [...c.categories.filter((r) => r.typical > 0), ...c.unplanned].sort((a, b) => b.typical - a.typical).slice(0, 6);
  const update = () => {
    let extra = 0;
    box.querySelectorAll("input").forEach((el) => {
      const i = Number(el.dataset.i), p = Number(el.value) / 100;
      extra += levers[i].typical * p;
      box.querySelector(`[data-out="${i}"]`).textContent = p ? `−${usd(levers[i].typical * p)}` : "0%";
    });
    const rate = s.typical_free + extra;
    document.getElementById("wiresult").innerHTML = extra
      ? `<div class="wibig">+${usd(extra)}<span class="unit">/mo</span> · ${usd(extra * 12)}<span class="unit">/yr</span></div>`
        + `<div class="ts">Left over each month: ${signed(rate)} · $32K fund: <b>${reachText(rate, g.need)}</b></div>`
      : '<div class="ts">Drag a slider to see the effect.</div>';
    document.getElementById("goalchart").innerHTML = goalChart(g.have, g.target, [
      { label: "As you are", per_month: s.typical_free, cls: "gnow" },
      { label: "Top 3 to plan", per_month: g.top3.per_month, cls: "gtop" },
      { label: "Everything to plan", per_month: g.plan.per_month, cls: "gplan" },
      ...(extra ? [{ label: "Your what-if", per_month: rate, cls: "gwi" }] : []),
    ], 36, "Emergency fund over the next 36 months", wideW());
  };
  box.querySelectorAll("input").forEach((el) => el.addEventListener("input", update));
  update();
}

function overview(v) {
  const o = v.overview, d = v.dash, t = d.this_month, ef = o.emergency_fund;
  const inTotal = t.work_in + t.rental_in, outTotal = t.personal_out + t.rental_out + t.saving;
  return `
  <div class="tiles">
    ${(() => { const t = v.today; return t.left < 0 ? tile("Over budget", usd(-t.left), `budget ${usd(t.plan)}`, "down")
      : tile("Safe to spend", `${usd(t.per_day)}<span class="unit">/day</span>`, `${usd(t.left)} left`, "up"); })()}
    ${tile("Net worth", usd(o.net_worth), `${kusd(o.net_worth_excl_retirement)} w/o retirement`)}
    ${tile("Cash", usd(o.cash), t.cash_change == null ? "no history yet" : `${signed(t.cash_change)} this month`, t.cash_change < 0 ? "down" : "")}
    <div class="tile ef"><div><div class="tl">Emergency fund</div><div class="tv">${usd(ef.current)}</div><div class="ts">of ${usd(ef.target)}</div></div>${ring(ef.current || 0, ef.target, "Emergency fund progress")}</div>
  </div>
  <section class="panel group"><div class="ph">This month</div><div class="cards inner">${paceCard(v)}</div></section>
  <section class="panel group"><div class="ph">Net worth</div><div class="cards inner">
    ${card("What you own", donut(d.net_worth_mix.assets.map((a) => ({ ...a, color: colorOf(a.key) })), "Assets", kusd(d.net_worth_mix.assets.reduce((s, a) => s + a.value, 0)), "Assets by type"))}
    ${card("What you owe", d.net_worth_mix.debts.length ? donut(d.net_worth_mix.debts.map((a, i) => ({ ...a, color: 4 + (i % 4) })), "Debts", kusd(d.net_worth_mix.debts.reduce((s, a) => s + a.value, 0)), "Debts by type") : empty("No debts"))}
  </div></section>
  <section class="panel group"><div class="ph">Money in and out</div><div class="cards inner">
    ${card(`This month: in ${kusd(inTotal)} · out ${kusd(outTotal)}`,
      split([{ label: "Salary", value: t.work_in, color: 0 }, { label: "Rent received", value: t.rental_in, color: 1 }], "Money in this month")
      + '<div class="gap"></div>'
      + split([{ label: "Personal", value: t.personal_out, color: 3 }, { label: "Rental costs", value: t.rental_out, color: 4 }, { label: "Saved", value: t.saving, color: 2 }], "Money out this month"))}
    ${card("Money in vs out, each month", monthsChart(d), "wide")}
  </div></section>`;
}

const KIND_COLOR = { cash: 0, retirement: 1, brokerage: 2, crypto: 3, property: 5, vehicle: 6, other_asset: 7 };
const colorOf = (k) => KIND_COLOR[k] ?? 7;

function spending(v) {
  const d = v.dash, t = d.this_month, s = v.spending, din = s.dining;
  const plan = t.personal_plan;
  const cats = d.personal_categories.slice(0, 12).map((c) => ({ label: c.name, value: c.spent, plan: c.plan, id: c.id }));
  const personalLine = d.months.slice(-12).map((m) => ({ label: mon(m.month), v: m.personal_out, plan: plan || null }));
  return `
  <div class="tiles">
    ${tile("Personal spent", usd(t.personal_out), plan ? `plan ${usd(plan)}` : mon(data.month), plan && t.personal_out > plan ? "down" : "")}
    ${tile("Rental costs", usd(d.rental.out), `rent in ${usd(d.rental.in)}`)}
    ${tile("Rental net", signed(d.rental.net), mon(data.month), d.rental.net < 0 ? "down" : "up")}
    ${tile("Put away", usd(t.saving), mon(data.month))}
  </div>
  <div class="cards">
    ${card(plan ? "Personal: spent vs plan" : "Personal by category", hbars(cats, "Spending by category") + (plan ? '<div class="key"><i class="k tick"></i>plan</div>' : ""), "tall")}
    ${card("Where it went", treemap(d.personal_groups.map((g) => ({ label: g.name, value: g.spent })), "Personal spending by group"))}
    ${card(`Dining (cap ${usd(din.cap)})`, gauge(din.spent, din.cap, din.spent > din.cap ? `${usd(din.spent - din.cap)} over` : `${usd(din.cap - din.spent)} left`, 0.85, "Dining against its cap"))}
    ${card("Rentals this month", hbars([{ label: "Rent in", value: d.rental.in, cls: "s1" }, ...d.rental.costs.map((c) => ({ label: c.name, value: c.spent, cls: "s4" }))], "Rental money in and costs"))}
    ${card("Personal spending by month", line(personalLine, "Personal spending by month", wideW()), "wide")}
  </div>`;
}

function categoryDetail(catId) {
  const txs = data.transactions.filter((t) => t.category_id === catId && owns(t.owner) && t.kind === "expense");
  const name = txs[0]?.category || "Category";
  const total = txs.reduce((s, t) => s + t.amount, 0);
  const from = { cut: "budgets", save: "Save", overview: "Overview", investments: "Investments", alerts: "Alerts" }[currentTab()] || "back";
  return `<button class="back" data-back><span class="arrow">←</span> Back to ${from}</button>
    <div class="tiles">${tile(name, usd(total), `${txs.length} transactions · ${mon(data.month)}`)}</div>
    <div class="card">${txs.length ? table(["Merchant", "Date", "Amount"], txs.map((t) =>
      [`${esc(t.merchant)}<div class="ts">${esc(t.account || "")}${view === "Household" ? ` · ${esc(t.owner)}` : ""}${t.pending ? " · pending" : ""}</div>`, day(t.date), cents(t.amount)])) : empty("None")}</div>`;
}

function subscriptions(v) {
  const s = v.subscriptions;
  const byCat = {};
  s.items.forEach((i) => { byCat[i.category || "Other"] = (byCat[i.category || "Other"] || 0) + i.monthly; });
  const catRows = Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, val]) => ({ label: k, value: val, cls: "s2" }));
  const next30 = s.upcoming_30_days.reduce((a, u) => a + u.amount, 0);
  const tl = s.upcoming_30_days.map((u, i) => ({ ...u, key: i }));
  return `
  <div class="tiles">
    ${tile("Per month", usd(s.monthly_total), `${s.items.length} charges`)}
    ${tile("Per year", usd(s.monthly_total * 12))}
    ${tile("Next 30 days", usd(next30), `${s.upcoming_30_days.length} charges`)}
    ${tile("Not reviewed", String(s.unreviewed_in_monarch || 0), "in Monarch", s.unreviewed_in_monarch ? "down" : "")}
  </div>
  <div class="cards">
    ${card("Next 30 days", tl.length ? timeline(tl, data.as_of, 30, "Charges in the next 30 days", wideW()) : empty("Nothing due"), "wide")}
    ${card("Per month by category", catRows.length ? hbars(catRows, "Monthly cost by category") : empty("None"))}
    ${card("All charges", s.items.length ? table(["Charge", "How often", "Per month"], s.items.map((i) =>
      [`${esc(i.name)}${view === "Household" ? `<div class="ts">${esc(i.owner)}</div>` : ""}`, FREQ[i.frequency] || esc(i.frequency), cents(i.monthly)])) : empty("None"), "tall")}
  </div>`;
}

function investments(v) {
  const iv = v.investments;
  const kinds = [["retirement", "Retirement", 1], ["brokerage", "Brokerage", 2], ["crypto", "Crypto", 3]];
  // Crypto counts wherever it sits (Bitcoin ETFs in BrokerageLink too), so the
  // other two buckets leave their crypto out and the three add up to the total.
  const mix = { retirement: 0, brokerage: 0, crypto: 0 };
  iv.accounts.forEach((a) => {
    const c = a.kind === "crypto" ? a.balance : a.crypto_value;
    mix.crypto += c;
    if (a.kind !== "crypto") mix[a.kind] += a.balance - c;
  });
  const holdings = iv.accounts.flatMap((a) => a.holdings.map((h) => ({ ...h, account: a.name })));
  const byTicker = {};
  holdings.forEach((h) => { const k = h.ticker || h.name; byTicker[k] = byTicker[k] || { ...h, value: 0 }; byTicker[k].value += h.value; });
  const top = Object.values(byTicker).sort((a, b) => b.value - a.value).slice(0, 10);
  return `
  <div class="tiles">
    ${tile("Invested", usd(iv.total_invested), "all investments")}
    ${kinds.map(([k, n]) => tile(n, usd(mix[k]), `${Math.round((100 * mix[k]) / (iv.total_invested || 1))}%${k === "crypto" ? " · incl. Bitcoin funds" : " · not counting crypto"}`)).join("")}
  </div>
  <section class="panel group"><div class="ph">Breakdown</div><div class="cards inner">
    ${card("By type", donut(kinds.filter(([k]) => mix[k] > 0.5).map(([k, n, c]) => ({ label: n, value: mix[k], color: c })), "Invested", kusd(iv.total_invested), "Investments by type"))}
    ${card("How much is crypto", gauge(mix.crypto, iv.total_invested, `${Math.round((100 * mix.crypto) / (iv.total_invested || 1))}% of invested`, 0.25, "Crypto share of investments"))}
  </div></section>
  <section class="panel group"><div class="ph">Accounts</div><div class="cards inner">
    ${card("Balance by account", hbars(iv.accounts.filter((a) => a.balance > 0.5).map((a) => ({ label: a.name.replace(/\s*\(\.\.\.\d+\)/, ""), value: a.balance, cls: `s${{ retirement: 1, brokerage: 2, crypto: 3 }[a.kind]}` })), "Balance by account"), "tall")}
    ${card("Biggest holdings", top.length ? table(["Holding", "Value"], top.map((h) => [`${esc(h.ticker || h.name)}${h.crypto ? ' <span class="tag">crypto</span>' : ""}<div class="ts">${esc(h.name)}</div>`, usd(h.value)])) : empty("No holdings"))}
  </div></section>`;
}

function alertsTab(alerts) {
  const RULE = { higher_than_usual: "Charged more", missing: "Bill not paid", large_charge: "Big purchase", duplicate: "Charged twice", nearing_budget: "Near budget", over_budget: "Over budget" };
  const counts = Object.keys(RULE).map((k) => [k, alerts.filter((a) => a.rule === k).length]);
  const rows = alerts.slice().sort((a, b) => b.date.localeCompare(a.date));
  return `
  <div class="tiles counts">${counts.map(([k, n]) => tile(RULE[k], String(n), "", n ? "down" : "")).join("")}</div>
  <div class="card">${rows.length ? table(["Alert", "Date"], rows.map((a) =>
    [`<span class="tag ${a.rule === "nearing_budget" ? "warn" : "bad"}">${RULE[a.rule] || esc(a.rule)}</span> ${esc(a.reason)}${view === "Household" ? `<div class="ts">${esc(a.owner)}</div>` : ""}`, day(a.date)])) : empty("No alerts")}</div>
  ${pushCard()}`;
}

start();
