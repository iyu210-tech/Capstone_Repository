// Mounts one simulation of docs/demos.js + docs/sims.js on a small stand-in for
// the page: elements that remember what was put in them, a range input that
// snaps to its steps like a browser, and a canvas that writes down every call.
//
// stdin:  {"demo": "boltzmann", "width": 314, "theme": {"--accent": "#6cc551"},
//          "steps": [{"slider": "Temperature", "value": 600}, {"button": "Log scale"},
//                    {"box": "7s"}, {"tick": 60, "times": 100}]}
// stdout: [{"say", "alt", "html", "text", "buttons", "sliders", "calls", "h"}], one
//         entry for the start and one after each step. JS_ROOT picks another docs/.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const docs = process.env.JS_ROOT || fileURLToPath(new URL("../docs/", import.meta.url));
const job = JSON.parse(readFileSync(0, "utf8"));
const all = [];
let calls = [];

function context() {
  const state = { fillStyle: "", strokeStyle: "", globalAlpha: 1, font: "10px x", textAlign: "" };
  const stack = [];
  return new Proxy(state, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === "save") return () => stack.push({ ...t });
      if (k === "restore") return () => Object.assign(t, stack.pop());
      if (k === "measureText") return (s) => ({ width: String(s).length * parseFloat(/([\d.]+)px/.exec(t.font)[1]) * 0.55 });
      return (...args) => { calls.push({ op: k, args, fill: t.fillStyle, stroke: t.strokeStyle, alpha: t.globalAlpha }); };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

class El {
  constructor(tag) {
    Object.assign(this, { tag, children: [], attrs: {}, dataset: {}, style: {}, on: {}, className: "", _html: "", _value: "" });
    this.classList = { add() {}, remove() {}, contains: () => false };
    all.push(this);
  }
  append(...c) { c.forEach((x) => this.appendChild(x)); }
  appendChild(c) { this.children.push(c); c.parentElement = this; return c; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, f) { (this.on[k] = this.on[k] || []).push(f); }
  removeEventListener() {}
  fire(k, e) { (this.on[k] || []).forEach((f) => f(e || {})); }
  click() { this.fire("click"); }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = v; this.children = []; }
  get textContent() { return this._html; }
  set textContent(v) { this._html = String(v); this.children = []; }
  get value() { return this._value; }
  set value(v) {
    if (this.type !== "range") { this._value = v; return; }
    const min = Number(this.min), max = Number(this.max), step = Number(this.step) || 1;
    const snapped = min + Math.round((Math.min(max, Math.max(min, Number(v))) - min) / step) * step;
    this._value = String(Number(Math.min(max, snapped).toFixed(10)));
  }
  get clientWidth() { return job.width || 900; }
  get clientHeight() { return parseFloat(this.style.height) || 460; }
  getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; }
  getContext() { return (this.ctx = this.ctx || context()); }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  querySelectorAll(s) {
    const kind = /data-kind="(\w+)"/.exec(s);
    const out = [];
    (function walk(e) {
      e.children.forEach((c) => {
        if (kind ? c.dataset.kind === kind[1] : c.tag === "button" && c.dataset.choice) out.push(c);
        walk(c);
      });
    })(this);
    return out;
  }
}

let frame = null;
const box = {
  document: { createElement: (t) => new El(t), documentElement: new El("html"), hidden: false },
  getComputedStyle: () => ({ getPropertyValue: (n) => (job.theme || {})[n] || "" }),
  requestAnimationFrame: (f) => { frame = f; return 1; },
  cancelAnimationFrame() {}, setTimeout, clearTimeout,
};
box.window = box;
box.matchMedia = () => ({ matches: false });
box.addEventListener = box.removeEventListener = () => {};
vm.createContext(box);
["demos.js", "sims.js"].forEach((f) => vm.runInContext(readFileSync(docs + "/" + f, "utf8"), box, { filename: f }));

const root = new El("div"), canvas = new El("canvas"), controls = new El("div"), readout = new El("p");
root.append(canvas, controls, readout);
let clock = 0;
const tree = (e) => e._html + " " + e.children.map(tree).join(" ");
const visible = () => (job.demo === "orbitals" ? tree(root) : tree(controls) + " " + readout.innerHTML);
const snap = () => {
  const out = {
    say: readout.innerHTML, alt: canvas.attrs["aria-label"], text: visible(), calls, h: canvas.clientHeight,
    buttons: all.filter((e) => e.tag === "button").map((e) => e.textContent),
    sliders: Object.fromEntries(all.filter((e) => e.type === "range").map((e) => [e.parentElement.children[0].textContent, Number(e.value)])),
    names: all.filter((e) => e.tag === "canvas").map((e) => e.attrs["aria-label"] || (e.parentElement && e.parentElement.attrs["aria-label"]) || ""),
    hits: (all.find((e) => e._orbHits) || {})._orbHits,
  };
  calls = [];
  return out;
};
const find = (what, ok) => {
  const e = all.find(ok);
  if (!e) throw new Error("no " + what);
  return e;
};

box.mountDemo(job.demo, canvas, controls, readout);
frame(clock);
const out = [snap()];
for (const s of job.steps || []) {
  if (s.slider) {
    const e = find("slider " + s.slider, (x) => x.type === "range" && x.parentElement.children[0].textContent === s.slider);
    e.value = s.value; e.fire("input");
  } else if (s.button) find("button " + s.button, (x) => x.tag === "button" && x.textContent === s.button).click();
  else if (s.box) {
    const c = find("chart", (x) => x._orbHits), hit = c._orbHits.find((x) => x.key === s.box);
    c.fire("click", { clientX: hit.x + hit.w / 2, clientY: hit.y + hit.h / 2 });
  } else for (let i = 0; i < (s.times || 1); i++) { calls = []; frame((clock += s.tick)); }
  out.push(snap());
}
// Ends only after all of it is written: a pipe on Linux does not wait.
process.stdout.write(JSON.stringify(out), () => process.exit(0));
