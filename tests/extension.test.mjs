// Run from the project folder:  node --test tests/extension.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { beat, buildCsv, siteFor, tick } from "../browser-extension/lib.js";
import { parseUsageCsv } from "../src/usageLog.js";
import { mergeSync } from "../src/autoSync.js";

test("sites are recognised by their real address only", () => {
  assert.equal(siteFor("https://www.netflix.com/watch/1"), "Netflix");
  assert.equal(siteFor("https://music.youtube.com/x"), "YouTube Music");
  assert.equal(siteFor("https://netflix.com.evil.example/"), null);
  assert.equal(siteFor("https://www.linkedin.com/feed"), null);
  assert.equal(siteFor("chrome://extensions"), null);
  assert.equal(siteFor("https://my.example.com/", [["Mine", "example.com"]]), "Mine");
});

test("time is added, sleep gaps are capped, and the website can read it", () => {
  const start = new Date(2026, 11, 30, 10, 0).getTime();
  let data = tick({}, "Netflix", start);
  data = tick(data, "Netflix", start + 60000);
  data = tick(data, null, start + 3600000); // computer slept
  data = tick(data, "Netflix", start + 3660000);
  assert.equal(data.usage.Netflix["2026-12-30"], 180);
  const parsed = parseUsageCsv(buildCsv(data, ["Netflix", "Spotify"]), "2026-12-30");
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.rows.map((r) => [r.app, r.minutes]), [["Netflix", 3], ["Spotify", 0]]);
});

test("Safari: 15 seconds a report, two tabs counted once", () => {
  const start = new Date(2026, 11, 30, 10, 0).getTime();
  let data = beat({}, "Netflix", start);
  data = beat(data, "Spotify", start + 1000);
  data = beat(data, "Netflix", start + 15000);
  assert.equal(data.usage.Netflix["2026-12-30"], 30);
  assert.equal(data.usage.Spotify, undefined);
});

test("automatic sync: matched apps only, typed minutes stay, days never go down", () => {
  const subs = [{ id: 1, name: "Netflix Premium" }];
  const csv = 'date,app,minutes,from\n2026-12-29,"Netflix",5,\n2026-12-30,"Netflix",20,\n2026-12-30,"Claude",9,\n';
  const start = { log: { 1: { "2026-12-29": { m: 60, s: "manual" } } } };
  const next = mergeSync(start, csv, subs, "2026-12-30");
  assert.deepEqual(next.log["1"]["2026-12-29"], { m: 60, s: "manual" });
  assert.equal(next.log["1"]["2026-12-30"].m, 20);
  assert.equal(Object.keys(next.log).length, 1);
  assert.equal(mergeSync(next, csv, subs, "2026-12-30"), next);
  const off = { autoSync: false };
  assert.equal(mergeSync(off, csv, subs, "2026-12-30"), off);
});
