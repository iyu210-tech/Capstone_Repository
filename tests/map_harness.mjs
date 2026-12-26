// Runs the subject maps (docs/map.js) under node on a very small stand-in for
// the page, and prints {"name of the check": true | "what went wrong"}.
// DOCS_DIR points it at another copy of docs/.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const docs = process.env.DOCS_DIR || fileURLToPath(new URL("../docs/", import.meta.url));

/* ------------------------------------------------ the stand-in page */
const screen = { innerWidth: 1440, stageW: 1160, stageH: 640 };
let scrolled = null, observers = [], frames = [];

class Node {
  constructor(tag) {
    this.tag = tag; this.kids = []; this.parentNode = null; this.attrs = {}; this.on = {}; this.hidden = false;
    this.dataset = {}; this.style = { setProperty() {} }; this.value = ""; this.own = "";
    const el = this, names = () => (el.attrs.class || "").split(/\s+/).filter(Boolean);
    this.classList = {
      contains: (c) => names().includes(c),
      add: (...c) => { el.attrs.class = [...new Set([...names(), ...c])].join(" "); },
      remove: (...c) => { el.attrs.class = names().filter((x) => !c.includes(x)).join(" "); },
      toggle: (c, on) => { el.classList[(on === undefined ? !names().includes(c) : on) ? "add" : "remove"](c); },
    };
  }
  get className() { return this.attrs.class || ""; }
  set className(v) { this.attrs.class = v; }
  get textContent() { return this.own + this.kids.map((k) => k.textContent).join(""); }
  set textContent(v) { this.kids = []; this.own = String(v); }
  set innerHTML(v) { this.kids = []; this.own = ""; }
  get clientWidth() {
    if (!this.classList.contains("map-svg")) return 0;
    const body = this.parentNode.parentNode;
    if (body.hidden) return 0;
    return screen.stageW - (body.classList.contains("has-panel") && screen.innerWidth > 900 ? 376 : 0);
  }
  get clientHeight() { return this.clientWidth ? screen.stageH : 0; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k.startsWith("data-")) this.dataset[k.slice(5)] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild(k) { if (k.parentNode) k.parentNode.kids = k.parentNode.kids.filter((x) => x !== k); k.parentNode = this; this.kids.push(k); return k; }
  append(...all) { all.forEach((k) => this.appendChild(k instanceof Node ? k : text(k))); }
  addEventListener(t, f) { (this.on[t] = this.on[t] || []).push(f); }
  fire(type, e = {}) {
    e = { type, target: this, preventDefault() {}, ...e };
    for (let n = this; n; n = n.parentNode) (n.on[type] || []).forEach((f) => f(e));
  }
  is(sel) {
    const attr = sel.match(/^(.*)\[([\w-]+)="(.*)"\]$/);
    if (attr) return this.is(attr[1] || "*") && this.attrs[attr[2]] === attr[3];
    const [tag, ...cls] = sel.split(".");
    return (!tag || tag === "*" || this.tag === tag) && cls.every((c) => this.classList.contains(c));
  }
  closest(sel) { for (let n = this; n; n = n.parentNode) if (n.is(sel)) return n; return null; }
  matches() { return false; }
  all(sel) { return this.kids.flatMap((k) => [...(k.is(sel) ? [k] : []), ...k.all(sel)]); }
  querySelectorAll(sel) { return this.all(sel); }
  querySelector(sel) { return this.all(sel)[0] || null; }
  getBoundingClientRect() { return { left: 0, top: 0 }; }
  focus() {}
  scrollIntoView() { scrolled = this; }
  setPointerCapture() {}
}
const text = (s) => { const n = new Node("#text"); n.own = String(s); return n; };

