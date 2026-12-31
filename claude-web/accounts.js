/*
 * PayPlan accounts for the Claude-hosted version.
 *
 * Same functions as src/accountBackendService.js (your PC backend), but the
 * accounts are kept in the viewer's private Claude storage:
 *   data/users/<viewer id>/decivio-accounts   all accounts (passwords scrambled)
 *   data/users/<viewer id>/decivio-session    who is logged in, for 7 days
 *
 * Passwords are never stored: only a PBKDF2-SHA256 hash with its own random
 * salt, made with the browser's built-in crypto.
 */

import { claudeContext, pathFor } from "./storage";
import { SITE } from "./site";

const ITERATIONS = 210000;
const SESSION_DAYS = 7;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let currentAccountId = null;

function need() {
  const context = claudeContext();
  if (!context) {
    throw new Error(SITE.noStorage);
  }
  return context;
}

function toHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function randomHex(bytes) {
  const values = new Uint8Array(bytes);
  crypto.getRandomValues(values);
  return toHex(values);
}

async function hashPassword(password, salt, iterations) {
  if (!globalThis.crypto || !crypto.subtle) {
    throw new Error("This browser can't protect passwords here. Please use an up-to-date Chrome or Safari.");
  }
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: fromHex(salt), iterations },
    key,
    256
  );
  return toHex(new Uint8Array(bits));
}

function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function readStore() {
  const snap = await claudeContext().db.doc(pathFor("decivio-accounts")).get();
  const body = snap.exists ? snap.data() : {};
  return { accounts: { ...(body.accounts || {}) }, legacyMoved: Boolean(body.legacyMoved) };
}

async function writeStore(store) {
  await claudeContext().db.doc(pathFor("decivio-accounts")).set({
    accounts: store.accounts,
    legacyMoved: store.legacyMoved
  });
}

function publicUser(account) {
  return { id: account.id, name: account.name, email: account.email, created_at: account.createdAt };
}

function findById(store, id) {
  return Object.values(store.accounts).find((a) => a.id === id) || null;
}

function checkName(name) {
  if (name.length < 2) throw new Error("Name must contain at least 2 characters.");
}

function checkEmail(email) {
  if (!EMAIL_PATTERN.test(email)) throw new Error("Please enter a valid email address.");
}

export const claudeAccountService = {
  async register(name, email, password) {
    need();
    if (!name || !email || !password) throw new Error("Please fill in all fields.");
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    checkName(cleanName);
    checkEmail(cleanEmail);
    if (password.length < 8) throw new Error("Password must contain at least 8 characters.");

    const store = await readStore();
    if (store.accounts[cleanEmail]) throw new Error("An account with this email already exists.");

    const salt = randomHex(16);
    const account = {
      id: `acct${randomHex(6)}`,
      name: cleanName,
      email: cleanEmail,
      salt,
      iterations: ITERATIONS,
      hash: await hashPassword(password, salt, ITERATIONS),
      createdAt: new Date().toISOString()
    };
    store.accounts[cleanEmail] = account;

    // A new account always starts empty. (Data saved in this link before
    // accounts existed is never copied into an account: it may belong to
    // someone else who used the link earlier.)
    await writeStore(store);
    return { message: "Your PayPlan account has been created successfully!", user: publicUser(account) };
  },

  async login(email, password) {
    need();
    if (!email || !password) throw new Error("Please enter your email and password.");
    const store = await readStore();
    const account = store.accounts[email.trim().toLowerCase()];
    if (!account) throw new Error("Invalid email or password.");
    const hash = await hashPassword(password, account.salt, account.iterations || ITERATIONS);
    if (!sameText(hash, account.hash)) throw new Error("Invalid email or password.");

    currentAccountId = account.id;
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
    await claudeContext().db.doc(pathFor("decivio-session")).set({ accountId: account.id, expiresAt });
    return publicUser(account);
  },

  async getProfile() {
    need();
    const account = findById(await readStore(), currentAccountId);
    if (!account) throw new Error("User account not found.");
    return publicUser(account);
  },

  async updateProfile(name, email) {
    need();
    if (!name || !email) throw new Error("Name and email are required.");
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    checkName(cleanName);
    checkEmail(cleanEmail);

    const store = await readStore();
    const account = findById(store, currentAccountId);
    if (!account) throw new Error("User account not found.");
    const other = store.accounts[cleanEmail];
    if (other && other.id !== account.id) throw new Error("This email is already being used by another account.");

    delete store.accounts[account.email];
    const updated = { ...account, name: cleanName, email: cleanEmail };
    store.accounts[cleanEmail] = updated;
    await writeStore(store);
    return { message: "Profile updated successfully!", user: publicUser(updated) };
  },

  async changePassword(currentPassword, newPassword) {
    need();
    if (!currentPassword || !newPassword) throw new Error("Please fill in both password fields.");
    if (newPassword.length < 8) throw new Error("New password must contain at least 8 characters.");

    const store = await readStore();
    const account = findById(store, currentAccountId);
    if (!account) throw new Error("User account not found.");
    const hash = await hashPassword(currentPassword, account.salt, account.iterations || ITERATIONS);
    if (!sameText(hash, account.hash)) throw new Error("Your current password is incorrect.");

    const salt = randomHex(16);
    store.accounts[account.email] = {
      ...account,
      salt,
      iterations: ITERATIONS,
      hash: await hashPassword(newPassword, salt, ITERATIONS)
    };
    await writeStore(store);
    return { message: "Password changed successfully!" };
  }
};

// Still logged in from an earlier visit? -> { user } or { user: null, expired }
export async function restoreSession() {
  if (!claudeContext()) return { user: null };
  const { db } = claudeContext();
  const snap = await db.doc(pathFor("decivio-session")).get();
  if (!snap.exists) return { user: null };
  const session = snap.data();
  if (!session.accountId || !session.expiresAt || Date.parse(session.expiresAt) < Date.now()) {
    await db.doc(pathFor("decivio-session")).delete().catch(() => {});
    return { user: null, expired: Boolean(session.accountId) };
  }
  const account = findById(await readStore(), session.accountId);
  if (!account) return { user: null, expired: true };
  currentAccountId = account.id;
  return { user: publicUser(account) };
}

export async function endSession() {
  currentAccountId = null;
  const context = claudeContext();
  if (!context) return;
  await context.db.doc(pathFor("decivio-session")).delete().catch(() => {});
}
