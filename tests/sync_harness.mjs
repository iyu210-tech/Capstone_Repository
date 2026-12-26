// Runs the real docs/store.js and docs/account.js once per "device": no browser, no
// network, one made-up account in memory and a clock that is moved by hand.
// stdin: the name of a scenario below. stdout: its result as JSON.
// STORE_JS and ACCOUNT_JS can point to other copies of the two files.
import fs from "node:fs";
import vm from "node:vm";

const read = (f) => fs.readFileSync(f, "utf8");
const DATA = ["docs/content.js", "docs/data.js"].map((f) => new vm.Script(read(f)));
const STORE = new vm.Script(read(process.env.STORE_JS || "docs/store.js"));
const ACCOUNT = new vm.Script(read(process.env.ACCOUNT_JS || "docs/account.js"));
const DAY = 86400000;

const clock = { now: Date.parse("2026-12-24T09:00:00Z"), queue: [], n: 0 };
const later = (fn, ms) => { clock.queue.push({ at: clock.now + (ms || 0), fn, id: ++clock.n }); return clock.n; };
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };
async function pass(ms) {
  const end = clock.now + ms;
  await settle();
  for (;;) {
    const next = clock.queue.filter((x) => x.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
    if (!next) break;
    clock.queue.splice(clock.queue.indexOf(next), 1);
    clock.now = Math.max(clock.now, next.at);
    next.fn();
    await settle();
  }
  clock.now = end;
  await settle();
}
const copy = (x) => JSON.parse(JSON.stringify(x));
const tabs = new Map();
const server = () => ({ row: null, writes: 0, friends: [], share: null, shared: [], profile: null });

// disk: the localStorage of one browser. net: { delay, failReads, failWrites, off, lost }.
// lost: that many writes reach the server while their answer does not come back.
// opt.events: this tab hears when another tab of the same browser saves.
function device(srv, disk = {}, opt = {}) {
  const net = Object.assign({ delay: 50, failReads: 0, failWrites: 0, off: false, lost: 0 }, opt.net);
  const win = new EventTarget(), doc = new EventTarget();
  class D extends Date {
    constructor(...a) { if (a.length) super(...a); else super(clock.now + (opt.skew || 0)); }
    static now() { return clock.now + (opt.skew || 0); }
  }
  const fault = { data: null, error: { message: "error 500" } };
  const LOST = {};
  const answer = (make) => new Promise((ok, no) => later(() => {
    const got = net.off ? LOST : make();
    if (got === LOST) no(new Error("Failed to fetch")); else ok(got);
  }, net.delay));
  const table = (name) => {
    const q = { write: null, body: null, where: {} };
    const same = (r) => Object.keys(q.where).every((k) => r[k] === q.where[k]);
    const run = () => answer(() => {
      if (name === "learner_state") {
        if (!q.write) return net.failReads-- > 0 ? fault : { data: srv.row && copy(srv.row), error: null };
        if (net.failWrites-- > 0) return fault;
        // Half a character travels as \ud835, and the database refuses the row.
        if (/\\ud[89a-f]|\\u0000/.test(JSON.stringify(q.body))) return { data: null, error: { code: "22P02", message: "invalid input syntax for type json" } };
        if (q.write === "insert" && srv.row) return { data: null, error: { code: "23505", message: "duplicate key" } };
        const hit = q.write !== "update" || Boolean(srv.row && same(srv.row));
        if (hit) { srv.row = Object.assign(q.write === "update" ? srv.row : {}, q.body); srv.writes++; }
        if (net.lost-- > 0) return LOST;
        return { data: q.back ? (hit ? [{ user_id: "u1" }] : []) : null, error: null };
      }
      if (name === "friendships") {
        if (q.write === "insert") { srv.friends.push(q.body); return { error: null }; }
        const rows = srv.friends.filter(same);
        if (q.write === "update") rows.forEach((r) => Object.assign(r, q.body));
        if (q.write === "delete") srv.friends = srv.friends.filter((r) => !(r.requester === q.pair || r.addressee === q.pair));
        return { data: copy(rows), error: null };
      }
      if (name === "friend_blocks") { srv.blocks = srv.blocks.filter((id) => id !== q.where.blocked); return { error: null }; }
      if (name === "progress_public" && q.write) { srv.shared.push(q.body.share.streak); return { data: null, error: null }; }
      if (name === "progress_public" && !q.write) return { data: srv.share && copy(srv.share), error: null };
      if (name === "profiles" && q.write && net.failWrites-- > 0) return { data: null, error: { message: "TypeError: Failed to fetch" } };
      if (name === "profiles" && q.write) { srv.profile = copy(q.body); return { data: null, error: null }; }
      if (name === "profiles" && q.single) return { data: srv.profile && copy(srv.profile), error: null };
      return { data: name === "profiles" && !q.single ? [] : null, error: null };
    });
    ["insert", "update", "upsert"].forEach((k) => { q[k] = (b) => { q.write = k; q.body = copy(b); return q; }; });
    q.select = () => { q.back = true; return q; };
    q.delete = () => { q.write = "delete"; return q; };
    q.or = (s) => { q.pair = /requester\.eq\.([^,]+)/.exec(s)[1]; return q; };
    q.in = () => q;
    q.eq = (k, v) => { q.where[k] = v; return q; };
    q.maybeSingle = () => { q.single = true; return q; };
    q.then = (a, b) => run().then(a, b);
    return q;
  };
  const sb = { from: table, rpc: (name, args) => answer(() => (srv.rpc ? srv.rpc(name, args) : { data: [], error: null })), auth: { updateUser: () => answer(() => ({ data: { user: {} }, error: null })) } };
  const localStorage = {
    getItem: (k) => (k in disk ? disk[k] : null),
    setItem: (k, v) => {
      if (opt.full) throw new Error("QuotaExceededError");
      disk[k] = String(v);
      (tabs.get(disk) || []).forEach((hear) => hear(k, win));
    },
    removeItem: (k) => { delete disk[k]; },
  };
  if (opt.events) {
    if (!tabs.has(disk)) tabs.set(disk, []);
    tabs.get(disk).push((key, from) => { if (from !== win) later(() => win.dispatchEvent(Object.assign(new Event("storage"), { key })), 5); });
  }
  win.localStorage = localStorage;
  if (opt.config) win.SUPABASE_CONFIG = { url: "https://proj.example.co", anonKey: "k" };
  const box = {
    window: win, document: doc, localStorage, Date: D, CustomEvent, Event, Promise, JSON,
    console: { warn() {}, log() {} }, setTimeout: later,
    clearTimeout: (id) => { clock.queue = clock.queue.filter((x) => x.id !== id); },
  };
  vm.createContext(box);
  [...DATA, STORE, ACCOUNT].forEach((s) => s.runInContext(box));
  const S = win.Slime.store, A = win.Slime.account;
  const me = {
    S, A, net, disk, win, page: opt.page || "home", draws: 0, notes: {}, nostorage: 0,
    // What the pages really do to the store while they are drawn.
    draw() {
      const [name, id] = me.page.split("/");
      me.draws++;
      if (name === "map") S.setting("lastMap", id);
      else if (name === "topic") S.visit(id);
      else if (name === "mistakes") S.repairPack();
    },
    open(page) { me.page = page; me.draw(); },
    auth(user) { doc.dispatchEvent(new CustomEvent("auth:change", { detail: { client: sb, user } })); },
    signIn(id = "u1") { me.auth({ id }); },
    answer(n, wrong) {
      for (let i = 0; i < n; i++) {
        clock.now += 1000;
        S.recordAttempt({ q: ids[used++], correct: !wrong, hints: 0, ms: 9000, given: "1" });
      }
    },
    n: () => S.get().attempts.length,
    online() { net.off = false; win.dispatchEvent(new Event("online")); },
    show() { doc.dispatchEvent(new Event("visibilitychange")); },
  };
  win.Slime.route = () => me.draw();
  win.Slime.note = (k, text) => { if (text) me.notes[k] = text; else delete me.notes[k]; };
  win.addEventListener("slime:nostorage", () => { me.nostorage++; });
  me.draw();
  return me;
}

let used = 0;
const ids = (() => {
  const b = { window: {} };
  vm.createContext(b);
  DATA[0].runInContext(b);
  return b.window.CONTENT.questions.filter((q) => q.node !== "m-5-2").map((q) => q.id);
})();
const onAccount = (srv) => (srv.row ? srv.row.payload.attempts.length : 0);

// An account that a laptop filled: n answers, some of them wrong, and one finished lesson.
async function filled(n, wrong = 0) {
  const srv = server(), laptop = device(srv);
  laptop.signIn();
  await pass(3000);
  laptop.answer(n - wrong);
  if (wrong) laptop.answer(wrong, true);
  laptop.S.completeLesson("p-a-1");
  await pass(3000);
  return { srv, laptop };
}

// What docs/auth.js leaves for every open tab when Sign out was pressed.
const left = (d, ok) => { d.disk["slimeib:left"] = "u1|" + (ok ? "saved|" + d.A.savedAt() : "kept"); };

const SCENARIOS = {
  // R1222-Ian-141
  async draw_on_new_device() {
    const out = {};
    for (const page of ["map/all", "topic/m-5-2", "mistakes", "home"]) {
      const { srv } = await filled(60, 5), phone = device(srv, {}, { page });
      phone.signIn();
      await pass(5000);
      out[page] = [onAccount(srv), phone.n(), Object.values(srv.row.payload.nodes).filter((x) => x.lessonDone).length];
    }
    return out;
  },
  async draw_on_older_copy() {
    const out = {};
    for (const page of ["map/all", "topic/m-5-2", "mistakes", "home"]) {
      const { srv, laptop } = await filled(20, 5), old = Object.assign({}, laptop.disk);
      await pass(2 * DAY);
      const phone = device(srv);
      phone.signIn();
      await pass(3000);
      phone.answer(40);
      await pass(3000);
      const again = device(srv, old, { page });
      again.signIn();
      await pass(5000);
      out[page] = [onAccount(srv), again.n()];
    }
    return out;
  },
  async open_tab_draws_after_phone() {
    const { srv, laptop } = await filled(20), phone = device(srv);
    phone.signIn();
    await pass(3000);
    phone.answer(8);
    await pass(3000);
    laptop.open("map/all");
    laptop.open("topic/m-5-2");
    laptop.S.setting("theme", "dark");
    await pass(3000);
    await laptop.A.flush();
    return onAccount(srv);
  },
  async visits_travel() {
    const { srv, laptop } = await filled(3);
    laptop.open("topic/m-5-2");
    await pass(3000);
    return Boolean(srv.row.payload.nodes["m-5-2"].visited);
  },
  // R1222-Ian-102
  async failed_first_read() {
    const { srv } = await filled(20), out = {};
    for (const act of ["map", "answer", "signout"]) {
      const before = onAccount(srv), phone = device(srv, {}, { net: { failReads: 1 } });
      phone.signIn();
      await pass(1000);
      const told = phone.notes.load || "";
      if (act === "map") phone.open("map/all");
      if (act === "answer") phone.answer(1);
      const flushed = act === "signout" ? await Promise.race([phone.A.flush(), pass(500)]) : null;
      if (act === "signout") phone.auth(null);
      await pass(10000);
      out[act] = { gained: onAccount(srv) - before, told, after: phone.notes.load || "", flushed };
    }
    return out;
  },
  async slow_first_read() {
    const { srv } = await filled(20), phone = device(srv, {}, { net: { delay: 3000 } });
    phone.signIn();
    await pass(1000);
    phone.open("map/all");
    phone.answer(2);
    phone.S.completeLesson("c-s1-3");
    await pass(20000);
    const nodes = srv.row.payload.nodes;
    return { account: onAccount(srv), phone: phone.n(), lessons: [nodes["p-a-1"].lessonDone > 0, nodes["c-s1-3"].lessonDone > 0], early: "early" in srv.row.payload };
  },
  async read_that_never_comes() {
    const { srv } = await filled(20), phone = device(srv, {}, { net: { delay: 1e9 } });
    phone.signIn();
    await pass(20000);
    const told = phone.notes.load || "";
    phone.net.delay = 50;
    await pass(30000);
    return { told, phone: phone.n(), account: onAccount(srv) };
  },
  async reload_before_the_read_worked() {
    const { srv } = await filled(20), disk = {}, first = device(srv, disk, { net: { off: true } });
    first.signIn();
    await pass(1000);
    first.answer(2);
    clock.queue = [];                       // the page is closed
    const second = device(srv, disk, { net: { failReads: 1 } });
    second.signIn();
    second.answer(1);
    await pass(10000);
    const third = device(srv, disk);
    third.signIn();
    await pass(5000);
    return { account: onAccount(srv), device: third.n() };
  },
  // R1222-Ian-166
  async failed_write_is_sent_again() {
    const { srv, laptop } = await filled(30);
    laptop.net.off = true;
    laptop.answer(3);
    await pass(5000);
    const during = [onAccount(srv), laptop.notes.save || ""];
    laptop.online();
    await pass(5000);
    const back = [onAccount(srv), laptop.notes.save || ""];
    laptop.net.failWrites = 1;
    laptop.answer(1);
    await pass(40000);
    return { during, back, after500: [onAccount(srv), laptop.notes.save || ""] };
  },
  async retry_does_not_erase_newer_work() {
    const { srv, laptop } = await filled(30), phone = device(srv);
    phone.signIn();
    await pass(3000);
    laptop.net.off = true;
    laptop.answer(1);
    await pass(3000);
    phone.answer(8);
    await pass(3000);
    laptop.online();
    await pass(60000);
    return onAccount(srv);
  },
  // The laptop's save arrives, its answer does not. Meanwhile a phone goes on from it.
  async lost_answer_then_other_device() {
    const out = {};
    for (const how of ["map", "theme", "signout", "wait"]) {
      const { srv, laptop } = await filled(10);
      laptop.net.lost = 1;
      laptop.answer(1);
      await pass(800);
      laptop.net.off = true;
      await pass(1000);
      const phone = device(srv);
      phone.signIn();
      await pass(3000);
      phone.answer(20);
      await pass(3000);
      laptop.online();
      await pass(5000);
      if (how === "map") laptop.open("map/all");
      if (how === "theme") laptop.S.setting("theme", "dark");
      const flushed = how === "signout" ? laptop.A.flush() : null;
      await pass(60000);
      out[how] = [onAccount(srv), laptop.notes.save || "", await flushed];
    }
    return out;
  },
  async failed_save_then_other_device() {
    const out = {};
    for (const how of ["map", "theme", "signout"]) {
      const { srv, laptop } = await filled(30), phone = device(srv);
      phone.signIn();
      await pass(3000);
      laptop.net.off = true;
      laptop.answer(3);
      await pass(3000);
      phone.answer(20);
      await pass(3000);
      laptop.net.off = false;               // no "online" event, the page goes first
      if (how === "map") laptop.open("map/all");
      if (how === "theme") laptop.S.setting("theme", "dark");
      const flushed = how === "signout" ? laptop.A.flush() : null;
      await pass(60000);
      out[how] = [onAccount(srv), laptop.notes.save || "", await flushed];
    }
    return out;
  },
  async slow_older_save_arrives_late() {
    const { srv, laptop } = await filled(10), phone = device(srv);
    phone.signIn();
    await pass(3000);
    laptop.net.delay = 12000;
    laptop.answer(1);
    await pass(800);
    phone.answer(5);
    await pass(60000);
    return onAccount(srv);
  },
  // An account without a row, two devices: the second one meets the row of the first.
  async first_save_of_two() {
    const srv = server(), one = device(srv), two = device(srv);
    one.signIn(); two.signIn();
    await pass(2000);
    one.answer(2);
    await pass(2000);
    two.answer(3);
    await pass(5000);
    return [onAccount(srv), two.notes.save || ""];
  },
  // The site before 24 December gave a copy the time of now when a page was only opened.
  async copy_stamped_by_a_visit() {
    const out = {}, key = "slimeib:user:u1";
    for (const how of ["empty", "older", "real work"]) {
      const { srv, laptop } = await filled(20), old = JSON.parse(laptop.disk[key]);
      const phone = device(srv);
      phone.signIn();
      await pass(3000);
      phone.answer(40);
      await pass(DAY);
      const mine = how === "empty" ? { version: 1, nodes: {}, attempts: [] } : old;
      if (how === "real work") mine.attempts.push(Object.assign({}, mine.attempts[0], { t: clock.now - 1000 }));
      mine.syncedAt = clock.now;
      delete mine.markedAt;
      const again = device(srv, { [key]: JSON.stringify(mine) }, { page: "map/all" });
      again.signIn();
      await pass(5000);
      out[how] = [onAccount(srv), again.n()];
    }
    return out;
  },
  // Two tabs of one browser: opening a page in one never undoes the work of the other.
  async second_tab_only_looks() {
    const out = {};
    for (const how of ["map/all", "topic/m-5-2", "mistakes"]) {
      const disk = {}, srv = server(), b = device(srv, disk);
      b.answer(1, true);
      const a = device(srv, disk);
      a.answer(10, true);
      b.open(how);
      const back = device(srv, disk);
      out[how] = [back.n(), b.n(), Boolean(back.S.node("m-5-2").visited), back.S.setting("lastMap") || ""];
    }
    return out;
  },
  // Numbers for friends go with a save, not with a page that was only opened.
  async share_goes_with_a_save() {
    const { srv, laptop } = await filled(5), before = srv.shared.length;
    laptop.open("map/all");
    laptop.open("topic/m-5-2");
    await pass(3000);
    const visits = srv.shared.length - before;
    laptop.answer(1);
    await pass(3000);
    return [visits, srv.shared.length - before - visits];
  },
  // A Google sign-in with no lanyard name saves the name Google gave, so friends
  // can see it. A name already on the card, or one that was cleared, stays.
  async google_name_fills_an_empty_lanyard() {
    const srv = server(), d = device(srv);
    const now = async (p) => { await pass(1000); return p; };
    d.auth({ id: "u1", user_metadata: { full_name: "Mia Chen" } });
    await pass(2000);
    const filled = (await now(d.A.loadProfile())).display_name;
    const kept = server();
    kept.profile = { user_id: "u1", display_name: "SirBlob", note: "", exam_session: "", subjects: [], sprite: "" };
    const named = device(kept);
    named.auth({ id: "u1", user_metadata: { full_name: "Mia Chen", slime_name: "SirBlob" } });
    await pass(2000);
    const cleared = server();
    const gone = device(cleared);
    gone.auth({ id: "u1", user_metadata: { full_name: "Mia Chen", slime_name: "" } });
    await pass(2000);
    return [filled, srv.profile && srv.profile.display_name, (await now(named.A.loadProfile())).display_name, (await now(gone.A.loadProfile())).display_name, cleared.profile];
  },
  async lanyard_without_a_line() {
    const d = device(server());
    d.signIn();
    await pass(1000);
    d.net.failWrites = 1;
    const p = d.A.saveProfile({ display_name: "A" }).then(() => "saved", (e) => e.message);
    await pass(1000);
    return p;
  },
  // Two devices that both saved: both copies are joined.
  async both_saved() {
    const { srv, laptop } = await filled(30), phone = device(srv);
    phone.signIn();
    await pass(3000);
    phone.answer(8);
    await pass(3000);
    laptop.answer(1);
    await pass(3000);
    const laptopHas = laptop.n();
    phone.show();
    await pass(1000);
    return [onAccount(srv), laptopHas, phone.n(), srv.row.payload.daily["2026-12-24"].n];
  },
  // The phone has no line on the bus, the laptop goes on, the phone is reloaded later.
  async offline_then_reloaded() {
    const { srv, laptop } = await filled(30), disk = {}, phone = device(srv, disk);
    phone.signIn();
    await pass(3000);
    phone.net.off = true;
    phone.answer(6);
    phone.S.completeLesson("c-s1-3");
    phone.S.rateLesson("c-s1-3", 4);
    phone.S.saveAssessment("Physics quiz A.1 kinematics", "Phone");
    await pass(3000);
    clock.queue = [];
    laptop.answer(1);
    laptop.S.setConfidence("p-a-1", 3);
    laptop.S.saveAssessment("Physics quiz A.2 forces", "Laptop");
    await pass(3000);
    const again = device(srv, disk);
    again.signIn();
    await pass(3000);
    const p = srv.row.payload;
    return [p.attempts.length, Boolean(p.nodes["c-s1-3"].lessonDone), p.ratings["c-s1-3"], p.nodes["p-a-1"].confidence,
      p.assessments.map((x) => x.title), again.S.waits()];
  },
  // Signed out or signed in, two tabs that both answer, with and without the browser's word about it.
  async two_tabs_answer() {
    const out = {};
    for (const how of ["guest", "guest, no word", "account", "account, no word"]) {
      const disk = {}, srv = server(), events = !/no word/.test(how);
      const one = device(srv, disk, { events }), two = device(srv, disk, { events });
      if (/account/.test(how)) { one.signIn(); two.signIn(); await pass(1000); }
      one.answer(6);
      await pass(events ? 10 : 0);
      const heard = two.n();
      two.answer(1);
      one.answer(2);
      await pass(5000);
      two.answer(1);
      await pass(5000);
      out[how] = [heard, device(srv, disk).n(), onAccount(srv), two.S.waits()];
    }
    return out;
  },
  // A tab that still runs the site from before writes its own copy over ours.
  async old_tab_writes_over() {
    const disk = {}, srv = server(), d = device(srv, disk, { events: true }), key = "slimeib:user:u1", out = {};
    d.signIn();
    await pass(1000);
    d.answer(3);
    await pass(3000);
    const old = JSON.parse(disk[key]);
    d.answer(2);
    await pass(3000);
    old.attempts.push(Object.assign({}, old.attempts[0], { t: clock.now }));
    old.syncedAt = old.markedAt = clock.now;
    srv.row = { user_id: "u1", updated_at: new Date(clock.now).toISOString(), payload: copy(old) };
    disk[key] = JSON.stringify(old);
    d.win.dispatchEvent(Object.assign(new Event("storage"), { key }));
    out.browser = JSON.parse(disk[key]).attempts.length;
    d.show();
    await pass(3000);
    out.account = onAccount(srv);
    return out;
  },
  // Reset, import and pour hold on every device; what is done later is added.
  async a_wish_on_one_of_two() {
    const out = {};
    for (const how of ["reset", "import", "pour"]) for (const phoneIs of ["open", "opened a week later", "answering offline"]) {
      const { srv, laptop } = await filled(12), phone = device(srv);
      if (how === "pour") { laptop.disk["slimeib:guest"] = JSON.stringify({ version: 1, attempts: [{ q: ids[0], node: "m-1-1", t: 5, correct: true, hints: 0 }] }); }
      phone.signIn();
      await pass(3000);
      phone.net.off = phoneIs !== "open";
      phone.answer(2);
      await pass(3000);
      if (how === "reset") laptop.S.reset();
      if (how === "import") laptop.S.importJSON(JSON.stringify({ version: 1, attempts: [{ q: ids[0], node: "m-1-1", t: 5, correct: true, hints: 0 }] }));
      if (how === "pour") laptop.A.pourGuest();
      await pass(3000);
      const at = onAccount(srv);
      if (phoneIs === "answering offline") phone.answer(3);
      if (phoneIs === "opened a week later") { clock.queue = []; await pass(7 * DAY); }
      const back = phoneIs === "open" ? phone : device(srv, phone.disk);
      if (phoneIs === "open") phone.answer(3); else { clock.queue = []; back.signIn(); }
      await pass(5000);
      laptop.answer(1);
      await pass(5000);
      back.show();
      await pass(3000);
      out[how + ", " + phoneIs] = [at, onAccount(srv), back.n(), laptop.n(), Object.values(srv.row.payload.nodes).filter((n) => n.lessonDone).length];
    }
    return out;
  },
  // Each device a day ahead or behind: nothing is lost, and a reset still holds.
  async wrong_clocks() {
    const out = {};
    for (const skew of [DAY, -DAY]) {
      const { srv, laptop } = await filled(5), phone = device(srv, {}, { skew });
      phone.signIn();
      await pass(3000);
      phone.answer(4); laptop.answer(3);
      await pass(3000);
      phone.answer(2);
      await pass(3000);
      const all = onAccount(srv);
      laptop.show();
      await pass(3000);
      laptop.S.reset();
      await pass(3000);
      phone.answer(2);
      await pass(3000);
      const after = onAccount(srv);
      phone.S.reset();
      await pass(3000);
      laptop.answer(3);
      await pass(3000);
      out[skew / DAY] = [all, after, onAccount(srv)];
    }
    return out;
  },
  // Sign out with a save that comes late: the other device's work stays, and so does ours.
  async sign_out_with_a_late_save() {
    const { srv, laptop } = await filled(10), phone = device(srv);
    phone.signIn();
    await pass(3000);
    laptop.net.delay = 3000;
    laptop.answer(2);
    phone.answer(3);
    await pass(100);
    const flushed = laptop.A.flush();
    await pass(30000);
    left(laptop, await flushed);
    laptop.auth(null);
    return [await flushed, onAccount(srv), "slimeib:user:u1" in laptop.disk];
  },
  // join() on its own: random copies, joined in every order.
  async join_rules() {
    const S = device(server()).S, out = { order: 0, again: 0, three: 0, lower: 0, twice: 0, lost: 0 };
    let seed = 7;
    const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; };
    const canon = (v) => (v && typeof v === "object" ? Array.isArray(v) ? v.map(canon) : Object.keys(v).sort().map((k) => [k, canon(v[k])]) : v);
    const flat = (s) => { const c = copy(s); delete c.syncedAt; delete c.markedAt; return JSON.stringify(canon(c)); };
    const same = (a, b) => flat(a) === flat(b);
    const join = (a, b) => S.join(copy(a), copy(b));
    const T = clock.now - 20 * DAY;
    const d = device(server()), others = [0, 1, 2].map(() => device(server()));
    for (let k = 0; k < 150; k++) {
      const copies = [], given = [];
      const work = (dev, n) => {
        for (let i = 0; i < n; i++) {
          clock.now += 1000 + rnd(DAY / 8);
          const q = ids[rnd(8)];
          dev.S.recordAttempt({ q, correct: rnd(3) > 0, hints: rnd(2), ms: 9000, given: "g" });
          given.push(clock.now + q);
          if (rnd(4) === 0) dev.S.completeLesson(["p-a-1", "m-5-1"][rnd(2)]);
          if (rnd(4) === 0) dev.S.rateLesson("p-a-1", 1 + rnd(5));
          if (rnd(4) === 0) dev.S.setConfidence("p-a-1", 1 + rnd(3));
          if (rnd(5) === 0 && dev.S.mistakes()[0]) dev.S.setMistake(dev.S.mistakes()[0].q, { note: "n" + rnd(99) });
        }
      };
      clock.now = T;
      d.S.reset();
      work(d, 4);
      const base = copy(d.S.get());
      delete base.wish;
      others.forEach((e) => { e.S.replace(copy(base)); delete e.S.get().wish; clock.now = T + 5 * DAY; work(e, 1 + rnd(5)); copies.push(copy(e.S.get())); });
      const [a, b, c] = copies, ab = join(a, b);
      if (!same(ab, join(b, a))) out.order++;
      if (!same(ab, join(ab, a)) || !same(ab, join(ab, b)) || !same(ab, join(ab, ab))) out.again++;
      const l = join(ab, c), r = join(a, join(b, c));
      if (JSON.stringify(l.attempts) !== JSON.stringify(r.attempts) || JSON.stringify(canon(l.daily)) !== JSON.stringify(canon(r.daily))) out.three++;
      if (Object.keys(l.daily).some((x) => [a, b, c].some((s) => s.daily[x] && s.daily[x].n > l.daily[x].n))) out.lower++;
      if (Object.values(l.daily).reduce((sum, x) => sum + x.n, 0) !== l.attempts.length) out.twice++;
      if (l.attempts.length !== new Set(given).size) out.lost++;
    }
    return out;
  },
  // What each kind of entry does when two copies differ.
  async join_entries() {
    const S = device(server()).S, t = clock.now;
    const at = (n, o) => Object.assign({ q: "q" + n, node: "m-1-1", t: t + n, correct: true, hints: 0, revealed: false, ms: 1, given: "" }, o);
    const a = { version: 1, syncedAt: t, markedAt: t, attempts: [at(1, { correct: false }), at(2)],
      nodes: { x: { visited: 5, confidence: 1, confidenceAt: 10 }, y: { lessonDone: 7, kept: 3 } },
      settings: { lastMap: "all", dailyDone: "2026-12-24" }, times: { "settings.dailyDone": t, "ratings.l": 9 }, ratings: { l: 2 },
      mistakes: { q1: { q: "q1", node: "m-1-1", t: t + 1, given: "", category: "careless", note: "mine", resolved: null, count: 1, at: { note: t + 5, category: t + 3 } } },
      assessments: [{ id: "a1", title: "1", at: 1, nodes: [] }], lastCompleted: { node: "y", t: 7 } };
    const b = { version: 1, syncedAt: t + 9, markedAt: t + 9, attempts: [at(1, { correct: true, ed: t + 8 }), at(3)],
      nodes: { x: { confidence: 2, confidenceAt: 20 }, y: { kept: 4 } }, settings: { lastMap: "math", dailyDone: "2026-12-23" }, ratings: { l: 5, m: 1 },
      mistakes: { q1: { q: "q1", node: "m-1-1", t: t + 1, given: "", category: "misread", note: "", resolved: t + 1, count: 1, at: { category: t + 6 } } },
      assessments: [{ id: "a2", title: "2", at: 2, nodes: [] }], lastCompleted: { node: "x", t: 3 } };
    const j = S.join(copy(a), copy(b));
    return { right: j.attempts.map((x) => x.correct), x: j.nodes.x, y: j.nodes.y, settings: j.settings, ratings: j.ratings,
      note: [j.mistakes.q1.note, j.mistakes.q1.category], resolved: j.mistakes.q1.resolved === t + 1, tests: j.assessments.map((x) => x.id), last: j.lastCompleted.node };
  },
  // A choice on a device whose clock is a day behind counts: it was made after the other.
  async last_choice_with_a_slow_clock() {
    const srv = server(), one = device(srv), two = device(srv, { skew: -DAY });
    one.signIn(); await pass(1000);
    one.S.recordAttempt({ q: ids[0], correct: false, hints: 0, ms: 1 });
    one.S.rateLesson("m-5-1", 2); one.S.setConfidence("m-5-1", 1); one.S.setMistake(ids[0], { note: "first" });
    await pass(2000);
    two.signIn(); await pass(2000);
    two.S.rateLesson("m-5-1", 5); two.S.setConfidence("m-5-1", 3); two.S.setMistake(ids[0], { note: "second" });
    await pass(2000);
    one.show(); await pass(3000);
    const p = srv.row.payload;
    return [p.ratings["m-5-1"], p.nodes["m-5-1"].confidence, p.mistakes[ids[0]].note, one.S.get().ratings["m-5-1"]];
  },
  // The same question answered on both devices: the plan and the notebook know both.
  async same_question_on_both() {
    const srv = server(), one = device(srv), two = device(srv), q = ids[0];
    one.signIn(); two.signIn();
    await pass(1000);
    one.S.recordAttempt({ q, correct: true, hints: 0, ms: 90000 });
    await pass(DAY);
    two.show(); await pass(1000);
    one.net.off = true;
    one.S.recordAttempt({ q, correct: true, hints: 0, ms: 90000 });
    await pass(3 * DAY);
    two.S.recordAttempt({ q, correct: false, hints: 0, ms: 90000 });
    await pass(1000);
    one.online(); await pass(5000); two.show(); await pass(3000);
    const c = srv.row.payload.cards[q];
    return [c.reps, c.lapses, Boolean(srv.row.payload.mistakes[q]), one.S.card(q).due === c.due, two.S.card(q).due === c.due];
  },
  // 3000 answers on each side, a part of them the same; the oldest are put away.
  async join_past_the_limit() {
    const S = device(server()).S, t = clock.now - 4000 * 60000, qs = ids.slice(0, 40);
    const node = Object.fromEntries(qs.map((q) => [q, "m-1-1"]));
    const make = (from, n) => {
      const s = { version: 1, attempts: [], daily: {}, syncedAt: clock.now, markedAt: clock.now };
      for (let i = from; i < from + n; i++) s.attempts.push({ q: qs[i % 40], node: node[qs[i % 40]], t: t + i * 60000, correct: i % 3 > 0, hints: 0, revealed: false, ms: 1, given: "answer" });
      s.attempts.forEach((a) => { const k = S.dayKey(a.t); s.daily[k] = s.daily[k] || { n: 0, correct: 0 }; s.daily[k].n++; if (a.correct) s.daily[k].correct++; });
      return s;
    };
    const a = make(0, 3000), b = make(1000, 3000);
    S.join(copy(a), copy(b));
    const x = copy(a), y = copy(b), start = process.hrtime.bigint(), j = S.join(x, y);
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const sum = (s) => Object.values(s.daily).reduce((n, d) => n + d.n, 0), again = S.join(copy(j), copy(a)), third = S.join(copy(b), copy(j));
    return { kept: j.attempts.length, days: [sum(j), sum(again), sum(third)], recent: [j, again, third].map((s) => s.nodes["m-1-1"].old.recent.join("")), fast: ms < 400 };
  },
  // R1222-Ian-109, with a database from before the file and one from after it.
  async decline_and_block() {
    const out = {}, id = (n) => "00000000-0000-4000-8000-00000000000" + n;
    for (const state of ["before", "after"]) {
      const srv = server(), d = device(srv), calls = [];
      srv.friends = [{ requester: id(1), addressee: "u1", status: "pending" }, { requester: id(2), addressee: "u1", status: "accepted" }];
      srv.blocks = [];
      srv.rpc = (name, args) => {
        if (name === "request_cards") return { data: [], error: null };
        calls.push(name);
        if (state === "before") return { data: null, error: { code: "PGRST202", message: "Could not find the function public." + name + " in the schema cache" } };
        if (name === "blocked_people") return { data: srv.blocks.map((user_id) => ({ user_id, display_name: "Bo" })), error: null };
        const row = srv.friends.find((r) => r.requester === args.who);
        if (row && name === "decline_request") row.status = "declined";
        if (row && name === "block_person") { srv.blocks.push(args.who); srv.friends = srv.friends.filter((r) => r !== row); }
        return { data: Boolean(row), error: null };
      };
      d.signIn();
      await pass(2000);
      const ask = async (p) => { let r; p.then((v) => { r = v === undefined ? "done" : v; }, (e) => { r = e.message; }); await pass(2000); return r; };
      const got = [await ask(d.A.blockedPeople()), await ask(d.A.declineFriend(id(1))), srv.friends.map((r) => r.status)];
      if (state === "after") {
        got.push(await ask(d.A.blockPerson(id(2))), srv.friends.length, (await ask(d.A.blockedPeople())).length,
          await ask(d.A.blockPerson(id(3))), await ask(d.A.unblockPerson(id(2))), srv.blocks.length);
      }
      out[state] = got;
    }
    return out;
  },
  // R1222-Ian-362: a wrong answer in each topic, then every topic of the subject done.
  async chart_counts_finished_topics() {
    const d = device(server()), D = d.win.Slime.data, out = [];
    const nodes = D.nodes.filter((n) => n.subject === "chemistry");
    const answer = (q, correct) => { clock.now += 1000; d.S.recordAttempt({ q: q.id, correct, hints: 0, ms: 9000, given: "" }); };
    nodes.forEach((n) => answer(D.questionsFor(n.id)[0], false));
    out.push(d.S.progressShare().chemistry, d.S.counts("chemistry").working === nodes.length);
    nodes.forEach((n) => { for (let r = 0; r < 2; r++) D.questionsFor(n.id).forEach((q) => answer(q, true)); });
    const all = d.S.counts();
    out.push(d.S.progressShare().chemistry, d.S.progressShare().math, all.slimed === nodes.length && all.total === D.nodes.length);
    return out;
  },
  // R1222-Ian-111
  async stored_session_opens_the_account_at_once() {
    const { srv, laptop } = await filled(12), phone = device(srv);
    phone.signIn();
    await pass(3000);
    phone.answer(4);
    await pass(3000);
    const out = {};
    for (const who of ["same", "older"]) {
      const disk = Object.assign({}, (who === "same" ? phone : laptop).disk);
      disk["sb-proj-auth-token"] = JSON.stringify({ user: { id: "u1" } });
      const start = onAccount(srv), slow = device(srv, disk, { config: true, page: "home" });
      const shown = [slow.S.ledger(), slow.n()];
      slow.answer(1);
      await pass(2500);                     // the sign-in library arrives late
      slow.signIn();
      await pass(3000);
      out[who] = { shown, gained: onAccount(srv) - start, draws: slow.draws, guest: "slimeib:guest" in disk };
    }
    return out;
  },
  // R1222-Ian-05
  async no_user_and_still_none() {
    const d = device(server());
    d.auth(null);
    const guest = d.draws;
    d.signIn();
    await pass(1000);
    const before = d.draws;
    d.auth(null);
    return { guest, signedOut: d.draws - before, ledger: d.S.ledger() };
  },
  // R1222-Ian-121
  async copy_after_sign_out() {
    const key = "slimeib:user:u1", out = {};
    for (const how of ["saved", "failed", "ended"]) {
      const { srv } = await filled(5), disk = {};
      const one = device(srv, disk), two = device(srv, disk);
      one.signIn(); two.signIn();
      await pass(3000);
      if (how === "failed") one.net.off = true;
      one.answer(1);
      const flushed = one.A.flush();
      await pass(1000);
      const ok = await flushed;
      if (how !== "ended") left(one, ok);
      one.auth(null);
      if (how !== "failed") two.auth(null);
      out[how] = [ok, key in disk];
    }
    return out;
  },
  // Tab two has three answers that the account does not have, and Sign out is
  // pressed in tab one, which lies behind.
  async sign_out_beside_unsent_work() {
    const key = "slimeib:user:u1", out = {};
    for (const how of ["closed at once", "refused, closed", "refused, one first", "refused, two first", "answers meanwhile"]) {
      const { srv } = await filled(5), disk = {};
      const one = device(srv, disk), two = device(srv, disk);
      one.signIn(); two.signIn();
      await pass(3000);
      const meanwhile = how === "answers meanwhile";
      if (how.startsWith("refused")) two.net.failWrites = 99;
      if (!meanwhile) two.answer(3);
      if (how.startsWith("refused")) await pass(1000);
      if (/closed/.test(how)) two.A.flush = () => {}, clock.queue = [];
      const flushed = one.A.flush();
      await pass(1000);
      left(one, await flushed);
      if (meanwhile) two.answer(3);
      const tabs = /closed/.test(how) ? [one] : how === "refused, one first" ? [one, two] : [two, one];
      tabs.forEach((t) => t.auth(null));
      const stays = key in disk, again = device(srv, disk);
      again.signIn();
      await pass(5000);
      out[how] = [stays, onAccount(srv), again.n()];
    }
    return out;
  },
  // A pasted test in the italic maths letters of Word and PDF: two units each.
  async half_a_letter() {
    const { srv, laptop } = await filled(2), x = "\ud835\udc65";
    let text = "Quiz: electric fields and Coulomb's law. ";
    text += "a".repeat(239 - text.length) + x + " and more";
    laptop.S.saveAssessment(text, "Test");
    const excerpt = laptop.S.get().assessments[0].excerpt;
    // A copy that already holds one, from before the repair.
    laptop.S.get().assessments[0].excerpt = "ok " + x + " \ud835";
    laptop.S.get().assessments[0].title = "\udc65 a\u0000b";
    laptop.answer(3);
    await pass(5000);
    const sent = srv.row.payload.assessments[0] || {};
    return { cut: excerpt.length, account: onAccount(srv), sent: [sent.excerpt, sent.title], note: laptop.notes.save || "" };
  },
  // The site before 24 December: the laptop opened a map after the phone had
  // answered, and that visit stamped the account. The phone's five are not sent.
  async account_stamped_by_a_visit() {
    const out = {}, key = "slimeib:user:u1";
    const plain = (s, at) => { s.syncedAt = at; delete s.markedAt; return s; };
    for (const how of ["phone looked later", "phone did not", "laptop opened first", "laptop rated"]) {
      const { srv } = await filled(20), phone = device(srv);
      phone.signIn();
      await pass(3000);
      phone.net.off = true;
      if (how !== "laptop rated") phone.answer(5);
      await pass(60000);
      clock.queue = [];
      const mine = JSON.parse(phone.disk[key]), visit = clock.now;
      plain(mine, how === "phone looked later" ? visit + 60000 : mine.syncedAt);
      plain(srv.row.payload, visit);
      if (how === "laptop rated") srv.row.payload.ratings["p-a-1"] = 4;
      srv.row.updated_at = new Date(visit).toISOString();
      await pass(120000);
      if (how === "laptop opened first") {
        const laptop = device(srv, {}, { page: "map/all" });
        laptop.signIn();
        await pass(3000);
        laptop.open("topic/m-5-2");
        await pass(3000);
      }
      const again = device(srv, { [key]: JSON.stringify(mine) });
      again.signIn();
      await pass(5000);
      out[how] = [onAccount(srv), again.n(), srv.row.payload.ratings["p-a-1"] || 0];
    }
    return out;
  },
  // Import, reset and pour while another device saved with a clock that is ahead.
  async chosen_beside_a_fast_clock() {
    const out = {};
    for (const how of ["import", "reset", "pour", "import, then a day offline"]) {
      const srv = server(), laptop = device(srv), phone = device(srv, {}, { skew: 600000 });
      laptop.answer(3);
      laptop.signIn(); phone.signIn();
      await pass(3000);
      phone.answer(5);
      await pass(3000);
      let said = "";
      const offline = /offline/.test(how);
      if (offline) laptop.net.off = true;
      if (/import/.test(how)) laptop.S.importJSON(JSON.stringify({ version: 1, attempts: [{ q: ids[0], node: "m-1-1", t: 5, correct: true, hints: 0 }] }));
      if (how === "reset") laptop.S.reset();
      if (how === "pour") laptop.A.pourGuest().then(() => { said = "poured"; }, (e) => { said = e.message; });
      if (offline) { await pass(DAY); phone.answer(2); await pass(3000); laptop.online(); }
      await pass(10000);
      const again = device(srv, laptop.disk);
      again.signIn();
      await pass(3000);
      out[how] = [onAccount(srv), again.n(), said, laptop.notes.save || ""];
    }
    return out;
  },
  // The same, and the page is reloaded before the choice was sent.
  async chosen_then_reloaded() {
    const out = {};
    for (const how of ["import", "reset", "pour", "reset, one answer before the read", "reset, a day later", "reset, answer lost"]) {
      const srv = server(), laptop = device(srv), phone = device(srv, {}, { skew: 600000 });
      laptop.answer(3);
      laptop.signIn(); phone.signIn();
      await pass(3000);
      phone.answer(5);
      await pass(3000);
      laptop.net.off = !/lost/.test(how);
      laptop.net.lost = 1;
      if (how === "import") laptop.S.importJSON(JSON.stringify({ version: 1, attempts: [{ q: ids[0], node: "m-1-1", t: 5, correct: true, hints: 0 }] }));
      if (/reset/.test(how)) laptop.S.reset();
      if (how === "pour") laptop.A.pourGuest().catch(() => {});
      await pass(/lost/.test(how) ? 900 : 300);
      laptop.net.off = true;
      if (/day/.test(how)) { await pass(DAY); phone.answer(2); await pass(3000); }
      const again = device(srv, laptop.disk);
      again.signIn();
      if (/one answer/.test(how)) again.answer(1);
      await pass(10000);
      const kept = [onAccount(srv), again.n(), "chosen" in again.S.get(), "chosen" in srv.row.payload];
      // What the other device does next counts as usual.
      const later = device(srv, {}, { skew: 600000 });
      later.signIn(); await pass(3000); later.answer(2); await pass(3000);
      const third = device(srv, laptop.disk);
      third.signIn(); await pass(3000);
      out[how] = kept.concat(third.n());
    }
    return out;
  },
  // A device whose clock is an hour behind the one that filled the account.
  async slow_clock() {
    const { srv } = await filled(5), slow = device(srv, {}, { skew: -3600000 });
    slow.signIn();
    await pass(3000);
    slow.answer(4);
    await pass(5000);
    return onAccount(srv);
  },
  // 3000 answers are about 800 KB: on a slow line that takes minutes.
  async long_history_on_a_slow_line() {
    const { srv, laptop } = await filled(1), a = laptop.S.get().attempts[0];
    for (let i = 0; i < 2998; i++) laptop.S.get().attempts.push(Object.assign({}, a, { t: a.t + i }));
    laptop.net.delay = 80000;
    laptop.answer(1);
    await pass(100000);
    return [onAccount(srv), laptop.notes.save || ""];
  },
  // R1222-Ian-114
  async pour() {
    const { srv } = await filled(12), d = device(srv), out = {};
    d.answer(3);
    d.signIn();
    await pass(3000);
    d.net.failWrites = 1;
    let p = d.A.pourGuest().then(() => "poured", (e) => e.message);
    await pass(1000);
    out.refused = [await p, onAccount(srv)];
    await pass(10000);
    out.later = onAccount(srv);
    const blind = device(srv, { "slimeib:guest": d.disk["slimeib:guest"] }, { net: { off: true } });
    blind.signIn();
    await pass(500);
    p = blind.A.pourGuest().then(() => "poured", (e) => e.message);
    await pass(500);
    out.blind = await p;
    return out;
  },
  // R1222-Ian-22
  async only_visited() {
    const d = device(server());
    d.answer(2);
    d.page = "topic/m-5-2";
    d.signIn();
    d.draw();
    await pass(2000);
    const visited = [d.S.hasWork(), d.S.guestHasWork()];
    d.S.setConfidence("m-5-2", 2);
    return { visited, confident: d.S.hasWork() };
  },
  // R1222-Ian-107, 122, 129
  async friends() {
    const u1 = "11111111-1111-4111-8111-111111111111", u2 = "22222222-2222-4222-8222-222222222222";
    const srv = server(), d = device(srv), out = {};
    d.signIn(u1);
    await pass(1000);
    const now = async (p) => { await pass(1000); return p; };
    const quiet = (p) => p.then((x) => x, (e) => e.message);
    out.sent = await now(quiet(d.A.requestFriend(u2)));
    srv.friends = [{ requester: u2, addressee: u1, status: "pending" }];
    out.mutual = await now(quiet(d.A.requestFriend(u2)));
    out.rows = srv.friends.length;
    srv.friends = [{ requester: u1, addressee: u2, status: "accepted" }, { requester: u2, addressee: u1, status: "pending" }];
    out.list = (await now(d.A.listFriends())).rows.map((r) => r.status);
    srv.friends = [];
    out.takenBack = await now(quiet(d.A.acceptFriend(u2)));
    for (const days of [0, 60]) {
      srv.share = { share: { math: 0.5, grit: 1, streak: 14 }, updated_at: new Date(clock.now - days * DAY).toISOString() };
      const info = await now(d.A.openFriend(u2));
      out["grit" + days] = [info.share.math, info.share.grit, info.sharedAt > 0];
    }
    return out;
  },
  // R1222-Ian-156
  async full_storage() {
    const d = device(server(), {}, { full: true });
    d.answer(3);
    const ok = device(server());
    ok.answer(3);
    return [d.nostorage, ok.nostorage];
  },
};

const out = await SCENARIOS[read(0).trim()]();
process.stdout.write(JSON.stringify(out));
