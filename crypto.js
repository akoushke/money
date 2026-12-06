// Browser side of the encryption. Matches sync/encrypt.py.
//
// unlock(env, passphrase): derive key, check it decrypts, save key in IndexedDB.
// loadSavedKey(env):       get the saved key back (null if none or salt changed).
// decryptEnvelope(env, key): returns the data object.
// logout():                deletes the saved key.
//
// The key is created with extractable: false, so page scripts can use it but
// never read its bytes. The passphrase itself is never stored.

const VERSION = 1;
const DB_NAME = "finance-app";
const STORE = "keys";
const KEY_ID = "data-key";

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64ToBytes(s) {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function checkFormat(env) {
  if (!env || env.v !== VERSION || env.alg !== "AES-256-GCM" || env.kdf !== "PBKDF2-SHA256") {
    throw new Error("Unsupported file format.");
  }
}

export async function deriveKey(passphrase, saltB64, iterations) {
  const base = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: b64ToBytes(saltB64), iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false, // non-extractable
    ["decrypt", "encrypt"],
  );
}

export async function decryptEnvelope(env, key) {
  checkFormat(env);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(env.iv) }, key, b64ToBytes(env.ct));
  return JSON.parse(dec.decode(pt));
}

// Used by tests (and could be used to make sample files in the browser).
export async function encryptJson(obj, passphrase, saltB64, iterations = 600000) {
  const key = await deriveKey(passphrase, saltB64, iterations);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(obj))));
  return { v: VERSION, alg: "AES-256-GCM", kdf: "PBKDF2-SHA256", iter: iterations, salt: saltB64, iv: bytesToB64(iv), ct: bytesToB64(ct) };
}

// ---- IndexedDB (browser only) ----

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbOp(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// Returns the data on success; throws "Wrong passphrase." on failure.
export async function unlock(env, passphrase) {
  checkFormat(env);
  const key = await deriveKey(passphrase, env.salt, env.iter);
  let data;
  try {
    data = await decryptEnvelope(env, key);
  } catch {
    throw new Error("Wrong passphrase.");
  }
  await dbOp("readwrite", (s) => s.put({ key, salt: env.salt, iter: env.iter }, KEY_ID));
  return data;
}

// Returns the saved key if it still fits this file, else null (ask for passphrase).
export async function loadSavedKey(env) {
  const saved = await dbOp("readonly", (s) => s.get(KEY_ID));
  if (!saved || saved.salt !== env.salt || saved.iter !== env.iter) return null;
  return saved.key;
}

export async function logout() {
  await dbOp("readwrite", (s) => s.delete(KEY_ID));
}
