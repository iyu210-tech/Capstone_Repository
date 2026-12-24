// Runs the real docs/auth.js (and docs/app.js) against a few stand-in page elements
// and a stand-in for the sign-in library. No browser and no network.
// stdin: the name of a scenario below. stdout: its result as JSON.
// AUTH_JS and APP_JS can point to other copies of the two files.
import fs from "node:fs";
import vm from "node:vm";

const read = (f) => fs.readFileSync(f, "utf8");
const KEY = "sb-proj-auth-token";
const USER = { id: "u1", email: "student@example.com", user_metadata: {} };
const SESSION = JSON.stringify({ user: USER });
// In small steps, so that a busy computer does not skip the timers of the page.
const tick = async (ms = 5) => { for (let t = 0; t < ms; t += 5) await new Promise((r) => setTimeout(r, 5)); };

class El extends EventTarget {
  constructor(tag, id) { super(); this.tagName = tag.toUpperCase(); this.id = id || ""; this.kids = []; this.style = {}; this.dataset = {}; this.attrs = {}; this.value = ""; this.disabled = false; this.hidden = false; this.text = ""; }
  get textContent() { return this.text + this.kids.map((k) => k.textContent).join(""); }
  set textContent(t) { this.text = String(t); this.kids = []; }
  set innerHTML(t) { this.text = ""; this.kids = []; }
  get classList() { return { add() {} }; }
  append(...k) { this.kids.push(...k); }
  appendChild(k) { this.kids.push(k); return k; }
  setAttribute(k, v) { this.attrs[k] = v; }
  removeAttribute(k) { delete this.attrs[k]; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  querySelector(s) { return s === "button" ? this.kids.find((k) => k.tagName === "BUTTON") || null : null; }
  closest() { return null; }
  focus() { El.focused = this.id; }
  showModal() { this.open = true; }
  close() { this.open = false; }
  click() { this.dispatchEvent(new Event("click", { cancelable: true })); }
  submit() { this.dispatchEvent(new Event("submit", { cancelable: true })); }
}

function memory(start = {}) {
  const m = Object.assign({}, start);
  return { m, getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } };
}

