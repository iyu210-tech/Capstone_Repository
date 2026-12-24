// A page small enough for node: just the DOM calls the views in docs/ make.
// Used by tests/practice_harness.mjs; it draws nothing and knows no layout.
export function miniDom() {
  class Events {
    constructor() { this.handlers = {}; }
    addEventListener(k, f) { (this.handlers[k] = this.handlers[k] || []).push(f); }
    removeEventListener(k, f) { this.handlers[k] = (this.handlers[k] || []).filter((g) => g !== f); }
    dispatchEvent(e) { e.target = e.target || this; (this.handlers[e.type] || []).slice().forEach((f) => f.call(this, e)); return true; }
  }
  class Node extends Events {
    constructor() { super(); this.childNodes = []; this.parentNode = null; }
    get firstChild() { return this.childNodes[0] || null; }
    appendChild(c) { if (c.parentNode) c.remove(); c.parentNode = this; this.childNodes.push(c); return c; }
    append(...cs) { cs.forEach((c) => this.appendChild(c instanceof Node ? c : new Text(c))); }
    insertBefore(c, ref) { if (c.parentNode) c.remove(); c.parentNode = this; this.childNodes.splice(this.childNodes.indexOf(ref), 0, c); return c; }
    remove() { const p = this.parentNode; if (p) p.childNodes.splice(p.childNodes.indexOf(this), 1); this.parentNode = null; }
    replaceWith(c) { const p = this.parentNode, i = p.childNodes.indexOf(this); p.childNodes[i] = c; c.parentNode = p; this.parentNode = null; }
    contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false; }
    get textContent() { return this.childNodes.map((c) => c.textContent).join(""); }
    set textContent(t) { this.childNodes = []; if (t !== "") this.append(String(t)); }
  }
  class Text extends Node {
    constructor(t) { super(); this.text = String(t); }
    get textContent() { return this.text; }
  }
  const camel = (k) => k.replace(/-(\w)/g, (_, c) => c.toUpperCase());
  class Element extends Node {
    constructor(tag) {
      super();
      this.tagName = tag.toUpperCase(); this.attrs = {}; this.style = {}; this.dataset = {}; this.scrollTop = 0;
      const el = this;
      const list = () => (el.attrs.class || "").split(/\s+/).filter(Boolean);
      this.classList = {
        add: (c) => { if (!list().includes(c)) el.attrs.class = [...list(), c].join(" "); },
        remove: (c) => { el.attrs.class = list().filter((x) => x !== c).join(" "); },
        contains: (c) => list().includes(c),
        toggle(c, on) { if (on === undefined ? !this.contains(c) : on) this.add(c); else this.remove(c); },
      };
    }
    get className() { return this.attrs.class || ""; }
    set className(v) { this.attrs.class = v; }
    get id() { return this.attrs.id || ""; }
    set id(v) { this.attrs.id = v; }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k.startsWith("data-")) this.dataset[camel(k.slice(5))] = String(v);
    }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    removeAttribute(k) { delete this.attrs[k]; }
    get value() {
      if (this.tagName === "SELECT") { const o = this.options[this.selectedIndex]; return o ? o.value : ""; }
      if (this.tagName === "OPTION") return this.attrs.value;
      return this._value === undefined ? this.attrs.value || "" : this._value;
    }
    set value(v) {
      if (this.tagName === "SELECT") this._index = this.options.findIndex((o) => o.value === String(v));
      else this._value = String(v);
    }
    get options() { return this.querySelectorAll("option"); }
    get selectedIndex() { return this._index === undefined ? Math.max(0, this.options.findIndex((o) => "selected" in o.attrs)) : this._index; }
    get innerHTML() { return this.textContent; }
    set innerHTML(html) { this.childNodes.forEach((c) => { c.parentNode = null; }); this.childNodes = []; if (html) this.append(String(html).replace(/<[^>]+>/g, "")); }
    all() { return this.childNodes.flatMap((c) => (c instanceof Element ? [c, ...c.all()] : [])); }
    matches(sel) {
      return sel.split(",").some((one) => {
        const parts = one.match(/(?:\[[^\]]*\]|[^\s[])+/g), last = parts.pop();
        const bits = last.match(/^[\w-]+|[.#][\w-]+|\[[^\]]+\]/g);
        const ok = bits.every((b) => {
          if (b[0] === ".") return this.classList.contains(b.slice(1));
          if (b[0] === "#") return this.id === b.slice(1);
          if (b[0] === "[") { const m = b.match(/^\[([\w-]+)(?:=['"]?(.*?)['"]?)?\]$/); return m[1] in this.attrs && (m[2] === undefined || this.attrs[m[1]] === m[2]); }
          return this.tagName === b.toUpperCase();
        });
        return ok && (!parts.length || !!(this.parentNode && this.parentNode.closest && this.parentNode.closest(parts.join(" "))));
      });
    }
    closest(sel) { for (let n = this; n && n.matches; n = n.parentNode) if (n.matches(sel)) return n; return null; }
    querySelectorAll(sel) { return this.all().filter((e) => e.matches(sel)); }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getBoundingClientRect() { return { top: 0, left: 0, right: 320, bottom: 320, width: 320, height: 320 }; }
    scrollIntoView() { page.scrolledTo = this; }
    setPointerCapture() {}
    getContext() { return new Proxy({}, { get: () => () => ({ data: [] }), set: () => true }); }
    focus(how) { doc.activeElement = this; page.focusHow = how; }
    // Bubbles like a real press; a disabled button does not answer.
    fire(type, extra) {
      if (type === "click" && this.disabled) return null;
      const e = Object.assign({ type, target: this, detail: 1, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } }, extra);
      for (let n = this; n && !e.stopped; n = n.parentNode) (n.handlers[type] || []).slice().forEach((f) => f.call(n, e));
      return e;
    }
    click() { return this.fire("click"); }
  }
  ["hidden", "disabled", "checked"].forEach((k) => Object.defineProperty(Element.prototype, k, {
    get() { return k in this.attrs; }, set(v) { if (v) this.attrs[k] = ""; else delete this.attrs[k]; },
  }));
  ["href", "type"].forEach((k) => Object.defineProperty(Element.prototype, k, {
    get() { return this.attrs[k] || ""; }, set(v) { this.attrs[k] = v; },
  }));

  const doc = new Events(), page = { doc, Node, Events };
  Object.assign(doc, {
    body: new Element("body"), documentElement: new Element("html"), activeElement: null, title: "",
    createElement: (t) => new Element(t), createElementNS: (_, t) => new Element(t), createTextNode: (t) => new Text(t),
    getElementById: (id) => doc.body.querySelector("#" + id),
    querySelector: (s) => doc.body.querySelector(s), querySelectorAll: (s) => doc.body.querySelectorAll(s),
  });
  return page;
}
