// Runs docs/privacy.js with the real router and pages in node, on a mini page
// (tests/mini_dom.mjs) that has the footer and the sign-in window.
// stdin: {"contact": "...", "country": "..."}, put in place of the two facts at the
// top of the file. stdout: what a visitor gets, as JSON.
import fs from "node:fs";
import vm from "node:vm";
import { miniDom } from "./mini_dom.mjs";

const facts = JSON.parse(fs.readFileSync(0, "utf8"));
const { doc, Node, Events } = miniDom();
const add = (tag, cls, id, into = doc.body) => {
  const e = doc.createElement(tag);
  if (cls) e.className = cls;
  if (id) e.id = id;
  into.append(e);
  return e;
};
const view = add("main", "", "view"), foot = add("p", "", "", add("footer", "site-foot"));
const dialog = add("dialog", "", "auth-dialog"), lede = add("p", "auth-lede", "", dialog);
dialog.open = true;
dialog.close = () => { dialog.open = false; };
const memory = () => ({ getItem: () => null, setItem() {}, removeItem() {} });
const w = Object.assign(new Events(), {
  document: doc, Node, console, setTimeout() {}, clearTimeout() {}, scrollTo() {}, scrollY: 0,
  localStorage: memory(), sessionStorage: memory(), history: { state: null, replaceState() {} },
  location: { hash: "#/privacy", search: "" }, SUPABASE_CONFIG: {}, CustomEvent: class { constructor(type) { this.type = type; } },
});
w.window = w;
vm.createContext(w);
const run = (f, change) => vm.runInContext((change || String)(fs.readFileSync(`docs/${f}.js`, "utf8")), w);
["content", "data", "store", "ui", "pages"].forEach((f) => run(f));
run("privacy", (code) => {
  for (const [name, value] of [["CONTACT", facts.contact], ["COUNTRY", facts.country]]) {
    const line = new RegExp(`var ${name} = "[^"]*";`);
    if (!line.test(code)) throw new Error(`no line for ${name}`);
    code = code.replace(line, () => `var ${name} = ${JSON.stringify(value)};`);
  }
  return code;
});
run("app");

const links = (el) => el.querySelectorAll("a").map((a) => a.getAttribute("href"));
const out = { title: doc.title, page: view.textContent, inPage: links(view), foot: links(foot), window: links(lede) };
w.location.hash = "#/no-such-page";
w.dispatchEvent({ type: "hashchange" });
out.unknown = view.textContent;
if (out.window.length) lede.querySelector("a").click();
out.closed = !dialog.open;
process.stdout.write(JSON.stringify(out));