const saved = {};
let rest = null; // what the map does 200 ms after the last turn of the wheel
const box = {
  Node, console, setTimeout: (f, ms) => { if (ms === 200) rest = f; return 1; }, clearTimeout() {},
  document: { createElement: (t) => new Node(t), createElementNS: (_, t) => new Node(t), createTextNode: text, getElementById: () => null, documentElement: new Node("html"), addEventListener() {} },
  localStorage: { getItem: (k) => (k in saved ? saved[k] : null), setItem: (k, v) => { saved[k] = String(v); }, removeItem: (k) => { delete saved[k]; } },
  location: { hash: "" },
  history: { replaceState: (a, b, url) => { box.location.hash = url; } },
  requestAnimationFrame: (f) => { frames.push(f); return 1; },
  ResizeObserver: class { constructor(f) { this.f = f; observers.push(this); } observe() {} disconnect() {} },
  addEventListener() {}, dispatchEvent() {}, CustomEvent: class {},
};
Object.defineProperty(box, "innerWidth", { get: () => screen.innerWidth });
box.window = box;
vm.createContext(box);
for (const f of ["content.js", "data.js", "store.js", "ui.js", "resources.js", "map.js"]) {
  vm.runInContext(readFileSync(docs.replace(/[\\/]?$/, "/") + f, "utf8"), box, { filename: f });
}
const { data: D, map, store: S } = box.window.Slime;

/* ------------------------------------------------ driving one map */
const DESK = { innerWidth: 1440, stageW: 1160, stageH: 640 };
const PHONE = { innerWidth: 390, stageW: 358, stageH: 520 };
const SIDE = { innerWidth: 844, stageW: 800, stageH: 273 };
const settle = () => { while (frames.length) frames.splice(0).forEach((f) => f()); observers.forEach((o) => o.f()); };

function open(subject, size, opts = {}) {
  Object.assign(screen, size);
  delete saved["slimeib:mapview"];
  if (opts.view) saved["slimeib:mapview"] = opts.view;
  observers = []; frames = []; scrolled = null; box.location.hash = "#/map/" + subject;
  const host = new Node("div");
  map.render(host, { subject, focus: opts.focus, justDone: opts.done });
  settle();
  const svg = host.querySelector("svg.map-svg"), vp = host.querySelector(".map-vp"), search = host.querySelector(".map-search");
  const m = {
    host, svg,
    node: (id) => host.querySelector(`.mnode[data-id="${id}"]`),
    nodes: () => host.all(".mnode"),
    at: (el) => el.attrs.transform.match(/-?[\d.]+/g).map(Number),
    places: () => m.nodes().map((n) => n.attrs.transform).join(),
    view: () => { const [x, y, k] = vp.attrs.transform.match(/-?[\d.]+/g).map(Number); return { x, y, k }; },
    inFrame: (el) => { const v = m.view(), [x, y] = m.at(el), sx = v.x + x * v.k, sy = v.y + y * v.k; return sx >= 0 && sy >= 0 && sx <= svg.clientWidth && sy <= svg.clientHeight; },
    click: (id) => { m.node(id).fire("click"); settle(); },
    close: () => { host.querySelector(".np-close").fire("click"); settle(); },
    type: (q) => { search.value = q; search.fire("input"); settle(); },
    enter: () => { search.fire("keydown", { key: "Enter" }); settle(); },
    press: (label) => { host.all("button").find((b) => b.attrs["aria-label"] === label || b.textContent === label).fire("click"); settle(); },
    picked: () => (host.querySelector(".mnode.is-selected") || { dataset: {} }).dataset.id,
    lines: () => host.all("path").filter((p) => p.classList.contains("shown") && p.classList.contains("hot")).length,
    near: () => m.nodes().filter((n) => n.classList.contains("near")),
    turn: (to) => { Object.assign(screen, to); settle(); },
  };
  return m;
}

const out = {};
function check(name, f) {
  try { const r = f(); out[name] = r === undefined || r === true ? true : r; } catch (e) { out[name] = String((e && e.stack) || e).slice(0, 300); }
}
const wrong = (list) => (list.length ? list.length + " wrong: " + list.slice(0, 4).join("; ") : true);

