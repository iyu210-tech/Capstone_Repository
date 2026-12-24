// Runs one question card of docs/quiz.js with a very small stand-in for the
// page and the store. stdin: [{ q, mistakes, opts, steps }], one entry per card.
// steps: ["type", text, ...] fills the boxes, ["check"], ["guide"], ["retry"],
// ["hint"], ["same"] (My answer says the same, or Undo), ["wait", ms]. stdout: what each card shows and stored at the end.
import fs from "node:fs";
import vm from "node:vm";

class El {
  constructor(tag) {
    Object.assign(this, { tag, attrs: {}, children: [], listeners: {}, classes: new Set(), hidden: false, disabled: false, value: "", text: "", style: {} });
    const set = this.classes;
    this.classList = {
      add: (...c) => c.forEach((x) => set.add(x)), remove: (...c) => c.forEach((x) => set.delete(x)),
      contains: (c) => set.has(c), toggle: (c, on) => ((on === undefined ? !set.has(c) : on) ? set.add(c) : set.delete(c)),
    };
  }
  set className(v) { this.classes.clear(); v.split(/\s+/).filter(Boolean).forEach((c) => this.classes.add(c)); }
  get className() { return [...this.classes].join(" "); }
  get childNodes() { return this.children; }
  get firstChild() { return this.children[0] || null; }
  set textContent(v) { this.children = []; this.text = String(v); }
  get textContent() { return this.text + this.children.map((c) => (typeof c === "string" ? c : c.textContent)).join(""); }
  set innerHTML(v) { this.textContent = v; }
  appendChild(c) { this.children.push(c); if (c instanceof El) c.parentNode = this; return c; }
  append(...c) { c.forEach((x) => this.appendChild(x)); }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, f) { (this.listeners[k] = this.listeners[k] || []).push(f); }
  fire(k) { if (!this.disabled) (this.listeners[k] || []).forEach((f) => f({ preventDefault() {} })); }
  focus() {}
  all(test, out = []) { this.children.forEach((c) => { if (c instanceof El) { if (test(c)) out.push(c); c.all(test, out); } }); return out; }
  querySelectorAll(sel) { return this.all((e) => e.classes.has(sel.slice(1))); }
}
function h(sel, props, ...kids) {
  const [tag, ...cls] = sel.split("."), el = new El(tag);
  cls.forEach((c) => el.classes.add(c));
  if (props === null || typeof props !== "object" || props instanceof El || Array.isArray(props)) kids.unshift(props);
  else for (const k in props) {
    const v = props[k];
    if (v === undefined || v === null || v === false) continue;
    if (k === "html" || k === "text") el.textContent = v;
    else if (k === "hidden" || k === "disabled") el[k] = true;
    else { el.attrs[k] = v; if (k === "value") el.value = v; }
  }
  kids.flat(9).forEach((c) => { if (c !== null && c !== undefined && c !== false) el.appendChild(c instanceof El ? c : String(c)); });
  return el;
}

const out = JSON.parse(fs.readFileSync(0, "utf8")).map(({ q, mistakes = {}, opts = {}, steps }) => {
  let now = 1000000, saved = 0;
  const attempts = [], said = [], told = [];
  class FixedDate extends Date { static now() { return now; } }
  const box = { Date: FixedDate, window: { Slime: {
    ui: { h, plural: (n, w) => n + " " + w + (n === 1 ? "" : "s"), relTime: () => "soon", diffDots: () => null, subjectPill: () => null },
    data: { textOf: (s) => String(s), node: () => ({}) },
    store: {
      get: () => ({ mistakes }), MISTAKE_TYPES: [{ key: "slip", label: "Slip" }], setMistake() {},
      recordAttempt(a) {
        attempts.push(a);
        if (!a.correct) mistakes[a.q] = { resolved: false };
        else if (mistakes[a.q] && !a.hints && !a.revealed) mistakes[a.q].resolved = true;
        saved = now;
        return { t: now, card: null };
      },
      sayTheSame(id, t, on) { said.push([id, t === saved, on]); },
    },
  } } };
  vm.createContext(box);
  vm.runInContext(fs.readFileSync("docs/quiz.js", "utf8"), box);
  const card = box.window.Slime.quiz.render(q, { showMeta: false, ...opts, onAttempt: (r) => told.push([r.correct, !!r.helped]) });
  const one = (test) => card.all(test)[0];
  const button = (re) => one((e) => e.tag === "button" && re.test(e.textContent));
  const guide = button(/marked/), retry = button(/^Retry/), hint = button(/^Hint|No more/);
  const same = () => { const b = card.all((e) => e.classes.has("same-box")).pop(); return b && !b.hidden ? b.children[0] : null; };
  const boxes = card.all((e) => e.classes.has("num-input"));
  steps.forEach(([what, ...arg]) => {
    if (what === "type") arg.forEach((v, i) => { boxes[i].value = v; });
    if (what === "check") one((e) => e.tag === "form").fire("submit");
    if (what === "guide") guide.fire("click");
    if (what === "retry") retry.fire("click");
    if (what === "hint") hint.fire("click");
    if (what === "same") same().fire("click");
    if (what === "wait") now += arg[0];
  });
  const mistake = one((e) => e.classes.has("quiz-mistake"));
  return {
    feedback: one((e) => e.classes.has("quiz-feedback")).textContent,
    attempts: attempts.map((a) => a.correct),
    retried: attempts.map((a) => !!a.retry),
    said, told, same: same() ? same().textContent : "",
    retry: !retry.hidden,
    order: card.children.map((e) => e.className),
    tip: card.all((e) => e.classes.has("quiz-tip")).map((e) => e.textContent),
    hints: [hint.textContent, ...one((e) => e.classes.has("quiz-hints")).children.map((e) => e.textContent)],
    hinted: attempts.map((a) => a.hints),
    open: !!mistakes[q.id] && !mistakes[q.id].resolved,
    solution: !one((e) => e.classes.has("quiz-solution")).hidden,
    guide: guide.hidden ? "" : guide.textContent,
    mistakeBox: mistake.hidden ? "" : mistake.textContent || "empty",
    wrongBoxes: boxes.map((b) => b.parentNode.classes.has("is-wrong")),
    inputs: boxes.map((b) => b.attrs),
  };
});
process.stdout.write(JSON.stringify(out));
