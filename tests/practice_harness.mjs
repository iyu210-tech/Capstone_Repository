// Runs the real views of docs/ in node on a mini page (tests/mini_dom.mjs), with
// the clock and the storage held still. Questions are answered through a stand-in
// for docs/quiz.js that records the attempt as the real one does.
// Usage: node tests/practice_harness.mjs <scenario>   prints the result as JSON.
import fs from "node:fs";
import vm from "node:vm";
import { miniDom } from "./mini_dom.mjs";

const docs = process.env.DOCS_DIR || "docs";
const DAY = 86400000;

function site({ hash = "#/", now = "2026-12-01T09:00:00", session = {}, user = null, mem = {}, quiz = false, spot } = {}) {
  const page = miniDom();
  let time = new Date(now).getTime();
  class Clock extends Date {
    constructor(...a) { if (a.length) super(...a); else super(time); }
    static now() { return time; }
  }
  const storage = (m) => new Proxy(m, {
    get: (t, k) => ({ getItem: (x) => (x in t ? t[x] : null), setItem: (x, v) => { t[x] = String(v); }, removeItem: (x) => { delete t[x]; } })[k] || t[k],
  });
  const timers = [];
  const w = Object.assign(new page.Events(), {
    document: page.doc, Node: page.Node, Date: Clock, console,
    localStorage: storage(mem), sessionStorage: storage(session),
    location: { hash }, history: { state: spot ? { spot } : null, replaceState: (a, b, url) => { w.location.hash = url; } },
    setTimeout: (f, ms) => timers.push({ f, at: time + (ms || 0) }), clearTimeout: (id) => { if (id) timers[id - 1] = null; },
    CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o && o.detail; } },
    confirm: () => true, encodeURIComponent, decodeURIComponent,
  });
  w.window = w;
  vm.createContext(w);
  const load = (f) => vm.runInContext(fs.readFileSync(docs + "/" + f, "utf8"), w, { filename: f });
  ["content.js", "data.js", "store.js", "ui.js"].forEach(load);
  const { Slime } = w;
  const S = Slime.store, D = Slime.data, h = Slime.ui.h;
  Slime.quiz = {
    SKILL_LABEL: {},
    render(q, opts) {
      const el = h("article.quiz", { "data-q": q.id });
      el.focusFirst = (how) => { page.quizFocus = how; };
      el.answer = (correct, helped = false) => {
        S.recordAttempt({ q: q.id, correct, given: "x" });
        if (opts.onAttempt) opts.onAttempt({ q, correct, hints: 0, helped });
      };
      return el;
    },
  };
  Slime.account = { user: () => user };
  if (quiz) load("quiz.js");
  ["practice.js", "pages.js", "friends.js", "prompt.js"].forEach(load);
  const view = h("main", { id: "view" });
  page.doc.body.appendChild(view);
  const me = {
    page, w, S, D, view, session, routed: 0,
    open(name, ...args) {
      if (me.current && me.current.destroy) me.current.destroy();
      view.innerHTML = "";
      me.last = [name, args];
      me.current = Slime.views[name](view, ...args);
      return view;
    },
    pass(ms) {
      time += ms;
      timers.forEach((t, i) => { if (t && t.at <= time) { timers[i] = null; t.f(); } });
    },
    button: (label, root = view) => root.querySelectorAll("button, a").find((b) => b.textContent.trim().startsWith(label) && !b.hidden),
    press(label, root) {
      const b = me.button(label, root);
      if (!b) throw new Error("no button " + label);
      b.click();
      me.pass(500);
      return b;
    },
    quiz: (root = view) => root.querySelector("article.quiz"),
    // Answers the open set to its end; right(i) says how, "skip" passes one over.
    finish(right, root = view) {
      const nodes = [];
      for (let i = 0; i < 40 && me.quiz(root) && me.button("Skip", root); i++) {
        const q = D.question(me.quiz(root).dataset.q);
        nodes.push(q.node);
        const how = right(i);
        if (how === "skip") { me.press("Skip", root); continue; }
        me.quiz(root).answer(how);
        me.press(me.button("Next question", root) ? "Next question" : "Finish", root);
      }
      return nodes;
    },
  };
  Slime.route = () => { me.routed++; me.open(me.last[0], ...me.last[1]); };
  return me;
}

