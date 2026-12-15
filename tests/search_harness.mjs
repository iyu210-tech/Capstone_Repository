// Loads docs/content.js and docs/data.js into a sandbox with a stub `window`
// (data.js touches no DOM) and prints search results for the queries on stdin.
// Usage: echo '["affine", "<b>"]' | node tests/search_harness.mjs
// Prints [{q, usable, topics, questions}] for each query.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const docs = fileURLToPath(new URL("../docs/", import.meta.url));
const sandbox = { window: {} };
vm.createContext(sandbox);
for (const f of ["content.js", "data.js"]) {
  vm.runInContext(readFileSync(docs + f, "utf8"), sandbox, { filename: f });
}
const D = sandbox.window.Slime.data;
const queries = JSON.parse(readFileSync(0, "utf8"));
console.log(JSON.stringify(queries.map((q) => ({
  q,
  usable: D.usableQuery(q),
  topics: D.searchNodes({ q }).length,
  questions: D.searchQuestions({ q }).length,
}))));
