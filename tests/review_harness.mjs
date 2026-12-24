// Runs the real docs/store.js with the site's questions and a clock moved by hand.
// stdin: the name of a scenario below. stdout: its result as JSON.
// STORE_JS can point to another copy of store.js.
import fs from "node:fs";
import vm from "node:vm";

const read = (f) => fs.readFileSync(f, "utf8");
const clock = { now: 0 };
const zone = (tz) => { process.env.TZ = tz; };   // from inside node, Windows ignores the shell's
const at = (text) => { clock.now = new Date(text).getTime(); };

class D extends Date {
  constructor(...a) { if (a.length) super(...a); else super(clock.now); }
  static now() { return clock.now; }
}
function open(saved) {
  const disk = saved ? { "slimeib:guest": saved } : {};
  const localStorage = { getItem: (k) => (k in disk ? disk[k] : null), setItem: (k, v) => { disk[k] = String(v); }, removeItem: (k) => { delete disk[k]; } };
  const win = new EventTarget();
  win.localStorage = localStorage;
  const box = { window: win, localStorage, Date: D, CustomEvent };
  vm.createContext(box);
  ["docs/content.js", "docs/data.js", process.env.STORE_JS || "docs/store.js"].forEach((f) => vm.runInContext(read(f), box));
  return { S: win.Slime.store, Q: win.CONTENT.questions, D: win.Slime.data };
}
const right = (q) => ({ q, correct: true, hints: 0, ms: 9000, given: "1" });
const wrong = (q) => ({ q, correct: false, hints: 0, ms: 9000, given: "1" });

