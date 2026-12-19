// Loads docs/store.js in a vm with a stub localStorage and a fixed "now".
// stdin: {"daily": ["YYYY-MM-DD", ...], "now": "YYYY-MM-DDTHH:MM:SS"}
// stdout: the streak() result. Set STREAK_TZ (e.g. America/New_York) to test clock changes.
import fs from "node:fs";
import vm from "node:vm";

// TZ must be set from inside node on Windows; the shell variable is ignored there.
if (process.env.STREAK_TZ) process.env.TZ = process.env.STREAK_TZ;
const input = JSON.parse(fs.readFileSync(0, "utf8"));
const daily = {};
input.daily.forEach((k) => { daily[k] = { n: 1, correct: 1 }; });
const store = { "slimeib:guest": JSON.stringify({ version: 1, daily, attempts: [] }) };
const fixed = new Date(input.now).getTime();
class FixedDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(fixed); }
  static now() { return fixed; }
}
const box = {
  Date: FixedDate,
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  },
  window: { Slime: { data: { nodes: [], lessonIds: [] } } },
};
box.window.localStorage = box.localStorage;
vm.createContext(box);
vm.runInContext(fs.readFileSync(process.env.STORE_JS || "docs/store.js", "utf8"), box);
process.stdout.write(JSON.stringify(box.window.Slime.store.streak()));
