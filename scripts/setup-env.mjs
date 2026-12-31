// Creates server/.env the first time. It never changes a file that already exists.
import crypto from "node:crypto";
import fs from "node:fs";

const example = new URL("../server/.env.example", import.meta.url);
const target = new URL("../server/.env", import.meta.url);

if (fs.existsSync(target)) {
  console.log("server/.env already exists, so it was left unchanged.");
} else {
  const key = crypto.randomBytes(32).toString("hex");
  const text = fs.readFileSync(example, "utf8").replace(/^GMAIL_TOKEN_ENCRYPTION_KEY=.*$/m, `GMAIL_TOKEN_ENCRYPTION_KEY=${key}`);
  fs.writeFileSync(target, text, { flag: "wx" });
  console.log("Created server/.env with a new encryption key.");
  console.log("For Gmail Import, add your Google client ID and secret to it.");
}
