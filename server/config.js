/*
 * DECIVIO - server settings, loaded FIRST
 *
 * Every other server file gets the login secret from here, so they all use
 * the same one. Before this file existed, auth.js read the secret before
 * .env was loaded and fell back to a public default, which anyone could
 * use to fake a login.
 *
 * The login secret (JWT_SECRET):
 *   - comes from server/.env (or a .env file in the project folder)
 *   - if there is none, a strong random one is created ONCE and added to
 *     the end of server/.env (your other lines are not changed)
 *   - the old public default is never accepted
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ENV_FILE = path.join(__dirname, ".env");

// An empty JWT_SECRET in the system settings would stop .env from being read, so drop it.
if (process.env.JWT_SECRET !== undefined && process.env.JWT_SECRET.trim() === "") {
  delete process.env.JWT_SECRET;
}

// server/.env first (where your Google keys are), then a project-folder .env if you have one.
dotenv.config({ path: SERVER_ENV_FILE, quiet: true });
dotenv.config({ quiet: true });

const OLD_PUBLIC_DEFAULT = "decivio-development-secret-change-this";
const MIN_LENGTH = 32;

function isStrong(secret) {
  return typeof secret === "string" && secret.trim().length >= MIN_LENGTH && secret.trim() !== OLD_PUBLIC_DEFAULT;
}

function stopWithMessage(lines) {
  console.error("\n" + "=".repeat(70));
  lines.forEach((line) => console.error(line));
  console.error("=".repeat(70) + "\n");
  process.exit(1);
}

function createAndSaveSecret() {
  const existing = fs.existsSync(SERVER_ENV_FILE) ? fs.readFileSync(SERVER_ENV_FILE, "utf8") : "";

  if (/^\s*JWT_SECRET\s*=/m.test(existing)) {
    stopWithMessage([
      "Decivio did not start: the JWT_SECRET in server/.env is too weak.",
      `It must be at least ${MIN_LENGTH} characters and must not be the old public default.`,
      "Fix: open server/.env, delete the whole JWT_SECRET=... line, save,",
      "then run npm run server again. A strong secret will be created for you."
    ]);
  }

  const secret = crypto.randomBytes(48).toString("hex");
  const newline = existing && !existing.endsWith("\n") ? "\n" : "";
  fs.appendFileSync(
    SERVER_ENV_FILE,
    `${newline}# Login secret for Decivio. Keep it private: never share it or upload it.\nJWT_SECRET=${secret}\n`
  );
  console.log("Created a private login secret in server/.env (one time only).");
  console.log("Everyone who was logged in will need to log in again once.");
  return secret;
}

if (!isStrong(process.env.JWT_SECRET)) {
  if (process.env.JWT_SECRET && !/^\s*JWT_SECRET\s*=/m.test(fs.existsSync(SERVER_ENV_FILE) ? fs.readFileSync(SERVER_ENV_FILE, "utf8") : "")) {
    stopWithMessage([
      "Decivio did not start: the JWT_SECRET setting is too weak.",
      `It must be at least ${MIN_LENGTH} characters and must not be the old public default.`,
      "Fix: delete the JWT_SECRET=... line from your .env file in the project folder,",
      "then run npm run server again. A strong secret will be created in server/.env."
    ]);
  }
  process.env.JWT_SECRET = createAndSaveSecret();
}

export const JWT_SECRET = process.env.JWT_SECRET.trim();