/* ------------------------------------------------ the checks */
check("a typed name and Enter open that topic on both maps", () => {
  const bad = [];
  for (const sid of ["all", ...D.subjects.map((s) => s.id)]) {
    const m = open(sid, DESK);
    for (const n of sid === "all" ? D.nodes : D.nodesOf(sid)) { m.type(n.title); m.enter(); if (m.picked() !== n.id) bad.push(sid + ": " + n.title); }
  }
  return wrong(bad);
});
check("in the list Enter goes to the topic page", () => {
  const m = open("math", PHONE);
  m.type("Binomial coefficients"); m.enter();
  return box.location.hash === "#/topic/m-1-9" || box.location.hash;
});
check("search, theme and click show the same connections", () => {
  const seen = [(m) => m.click("p-a-1"), (m) => { m.type("Kinematics"); m.enter(); },
    (m) => { m.press(D.subject("physics").clusters[0].name); m.click("p-a-1"); }]
    .map((f) => { const m = open("physics", DESK); f(m); return [m.lines(), m.near().length, new Set(m.near().map((n) => n.attrs.transform)).size].join("/"); });
  return seen.every((s) => s === "10/10/10") || seen.join(" ");
});
check("a new search closes the open topic and shows what it found", () => {
  const m = open("math", DESK, { focus: "m-5-1" });
  m.type("Trigonometric symmetry");
  const n = m.node("m-3-11");
  return (!m.picked() && m.inFrame(n) && !n.classList.contains("filtered")) || JSON.stringify([m.picked(), m.view()]);
});
check("one found topic does not fill the screen", () => { const m = open("math", DESK); m.type("bayesian"); return m.view().k <= 1.35 || m.view().k; });
check("names of an open topic are at least 10 px on a phone", () => {
  const bad = [];
  for (const n of D.nodes) {
    const m = open(n.subject, PHONE, { view: "map" }); m.click(n.id);
    if (m.view().k * 13 < 10) bad.push(n.title + " " + m.view().k);
    if (!m.inFrame(m.node(n.id))) bad.push(n.title + " is outside");
  }
  return wrong(bad);
});
check("on a phone the links of an open topic leave at even angles", () => {
  const bad = [];
  let sides = 0;
  for (const n of D.nodes) {
    const m = open(n.subject, PHONE, { view: "map" });
    m.click(n.id);
    const hub = m.at(m.node(n.id));
    const above = [], below = [];
    m.near().forEach((el) => {
      const [x, y] = m.at(el);
      (y < hub[1] ? above : below).push(Math.atan2(y - hub[1], x - hub[0]));
    });
    for (const angs of [above, below]) {
      if (angs.length < 2) continue;
      sides++;
      angs.sort((a, b) => a - b);
      const gaps = angs.slice(1).map((a, i) => a - angs[i]);
      const mean = gaps.reduce((s, g) => s + g, 0) / gaps.length;
      if (gaps.some((g) => Math.abs(g - mean) > 0.03)) bad.push(n.id + " " + gaps.map((g) => g.toFixed(3)).join(","));
    }
  }
  return sides ? wrong(bad) : "no topic had two links on one side";
});
check("leaving with a topic open does not move the map", () => {
  const bad = [];
  for (const sid of ["physics", "all"]) { const fresh = open(sid, DESK).places(); open(sid, DESK).click("p-a-3"); if (open(sid, DESK).places() !== fresh) bad.push(sid); }
  return wrong(bad);
});
check("closing brings the earlier view back", () => {
  const m = open("physics", DESK);
  m.press("Zoom in"); m.press("Zoom in");
  const a = JSON.stringify(m.view()); m.click("p-c-1"); m.close();
  return JSON.stringify(m.view()) === a || a + " " + JSON.stringify(m.view());
});
check("a link to a topic: closing it leaves that topic in the frame, large enough to read", () => {
  const bad = [];
  for (const size of [DESK, PHONE]) for (const id of ["p-a-1", "p-e-5", "m-5-19", "c-r3-4"]) {
    const m = open(D.node(id).subject, size, { focus: id, view: "map" }); m.close();
    if (!m.inFrame(m.node(id)) || m.view().k < 0.8) bad.push(id + " " + m.view().k);
  }
  return wrong(bad);
});
check("every map opens large enough to read, and the button shows all of it", () => {
  const bad = [];
  for (const sid of ["math", "physics", "chemistry", "all"]) for (const [size, other] of [[DESK, SIDE], [PHONE, SIDE]]) {
    const m = open(sid, size, { view: "map" }), say = (what, ok) => { if (!ok) bad.push([sid, size.stageW, what, JSON.stringify(m.view())].join(" ")); };
    const readable = () => m.view().k >= 0.8 && !m.svg.classList.contains("far");
    say("opens small", readable()); say("starts elsewhere", m.inFrame(m.nodes()[0]));
    m.press("Fit map to screen"); say("button", m.nodes().every(m.inFrame));
    m.turn(other); say("turned", readable()); m.turn(size); say("turned back", readable() && m.nodes().some(m.inFrame));
    m.type("energy"); m.type(""); say("search cleared", readable());
  }
  return wrong(bad);
});
check("a map starts at the next topic to learn", () => {
  S.reset(); S.completeLesson("p-e-3");
  const bad = [];
  for (const sid of ["physics", "all"]) for (const size of [DESK, PHONE]) {
    const m = open(sid, size, { view: "map" });
    if (!m.nodes().some((n) => n.classList.contains("is-next") && m.inFrame(n))) bad.push(sid + " " + size.stageW);
  }
  S.reset();
  return wrong(bad);
});
check("turning the phone keeps the open topic in the frame", () => {
  const m = open("physics", SIDE, { view: "map" }); m.click("p-c-1"); m.turn(PHONE);
  const inside = m.inFrame(m.node("p-c-1")); m.close();
  return (inside && m.inFrame(m.node("p-c-1"))) || inside + " " + JSON.stringify(m.view());
});
check("on a phone a tap brings the details into view", () => {
  const m = open("math", SIDE, { view: "map" }); m.click("m-5-1");
  return (scrolled && scrolled.classList.contains("map-panel")) || "not scrolled";
});
check("minus never makes the map bigger", () => {
  const bad = [];
  for (const [sid, size] of [["math", PHONE], ["physics", PHONE], ["chemistry", PHONE], ["all", PHONE], ["all", { innerWidth: 1280, stageW: 1160, stageH: 460 }]]) {
    const m = open(sid, size, { view: "map" }), k = m.view().k; m.press("Zoom out"); if (m.view().k > k + 1e-4) bad.push(sid);
  }
  return wrong(bad);
});
check("the wheel leaves a topic in the frame", () => {
  const bad = [];
  for (const sid of ["math", "all"]) for (const zoom of [0, 2, 4]) for (const [dx, dy] of [[0, 100], [0, -100], [100, 0], [-100, 0], [100, 100], [-100, 100], [100, -100]]) {
    const m = open(sid, DESK); for (let i = 0; i < zoom; i++) m.press("Zoom in");
    for (let i = 0; i < 60; i++) m.svg.fire("wheel", { deltaX: dx, deltaY: dy });
    if (!m.nodes().some(m.inFrame)) bad.push([sid, zoom, dx, dy].join(" "));
  }
  return wrong(bad);
});
check("after a search a found topic stays in the frame at any zoom", () => {
  const bad = [];
  for (const [sid, q] of [["math", "integral"], ["physics", "energy"], ["chemistry", "acid"], ["all", "energy"]]) for (const size of [DESK, PHONE, SIDE]) for (const [dx, dy] of [[0, 0], [100, 0], [-100, 0], [0, 100], [0, -100]]) {
    const m = open(sid, size, { view: "map" }); m.type(q);
    const found = m.nodes().filter((n) => !n.classList.contains("filtered")), say = (what) => { if (!found.some((n) => m.inFrame(n) && m.view().y + m.at(n)[1] * m.view().k <= m.svg.clientHeight - Math.min(m.svg.clientHeight / 2, Math.max(48, 44 * m.view().k)) + 0.1)) bad.push([sid, size.stageW, dx, dy, what].join(" ")); };
    for (let i = 0; i < 8; i++) { m.press("Zoom in"); say("plus " + i); }
    for (let i = 0; i < 12; i++) m.svg.fire("wheel", { deltaX: dx, deltaY: dy });
    if (rest) rest(); say("wheel");
    const e = { pointerId: 1, pointerType: "touch" };
    m.svg.fire("pointerdown", { ...e, clientX: 300, clientY: 200 });
    for (const s of [1, 2, 3]) m.svg.fire("pointermove", { ...e, clientX: 300 - s * dx, clientY: 200 - s * dy });
    m.svg.fire("pointerup", e); say("drag");
  }
  return wrong(bad);
});
check("after a search swipes still reach the next found topic", () => {
  const m = open("math", PHONE, { view: "map" }); m.type("integral"); for (let i = 0; i < 8; i++) m.press("Zoom in");
  const found = m.nodes().filter((n) => !n.classList.contains("filtered")), seen = new Set(), e = { pointerId: 1, pointerType: "touch" };
  for (const step of [100, -100]) for (let i = 0; i < 30; i++) {
    m.svg.fire("pointerdown", { ...e, clientX: 180, clientY: 200 });
    for (const s of [1, 2, 3]) m.svg.fire("pointermove", { ...e, clientX: 180 - s * step, clientY: 200 });
    m.svg.fire("pointerup", e);
    found.filter(m.inFrame).forEach((n) => seen.add(m.at(n)[0]));
  }
  const columns = new Set(found.map((n) => m.at(n)[0])).size;
  return (columns > 1 && seen.size > 1) || seen.size + " of " + columns + " columns";
});
check("a zoomed map can still be moved from end to end", () => {
  const m = open("math", PHONE, { view: "map" }); for (let i = 0; i < 14; i++) m.press("Zoom in");
  for (let i = 0; i < 400; i++) m.svg.fire("wheel", { deltaX: -30, deltaY: 0 });
  const left = m.view().x; for (let i = 0; i < 400; i++) m.svg.fire("wheel", { deltaX: 30, deltaY: 0 });
  return left - m.view().x > 2000 * m.view().k || [left, m.view().x, m.view().k].join(" ");
});
check("a mouse let go outside stops the drag", () => {
  const m = open("math", DESK), a = JSON.stringify(m.view()), e = { pointerId: 1, pointerType: "mouse" };
  m.svg.fire("pointerdown", { ...e, buttons: 1, clientX: 5, clientY: 300 });
  for (const x of [100, 200, 300]) m.svg.fire("pointermove", { ...e, buttons: 0, clientX: x, clientY: 200 });
  if (JSON.stringify(m.view()) !== a) return "the map followed the mouse";
  m.svg.fire("pointerdown", { ...e, buttons: 1, clientX: 500, clientY: 300 });
  for (const x of [520, 540, 600]) m.svg.fire("pointermove", { ...e, buttons: 1, clientX: x, clientY: 300 });
  return JSON.stringify(m.view()) !== a || "a normal drag no longer moves the map";
});
check("every name is written in full in at most three lines", () => {
  const m = open("all", DESK);
  return wrong(D.nodes.filter((n) => { const l = m.node(n.id).querySelector(".mlabel").all("tspan"); return l.length > 3 || l.map((t) => t.textContent).join(" ") !== n.title; }).map((n) => n.title));
});
check("lines of a finished lesson go when another topic opens", () => {
  const m = open("physics", DESK, { focus: "p-a-1", done: true }), flow = () => m.host.all("path").filter((p) => p.classList.contains("flow")).length;
  const a = flow(); m.close(); const b = flow(); m.click("p-d-2");
  return (a > 0 && b === 0 && flow() === 0) || [a, b, flow()].join(" ");
});
check("the link back from a topic keeps the list", () => {
  const m = open("physics", PHONE, { focus: "p-b-3" });
  return (m.host.querySelector(".map-body").hidden && scrolled && scrolled.attrs.href === "#/topic/p-b-3") || "the map opened";
});
check("after a finished lesson the map opens on a phone too", () => !open("physics", PHONE, { focus: "p-a-1", done: true }).host.querySelector(".map-body").hidden || "still the list");
check("list or map is not synced with the account", () => {
  const m = open("physics", PHONE); m.press("Switch to map view");
  return (S.setting("mapView") === undefined && saved["slimeib:mapview"] === "map") || "in the synced settings";
});
check("the lesson button stands before the outside links", () => {
  const kids = map.panel(D.node("p-c-1"), () => {}, {}).kids.map((k) => k.className);
  return kids.indexOf("np-actions") < kids.indexOf("np-reading") || kids.join();
});

