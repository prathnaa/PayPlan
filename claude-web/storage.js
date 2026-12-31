/*
 * Saving for the Claude-hosted version of PayPlan.
 *
 * The app's screens read and write four keys with localStorage, exactly as
 * on your PC. Inside a Claude page localStorage may be missing, so the
 * page keeps those keys in memory and saves them to the viewer's private
 * Claude storage, which nobody else can read (the artifact's owner
 * included). Each PayPlan account has its own copy:
 *   data/users/<viewer id>/<account id>__<key>
 */

export const DATA_KEYS = [
  "decivio-subscriptions",
  "decivio-monthly-budget",
  "decivio-weekly-usage",
  "decivio-payment-records"
];

// Kept only while an account is open, never saved
const SESSION_ONLY_KEYS = ["decivio-gmail-last-scan"];

// Values the app writes when nothing is saved yet: never saved as "data".
const EMPTY_DEFAULTS = new Set(["[]", "{}", "0", ""]);

const memory = new Map();
const changeListeners = new Set();

const memoryStorage = {
  getItem(key) {
    key = String(key);
    return memory.has(key) ? memory.get(key) : null;
  },
  setItem(key, value) {
    key = String(key);
    value = String(value);
    const previous = memory.has(key) ? memory.get(key) : null;
    memory.set(key, value);
    if (previous !== value) changeListeners.forEach((fn) => fn(key, value, previous));
  },
  removeItem(key) {
    memory.delete(String(key));
  },
  clear() {
    memory.clear();
  },
  key(index) {
    return [...memory.keys()][index] ?? null;
  },
  get length() {
    return memory.size;
  }
};

export function installMemoryStorage() {
  try {
    Object.defineProperty(window, "localStorage", {
      value: memoryStorage,
      configurable: true
    });
  } catch {
    // ignore: the app's own try/catch blocks keep it running
  }
}

export function onStorageChange(fn) {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

export function writeValue(key, value) {
  memoryStorage.setItem(key, value);
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve("__timeout__"), ms))
  ]);
}

/* ---------- The viewer's Claude storage ---------- */

let claude = null; // { db, uid }

export function claudeContext() {
  return claude;
}

export async function connectClaude() {
  const api = window.claude;
  if (!api || typeof api.use !== "function") return { db: null, uid: null };

  const [db, user] = await Promise.all([
    withTimeout(api.use("db"), 20000),
    withTimeout(api.use("user"), 20000)
  ]);
  const hasDb = db && db !== "__timeout__";
  const hasUser = user && user !== "__timeout__";

  let uid = null;
  if (hasUser) {
    try {
      uid = await user.id();
    } catch {
      uid = null;
    }
  }
  if (hasDb && uid) claude = { db, uid };
  return { db: hasDb ? db : null, uid };
}

export function pathFor(...segments) {
  return ["data", "users", claude.uid, ...segments].join("/");
}

/* ---------- One account's data ---------- */

let active = null; // { accountId, onStatus, readOnly }
const pending = new Map(); // key -> { accountId, value }
const timers = new Map();
const busy = new Set();

function clearAppData() {
  [...DATA_KEYS, ...SESSION_ONLY_KEYS].forEach((key) => memory.delete(key));
}

async function flush(key) {
  if (busy.has(key)) return;
  busy.add(key);
  try {
    while (pending.has(key)) {
      const { accountId, value, onStatus } = pending.get(key);
      pending.delete(key);
      onStatus("saving");
      await claude.db.doc(pathFor(`${accountId}__${key}`)).set({ json: value, savedAt: new Date().toISOString() });
      if (busy.size === 1 && pending.size === 0) onStatus("saved");
    }
  } catch (error) {
    if (active) active.onStatus("error", error);
  } finally {
    busy.delete(key);
  }
}

onStorageChange((key, value, previous) => {
  if (!active || active.readOnly || !claude) return;
  if (!DATA_KEYS.includes(key)) return;
  if (previous === null && EMPTY_DEFAULTS.has(value)) return;
  pending.set(key, { accountId: active.accountId, value, onStatus: active.onStatus });
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(() => flush(key), 500));
});

/*
 * Load one account's saved data into memory (the app reads it when it starts).
 * onStatus receives: "saved", "saving", "offline", "unreachable" or "error".
 */
export async function openAccountData(accountId, onStatus) {
  clearAppData();
  active = null;
  if (!claude) {
    onStatus("offline");
    return;
  }

  let snaps;
  try {
    snaps = await withTimeout(
      Promise.all(DATA_KEYS.map((key) => claude.db.doc(pathFor(`${accountId}__${key}`)).get())),
      12000
    );
  } catch {
    snaps = "__timeout__";
  }
  if (snaps === "__timeout__") {
    // Don't write anything this visit: it could replace what was saved before.
    active = { accountId, onStatus, readOnly: true };
    onStatus("unreachable");
    return;
  }

  snaps.forEach((snap, index) => {
    if (snap.exists) {
      const body = snap.data();
      if (body && typeof body.json === "string") memory.set(DATA_KEYS[index], body.json);
    }
  });
  active = { accountId, onStatus, readOnly: false };
  onStatus("saved");
}

// Save anything still waiting, then forget this account's data on this page.
export async function closeAccountData() {
  for (const [key, timer] of timers) {
    clearTimeout(timer);
    timers.delete(key);
  }
  await Promise.all([...pending.keys()].map((key) => flush(key)));
  active = null;
  clearAppData();
}
