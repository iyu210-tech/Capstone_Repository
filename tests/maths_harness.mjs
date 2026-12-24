// Runs maths() from docs/ui.js on the strings given as JSON on stdin.
import fs from "node:fs";
import vm from "node:vm";

const box = { window: { Slime: {}, addEventListener() {} }, document: {}, Node: class {} };
vm.createContext(box);
vm.runInContext(fs.readFileSync(new URL("../docs/ui.js", import.meta.url), "utf8"), box);
const lines = JSON.parse(fs.readFileSync(0, "utf8"));
process.stdout.write(JSON.stringify(lines.map((s) => box.window.Slime.ui.maths(s))));
