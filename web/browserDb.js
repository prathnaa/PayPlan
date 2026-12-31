/*
 * A small store with the same shape as Claude storage (doc(path).get / set /
 * delete), kept in this browser's localStorage. It lets the website version
 * reuse claude-web/storage.js and claude-web/accounts.js unchanged.
 * Every key starts with "payplan-site:" so it never mixes with other data.
 */

const PREFIX = "payplan-site:";

export function createBrowserDb(store) {
  return {
    doc(path) {
      const key = PREFIX + path;
      return {
        async get() {
          const raw = store.getItem(key);
          if (raw === null) return { exists: false, data: () => undefined };
          const value = JSON.parse(raw);
          return { exists: true, data: () => JSON.parse(JSON.stringify(value)) };
        },
        async set(data) {
          store.setItem(key, JSON.stringify(data));
        },
        async delete() {
          store.removeItem(key);
        }
      };
    }
  };
}

// Returns this browser's localStorage if it can save, otherwise null.
export function openBrowserStorage() {
  try {
    const store = window.localStorage;
    const probe = PREFIX + "probe";
    store.setItem(probe, "1");
    store.removeItem(probe);
    return store;
  } catch {
    return null;
  }
}
