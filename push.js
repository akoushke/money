// Alerts on your phone. Nothing here talks to a server of ours: the phone asks
// Apple (or Google) for a mailbox, and you paste that mailbox into GitHub once.
// Alert text is encrypted to this phone's own key, so the push service relays it
// without being able to read it.
const PUBLIC_KEY = "BDSBE9rfCRiqbEbPOTjoevxrNdseNXV99Cs-TPS6TsUt-leNlbg8u5G31otwrEaOpecpGyCLoEOypkgKEfYYWCA";                       // filled in by tools/vapid_keys.py
const OWNERS = ["Arash", "Kelsey"];
const WHO_KEY = "money-alert-owner";

const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
// Reported, never used to decide anything: these disagree across iOS versions, so
// they're only printed to help work out why a particular phone stays quiet.
const missing = () => [["service worker", "serviceWorker" in navigator],
                       ["push", "PushManager" in window],
                       ["notifications", "Notification" in window]]
  .filter(([, has]) => !has).map(([name]) => name).join(", ");
const aboutDevice = () => {
  const ios = (navigator.userAgent.match(/OS (\d+)[._](\d+)/) || []).slice(1, 3).join(".");
  const mode = window.matchMedia("(display-mode: standalone)").matches ? "standalone" : "browser";
  return `${iOS ? `iOS ${ios || "?"}, ` : ""}${mode}, standalone: ${navigator.standalone ?? "not reported"}.`;
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function keyBytes(b64) {
  const pad = b64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64.length % 4)) % 4);
  return Uint8Array.from(atob(pad), (c) => c.charCodeAt(0));
}

function deviceCode(sub, owner) {
  const raw = sub.toJSON();
  const body = JSON.stringify({ owner, endpoint: raw.endpoint, keys: raw.keys });
  return btoa(body).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function current() {
  if (!("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg && reg.pushManager ? reg.pushManager.getSubscription() : null;
}

// Always worth trying: rather than deciding up front whether this device can do
// alerts, ask it to, and report whatever it says back. Guessing from which APIs
// exist was wrong often enough to be worse than just asking.
async function turnOn(owner) {
  if (!("Notification" in window)) {
    throw new Error("This device won't offer notifications here. On an iPhone, open the app "
      + "from its Home Screen icon (added from Safari, not a Private tab).");
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("You said no to notifications. Turn them back on in Settings.");
  if (!("serviceWorker" in navigator)) throw new Error("This device has no service worker, so it can't receive alerts.");
  const reg = await navigator.serviceWorker.ready;
  if (!reg.pushManager) throw new Error("This device has notifications but no push, so alerts can't be delivered to it.");
  const sub = await reg.pushManager.getSubscription() ||
    await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUBLIC_KEY) });
  localStorage.setItem(WHO_KEY, owner);
  return sub;
}

async function turnOff() {
  const sub = await current();
  if (sub) await sub.unsubscribe();
  localStorage.removeItem(WHO_KEY);
}

// ---- the card in the Alerts tab -------------------------------------------

function shell(inner) {
  return `<div class="ph">Alerts on your phone</div><div class="pad">${inner}</div>`;
}

function body(sub, msg) {
  const note = msg ? `<p class="error" role="alert">${esc(msg)}</p>` : "";
  if (!PUBLIC_KEY) return shell(`<p class="muted">Alerts aren't set up yet. On your Mac, run <code>tools/vapid_keys.py</code>.</p>`);
  if ("Notification" in window && Notification.permission === "denied") {
    const where = iOS ? "<b>Settings &rsaquo; Notifications &rsaquo; Money</b>"
                      : "your browser's site settings for this page";
    return shell(`<p>Alerts are blocked for this app. Turn them on in ${where}, then come back.</p>`);
  }
  if (sub) {
    const owner = localStorage.getItem(WHO_KEY) || OWNERS[0];
    return shell(`<p><b>Alerts are on</b> for ${esc(owner)} on this ${iOS ? "iPhone" : "device"}.</p>
      <p class="muted">Last step, once: send this device code to Arash so the sync knows where to reach you.</p>
      <div class="row">
        <button data-push="copy" class="btn">Copy device code</button>
        <button data-push="off" class="link">Turn off</button>
      </div>
      <textarea data-push="code" class="code" rows="3" readonly aria-label="Device code">${esc(deviceCode(sub, owner))}</textarea>
      ${note}`);
  }
  const chosen = localStorage.getItem(WHO_KEY) || OWNERS[0];
  return shell(`<p>Get a notification when a bill jumps, a payment is missed, or a budget goes over.</p>
    <div class="row">
      <label class="muted" for="push-who">This ${iOS ? "iPhone" : "device"} belongs to</label>
      <select id="push-who" data-push="who">${OWNERS.map((o) =>
        `<option value="${esc(o)}"${o === chosen ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>
    </div>
    <button data-push="on" class="btn">Turn on alerts</button>
    ${note}
    ${missing() ? `<p class="muted">If it doesn't take: this device reports no ${esc(missing())}.
      ${esc(aboutDevice())}</p>` : ""}`);
}

// Rendered twice: once inline with the rest of the tab, then again by paintPushCard()
// once we've asked the browser whether this device is already subscribed.
export function pushCard() {
  return `<section class="panel" id="push-card">${body(null)}</section>`;
}

export async function paintPushCard() {
  await paint();
}

async function paint(msg) {
  const card = document.querySelector("#push-card");
  if (card) card.innerHTML = body(await current(), msg);
}

document.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-push]");
  if (!btn) return;
  const what = btn.dataset.push;
  if (what === "on") {
    const who = document.querySelector("#push-who");
    btn.disabled = true;
    try { await turnOn(who ? who.value : OWNERS[0]); await paint(); }
    catch (err) { await paint(err.message || "Couldn't turn alerts on."); }
  } else if (what === "off") {
    await turnOff();
    await paint();
  } else if (what === "copy") {
    const code = document.querySelector('[data-push="code"]');
    try { await navigator.clipboard.writeText(code.value); btn.textContent = "Copied"; }
    catch { code.select(); btn.textContent = "Copy it by hand"; }
    setTimeout(() => { btn.textContent = "Copy device code"; }, 2500);
  }
});