function page(opt = {}) {
  const els = {}, el = (id) => els[id] || (els[id] = new El(/btn|submit|google|switch$|reset/.test(id) ? "button" : "div", id));
  const doc = new EventTarget(), win = new EventTarget();
  Object.assign(doc, { getElementById: el, createElement: (t) => new El(t), querySelector: () => null, querySelectorAll: () => [] });
  const local = memory(opt.local), session = memory(opt.sessionStorage), url = new URL("https://site.example/" + (opt.address || "#/"));
  const location = {
    origin: url.origin, pathname: "/", get search() { return url.search; }, get hash() { return url.hash; },
    set hash(h) { url.hash = h; },
  };
  const history = { state: null, replaceState: (s, t, to) => { history.state = s; if (to) { const u = new URL(to, url); url.search = u.search; url.hash = u.hash; } } };
  const me = { el, doc, win, url, local: local.m, session: session.m, asked: [], calls: [], notes: {}, toasts: [], library: opt.library || (() => true), errors: {}, emit: null };
  const drop = () => { delete local.m[KEY]; me.emit("SIGNED_OUT", null); };
  const auth = {
    onAuthStateChange(fn) { me.emit = fn; setTimeout(() => { if (opt.event) fn(opt.event, { user: USER }); fn("INITIAL_SESSION", local.m[KEY] ? { user: USER } : null); }); },
    async getSession() {
      await tick(1);
      if (opt.expired && local.m[KEY]) drop();
      return { data: { session: local.m[KEY] && !opt.noServer ? { user: USER } : null } };
    },
    async signInWithPassword() { me.calls.push("password"); local.m[KEY] = SESSION; me.emit("SIGNED_IN", { user: USER }); return {}; },
    async signInWithOAuth() { me.calls.push("google"); return {}; },
    async signUp() { return me.errors.mail ? { data: {}, error: me.errors.mail } : { data: { session: null, user: { identities: [] } } }; },
    async resetPasswordForEmail() { return { error: me.errors.mail || null }; },
    async updateUser(x) { me.calls.push("update:" + x.password); return {}; },
    async signOut(x) { me.calls.push("out:" + ((x && x.scope) || "global")); if (me.errors.signOut) return { error: new Error("offline") }; drop(); return { error: null }; },
  };
  win.SUPABASE_CONFIG = { url: "https://proj.example.co", anonKey: "k" };
  win.Slime = {
    route() {}, note: (k, text) => { if (text) me.notes[k] = text; else delete me.notes[k]; },
    ui: { toast: (t) => me.toasts.push(t) },
    account: { flush: async () => { me.calls.push("flush"); return !me.errors.save; }, savedAt: () => 7, unsaved: () => Boolean(me.errors.save), unreachable: () => me.calls.push("unreachable"), friendly: () => "plain sentence" },
  };
  const box = {
    window: win, document: doc, localStorage: local, sessionStorage: session, location, history, URL, CustomEvent, Event, Promise, AbortController,
    Slime: win.Slime, console: { warn() {} }, setTimeout: (f, ms) => setTimeout(f, Math.min(ms || 0, 20)).unref?.() ?? 0, clearTimeout, fetch() {},
    load: async (address) => { me.asked.push(address); if (!me.library()) throw new Error("Failed to fetch dynamically imported module"); return { createClient: () => ({ auth }) }; },
  };
  vm.createContext(box);
  const code = read(process.env.AUTH_JS || "docs/auth.js").replace(/\bimport\(/g, "load(");
  vm.runInContext("(function () {" + code + "\n}());", box);
  me.open = async () => { el("account").querySelector("button").click(); await tick(); };
  me.signIn = async () => { el("auth-email").value = "a@b.c"; el("auth-password").value = "secret12"; el("auth-form").submit(); await tick(30); };
  me.window = () => ({ open: Boolean(el("auth-dialog").open), title: el("auth-title").textContent, button: el("auth-submit").textContent, dead: el("auth-submit").disabled, says: el("auth-msg").textContent, age: el("auth-age").style.display !== "none" });
  return me;
}

const SCENARIOS = {
  // R1222-Ian-145
  async library_fails_once() {
    let up = false;
    const p = page({ library: () => up }), out = {};
    await p.open();
    await p.signIn();
    out.failed = p.window();
    up = true;
    await p.signIn();
    out.signedIn = p.el("account").dataset.signed;
    out.addresses = new Set(p.asked).size === p.asked.length;
    out.version = /supabase-js@\d+\.\d+\.\d+/.test(p.asked[0]);
    return out;
  },
  // R1222-Ian-323 and 332
  async back_from_google() {
    const p = page({ address: "#/topic/p-a-1" });
    await p.open();
    p.el("auth-google").click();
    await tick(30);
    const waiting = p.window().dead, kept = Object.values(p.session)[0];
    p.win.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    const after = p.window().dead;
    await p.signIn();
    const cancelled = page({ address: "?error=access_denied#error=access_denied", sessionStorage: { "slimeib:auth-return": "#/topic/p-a-1" } });
    await tick(80);
    return { waiting, kept, after, calls: p.calls, cancelled: [cancelled.url.search, cancelled.url.hash, cancelled.window().says] };
  },
  // R1222-Ian-103
  async links_from_mail() {
    const out = {};
    const reset = page({ address: "?code=x", event: "PASSWORD_RECOVERY", local: { [KEY]: SESSION } });
    await tick(80);
    out.recover = reset.window();
    reset.el("auth-password").value = "newsecret";
    reset.el("auth-form").submit();
    await tick(20);
    out.saved = [reset.calls.includes("update:newsecret"), reset.window().open, reset.toasts];
    for (const [k, address] of Object.entries({ hash: "#error=access_denied&error_code=otp_expired", query: "?error=access_denied&error_code=otp_expired", device: "?code=x" })) {
      const p = page({ address });
      await tick(80);
      out[k] = [p.window().open, p.window().says, p.url.search + p.url.hash];
    }
    return out;
  },
  // R1222-Ian-127, 167
  async signing_out() {
    const out = {}, start = async (o) => { const p = page(Object.assign({ local: { [KEY]: SESSION } }, o)); await tick(60); return p; };
    const p = await start();
    p.el("account").querySelector("button").click();
    await tick(60);
    out.normal = [p.calls.filter((c) => c !== "unreachable"), p.notes.out || "", p.local["slimeib:left"], p.el("account").textContent];
    const q = await start();
    q.emit("SIGNED_OUT", null);
    out.elsewhere = q.notes.out || "";
    const r = await start({ expired: true });
    out.expired = r.notes.out || "";
    const s = await start({ noServer: true });
    out.noServer = [s.notes.out || "", s.calls.includes("unreachable")];
    const t = await start();
    t.errors.signOut = true;
    const b = t.el("account").querySelector("button");
    b.click();
    await tick(60);
    out.refused = [b.disabled, t.toasts, t.el("account").dataset.signed];
    return out;
  },
  // R1222-Ian-106
  async sign_up() {
    const p = page();
    await p.open();
    p.el("auth-switch").click();
    await p.signIn();
    return p.window();
  },
  // R1222-Ian-136: what each refusal says, on sign-up and on the password reset
  async no_mail() {
    const out = [];
    for (const m of ["email rate limit exceeded", "Email address \"a@b.c\" cannot be used as it is not authorized",
      "Request rate limit reached", "For security purposes, you can only request this after 52 seconds."]) {
      const p = page();
      p.errors.mail = new Error(m);
      await p.open();
      p.el("auth-switch").click();
      await p.signIn();
      const says = p.window().says;
      p.el("auth-switch").click();
      p.el("auth-email").value = "a@b.c";
      p.el("auth-reset").click();
      await tick(30);
      out.push([says, p.window().says]);
    }
    return out;
  },
  // R1222-Ian-147, 331, 05
  async router() {
    const els = {}, el = (id) => els[id] || (els[id] = new El("div", id));
    const win = new EventTarget(), doc = new EventTarget(), skip = new El("a", "skip"), drawn = [];
    Object.assign(doc, { getElementById: el, querySelector: (s) => (s === ".skip-link" ? skip : null), querySelectorAll: () => [] });
    const location = { hash: "#/questions", search: "", replace() {} }, history = { state: null, replaceState: (s) => { history.state = s; } };
    Object.assign(win, { scrollY: 0, scrollTo: (x, y) => { win.scrollY = y; } });
    win.Slime = {
      views: new Proxy({}, { get: (t, name) => () => { drawn.push(name); return {}; } }), store: { setting() {}, ledger: () => "browser" },
      data: { lessonIds: [] }, ui: { applyTheme() {}, cycleTheme() {}, h: () => new El("p") },
    };
    const box = { window: win, document: doc, location, history, sessionStorage: memory(), Slime: win.Slime };
    vm.createContext(box);
    vm.runInContext(read(process.env.APP_JS || "docs/app.js"), box);
    const press = new Event("click", { cancelable: true }), out = {};
    skip.dispatchEvent(press);
    out.skip = [press.defaultPrevented, El.focused, drawn.length];
    const marks = () => [el("mnav-more-btn").getAttribute("aria-current"), el("mnav-account").getAttribute("aria-current")];
    const go = (hash, state = null) => { location.hash = hash; history.state = state; win.dispatchEvent(new Event("hashchange")); };
    out.questions = marks();
    const first = history.state;
    win.scrollY = 700;
    go("#/profile");
    out.profile = marks();
    out.top = win.scrollY;
    go("#/questions", first);
    out.back = win.scrollY;
    go("#/practice");
    out.practice = marks();
    location.search = "?error=access_denied";
    go("#/map/all");
    out.whileReturning = drawn[drawn.length - 1];
    return out;
  },
};

// R1222-Ian-132 and 341: the Backup part of the Progress page, with the real store and page code.
SCENARIOS.import_and_backup = async () => {
  const doc = new EventTarget(), win = new EventTarget(), local = memory(), asked = [], out = {};
  Object.assign(doc, { getElementById: () => null, documentElement: new El("html"), createElement: (t) => new El(t), createElementNS: (n, t) => new El(t), createTextNode: (t) => { const n = new El("i"); n.text = t; return n; } });
  Object.assign(win, { SUPABASE_CONFIG: { url: "https://proj.example.co", anonKey: "k" }, localStorage: local });
  let yes = false;
  const box = { window: win, document: doc, localStorage: local, Node: El, CustomEvent, confirm: (t) => { asked.push(t); return yes; }, setTimeout() {}, clearTimeout() {},
    FileReader: class { readAsText(f) { this.result = f; this.onload(); } } };
  vm.createContext(box);
  ["content", "data", "store", "ui", "pages"].forEach((f) => vm.runInContext(read((f === "pages" && process.env.PAGES_JS) || `docs/${f}.js`), box));
  const { store: S, views, ui } = win.Slime, says = [];
  ui.toast = (t) => says.push(t);
  win.Slime.route = () => {};
  const all = (el) => [el].concat(...el.kids.map(all));
  const choose = async (text) => {
    const view = new El("main");
    views.progress(view);
    const input = all(view).find((e) => e.attrs.type === "file");
    input.files = [typeof text === "string" && !process.env.PAGES_JS ? text : { text: async () => text }];
    input.dispatchEvent(new Event("change"));
    await tick();
    return view.textContent;
  };
  const file = JSON.stringify({ version: 1, attempts: [{ q: "x", node: "p-a-1", t: 1, correct: true, hints: 0 }] });
  out.empty = /Saved only in this browser/.test(await choose(file));
  out.imported = [S.get().attempts.length, asked.length];
  win.CONTENT.questions.slice(0, 3).forEach((q) => S.recordAttempt({ q: q.id, correct: true, given: "1" }));
  out.line = /Saved only in this browser/.test(await choose(file));
  out.no = [S.get().attempts.length, asked.slice()];
  await choose("nonsense");
  out.wrong = [asked.length, says[says.length - 1]];
  yes = true;
  await choose(file);
  out.yes = S.get().attempts.length;
  S.useLedger("slimeib:user:u1");
  S.recordAttempt({ q: win.CONTENT.questions[0].id, correct: true, given: "1" });
  out.signedIn = /Saved only in this browser/.test(await choose(file));
  out.notLoaded = [S.get().attempts[0].q !== "x", asked.length, says[says.length - 1]];
  return out;
};

process.stdout.write(JSON.stringify(await SCENARIOS[read(0).trim()]()), () => process.exit(0));