const SCENARIOS = {
  // R1222-Ian-06
  todays_five() {
    zone("Europe/London"); at("2026-12-24T09:00:00");
    const { S, Q } = open(), out = {}, a = Q[0].id, b = Q[400].id, c = Q[900].id;
    const pack = () => { clock.now += 1000; return S.repairPack().map((q) => q.id); };
    out.empty = [pack().length, S.repairDone()];
    S.recordAttempt(wrong(a));
    out.first = pack()[0] === a;
    const before = pack();
    S.recordAttempt(wrong(b));
    out.joins = pack().join() === before.concat(b).join();
    clock.now += 1000;
    const similar = before.find((q) => q !== a);
    if (similar) S.recordAttempt(right(similar));
    out.similarGone = !similar || !pack().includes(similar);
    S.recordAttempt(right(a));
    out.after = pack().includes(b) && !pack().includes(a);
    pack().forEach((q) => { clock.now += 1000; S.recordAttempt(right(q)); });
    out.finished = [pack().length, S.repairDone()];
    for (let i = 0; i < 12; i++) { clock.now += 1000; S.recordAttempt(wrong(Q[1000 + 60 * i].id)); }
    out.most = pack().length <= 8;
    at("2026-12-25T09:00:00");
    S.recordAttempt(wrong(c));
    out.nextDay = pack().length > 0;
    return out;
  },
  // R1222-Ian-31
  same_day_and_due_days() {
    zone("Europe/London"); at("2026-12-01T18:00:00");
    const { S, Q } = open(), q = Q[0].id, out = {};
    for (let i = 0; i < 4; i++) { clock.now += 60000; S.recordAttempt(right(q)); }
    out.fourTimes = S.card(q).interval;
    out.dueDays = [];
    for (let i = 0; i < 4; i++) {
      out.dueDays.push(S.card(q).interval);
      clock.now = S.card(q).due + 10 * 3600000;
      S.recordAttempt(right(q));
    }
    const r = Q[1].id;
    S.recordAttempt(wrong(r)); clock.now += 1000;
    for (let i = 0; i < 4; i++) { S.recordAttempt(right(r)); clock.now += 1000; }
    out.afterWrong = S.card(r).interval;
    return out;
  },
  // R1222-Ian-157
  clock_change_and_flight() {
    const out = {};
    zone("Europe/London"); at("2027-10-30T10:00:00");
    let { S, Q } = open(); const q = Q[0].id;
    S.recordAttempt(right(q)); S.card(q).due = new Date("2027-10-30T00:00:00").getTime() + 3 * S.DAY;
    for (const d of ["2027-11-01", "2027-11-02"]) { at(d + "T10:00:00"); out[d] = [S.due().length, S.upcoming(7).indexOf(1)]; }
    at("2026-12-28T20:00:00");
    S = open().S;
    for (let i = 0; i < 4; i++) S.recordAttempt(right(Q[i].id));
    zone("Asia/Tokyo"); at("2026-12-29T07:30:00");
    out.tokyo = [S.due().length, S.upcoming(7)[0]];
    return out;
  },
  // R1222-Ian-250: "My answer says the same" and Undo.
  said_the_same() {
    zone("Europe/London"); at("2026-12-24T09:00:00");
    const { S, Q } = open(), a = Q[0].id, b = Q[400].id, node = Q[0].node, out = {};
    const today = () => Object.assign({}, S.get().daily["2026-12-24"]), step = () => { clock.now += 60000; };
    const see = (id) => JSON.stringify([S.card(id), S.get().mistakes[id], today(), S.stage(node).key]);
    // An open mistake from before, and a question that is new.
    S.recordAttempt(wrong(a)); step();
    const t = S.recordAttempt(wrong(a)).t; step();
    const was = see(a);
    out.saved = S.sayTheSame(a, t, true) === true;
    let at1 = S.get().attempts.find((x) => x.t === t);
    out.attempt = [at1.correct, at1.same, at1.t === t, at1.ed > t];
    out.day = today().correct; out.entry = [!!S.get().mistakes[a].resolved, S.get().mistakes[a].count]; out.lapses = S.card(a).lapses;
    // Undo in this visit and after a reload.
    const later = open(S.exportJSON()).S;
    step(); S.sayTheSame(a, t, false); later.sayTheSame(a, t, false);
    out.undone = see(a) === was;
    out.undoneLater = JSON.stringify([later.card(a), later.get().mistakes[a], later.get().daily["2026-12-24"], later.stage(node).key]) === was;
    at1 = S.get().attempts.find((x) => x.t === t);
    out.after = [at1.correct, "same" in at1, "was" in at1, at1.ed > t];
    // The only miss of a question: nothing is left open or listed.
    const u = S.recordAttempt(wrong(b)).t; step();
    const list = S.mistakes().length;
    S.sayTheSame(b, u, true);
    out.list = [list, S.mistakes().length, S.card(b).lapses, S.card(b).reps];
    S.sayTheSame(b, u, false);
    out.back = S.mistakes().length;
    out.not = [S.sayTheSame(b, 5, true), S.sayTheSame(b, u, false)];
    // Never Independent, however many.
    const c = open().S;
    Q.filter((q) => q.node === node).forEach((q) => { clock.now += 9 * 86400000; const x = c.recordAttempt(wrong(q.id)).t; step(); c.sayTheSame(q.id, x, true); });
    out.stage = c.stage(node).key;
    out.right = c.nodeStats(node).accuracy;
    return out;
  },
  // Two devices: the correction and its Undo arrive.
  said_on_another_device() {
    zone("Europe/London"); at("2026-12-24T09:00:00");
    const A = open().S, { Q } = open(), q = Q[0].id, out = {};
    const t = A.recordAttempt(wrong(q)).t;
    const B = open(A.exportJSON()).S;
    const both = () => { const j = A.join(A.get(), B.get()); return [j.attempts.length, j.attempts[0].correct, !!j.mistakes[q].resolved, j.daily["2026-12-24"].correct, j.cards[q].lapses]; };
    clock.now += 60000; A.sayTheSame(q, t, true); out.on = both();
    clock.now += 60000; A.sayTheSame(q, t, false); out.off = both();
    return out;
  },
  // R1222-Ian-28
  right_after_a_wrong_try() {
    zone("Europe/London"); at("2026-12-24T09:00:00");
    const run = (extra) => {
      const { S, Q, D: data } = open(), node = Q[0].node, met = new Set();
      data.questionsFor(node).filter((q) => !met.has(data.kind ? data.kind(q.id) : q.id) && met.add(data.kind ? data.kind(q.id) : q.id)).slice(0, 4).forEach((q) => {
        clock.now += 60000; S.recordAttempt(Object.assign(right(q.id), extra));
      });
      const last = S.get().attempts.slice(-1)[0];
      return [S.stage(node).key, S.nodeStats(node).accuracy, S.card(last.q).ease, "retry" in last];
    };
    return { first: run({}), again: run({ retry: true }), hint: run({ hints: 1 }) };
  },
  // R1222-Ian-342
  kinds() {
    zone("Europe/London"); at("2026-12-24T09:00:00");
    const { S, Q, D: data } = open(), out = {}, of = (n) => Q.filter((q) => q.node === n);
    const key = (n, i) => n + "-" + String(i).padStart(2, "0");
    const play = (s, n, list) => { list.forEach((i) => { clock.now += 60000; s.recordAttempt(right(key(n, i))); }); return s.stage(n).key; };
    out.five = new Set(["m-1-1"].flatMap((n) => of(n).map((q) => data.kind(q.id)))).size;
    out.each = data.nodes.every((n) => data.kindCount(n.id) === new Set(of(n.id).map((q) => data.kind(q.id))).size);
    out.same = play(S, "m-1-9", [1, 2, 3]);
    out.mixed = play(S, "m-1-9", [4, 11]);
    // Answers that were put away at the limit still tell their kinds.
    const row = (i, d) => Object.assign(right(key("m-1-9", i)), { node: "m-1-9", revealed: false, t: clock.now - d * 86400000 });
    const old = { version: 1, attempts: [row(1, 3), row(2, 2), row(3, 1)] };
    const O = open(JSON.stringify(old)).S;
    out.kept = [O.stage("m-1-9").key, O.get().nodes["m-1-9"].kept];
    // Written, sent and read again: still there, and only once.
    const again = open(O.exportJSON()).S;
    out.again = again.stage("m-1-9").key;
    // Wrong answers still take the level away; right ones bring it back.
    [4, 5, 6].forEach((i) => { clock.now += 60000; again.recordAttempt(wrong(key("m-1-9", i))); });
    out.falls = again.stage("m-1-9").key;
    // It comes with an import and with a copy from the account, and joins.
    const C = open().S;
    C.importJSON(JSON.stringify(old));
    out.imported = C.stage("m-1-9").key;
    out.joined = C.join(open().S.get(), old).nodes["m-1-9"].kept;
    C.reset();
    play(C, "m-1-9", [1, 2, 3]);
    out.reset = [C.stage("m-1-9").key, "kept" in (C.get().nodes["m-1-9"] || {})];
    out.newCopy = open(S.exportJSON()).S.get().nodes["m-1-9"].kept || "";
    // A school test on the topic: five kinds before the second of one kind.
    const test = open().S.assessmentQuestions({ nodes: ["m-1-9"] });
    out.test = test.map((q) => data.kind(q.id)).filter((k, i, all) => all.indexOf(k) === i).length + " of " + test.length;
    return out;
  },
  // R1222-Ian-26
  stages_past_the_limit() {
    zone("Europe/London"); at("2026-11-01T09:00:00");
    // 3,000 right answers, topic after topic; the first one a week before the rest.
    const start = clock.now, all = open().Q;
    const attempts = all.slice(0, 3000).map((q, i) => Object.assign(right(q.id), { node: q.node, revealed: false, t: start + i * 1000 }));
    attempts.unshift(Object.assign({}, attempts.shift(), { t: start - 8 * 86400000 }));
    clock.now = start + 4000000;
    const { S, Q, D: data } = open(JSON.stringify({ version: 1, attempts }));
    const best = {}, fell = new Set();
    const look = () => data.nodes.forEach((n) => {
      const i = S.stage(n.id).index;
      if (i < (best[n.id] || 0)) fell.add(n.id);
      best[n.id] = Math.max(best[n.id] || 0, i);
    });
    const first = Q[0].node;
    look();
    Q.slice(3000).forEach((q) => { clock.now += 1000; S.recordAttempt(right(q.id)); });
    look();
    const again = open(S.exportJSON());
    return { kept: S.get().attempts.length, fell: fell.size, first: S.stage(first).key, reopened: again.S.stage(first).key };
  },
};

process.stdout.write(JSON.stringify(SCENARIOS[read(0).trim()]()));