const text = (el) => (el ? el.textContent : null);
const syllabus = (s, ids) => ids.map((id) => s.D.node(id).syllabus);

const scenarios = {
  // The list of questions on a lesson page, with the real cards.
  lessonList() {
    const session = {}, mem = {}, id = "p-a-1", out = {};
    const page = (spot) => {
      const s = site({ hash: "#/topic/" + id, session, mem, quiz: true, spot });
      s.w.hasDemo = () => false; s.w.TOPICS = [];
      ["map.js", "lesson.js"].forEach((f) => vm.runInContext(fs.readFileSync(docs + "/" + f, "utf8"), s.w, { filename: f }));
      s.open("topic", id);
      return s;
    };
    const cards = (s) => s.view.querySelectorAll(".practice-list article.quiz");
    const typing = (el) => el.querySelectorAll("input").find((e) => e.getAttribute("type") !== "radio" && e.getAttribute("type") !== "checkbox");
    let s = page();
    const all = s.D.questionsFor(id).map((q) => q.id);
    out.all = all.length; out.first = cards(s).length; out.count = text(s.view.querySelector(".practice-count"));
    out.order = s.view.querySelectorAll("section").map((e) => e.id || e.className).filter((x) => /practice|summary|finish/.test(x));
    out.button = text(s.button("Show more"));
    const kept = cards(s)[0], box = cards(s).map(typing).find(Boolean);
    box.value = "12"; box.fire("input");
    s.press("Show more");
    out.after = [cards(s).length, text(s.button("Show more")), cards(s)[0] === kept, box.value];
    out.focus = s.page.doc.activeElement === cards(s)[8];
    out.back = cards(page(5)).length;
    out.fresh = cards(page()).length;
    while (s.button("Show more")) s.press("Show more");
    out.open = cards(s).map((c) => c.dataset.q).join() === all.join();
    const far = cards(s).map(typing).filter(Boolean).pop(), at = cards(s).findIndex((c) => typing(c) === far);
    far.value = "3"; far.fire("input");
    s = page();
    out.halfTyped = [cards(s).length === at + 1, typing(cards(s)[at]).value];
    return out;
  },
  topics() {
    const texts = JSON.parse(fs.readFileSync(0, "utf8"));
    return Object.fromEntries(Object.entries(texts).map(([k, t]) => {
      const pack = site().S.saveAssessment(t, k);
      const s = site();
      return [k, { found: pack.assessment ? syllabus(s, pack.assessment.nodes) : [], asked: syllabus(s, pack.questions.map((q) => q.node)) }];
    }));
  },
  schoolTest() {
    const out = {};
    for (const [name, topics, how] of [
      ["fiveRight", "1.2, 2.2, 3.3, 4.5 and 5.6", () => true], ["fiveWrong", "1.2, 2.2, 3.3, 4.5 and 5.6", () => false],
      ["sixRight", "1.2, 2.2, 3.3, 4.5, 5.6 and 5.7", () => true],
    ]) {
      const s = site({ hash: "#/mistakes" }), v = s.open("mistakes");
      v.querySelector(".assess-text").value = "Unit test on Friday. Topics: " + topics;
      s.press("Build practice");
      const note = text(v.querySelector(".assess-mount .muted.small"));
      out[name] = { asked: syllabus(s, s.finish(how, v.querySelector(".assess-mount"))), note, listed: v.querySelectorAll("article.mistake").length, page: text(v), focus: s.page.doc.activeElement.tagName };
    }
    // The same saved test on three days, all right: other questions, more levels.
    const s = site(), pack = s.S.saveAssessment("Physics quiz, A.2", "A"), days = [];
    for (let d = 0; d < 3; d++) {
      const qs = s.S.assessmentQuestions(pack.assessment);
      days.push(qs.map((q) => q.id));
      qs.forEach((q) => s.S.recordAttempt({ q: q.id, correct: true }));
      s.pass(DAY);
    }
    s.S.recordAttempt({ q: days[0][3], correct: false });
    out.again = { days, levels: new Set(days[0].map((id) => s.D.question(id).difficulty)).size, wrong: days[0][3], first: s.S.assessmentQuestions(pack.assessment)[0].id };
    return out;
  },
  daily() {
    const s = site(), met = [], fresh = {};
    ["math", "physics", "chemistry"].forEach((id) => s.D.nodesOf(id).filter((n) => s.D.questionsFor(n.id).length > 9).slice(0, 6).forEach((n) => met.push(n.id)));
    met.forEach((id) => s.S.recordAttempt({ q: s.D.questionsFor(id)[0].id, correct: true }));
    let done = null, more = null;
    for (let d = 0; d < 28; d++) {
      s.pass(DAY);
      const v = s.open("practice"), before = s.S.get().attempts.map((a) => a.q);
      if (!s.button("Start")) continue;
      s.press("Start");
      s.finish(() => true);
      s.S.get().attempts.forEach((a) => { if (!before.includes(a.q)) fresh[a.node] = (fresh[a.node] || 0) + 1; });
      s.press("Back to today");
      done = text(v); more = !!s.button("More practice");
    }
    return { topics: met.length, withNew: Object.keys(fresh).length, done, more };
  },
  // R1222-Ian-52: a finished day is remembered, one answer elsewhere is no finished day.
  caughtUp() {
    const mem = {}, out = {}, ids = ["m-1-1", "m-1-2", "p-a-1", "p-a-2", "c-s1-1", "c-s1-2"];
    let s = site({ mem });
    ids.forEach((id) => s.S.recordAttempt({ q: s.D.questionsFor(id)[0].id, correct: true }));
    const look = (x) => { const v = x.open("practice"); return [text(v.querySelector("h2")), !!x.button("Start"), !!x.button("More practice")]; };
    out.oneAnswer = look(s);
    s.press("Start");
    s.finish(() => true);
    out.finished = look(s);
    s = site({ mem, now: "2026-12-01T20:00:00" });
    out.reload = look(s);
    s.press("More practice");
    out.more = !!s.quiz();
    // The same copy on another device, through the account.
    const other = site({ now: "2026-12-01T21:00:00" });
    other.S.importJSON(JSON.stringify(other.S.join(other.S.get(), JSON.parse(s.S.exportJSON()))));
    out.device = look(other);
    // The next day a new set; a review that is due comes before "caught up".
    s = site({ mem, now: "2026-12-02T09:00:00" });
    out.nextDay = look(s);
    s.S.setting("dailyDone", "2026-12-02");
    out.due = [s.S.due().length > 0].concat(look(s));
    return out;
  },
  // A right answer after a wrong try is not among the unaided ones.
  tally() {
    const s = site(), v = s.open("practice");
    s.D.questionsFor("m-1-1").slice(0, 4).forEach((q) => s.S.recordAttempt({ q: q.id, correct: true }));
    s.pass(2 * DAY);
    s.open("practice"); s.press("Start");
    for (let i = 0; s.quiz(); i++) {
      if (i === 0) { s.quiz().answer(false); s.quiz().answer(true, true); } else s.quiz().answer(i > 1);
      s.press(s.button("Next question") ? "Next question" : "Finish");
    }
    return v.querySelectorAll(".tally li").map(text).slice(1);
  },
  // Daily set and practice test: every kind of a topic before a second of one.
  mixedKinds() {
    const s = site(), out = {}, D = s.D;
    const kinds = (qs) => new Set(qs.map((q) => D.textOf(q.prompt).normalize("NFKC").replace(/[^a-z]+/gi, " "))).size;
    const play = (root) => {
      const ids = [];
      for (let i = 0; s.quiz(root) && i < 40; i++) {
        ids.push(s.quiz(root).dataset.q); s.quiz(root).answer(true);
        s.press(s.button("Next question", root) ? "Next question" : "Finish", root);
      }
      return ids;
    };
    s.S.recordAttempt({ q: "m-1-9-01", correct: true });
    s.open("practice");
    s.press("Start");
    const set = play();
    out.daily = [set.length, kinds(["m-1-9-01"].concat(set).map(D.question))];
    // A practice test from the topic, and one from a school test.
    s.w.location.hash = "#/questions";
    let v = s.open("questions", { node: "m-1-9" });
    s.press("Start");
    const test = play();
    out.test = [test.length, kinds(test.map(D.question))];
    s.w.location.hash = "#/mistakes";
    v = s.open("mistakes");
    v.querySelector(".assess-text").value = "Unit test on Friday. Topics: 1.9";
    s.press("Build practice");
    const school = play(v.querySelector(".assess-mount"));
    out.school = [school.length, kinds(school.map(D.question))];
    return out;
  },
  dueCount() {
    const s = site();
    s.D.questions.filter((q) => q.node[0] === "m").slice(0, 60).forEach((q) => s.S.recordAttempt({ q: q.id, correct: true }));
    s.pass(14 * DAY);
    const v = s.open("practice"), intro = text(v.querySelector(".daily-mix"));
    s.press("Start");
    const n = s.finish(() => true).length;
    return { intro, n, end: text(v.querySelector(".daily-done")) };
  },
  backButton() {
    const out = {};
    const run = (name, hash, start, args = [{}]) => {
      const s = site({ hash }), v = s.open(name, ...args);
      s.S.recordAttempt({ q: s.D.questionsFor("m-1-1")[0].id, correct: false });
      s.pass(2 * DAY);
      s.open(name, ...args);
      start(s, v);
      s.finish(() => true);
      const greens = v.querySelectorAll(".daily-done a.primary"), all = v.querySelectorAll(".daily-done .actions a, .daily-done .actions button").map(text);
      const e = greens[0].click();
      out[name] = { all, prevented: e.defaultPrevented, routed: s.routed, start: !v.querySelector(".daily-done") };
    };
    run("practice", "#/practice", (s) => s.press("Start"));
    out.practiceLeaves = out.practice; // its button leads to Home, another address
    run("home", "#/", (s) => s.press("Start"));
    run("questions", "#/questions", (s) => s.press("Start test"), [{ node: "m-1-1" }]);
    run("mistakes", "#/mistakes", (s, v) => s.press("Start", v.querySelector(".repair-mount")));
    return out;
  },
  builder() {
    const s = site({ hash: "#/questions" }), v = s.open("questions", { node: "p-c-1" });
    const named = () => v.querySelectorAll(".bank-chosen button").map(text);
    const out = { named: named() };
    for (let i = 0; i < 15; i++) s.press("+");
    s.press("Math"); out.underMath = named();
    s.press("Start test");
    out.bar = v.querySelector("[role=progressbar]").getAttribute("aria-label");
    out.focus = s.page.quizFocus; out.scrolled = s.page.scrolledTo.className;
    // The second tap of a double tap is ignored, a later one is not.
    v.querySelectorAll("button").find((b) => b.textContent === "Skip").click();
    const guard = v.querySelector(".bank-stage").handlers.click.length;
    s.pass(500);
    out.guard = [guard, v.querySelector(".bank-stage").handlers.click.length];
    s.finish((i) => (i === 0 ? true : "skip"));
    out.end = text(v.querySelector(".daily-done"));
    s.press("Build another");
    out.count = text(v.querySelector(".stepper-val")); out.stillNamed = named();
    s.press("Simple"); out.removed = named();
    return out;
  },
  results() {
    const end = (how) => {
      const s = site({ hash: "#/questions" }), v = s.open("questions", { node: "m-1-1" });
      s.press("Start test"); s.finish(how);
      return text(v.querySelector(".daily-done"));
    };
    return { oneRight: end((i) => (i ? "skip" : true)), allRight: end(() => true), allSkipped: end(() => "skip") };
  },
  resume() {
    const session = {}, one = { id: "u1" }, two = { id: "u2" };
    let s = site({ hash: "#/questions", session, user: one }), v = s.open("questions", { node: "m-1-1" });
    s.press("Start test");
    for (let i = 0; i < 3; i++) { s.quiz().answer(true); if (i < 2) s.press("Next question"); }
    const asked = s.S.get().attempts.map((a) => a.q);
    s = site({ hash: "#/questions", session, user: two }); v = s.open("questions", {});
    const other = text(v.querySelector(".resume-offer"));
    s = site({ hash: "#/questions", session, user: one }); v = s.open("questions", {});
    const offer = text(v.querySelector(".resume-offer"));
    s.press("Go on");
    const head = text(v.querySelector(".session-head")), again = asked.includes(s.quiz().dataset.q);
    s.finish(() => true);
    const end = text(v.querySelector(".tally"));
    s = site({ hash: "#/mistakes", session, user: one }); v = s.open("mistakes");
    const box = v.querySelector(".assess-text"); box.value = "Momentum test on Monday"; box.fire("input");
    s = site({ hash: "#/mistakes", session, user: one }); v = s.open("mistakes");
    const typed = v.querySelector(".assess-text").value;
    s.w.document.dispatchEvent({ type: "auth:change", detail: { user: one } });
    s.w.document.dispatchEvent({ type: "auth:change", detail: { user: null } });
    return { other, offer, head, again, end, typed, left: Object.keys(session) };
  },
  // A reload in the middle: a set of the day, "Today's five", the ticks of the
  // question bank and of Prompting, a half-typed answer.
  reload() {
    const session = {}, mem = {}, one = { id: "u1" }, two = { id: "u2" }, out = {};
    const site2 = (o) => site({ session, mem, user: one, ...o });
    const offer = (v) => text(v.querySelector(".resume-offer"));
    let s = site2(), v;
    ["m-1-1", "p-a-1", "c-r2-2"].forEach((id) => s.D.questionsFor(id).slice(0, 2).forEach((q) => s.S.recordAttempt({ q: q.id, correct: false })));
    const day = 2 * DAY + new Date("2026-12-01T09:00:00").getTime(), later = { now: day };
    for (const [name, page, root] of [["daily", "practice", ".daily"], ["five", "mistakes", ".repair-mount"]]) {
      s = site2(later); v = s.open(page); s.press("Start", v.querySelector(root));
      const before = s.S.get().attempts.length;
      s.quiz().answer(true); const asked = s.quiz().dataset.q;
      out[name] = { other: offer(site2({ ...later, user: two }).open(page)), nextDay: offer(site2({ now: day + DAY }).open(page)) };
      s = site2(later); v = s.open(page);
      out[name].offer = offer(v); s.press("Go on", v.querySelector(root));
      out[name].head = text(v.querySelector(".session-head"));
      out[name].again = s.finish(() => true, v.querySelector(root)).length + 1;
      out[name].asked = s.S.get().attempts.filter((a) => a.q === asked && a.t >= day).length;
      out[name].n = s.S.get().attempts.length - before;
      out[name].after = offer(site2(later).open(page));
    }
    s = site2(later); v = s.open("home"); out.homeListeners = s.w.document.handlers["auth:change"].length;
    s.open("home"); out.homeListeners -= s.w.document.handlers["auth:change"].length;

    const named = (x) => x.querySelectorAll(".bank-chosen button").map(text), tick = (x, id) => { const b = x.querySelector("#tq-" + id); b.checked = true; b.fire("change"); };
    v = site2().open("questions", {}); tick(v, "m-1-1"); tick(v, "p-a-1"); s.press("+", v);
    s = site2(); v = s.open("questions", {}); out.ticks = [named(v), text(v.querySelector(".stepper-val"))];
    out.ticksOther = named(site2({ user: two }).open("questions", {}));
    out.ticksNewLink = named(site2().open("questions", { node: "c-r2-2" }));
    out.ticksBack = named(site2({ spot: 7 }).open("questions", { node: "c-r2-2" }));
    s = site2(); s.open("questions", { node: "m-1-1" }); s.press("Start test"); s.finish(() => true);
    out.ticksEnd = named(site2().open("questions", {}));

    s = site2(); v = s.open("prompt");
    const boxes = (x) => x.querySelectorAll(".topic-check input").filter((b) => b.checked).length;
    const first = boxes(v), b0 = v.querySelectorAll(".topic-check input").find((b) => b.checked);
    b0.checked = false; b0.fire("change"); s.press("+"); s.press("Demanding");
    v = site2().open("prompt"); out.prompt = [first, boxes(v), text(v.querySelector(".stepper-val")), text(v.querySelector(".is-on"))];
    s = site2(); v = s.open("prompt"); s.press("Reset"); out.prompt.push(boxes(v), boxes(site2().open("prompt")));

    const q = s.D.questions.find((x) => x.format === "numeric" && !x.answer.parts);
    const card = (o) => { const p = site2({ quiz: true, ...o }), el = p.w.Slime.quiz.render(q); return { p, el, box: el.querySelector("input"), type(t) { this.box.value = t; this.box.fire("input"); }, check: () => el.querySelector("form").fire("submit") }; };
    card().type("3.1"); out.half = [card().box.value, card({ user: two }).box.value];
    const c = card(); c.check(); out.half.push(card().box.value); c.type("6.9"); out.half.push(card().box.value);
    card().type("5"); out.leftBefore = Object.keys(session).length;
    s.w.document.dispatchEvent({ type: "auth:change", detail: { user: one } });
    s.w.document.dispatchEvent({ type: "auth:change", detail: { user: null } });
    out.left = Object.keys(session).filter((k) => k.includes(":u1:"));
    return out;
  },
  notebook() {
    const s = site({ hash: "#/mistakes" }), q = s.D.questionsFor("p-a-1")[0];
    s.S.recordAttempt({ q: q.id, correct: false });
    const v = s.open("mistakes"), first = () => v.querySelector("article.mistake");
    const out = { before: text(first().querySelector(".m-head")), similar: [] };
    s.press("Retry", first()); s.quiz(first()).answer(true);
    out.after = text(first().querySelector(".m-head"));
    for (let i = 0; i < 3; i++) {
      s.press("Similar question", first());
      out.similar.push(s.quiz(first()).dataset.q);
      s.quiz(first()).answer(i < 2);
    }
    out.entries = v.querySelectorAll("article.mistake").length;
    const note = first().querySelector("textarea");
    note.value = "sign error"; note.fire("input");
    out.noteAtOnce = s.S.get().mistakes[q.id].note;
    s.pass(500); out.noteLater = s.S.get().mistakes[q.id].note;
    note.value = "sign error, again"; note.fire("input");
    s.w.dispatchEvent({ type: "pagehide" });
    out.noteOnLeaving = s.S.get().mistakes[q.id].note;
    // With every question of the topic tried, the one tried longest ago comes.
    const all = s.D.questionsFor("p-a-1").filter((x) => x.id !== q.id);
    all.forEach((x) => { s.pass(1000); s.S.recordAttempt({ q: x.id, correct: true }); });
    out.oldest = [s.S.similarQuestion(q).id, all[0].id];
    return out;
  },
  search() {
    const s = site({ hash: "#/search" });
    let v = s.open("search", { q: "energy" });
    const pick = (label, value) => { const el = v.querySelector(`[aria-label='${label}']`); el.value = value; el.fire("change"); el.fire("input"); };
    const heads = () => v.querySelectorAll("h2").map(text);
    pick("Subject", "physics"); pick("Difficulty", "3"); pick("Syllabus reference", "A");
    pick("Syllabus theme", v.querySelector("[aria-label='Syllabus theme']").options[1].value);
    const before = heads(), address = s.w.location.hash;
    const params = Object.fromEntries(address.split("?")[1].split("&").map((kv) => kv.split("=").map(decodeURIComponent)));
    v = s.open("search", params);
    const out = { before, after: heads(), address, params, spec: !!v.querySelector("[aria-label='Syllabus version']") };
    v = s.open("search", { subject: "nope", theme: "x", difficulty: "9" }); out.unknown = [text(v), v.querySelector("[aria-label='Difficulty']").selectedIndex];
    v = s.open("search", { difficulty: "4" }); out.hardest = [heads()[0], text(v.querySelector(".qlist"))];
    v = s.open("search", { q: "pascal" });
    const row = v.querySelector(".qrow"); out.mark = [text(row.querySelector(".qstatus"))];
    row.querySelector("button").click(); s.quiz(row).answer(true); out.mark.push(text(row.querySelector(".qstatus")));
    s.D.nodes[0].spec = "extension"; v = s.open("search", {});
    out.specWithExtension = !!v.querySelector("[aria-label='Syllabus version']");
    return out;
  },
  progress() {
    const s = site({ now: "2026-12-01T10:00:00" }), out = {}, q = s.D.questionsFor("m-2-1")[0].id;
    out.none = text(s.open("progress")).includes("No reviews scheduled yet.");
    [2, 2, 0].forEach((days) => { s.S.recordAttempt({ q, correct: true }); s.pass(days * DAY); });
    out.later = text(s.open("progress"));
    s.open("home"); out.streak = [s.S.streak().current];
    s.pass(DAY); s.S.recordAttempt({ q, correct: true });
    out.streak.push(s.S.streak().current);
    out.listeners = [s.w.handlers["slime:progress"].length]; s.open("progress"); out.listeners.push(s.w.handlers["slime:progress"].length);
    return out;
  },
  // Home while the account's progress is still on its way, then an answer; and a
  // card of a question that was taken out of the bank.
  waiting() {
    const s = site(), out = {};
    s.S.held = () => true; s.w.Slime.account.failed = () => false;
    const home = s.open("home");
    out.before = text(home); out.bars = !!home.querySelector(".streak-panel");
    s.S.recordAttempt({ q: s.D.questions[0].id, correct: true });
    out.after = text(home); out.streaks = home.querySelectorAll(".streak-panel").length;
    out.next = !!home.querySelector(".next-lesson");
    out.week = text(home).includes("This week");
    out.order = home.childNodes.map((n) => n.className);
    s.S.get().cards.gone = { due: 0, interval: 1 };
    out.upcoming = s.S.upcoming(7); out.due = s.S.due().length;
    return out;
  },
  async addBack() {
    const s = site({ hash: "#/friends", user: { id: "me" } });
    const now = () => new Promise((r) => setTimeout(r, 0));
    Object.assign(s.w.Slime.account, {
      listFriends: () => Promise.resolve({ rows: [], profiles: {} }),
      blockedPeople: () => Promise.resolve([]),
      searchPeople: () => Promise.resolve([{ user_id: "al", display_name: "Al" }]),
      requestFriend: () => Promise.resolve(true),
    });
    const v = s.open("friends"); await now();
    v.querySelector(".big-search").value = "al"; v.querySelector("form").fire("submit"); await now();
    s.button("Add").click(); await now();
    return { said: text(v.querySelector(".auth-msg")), row: text(v.querySelector("ul.friend-results")) };
  },
  relTime() {
    process.env.TZ = "Europe/London";
    return Object.fromEntries(["2026-12-01T09:00:00", "2026-12-01T12:30:00", "2026-12-01T19:00:00", "2026-10-24T19:00:00"].map((now) => {
      const s = site({ now });
      return [now, s.w.Slime.ui.relTime(s.S.recordAttempt({ q: s.D.questions[0].id, correct: true }).card.due)];
    }));
  },
  async friends() {
    const user = { id: "me" }, s = site({ hash: "#/friends", user }), waiting = [], calls = [];
    let rows = [{ requester: "zed", addressee: "me", status: "accepted" }, { requester: "bo", addressee: "me", status: "pending" }];
    let people = [{ user_id: "al", display_name: "Al" }], blocked = null;
    const later = (v) => new Promise((ok) => waiting.push(() => ok(typeof v === "function" ? v() : v)));
    const settle = async () => { for (let i = 0; i < 6; i++) { waiting.splice(0).forEach((f) => f()); await new Promise((r) => setTimeout(r, 0)); } };
    Object.assign(s.w.Slime.account, {
      listFriends: () => later(() => ({ rows: rows.map((r) => ({ ...r })), profiles: {} })),
      searchPeople: () => later(() => people),
      acceptFriend: (id) => { calls.push("accept " + id); return later(() => { rows.forEach((r) => { if (r.requester === id) r.status = "accepted"; }); }); },
      requestFriend: (id) => { calls.push("add " + id); return later(() => { rows.push({ requester: "me", addressee: id, status: "pending" }); }); },
      endFriend: (id) => { calls.push("end " + id); return later(() => { rows = rows.filter((r) => r.requester !== id && r.addressee !== id); }); },
      blockedPeople: () => Promise.resolve(blocked),
      declineFriend: (id) => { calls.push("decline " + id); return later(() => { rows = rows.filter((r) => r.requester !== id); }); },
      blockPerson: (id) => { calls.push("block " + id); return later(() => { rows = rows.filter((r) => r.requester !== id && r.addressee !== id); blocked.push({ user_id: id, display_name: "Cy" }); }); },
      unblockPerson: (id) => { calls.push("unblock " + id); return later(() => { blocked = []; }); },
      openFriend: () => later({ profile: null, share: { math: 0.62, physics: 0.4, chemistry: 7 }, status: "accepted", incoming: false }),
    });
    const v = s.open("friends"), out = { frame: v.querySelector(".auth-msg").hidden };
    await settle();
    const accept = s.button("Accept"); accept.click(); accept.click();
    await settle();
    out.headings = v.querySelectorAll(".friend-lists h2").map(text);
    const form = v.querySelector("form"); v.querySelector(".big-search").value = "al";
    form.fire("submit"); form.fire("submit"); await settle();
    const found = () => v.querySelector("ul.friend-results");
    out.found = found().querySelectorAll("li").length;
    const add = s.button("Add"); add.click(); add.click(); await settle();
    out.added = text(found()); out.said = text(v.querySelector(".auth-msg"));
    people = Array.from({ length: 12 }, (_, i) => ({ user_id: "p" + i, display_name: "Alex" }));
    form.fire("submit"); await settle(); out.twelve = text(v.querySelector(".auth-msg"));
    const remove = v.querySelectorAll(".friend-lists button").filter((b) => b.textContent === "Remove");
    out.removable = remove.length; remove[0].click(); await settle();
    out.calls = calls.slice(); out.left = rows.length;
    // The database knows about blocking from here on.
    out.noBlock = !s.button("Block");
    rows.push({ requester: "me", addressee: "dee", status: "declined" }, { requester: "cy", addressee: "me", status: "pending" }, { requester: "eve", addressee: "me", status: "pending" });
    blocked = []; s.open("home"); const w = s.open("friends"); await settle();
    const lines = () => w.querySelectorAll(".friend-lists li").map(text), heads = () => w.querySelectorAll(".friend-lists h2").map(text);
    out.lines = lines();
    calls.length = 0; const asked = []; s.w.confirm = (m) => { asked.push(m); return true; };
    const all = (l) => w.querySelectorAll(".friend-lists button").filter((b) => b.textContent === l);
    all("Decline")[1].click(); await settle(); all("Block")[0].click(); await settle();
    out.blocked = [heads(), text(w.querySelector(".auth-msg")), asked[0]];
    all("Unblock")[0].click(); await settle();
    out.blockCalls = calls.slice(); out.after = heads();
    rows = rows.filter((r) => r.status !== "declined");
    const f = s.open("friend", "zed"); await settle();
    out.page = text(f); out.chart = f.querySelector("svg").getAttribute("aria-label");
    s.button("Remove friend").click(); await settle(); out.pageCall = calls[calls.length - 1];
    return out;
  },
  async lanyard() {
    const s = site({ hash: "#/profile", user: { id: "me", identities: [{ provider: "email" }] } });
    let ready, saved;
    const cells = () => Array(1024).fill(0);
    s.w.Slime.pixels = { PALETTE: ["", "#1", "#2", "#3"], defaultGrid: cells, emptyGrid: cells, gridFrom: cells, encode: (g) => g.join(""), paint() {}, sideOf: () => 32, scaleGrid: (g) => g.slice() };
    Object.assign(s.w.Slime.account, {
      loadProfile: () => new Promise((ok) => { ready = ok; }),
      saveProfile: (f) => { saved = f; return Promise.reject(new Error("No connection.")); },
      clearProfile: () => Promise.resolve(),
    });
    const tick = () => new Promise((r) => setTimeout(r, 0));
    const v = s.open("profile"), form = v.querySelector("form"), stage = v.querySelector(".pixel-stage");
    const at = (x) => ({ pointerId: 1, clientX: x, clientY: 5 });
    const out = { locked: form.querySelectorAll("input, button").every((e) => e.disabled) };
    stage.fire("pointerdown", at(5)); stage.fire("pointerup");
    ready({ display_name: "Mia", note: "7", exam_session: "May 2027", subjects: ["math"] }); await tick();
    out.open = form.querySelectorAll("input, button").every((e) => e.textContent === "Undo" || e.textContent === "Redo" || !e.disabled);
    out.historyShut = ["Undo", "Redo"].every((name) => [...form.querySelectorAll("button")].some((b) => b.textContent === name && b.disabled));
    out.session = [text(v.querySelector(".badge-session"))];
    stage.fire("pointerdown", at(5)); stage.fire("pointermove", at(150)); stage.fire("pointermove", at(315)); stage.fire("pointerup");
    form.fire("submit"); await tick();
    out.painted = saved.sprite.split("").filter((c) => c === "3").length;
    out.formSays = text(form.querySelector(".dish-msg"));
    v.querySelector(".dissolve").querySelector("button").click();
    out.dissolveSays = text(v.querySelector(".dissolve .dish-msg"));
    s.press("Update password"); out.passwordSays = v.querySelectorAll(".dish-msg").map(text);
    s.press("Clear the lanyard"); await tick(); out.session.push(text(v.querySelector(".badge-session")));
    out.page = text(v);
    return out;
  },
};

console.log(JSON.stringify(await scenarios[process.argv[2]]()));