/* ------------------------------------------------ what a link is called */
const heads = (id) => {
  const out = {}; let rel = "";
  map.panel(D.node(id), () => {}, {}).all("*").forEach((k) => {
    if (k.tag === "h4") rel = k.textContent;
    else if (k.classList.contains("conn-link")) (out[rel] = out[rel] || []).push(k.textContent);
  });
  return out;
};
const names = (id, rel) => (heads(id)[rel] || []).join(" | ");
check("only what is needed first is called Builds on", () => {
  const bad = [];
  if (/Induction|Linear systems/.test(names("m-1-2", "Builds on"))) bad.push("1.2 builds on " + names("m-1-2", "Builds on"));
  if (!/Induction/.test(names("m-1-2", "Uses ideas from"))) bad.push("1.2 lost Induction");
  if (!/Arithmetic/.test(names("m-1-15", "Applied in"))) bad.push("1.15 lost arithmetic");
  if (/Thermodynamics/.test(names("p-b-5", "Builds on"))) bad.push("circuits build on Thermodynamics");
  if (!/Thermodynamics/.test(names("p-b-5", "Before it in the syllabus"))) bad.push("circuits lost Thermodynamics");
  if (!/circuits/i.test(names("p-b-4", "Next in the syllabus"))) bad.push("Thermodynamics lost circuits");
  D.edges.forEach((e) => { if (e.type === "prerequisite" && !e.note) bad.push(e.from + " needed for " + e.to + " without a reason"); });
  return wrong(bad);
});
check("no topic loses a link and every link has a name in the panel", () => wrong(D.nodes.filter((n) => {
  const all = Object.values(heads(n.id)).flat();
  return !all.length || all.length !== D.links(n.id).length || Object.keys(heads(n.id)).some((k) => !k || k === "undefined");
}).map((n) => n.id)));
check("similar topics are joined without an arrow", () => {
  const e = D.edges.find((x) => x.type === "similarity" && D.node(x.from).subject === D.node(x.to).subject);
  const m = open(D.node(e.from).subject, DESK, { focus: e.from });
  const shown = m.host.all("path").filter((p) => p.classList.contains("hot"));
  const arrow = (p) => !!p.getAttribute("marker-end"), alike = shown.filter((p) => p.classList.contains("e-similarity"));
  return (alike.length > 0 && !alike.some(arrow) && shown.filter((p) => !alike.includes(p)).every(arrow)) || "wrong arrows";
});
check("the order of the syllabus alone suggests no topic", () => {
  const bad = [];
  D.lessonIds.forEach((id) => {
    S.reset(); S.completeLesson(id);
    const next = S.nextUp(), only = D.links(id).filter((l) => l.type === "next").map((l) => l.other);
    if (!next.length) bad.push(id + " suggests nothing");
    if (next.some((n) => only.includes(n))) bad.push(id + " suggests the next one in the list");
    if (!S.recommend(3).length) bad.push(id + ": home is empty");
  });
  S.reset();
  return wrong(bad);
});

console.log(JSON.stringify(out));
