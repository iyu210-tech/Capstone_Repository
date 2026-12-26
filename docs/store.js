/* Everything the site remembers about a learner, kept in localStorage.

   Two kinds of progress are tracked deliberately apart:
     - demonstrated progress (the stage) is derived from attempts, never set
       by hand, so it cannot drift from what the student can actually do;
     - confidence is self-reported and stored as-is, so the two can be
       compared. Feeling confident and being right are different things. */
(function () {
  "use strict";

  var Slime = window.Slime = window.Slime || {};
  var D = Slime.data;
  var GUEST_KEY = "slimeib:guest";
  var LEGACY_KEY = "slimeib:v1";
  var DAY = 86400000;
  var MAX_ATTEMPTS = 3000;
  var MAX_ASSESSMENTS = 50;

  var STAGES = [
    { key: "none", label: "Not started", blurb: "Nothing yet." },
    { key: "explored", label: "Explored", blurb: "You have opened the lesson or tried the topic." },
    { key: "practicing", label: "Practicing", blurb: "You have attempted questions on it." },
    { key: "independent", label: "Independent", blurb: "You answer different kinds of question correctly at the first try, without hints." },
    { key: "retained", label: "Retained", blurb: "You still answer correctly, unaided, a week or more later." }
  ];

  var MISTAKE_TYPES = [
    { key: "understand", label: "Didn't understand" },
    { key: "misread", label: "Misread question" },
    { key: "careless", label: "Careless error" }
  ];

  function blank() {
    return {
      version: 1,
      nodes: {},      // id -> { visited, lessonDone, confidence, confidenceAt }
      attempts: [],   // { q, node, t, z, correct, hints, revealed, ms, given }; z: minutes behind UTC
      cards: {},      // question id -> spaced-repetition card
      mistakes: {},   // question id -> notebook entry
      daily: {},      // YYYY-MM-DD -> { n, correct }
      ratings: {},    // lesson id -> clarity 1..5
      settings: {},
      lastCompleted: null,
      repair: {},     // day -> question ids for that day's mistake set
      assessments: [], // { id, title, at, nodes, excerpt } from a pasted formative
      levels: 2       // the rule for "Independent" this copy knows, see keepLevels()
    };
  }

  function accountKey(id) { return "slimeib:user:" + id; }

  // The sign-in library can take seconds on a slow line. The stored session
  // already says who is here, so that account's copy opens at once.
  function sessionUser() {
    try {
      var cfg = window.SUPABASE_CONFIG || {};
      var host = cfg.anonKey && /^https?:\/\/([^.\/:]+)/.exec(cfg.url || "");
      var s = host && JSON.parse(localStorage.getItem("sb-" + host[1] + "-auth-token") || "null");
      return (s && s.user && s.user.id) || "";
    } catch (e) { return ""; }
  }

  // Two dishes. The browser dish is what you see signed out. Each account
  // has its own dish, so signing out puts the bar back where it was.
  var here = sessionUser();
  var activeKey = here ? accountKey(here) : GUEST_KEY;
  migrateLegacy();
  var lastRaw = null;   // what the storage held when this tab last read or wrote it
  var state = readRaw(activeKey);

  // An account's copy is held until account.js has read what the account itself
  // has. Work done before that is kept here and joined with it then.
  var held = activeKey !== GUEST_KEY;
  var storageFailed = false;

  /* Next to the progress a copy carries a few notes about itself:
       syncedAt  its time stamp, later with every change
       markedAt  the stamp of its last real work, a page that was opened is none
       sent      the stamp of the copy that the account had: the same as
                 syncedAt when nothing is waiting to be sent
       sentT     when that was, by the clock of this device
       wish      the last import, reset or pour: { n, at, cut }, see join()
       chosen    when that was, until the account has it
       times     when a rating or a setting was changed
     The ones in LOCAL never leave this browser. */
  var LOCAL = { early: 1, chosen: 1, sent: 1, sentT: 1 };
  var JUST = 60000;   // work and choices younger than this are "just now"

  function migrateLegacy() {
    try {
      if (!localStorage.getItem(GUEST_KEY) && localStorage.getItem(LEGACY_KEY)) {
        localStorage.setItem(GUEST_KEY, localStorage.getItem(LEGACY_KEY));
      }
      if (!localStorage.getItem("slimeib:theme")) {
        var raw = localStorage.getItem(GUEST_KEY) || localStorage.getItem(LEGACY_KEY);
        var theme = raw && JSON.parse(raw).settings && JSON.parse(raw).settings.theme;
        if (theme) localStorage.setItem("slimeib:theme", theme);
      }
    } catch (e) { /* private mode */ }
  }

  function normalize(s) {
    if (!s || typeof s !== "object") return blank();
    var b = blank(), countsIds = s.levels !== b.levels;
    Object.keys(b).forEach(function (k) {
      var fits = s[k] !== undefined && (!b[k] || typeof b[k] !== "object" ||
        (s[k] && typeof s[k] === "object" && Array.isArray(s[k]) === Array.isArray(b[k])));
      if (!fits) s[k] = b[k];
    });
    if (!s.syncedAt) s.syncedAt = 0;
    delete s.early;   // the site before 24 December: what it says is in the copy anyway
    // An entry of a damaged file must not cost the student the whole copy.
    if (countsIds) try { keepLevels(s); } catch (e) { /* the levels are counted by the new rule */ }
    return s;
  }

  // Up to 24 December three different questions were enough for "Independent",
  // now they must be of different kinds (stage). A copy from before keeps the
  // levels it had: once per copy, wherever it comes from.
  function keepLevels(s) {
    s.levels = blank().levels;
    var at = {};
    s.attempts.forEach(function (a) { (at[a.node] || (at[a.node] = [])).push(a); });
    Object.keys(Object.assign({}, at, s.nodes)).forEach(function (id) {
      if (!D.node || !D.node(id)) return;
      var rec = s.nodes[id] || {}, i = levelOf(id, rec, at[id] || [], true);
      if (i < 3) return;
      rec.kept = STAGES[i].key;
      s.nodes[id] = rec;
    });
  }

  function readRaw(key) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return blank();
      return normalize(JSON.parse(raw));
    } catch (e) {
      return blank();
    }
  }

  function persist() {
    try {
      var raw = JSON.stringify(state);
      localStorage.setItem(activeKey, raw);
      lastRaw = raw;
    } catch (e) {
      // Private mode, or the storage is full. app.js says so once.
      if (!storageFailed) {
        storageFailed = true;
        window.dispatchEvent(new CustomEvent("slime:nostorage"));
      }
    }
  }

  // The time of the last real work in a copy. Every copy saved here carries that
  // stamp twice. The site before 24 December stamped a copy when a page was only
  // opened; there the newest answer, lesson, rating or note counts instead.
  function workedAt(s) {
    if (s.markedAt === s.syncedAt) return s.syncedAt || 0;
    var last = s.markedAt || 0;
    function seen(t) { if (t > last) last = t; }
    (s.attempts || []).forEach(function (a) { seen(a.t); });
    (s.assessments || []).forEach(function (a) { seen(a.at); });
    Object.keys(s.nodes || {}).forEach(function (id) {
      var r = s.nodes[id] || {};
      seen(r.lessonDone); seen(r.confidenceAt); seen(r.old && r.old.last);
    });
    Object.keys(s.mistakes || {}).forEach(function (id) {
      var m = s.mistakes[id] || {};
      seen(m.t); seen(m.resolved);
    });
    return Math.min(last, s.syncedAt || 0);
  }

  // Before anything is changed or saved: join what another tab of this browser
  // has saved since. True when there was something this tab did not have.
  function catchUp() { return fromStorage().gained; }

  function fromStorage() {
    var raw = null;
    try { raw = localStorage.getItem(activeKey); } catch (e) { /* private mode */ }
    if (!raw || raw === lastRaw) return { gained: false, more: false };
    lastRaw = raw;
    return take(readRaw(activeKey), 0);
  }

  function keep() { catchUp(); persist(); }

  // Another tab has just saved. A tab that still runs the site from before
  // 24 December writes its own copy whole: what it lacks is put back.
  function fromTab() {
    var got = fromStorage();
    if (got.more) persist();
    if (got.gained) window.dispatchEvent(new CustomEvent("slime:progress"));
    return got.gained;
  }

  // Always later than the copy it follows, also when this clock runs behind
  // the device that saved the account last.
  function stamp() { return Math.max(Date.now(), (state.syncedAt || 0) + 1); }

  function save() {
    state.syncedAt = state.markedAt = stamp();
    persist();
    window.dispatchEvent(new CustomEvent("slime:progress"));
  }

  // For what a page notes while it is drawn: it is kept and sent, but it is no work.
  function saveQuietly() {
    state.syncedAt = stamp();
    persist();
    window.dispatchEvent(new CustomEvent("slime:progress"));
  }

  // Everything a student does goes through act(), on top of what other tabs saved.
  function act(name, args) {
    catchUp();
    var out = ACTS[name](args, Date.now());
    save();
    return out;
  }

  // Work, not visits: a topic that was only opened is nothing to lose.
  function busy(s) {
    if (!s) return false;
    if (s.attempts && s.attempts.length) return true;
    if (s.daily && Object.keys(s.daily).length) return true;
    if (s.assessments && s.assessments.length) return true;
    return Object.keys(s.nodes || {}).some(function (id) {
      var r = s.nodes[id] || {};
      return Boolean(r.lessonDone || r.confidence || r.old);
    });
  }

  // opts.discard: drop the dish we are leaving (account deleted, or signed out
  // after everything was saved).
  function useLedger(key, opts) {
    opts = opts || {};
    if (key === activeKey) return false;
    var theme = state.settings && state.settings.theme;
    if (!opts.discard) keep();
    activeKey = key;
    held = key !== GUEST_KEY;
    lastRaw = null;
    state = readRaw(key);
    if (theme) {
      state.settings = state.settings || {};
      state.settings.theme = theme;
    }
    window.dispatchEvent(new CustomEvent("slime:progress"));
    if (window.Slime && Slime.ui && Slime.ui.applyTheme) Slime.ui.applyTheme();
    return true;
  }

  // Import, reset and pour: a wish. It wins as a whole over everything that was
  // done before it, here and on every other device, see join().
  function replaceState(s) {
    catchUp();
    var at = stamp(), now = Date.now(), old = state;
    state = normalize(s);
    state.wish = {
      n: Math.max(old.wish ? old.wish.n : 0, state.wish ? state.wish.n : 0) + 1,
      at: now, cut: Math.max(now, latest(old))
    };
    Object.keys(LOCAL).forEach(function (k) { delete state[k]; });
    if (activeKey !== GUEST_KEY) state.chosen = now;
    state.syncedAt = state.markedAt = at;
    persist();
    window.dispatchEvent(new CustomEvent("slime:progress"));
  }

  // Nothing in this copy is waiting to be sent.
  function clean(s) { return (s.sent || 0) === (s.syncedAt || 0); }

  // Gives this copy a stamp later than the row on the account.
  function restamp(after) { state.syncedAt = Math.max(stamp(), after + 1); }

  // The account's row has been read. s: what it holds, null without a row; at: its stamp.
  function fromAccount(s, at) {
    var got = { gained: false, more: true };
    catchUp();
    held = false;
    if (s) {
      s = normalize(s);
      Object.keys(LOCAL).forEach(function (k) { delete s[k]; });
      s.syncedAt = at;
      got = take(s, at);
    } else state.sent = 0;
    persist();
    if (got.gained) window.dispatchEvent(new CustomEvent("slime:progress"));
    return got.gained;
  }

  // The account has the copy with the stamp `at`, which was written at the time `t`.
  function arrived(at, t) {
    state.sentT = t;
    if (state.syncedAt === at) { state.sent = at; delete state.chosen; }
    keep();
  }

  /* ---------------------------------------------------- joining two copies
     Two devices or two tabs that both went on are joined entry by entry, so
     nothing a student did is dropped. Joining the same two again changes
     nothing, and which one comes first does not matter.
       attempts     one entry per question and time; of the same attempt the one
                    corrected last (ed) counts
       daily        what either copy counted, and the answers it did not know
       cards, mistakes   from the copy that knows every answer to the question;
                    when neither does, from the answers themselves
       the rest     the newest entry; without a time the one of the newer copy
     A wish (n, then at) wins as a whole: from a copy without it only what was
     done after `cut` is joined. */
  function take(s, rowAt) {
    var mine = content(state), theirs = content(s), theme = state.settings && state.settings.theme;
    var j = state, all = mine;
    if (mine !== theirs) { j = join(state, s, rowAt); all = content(j); }
    var gained = all !== mine, more = all !== theirs;
    var isClean = rowAt ? !more : (!gained && clean(state)) || (!more && clean(s));
    var notes = {
      syncedAt: Math.max(state.syncedAt || 0, s.syncedAt || 0),
      markedAt: Math.max(workedAt(state), workedAt(s)),
      sentT: rowAt && !more ? Date.now() : Math.max(state.sentT || 0, s.sentT || 0),
      chosen: isClean ? 0 : Math.max(state.chosen || 0, s.chosen || 0)
    };
    // What neither side had like this gets a stamp of its own.
    if (gained && (more || notes.syncedAt === state.syncedAt)) notes.syncedAt++;
    if (rowAt && more) notes.syncedAt = Math.max(notes.syncedAt, rowAt + 1, Date.now());
    notes.sent = isClean ? notes.syncedAt : 0;
    if (j !== state) {
      // The same object stays, so a page that holds on to it goes on working.
      Object.keys(state).forEach(function (k) { delete state[k]; });
      Object.keys(j).forEach(function (k) { state[k] = j[k]; });
      if (theme) state.settings.theme = theme;
    }
    Object.keys(notes).forEach(function (k) {
      if (notes[k] || !LOCAL[k]) state[k] = notes[k]; else delete state[k];
    });
    return { gained: gained, more: more };
  }

  // The database refuses half a character (a text cut inside an emoji or an
  // italic maths letter) and the character 0, and with them the whole save.
  function whole(text) {
    return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]|\u0000/g, function (c) {
      return c.length === 2 ? c : "";
    });
  }

  // The same text for the same value, in whatever order its keys stand.
  function canon(v) {
    if (v === null || v === undefined) return "null";
    if (typeof v === "string") return JSON.stringify(/[\uD800-\uDFFF\u0000]/.test(v) ? whole(v) : v);
    if (typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map(canon).join() + "]";
    return "{" + Object.keys(v).filter(function (k) { return v[k] !== undefined; }).sort()
      .map(function (k) { return k + ":" + canon(v[k]); }).join() + "}";
  }

  function byTime(a, b) { return a.t - b.t || (a.q < b.q ? -1 : a.q > b.q ? 1 : 0); }

  // Everything in a copy that another one could lack. The theme belongs to the screen.
  function content(s) {
    var out = {};
    Object.keys(s).forEach(function (k) {
      if (!LOCAL[k] && k !== "syncedAt" && k !== "markedAt") out[k] = s[k];
    });
    // Question and time name an answer, ed its last correction.
    out.attempts = s.attempts.slice().sort(byTime).map(function (a) { return a.t + " " + a.q + " " + (a.ed || 0); }).join();
    out.settings = Object.assign({}, s.settings);
    delete out.settings.theme;
    return canon(out);
  }

  // The latest time that stands anywhere in a copy.
  function latest(s) {
    var last = 0;
    function seen(t) { if (t > last) last = t; }
    s.attempts.forEach(function (a) { seen(a.t); });
    s.assessments.forEach(function (a) { seen(a.at); });
    Object.keys(s.nodes).forEach(function (id) {
      var r = s.nodes[id] || {};
      seen(r.visited); seen(r.lessonDone); seen(r.confidenceAt); seen(r.old && r.old.last);
    });
    Object.keys(s.mistakes).forEach(function (id) {
      var m = s.mistakes[id] || {};
      seen(m.t); seen(m.resolved);
      LABELS.forEach(function (k) { seen(timeOf(m, k)); });
    });
    Object.keys(s.times || {}).forEach(function (k) { seen(s.times[k]); });
    return last;
  }

  function join(a, b, rowAt) {
    var x = a.wish || { n: 0, at: 0, cut: 0 }, y = b.wish || { n: 0, at: 0, cut: 0 };
    var d = x.n - y.n || x.at - y.at, now = Date.now();
    if (!d) return merge(a, b);
    if (d > 0) {
      // Chosen a moment ago, and the account holds something from a clock that
      // runs ahead: all of it was there before the choice.
      if (rowAt && a.chosen && now - a.chosen < JUST && latest(b) > now) {
        a.wish.cut = Math.max(a.wish.cut, latest(b));
      }
      return merge(a, after(b, function (t) { return t > a.wish.cut; }));
    }
    // This copy did not know of the wish. When that seems to lie ahead, the clocks
    // differ: what was done here a moment ago and is not sent yet comes after it.
    var from = rowAt && !clean(a) && b.wish.cut > now ? Math.max(a.sentT || 0, now - JUST) : Infinity;
    return merge(b, after(a, function (t) { return t > b.wish.cut || (t > from && t <= now); }));
  }

  // The part of a copy that counts beside a newer wish.
  function after(s, late) {
    var out = blank();
    out.syncedAt = s.syncedAt; out.markedAt = s.markedAt;
    out.attempts = s.attempts.filter(function (a) { return late(a.t); }).sort(byTime);
    out.attempts.forEach(function (a) {
      var day = dayOf(a), n = out.daily[day] || (out.daily[day] = { n: 0, correct: 0 });
      n.n++;
      if (right(a)) n.correct++;
      out.cards[a.q] = cardAfter(out.cards[a.q], a);
      out.mistakes[a.q] = entryAfter(out.mistakes[a.q], a);
      if (!out.mistakes[a.q]) delete out.mistakes[a.q];
    });
    Object.keys(out.mistakes).forEach(function (q) {
      LABELS.forEach(function (k) {
        if (s.mistakes[q] && late(timeOf(s.mistakes[q], k))) label(out.mistakes[q], k, s.mistakes[q][k], timeOf(s.mistakes[q], k));
      });
    });
    Object.keys(s.nodes).forEach(function (id) {
      var r = s.nodes[id] || {}, n = {};
      if (late(r.visited)) n.visited = r.visited;
      if (late(r.lessonDone)) n.lessonDone = r.lessonDone;
      if (late(r.confidenceAt)) { n.confidence = r.confidence; n.confidenceAt = r.confidenceAt; }
      if (Object.keys(n).length) out.nodes[id] = n;
    });
    out.assessments = s.assessments.filter(function (x) { return late(x.at); });
    if (s.lastCompleted && late(s.lastCompleted.t)) out.lastCompleted = s.lastCompleted;
    Object.keys(s.times || {}).forEach(function (k) {
      if (!late(s.times[k])) return;
      var dot = k.indexOf("."), group = k.slice(0, dot), key = k.slice(dot + 1);
      if (!out.times) out.times = {};
      out.times[k] = s.times[k];
      if (s[group] && s[group][key] !== undefined) out[group][key] = s[group][key];
    });
    return out;
  }

  function merge(a, b) {
    var newer = workedAt(a) - workedAt(b), out = blank();

    // One of two values that carry no time.
    function pick(x, y) {
      if (x === undefined || x === null) return y;
      if (y === undefined || y === null || x === y) return x;
      if (newer) return newer > 0 ? x : y;
      return canon(x) >= canon(y) ? x : y;
    }
    // The later one of two values with a time.
    function newest(x, y, time) {
      if (!x || !y) return x || y;
      return (time(x) || 0) > (time(y) || 0) ? x : (time(x) || 0) < (time(y) || 0) ? y : pick(x, y);
    }
    // Every key of either side, joined one by one.
    function each(x, y, fn) {
      var res = {};
      x = x || {}; y = y || {};
      Object.keys(Object.assign({}, x, y)).forEach(function (k) {
        var v = fn(x[k], y[k], k);
        if (v !== undefined) res[k] = v;
      });
      return res;
    }

    Object.keys(Object.assign({}, a, b)).forEach(function (k) { if (!LOCAL[k]) out[k] = pick(a[k], b[k]); });
    out.syncedAt = Math.max(a.syncedAt || 0, b.syncedAt || 0);
    out.markedAt = Math.max(workedAt(a), workedAt(b));
    if (a.wish && b.wish && a.wish.n === b.wish.n && a.wish.at === b.wish.at && b.wish.cut > a.wish.cut) out.wish = b.wish;
    else out.wish = a.wish || b.wish;
    if (!out.wish) delete out.wish;

    /* answers: fold is the time up to which one of the two has put its oldest
       answers away on the topics, see forget() */
    var fold = Math.max(folded(a), folded(b)), found = {}, list = [];
    function put(side) {
      return function (rec) {
        var key = rec.t + " " + rec.q, e = found[key];
        if (!e) list.push(e = found[key] = { a: null, b: null, rec: rec });
        e[side] = rec;
        if ((rec.ed || 0) > (e.rec.ed || 0)) e.rec = rec;
      };
    }
    a.attempts.forEach(put("a"));
    b.attempts.forEach(put("b"));
    list.sort(function (x, y) { return byTime(x.rec, y.rec); });

    /* what each side does not know: numbers per day, answers per question */
    var extra = { a: {}, b: {} }, miss = { a: {}, b: {} }, all = {};
    list.forEach(function (e) {
      if (e.rec.t <= fold) return;
      ["a", "b"].forEach(function (side) {
        var had = e[side];
        if (had && (had.ed || 0) === (e.rec.ed || 0)) return;
        var day = dayOf(e.rec), n = extra[side][day] || (extra[side][day] = { n: 0, correct: 0 });
        if (!had) n.n++;
        n.correct += (right(e.rec) ? 1 : 0) - (had && right(had) ? 1 : 0);
        (miss[side][e.rec.q] || (miss[side][e.rec.q] = [])).push(e);
      });
    });
    var torn = Object.keys(miss.a).filter(function (q) { return miss.b[q]; });
    torn.forEach(function (q) { all[q] = []; });
    if (torn.length) list.forEach(function (e) { if (all[e.rec.q]) all[e.rec.q].push(e); });

    out.daily = each(a.daily, b.daily, function (x, y, day) {
      function sum(side, had, key) { return ((had && had[key]) || 0) + (extra[side][day] ? extra[side][day][key] : 0); }
      return {
        n: Math.max(sum("a", x, "n"), sum("b", y, "n")),
        correct: Math.max(sum("a", x, "correct"), sum("b", y, "correct"))
      };
    });

    out.cards = {};
    out.mistakes = {};
    var qs = {};
    [a.cards, b.cards, a.mistakes, b.mistakes, miss.a, miss.b].forEach(function (o) {
      Object.keys(o || {}).forEach(function (q) { qs[q] = true; });
    });
    Object.keys(qs).forEach(function (q) {
      var ca = a.cards[q], cb = b.cards[q], ma = a.mistakes[q], mb = b.mistakes[q];
      var card, m;
      if (!miss.a[q] && !miss.b[q]) {
        card = newest(ca, cb, function (c) { return c.last; });
        m = newest(ma, mb, function (x) { return Math.max(x.t || 0, x.resolved || 0); });
      } else if (!miss.a[q]) { card = ca || cb; m = ma || mb; }
      else if (!miss.b[q]) { card = cb || ca; m = mb || ma; }
      else {
        // Both have an answer the other does not know: go on from the side whose
        // last answer came before all of them, or else go through them all.
        var from = goesOn("a", ca, q) ? "a" : goesOn("b", cb, q) ? "b" : "";
        if (!from && fold) {
          card = newest(ca, cb, function (c) { return c.last; });
          m = newest(ma, mb, function (x) { return Math.max(x.t || 0, x.resolved || 0); });
        } else {
          card = from === "a" ? ca : from === "b" ? cb : undefined;
          m = from === "a" ? ma : from === "b" ? mb : undefined;
          card = card && Object.assign({}, card);
          m = m && Object.assign({}, m);
          (from ? miss[from][q] : all[q]).forEach(function (e) {
            card = cardAfter(card, e.rec);
            m = entryAfter(m, e.rec);
          });
        }
      }
      if (card) out.cards[q] = card;
      if (m) {
        // The kind of mistake and the note each have a time of their own.
        out.mistakes[q] = m = Object.assign({}, m);
        LABELS.forEach(function (k) {
          var ta = timeOf(ma, k), tb = timeOf(mb, k), x = (ma && ma[k]) || null, y = (mb && mb[k]) || null;
          label(m, k, ta === tb ? pick(x, y) : ta > tb ? x : y, Math.max(ta, tb));
        });
      }
    });
    function goesOn(side, card, q) {
      var last = (card && card.last) || 0;
      all[q].forEach(function (e) { if (e[side] && e.rec.t > last) last = e.rec.t; });
      return Boolean(card) && miss[side][q].every(function (e) { return !e[side] && e.rec.t > last; });
    }

    out.nodes = each(a.nodes, b.nodes, function (x, y) {
      if (!x || !y) return x || y;
      var sure = newest(x, y, function (r) { return r.confidenceAt; });
      return each(x, y, function (v, w, k) {
        if (k === "visited") return Math.min(v || w, w || v);
        if (k === "lessonDone") return Math.max(v || 0, w || 0);
        if (k === "confidence" || k === "confidenceAt") return sure[k];
        if (k === "kept") return level(v) >= level(w) ? v : w;
        if (k === "old") return joinOld(v, w);
        return pick(v, w);
      });
    });

    // Past the limit the oldest go, and so does what one side has put away already.
    var over = Math.max(0, list.length - MAX_ATTEMPTS);
    while (over < list.length && list[over].rec.t <= fold) over++;
    list.slice(0, over).forEach(function (e) { forget(e.rec, out); });
    if (over) fold = Math.max(fold, list[over - 1].rec.t);
    if (fold) out.folded = fold;
    out.attempts = list.slice(over).map(function (e) { return e.rec; });

    // Ratings and settings: the one changed last, where the time is known.
    ["ratings", "settings"].forEach(function (group) {
      out[group] = each(a[group], b[group], function (x, y, k) {
        var ta = (a.times || {})[group + "." + k] || 0, tb = (b.times || {})[group + "." + k] || 0;
        return x !== undefined && y !== undefined && ta !== tb ? (ta > tb ? x : y) : pick(x, y);
      });
    });
    if (a.times || b.times) out.times = each(a.times, b.times, function (x, y) { return Math.max(x || 0, y || 0); });
    out.lastCompleted = newest(a.lastCompleted, b.lastCompleted, function (x) { return x.t; }) || null;
    out.repair = each(a.repair, b.repair, pick);

    var tests = {};
    a.assessments.concat(b.assessments).forEach(function (x) { tests[x.id] = tests[x.id] ? pick(tests[x.id], x) : x; });
    out.assessments = Object.keys(tests).map(function (id) { return tests[id]; })
      .sort(function (x, y) { return y.at - x.at || (x.id < y.id ? 1 : -1); }).slice(0, MAX_ASSESSMENTS);
    return out;
  }

  // The level in nodes[..].kept, as a number.
  function level(v) {
    if (typeof v === "number") return v;
    for (var i = 0; i < STAGES.length; i++) if (STAGES[i].key === v) return i;
    return -1;
  }

  // What the student writes on an entry of the notebook, and when: m.at[label].
  var LABELS = ["category", "note"];
  function timeOf(m, k) { return (m && m.at && m.at[k]) || 0; }
  function label(m, k, value, t) {
    m[k] = value || (k === "note" ? "" : null);
    if (!t) return;
    m.at = Object.assign({}, m.at);
    m.at[k] = t;
  }
  // An earlier state of an entry, with what was written on it since.
  function relabel(m, since) {
    LABELS.forEach(function (k) { if (timeOf(since, k) > timeOf(m, k)) label(m, k, since[k], timeOf(since, k)); });
    return m;
  }

  function nodeRec(id) {
    if (!state.nodes[id]) state.nodes[id] = {};
    return state.nodes[id];
  }

  function dayKey(t) {
    var d = new Date(t);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0");
  }
  function startOfDay(t) { var d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }

  // The calendar day before a "YYYY-MM-DD" key. Steps by date, not by 24 hours,
  // so a 23 or 25 hour day at a clock change does not skip or repeat a day.
  function prevDayKey(k) {
    var d = new Date(k + "T12:00:00");
    d.setDate(d.getDate() - 1);
    return dayKey(d.getTime());
  }

  // Consecutive calendar days with any practice logged in state.daily.
  function streak() {
    var keys = Object.keys(state.daily).sort();
    var best = 0, run = 0, prev = null;
    keys.forEach(function (k) {
      if (prev !== null && prevDayKey(k) === prev) run++;
      else run = 1;
      if (run > best) best = run;
      prev = k;
    });
    var today = dayKey(Date.now());
    var yday = prevDayKey(today);
    var tip = state.daily[today] ? today : state.daily[yday] ? yday : null;
    var current = 0;
    for (var k = tip; k && state.daily[k]; k = prevDayKey(k)) current++;
    return { current: current, best: best, days: keys.length };
  }

  /* ---------------------------------------------------------- spaced review */
  // SM-2, lightly simplified. Quality comes from how the answer was reached,
  // not from a self-rating: a correct answer after hints is not the same
  // evidence as an unaided one, and a revealed solution is no evidence at all.
  function quality(a, q) {
    if (a.revealed) return 1;
    if (!a.correct) return 2;
    if (!unaided(a)) return 3;
    var quick = q && a.ms && a.ms < q.minutes * 60000 * 0.6;
    return quick ? 5 : 4;
  }

  function schedule(card, qual, now) {
    card = card || { reps: 0, ease: 2.5, interval: 0, lapses: 0 };
    // Right again on the same day says nothing about remembering it later.
    if (qual >= 3 && card.reps > 0 && card.last && dayKey(card.last) === dayKey(now)) return card;
    if (qual < 3) {
      card.reps = 0;
      card.lapses++;
      card.interval = 1;
    } else {
      card.reps++;
      card.interval = card.reps === 1 ? 1 : card.reps === 2 ? 3 : Math.round(card.interval * card.ease);
    }
    card.ease = Math.max(1.3, card.ease + (0.1 - (5 - qual) * (0.08 + (5 - qual) * 0.02)));
    card.last = now;
    // Due at the start of the day, so "due today" means the calendar day.
    card.due = startOfDay(now) + card.interval * DAY;
    return card;
  }

  // The calendar day a card is due, here. Whole blocks of 24 hours from a
  // midnight can end an hour or more beside midnight after a clock change or a
  // flight; twelve hours on is always inside the right day.
  function dueDay(card) { return startOfDay(card.due + DAY / 2); }
  function isDue(card, now) { return dueDay(card) <= (now || Date.now()); }

  /* -------------------------------------------------------------- attempts */
  function recordAttempt(a) {
    return act("attempt", {
      q: a.q, correct: !!a.correct, hints: a.hints || 0, revealed: !!a.revealed, retry: !!a.retry,
      ms: a.ms || 0, given: a.given == null ? "" : String(a.given)
    });
  }

  // The review card and the notebook entry from before each answer of this
  // visit, by time and question: "My answer says the same" starts from there.
  var before = {};
  function copy(v) { return v ? JSON.parse(JSON.stringify(v)) : null; }

  // The student says that a wrong answer meant the same as the right one
  // (on), or takes that back. The attempt keeps its time; ed is the time of the
  // change, was holds the card and the entry to go back to.
  function saySame(x, now) {
    var a = state.attempts.filter(function (r) { return r.q === x.q && r.t === x.t; })[0];
    if (!a || a.revealed || (x.on ? a.correct : !a.same)) return false;
    // After a later answer to the question, only that one plans the review.
    var latest = !state.attempts.some(function (r) { return r.q === x.q && r.t > x.t; });
    var day = state.daily[dayOf(a)], was = x.on ? { card: copy(state.cards[x.q]), mistake: copy(state.mistakes[x.q]) } : a.was;
    a.correct = !!x.on;
    a.ed = Math.max(now, (a.ed || 0) + 1);
    if (day) day.correct = Math.max(0, day.correct + (x.on ? 1 : -1));
    if (x.on) {
      a.same = true;
      a.was = was;
      if (!latest) return true;
      var had = before[x.t + " " + x.q] || { card: null, mistake: null }, m = state.mistakes[x.q];
      state.cards[x.q] = cardAfter(copy(had.card), a);
      if (had.mistake) state.mistakes[x.q] = entryAfter(relabel(copy(had.mistake), m), a);
      else if (m) { entryAfter(m, a); m.count = 0; }
    } else {
      delete a.same;
      delete a.was;
      if (!latest || !was) return true;
      if (was.card) state.cards[x.q] = copy(was.card);
      if (was.mistake) state.mistakes[x.q] = relabel(copy(was.mistake), state.mistakes[x.q]);
    }
    return true;
  }

  // The oldest answers go once there are too many. What the stage of a topic
  // needs to know about them stays on the topic. Two devices may put the same
  // answer away: old.five has the times of old.recent, so it counts once.
  function forget(a, s) {
    var r = s.nodes[a.node] = Object.assign({}, s.nodes[a.node]);
    var old = r.old = Object.assign({ right: [], recent: [], first: null, last: null }, r.old);
    var ok = unaided(a);
    if (ok) {
      if (!old.right.some(function (q) { return D.kind(q) === D.kind(a.q); })) old.right = old.right.concat(a.q);
      old.first = old.first === null ? a.t : Math.min(old.first, a.t);
      old.last = Math.max(old.last || 0, a.t);
    }
    lastFive(old, fiveOf(old).concat([[a.t, ok ? 1 : 0]]));
  }

  // [time, right without help] of the last five answers that were put away. The
  // site before 24 December kept no times; those stand before all others.
  function fiveOf(old) {
    var five = old.five || [];
    if (five.length === old.recent.length && five.every(function (x, i) { return x[1] === old.recent[i]; })) return five;
    return old.recent.map(function (ok, i) { return [i - old.recent.length, ok]; });
  }
  function lastFive(old, list) {
    var seen = {};
    old.five = list.filter(function (x) { return !seen[x[0]] && (seen[x[0]] = true); })
      .sort(function (x, y) { return x[0] - y[0]; }).slice(-5);
    old.recent = old.five.map(function (x) { return x[1]; });
  }

  function joinOld(x, y) {
    if (!x || !y) return x || y;
    var out = Object.assign({}, x);
    out.right = x.right.concat(y.right.filter(function (q) { return x.right.indexOf(q) === -1; })).sort();
    out.first = x.first === null ? y.first : y.first === null ? x.first : Math.min(x.first, y.first);
    out.last = x.last === null ? y.last : y.last === null ? x.last : Math.max(x.last, y.last);
    lastFive(out, fiveOf(x).concat(fiveOf(y)));
    return out;
  }

  // The time up to which this copy has put its answers away, 0 if it never did.
  function folded(s) {
    if (s.folded) return s.folded;
    var last = 0, first = Infinity;
    Object.keys(s.nodes).forEach(function (id) {
      var old = (s.nodes[id] || {}).old;
      if (old) last = Math.max(last, old.last || 1);
    });
    if (last) s.attempts.forEach(function (a) { if (a.t < first) first = a.t; });
    return last && first < Infinity ? Math.max(1, first - 1) : last;
  }

  // Right on the day's count, and the day it was given on, where it was given.
  function right(a) { return a.correct && !a.revealed; }
  function dayOf(a) { return a.z === undefined ? dayKey(a.t) : new Date(a.t - a.z * 60000).toISOString().slice(0, 10); }

  /* What one stored answer does to the review card and to the notebook entry of
     its question. join() goes through stored answers again with these two, so
     they may look at nothing but the entry and the answer. */
  function cardAfter(card, rec) { return schedule(card, quality(rec, D.question(rec.q)), rec.t); }
  function entryAfter(m, rec) {
    if (!rec.correct || rec.revealed) {
      if (!m || m.resolved) {
        var had = m;
        m = {
          q: rec.q, node: rec.node, t: rec.t, given: rec.given, category: had ? had.category : null,
          note: had ? had.note : "", resolved: null, count: (had ? had.count : 0) + 1
        };
        if (had && had.at) m.at = had.at;
      } else {
        m.count++; m.given = rec.given; m.t = rec.t;
      }
    } else if (m && !m.resolved && (unaided(rec) || rec.same)) {
      m.resolved = rec.t;
    }
    return m;
  }

  function addAttempt(a, now) {
    var q = D.question(a.q);
    if (!q || state.attempts.some(function (x) { return x.t === now && x.q === a.q; })) return null;
    var rec = {
      q: a.q, node: q.node, t: now, z: new Date(now).getTimezoneOffset(), correct: !!a.correct, hints: a.hints || 0,
      revealed: !!a.revealed, ms: a.ms || 0, given: a.given == null ? "" : String(a.given)
    };
    if (a.retry) rec.retry = true;   // right after a wrong try on the same card
    before[now + " " + a.q] = { card: copy(state.cards[a.q]), mistake: copy(state.mistakes[a.q]) };
    state.attempts.push(rec);
    if (state.attempts.length > MAX_ATTEMPTS) {
      state.attempts.sort(byTime);
      state.attempts.splice(0, state.attempts.length - MAX_ATTEMPTS).forEach(function (x) {
        forget(x, state);
        state.folded = Math.max(state.folded || 0, x.t);
      });
    }

    state.cards[a.q] = cardAfter(state.cards[a.q], rec);
    nodeRec(q.node).visited = nodeRec(q.node).visited || now;

    var day = state.daily[dayKey(now)] || (state.daily[dayKey(now)] = { n: 0, correct: 0 });
    day.n++;
    if (right(rec)) day.correct++;

    var had = state.mistakes[a.q], m = entryAfter(had, rec);
    if (m) state.mistakes[a.q] = m;
    return { t: now, card: state.cards[a.q], newMistake: Boolean(m && m !== had), mistake: m || null };
  }

  function attemptsFor(nodeId) {
    return state.attempts.filter(function (a) { return a.node === nodeId; });
  }

  // Right at the first try and without a hint. retry: there was a wrong try
  // before; same: the student said that the answer meant the same.
  function unaided(a) { return a.correct && !a.revealed && a.hints === 0 && !a.retry && !a.same; }

  var ACTS = {
    attempt: addAttempt,
    same: saySame,
    lesson: function (id, now) {
      var r = nodeRec(id);
      r.lessonDone = r.lessonDone || now;
      r.visited = r.visited || r.lessonDone;
      state.lastCompleted = { node: id, t: now };
    },
    confidence: function (a, now) {
      var r = nodeRec(a.id);
      r.confidence = a.v; r.confidenceAt = later(r.confidenceAt, now);
    },
    rating: function (a, now) { state.ratings[a.id] = a.v; changed("ratings." + a.id, now); },
    assessment: function (rec) {
      if (state.assessments.some(function (x) { return x.id === rec.id; })) return;
      state.assessments.unshift(rec);
      state.assessments = state.assessments.slice(0, MAX_ASSESSMENTS);
    },
    mistake: function (a, now) {
      var m = state.mistakes[a.q];
      if (!m) return;
      Object.keys(a.patch).forEach(function (k) { label(m, k, a.patch[k], later(timeOf(m, k), now)); });
    }
  };

  // The last choice counts, also when the one before came from a clock ahead of this one.
  function later(before, now) { return Math.max(now, (before || 0) + 1); }
  function changed(key, now) {
    if (!state.times) state.times = {};
    state.times[key] = later(state.times[key], now);
  }

  /* ----------------------------------------------------------------- stage */
  function stage(nodeId) {
    var i = levelOf(nodeId, state.nodes[nodeId] || {}, attemptsFor(nodeId)), s = STAGES[i];
    return { index: i, key: s.key, label: s.label, blurb: s.blurb };
  }

  // The level of a topic from its entry and its answers. byId: the rule up to
  // 24 December, any three questions.
  function levelOf(nodeId, rec, at, byId) {
    var old = rec.old;   // answers dropped at the limit, see forget()
    var i = 0;
    if (rec.visited || rec.lessonDone) i = 1;
    if (at.length || old) i = 2;

    if (i === 2) {
      var available = byId ? D.questionsFor(nodeId).length : D.kindCount(nodeId);
      var need = Math.max(1, Math.min(3, available));
      var distinct = {}, first = null, last = null;
      // Three questions that differ only in their numbers are one kind.
      var kindOf = byId ? function (q) { return q; } : D.kind;
      if (old) {
        old.right.forEach(function (q) { distinct[kindOf(q)] = true; });
        first = old.first; last = old.last;
      }
      at.forEach(function (a) {
        if (!unaided(a)) return;
        distinct[kindOf(a.q)] = true;
        if (first === null) first = a.t;
        last = Math.max(last || 0, a.t);
      });
      var recent = (old ? old.recent : []).concat(at.map(function (a) { return unaided(a) ? 1 : 0; })).slice(-5);
      var rate = recent.reduce(function (sum, x) { return sum + x; }, 0) / recent.length;
      // kept: this level was reached when any three questions were enough.
      if ((rec.kept || Object.keys(distinct).length >= need) && rate >= 0.6) i = 3;
      if (i === 3 && last - first >= 7 * DAY && recent[recent.length - 1]) i = 4;
    }
    return i;
  }

  function nodeStats(nodeId) {
    var at = attemptsFor(nodeId);
    var right = at.filter(function (a) { return a.correct && !a.revealed; }).length;
    return {
      attempts: at.length,
      correct: right,
      unaided: at.filter(unaided).length,
      accuracy: at.length ? right / at.length : null
    };
  }

  /* --------------------------------------------------------------- reviews */
  function due(now) {
    now = now || Date.now();
    return Object.keys(state.cards)
      .filter(function (id) { return D.question(id) && isDue(state.cards[id], now); })
      .sort(function (a, b) { return state.cards[a].due - state.cards[b].due; });
  }

  function upcoming(days) {
    var out = [], today = startOfDay(Date.now());
    for (var i = 0; i < days; i++) out.push(0);
    Object.keys(state.cards).forEach(function (id) {
      if (!D.question(id)) return;   // taken out of the bank, so Practice cannot offer it
      var d = Math.round((dueDay(state.cards[id]) - today) / DAY);
      if (d < 0) d = 0;
      if (d < days) out[d]++;
    });
    return out;
  }

  /* A topic counts as covered once the lesson is finished or questions on it
     have been tried: daily practice should only draw on things already met. */
  function covered() {
    return D.nodes.filter(function (n) {
      var r = state.nodes[n.id];
      return (r && (r.lessonDone || r.old)) || attemptsFor(n.id).length;
    }).map(function (n) { return n.id; });
  }

  // The day of the earliest planned review, however far away; null with no cards.
  function nextDue() {
    var first = null;
    Object.keys(state.cards).forEach(function (id) {
      if (D.question(id) && (first === null || state.cards[id].due < first)) first = state.cards[id].due;
    });
    return first === null ? null : dueDay({ due: first });
  }

  /* ------------------------------------------------------- recommendations */
  // The neighbours of finished lessons that have not been started yet -
  // what the map highlights after a lesson, and what home suggests next.
  function nextUp() {
    var done = {}, out = {};
    D.nodes.forEach(function (n) { if ((state.nodes[n.id] || {}).lessonDone) done[n.id] = true; });
    Object.keys(done).forEach(function (id) {
      D.links(id).forEach(function (l) {
        if (l.type === "next") return;   // only the order of the syllabus
        var forward = l.dir === "out" || l.type === "similarity";
        if (forward && !done[l.other] && stage(l.other).index === 0) out[l.other] = true;
      });
    });
    return Object.keys(out);
  }

  function recommend(limit) {
    var nexts = {};
    nextUp().forEach(function (id) { nexts[id] = true; });
    return D.lessonIds.map(function (id) {
      var n = D.node(id), rec = state.nodes[id] || {}, st = stage(id);
      if (rec.lessonDone) return null;
      var s = 0, why = "";
      if (nexts[id]) { s += 4; why = "Connected to a lesson you finished"; }
      var prereqs = D.links(id).filter(function (l) { return l.type === "prerequisite" && l.dir === "in"; });
      var met = prereqs.filter(function (l) { return stage(l.other).index >= 2 || (state.nodes[l.other] || {}).lessonDone; });
      if (prereqs.length && met.length === prereqs.length) { s += 2; why = why || "You have the prerequisites"; }
      if (st.index > 0) { s += 3; why = why || "You have already started this"; }
      s += (4 - n.difficulty) * 0.5;
      return { node: n, score: s, why: why || (n.difficulty === 1 ? "A good starting point" : "Next in the syllabus") };
    }).filter(Boolean).sort(function (a, b) { return b.score - a.score; }).slice(0, limit || 3);
  }

  /* --------------------------------------------------------- mistake repair */
  // A different question on the same topic, biased toward the same skill.
  // Used to pad a short mistake list so the daily five is not only retries.
  function similarQuestion(q) {
    if (!q) return null;
    var pool = D.questionsFor(q.node).filter(function (x) { return x.id !== q.id; });
    var tried = lastTried();
    pool.sort(function (a, b) {
      // One not answered yet comes first, then the one answered longest ago.
      var age = (tried[a.id] || 0) - (tried[b.id] || 0);
      if (age) return age;
      function rank(x) {
        var open = state.mistakes[x.id] && !state.mistakes[x.id].resolved ? 1 : 0;
        return (x.skill === q.skill ? 0 : 2) + open + Math.abs(x.difficulty - q.difficulty);
      }
      return rank(a) - rank(b);
    });
    return pool[0] || null;
  }

  // Up to eight questions: the open mistakes that hurt most, spread across
  // topics, then a similar question so the set can adapt mid-session.
  function buildRepairPool() {
    var open = Object.keys(state.mistakes).map(function (k) { return state.mistakes[k]; })
      .filter(function (m) { return D.question(m.q) && !m.resolved; });
    open.sort(function (a, b) {
      function weight(m) {
        var card = state.cards[m.q];
        return m.count * 3 + (m.category ? 0 : 1) + (card && isDue(card) ? 2 : 0);
      }
      return weight(b) - weight(a) || b.t - a.t;
    });
    var picked = [], seen = {}, usedNode = {};
    function take(q) {
      if (!q || seen[q.id] || picked.length >= 8) return;
      seen[q.id] = true;
      picked.push(q);
    }
    open.forEach(function (m) {
      if (usedNode[m.node]) return;
      usedNode[m.node] = true;
      take(D.question(m.q));
    });
    open.forEach(function (m) { take(D.question(m.q)); });
    open.forEach(function (m) { take(similarQuestion(D.question(m.q))); });
    return picked;
  }

  function openMistake(id) { var m = state.mistakes[id]; return Boolean(m && !m.resolved); }

  // Stable for the calendar day. Answered ones drop out and the rest stay, so
  // finishing one does not shuffle the other four; a new mistake joins at the
  // end, up to eight questions a day.
  function repairPack() {
    var key = dayKey(Date.now());
    if (!state.repair || typeof state.repair !== "object" || Array.isArray(state.repair)) state.repair = {};
    var ids = state.repair[key] || [], had = ids.length;
    if (!had) ids = buildRepairPool().map(function (q) { return q.id; });
    else {
      Object.keys(state.mistakes).filter(openMistake)
        .sort(function (a, b) { return state.mistakes[a].t - state.mistakes[b].t; })
        .forEach(function (id) { if (ids.length < 8 && D.question(id) && ids.indexOf(id) === -1) ids.push(id); });
    }
    if (ids.length !== had && catchUp()) return repairPack();
    if (ids.length !== had) { state.repair[key] = ids; saveQuietly(); }
    var right = {};
    state.attempts.forEach(function (a) { if (unaided(a) && dayKey(a.t) === key) right[a.q] = true; });
    return ids.filter(function (id) {
      if (!D.question(id)) return false;
      return openMistake(id) || !(state.mistakes[id] || right[id]);
    }).map(function (id) { return D.question(id); });
  }

  // There was a set today, so an empty one means finished, not "nothing yet".
  function repairDone() {
    return Boolean(((state.repair || {})[dayKey(Date.now())] || []).length);
  }

  /* ---------------------------------------------------- school assessments */
  // Match a pasted formative to topics: a syllabus code or a topic's own title
  // names it outright, otherwise by how rare the words shared with it are.
  var CODE = "(?:[rs]\\d\\.\\d|[a-e]\\.\\d|\\d\\.\\d{1,2})(?!\\.?\\d)";
  var CODES = CODE + "(?:[\\s,;&/]*(?:and\\s+)?" + CODE + ")*";
  // "2.5 kg" is a measurement, never a topic.
  var UNIT = /^\s*(?:%|°|(?:kg|g|mg|km|m|cm|mm|nm|dm|s|ms|min|h|k?j|mj|k?n|k?w|m?v|ma|k?pa|mol|ml|l|k|c|k?hz|m?ev|k?bq|ohms?|years?|minutes?|seconds?|hours?|days?|marks?)(?![a-z]))/;
  // Words of tests, and words of titles that any task may use: they point to no topic.
  var GENERIC = /^(higher|first|principl|structur|point|test|quiz|exam|unit|topic|paper|mark|quest|chapter|sect|syllabu|formative|assessment|math|physic|chemistry|week|next|very|about|worried)$/;
  // "A.1 to A.3" and "5.1-5.4" mean every code between the two ends.
  var RANGE = /(^|[^a-z0-9.])([rs]\d\.|[a-e]\.|\d\.)(\d{1,2})\s*(?:-|\u2013|\u2014|to|through)\s*\2(\d{1,2})(?!\.?\d)/gi;
  var topicIndex = null;

  function openRanges(text) {
    return text.replace(RANGE, function (all, before, theme, from, to) {
      var list = [];
      for (var i = Number(from); i <= Number(to); i++) list.push(theme + i);
      return list.length ? before + list.join(", ") : all;
    });
  }

  function stems(text) {
    return D.fold(text).split(/[^a-z\u00c0-\u024f]+/)
      .filter(function (w) { return w.length > 2 && !/^(the|and|mol)$/.test(w); })
      .map(function (w) { return w.length > 3 ? w.replace(/(ions?|ly|ing|ed|es|s|e)$/, "") : w; });
  }
  function toSet(list) {
    var out = {};
    list.forEach(function (w) { if (!GENERIC.test(w)) out[w] = true; });
    return out;
  }
  function buildTopicIndex() {
    var seenIn = Object.create(null), strongIn = Object.create(null);
    var docs = D.nodes.map(function (n) {
      var strong = toSet(stems(n.title + " " + (n.tags || []).join(" ") + " " + D.searchWords(n.id)));
      var weak = toSet(stems((n.summary || "") + " " +
        D.questionsFor(n.id).map(function (q) { return D.textOf(q.prompt); }).join(" ")));
      Object.keys(Object.assign({}, strong, weak)).forEach(function (w) { seenIn[w] = (seenIn[w] || 0) + 1; });
      Object.keys(strong).forEach(function (w) { strongIn[w] = (strongIn[w] || 0) + 1; });
      return {
        node: n, strong: strong, weak: weak, title: toSet(stems(n.title)),
        names: String(n.title || "").split(":").map(function (t) { return stems(t).join(" "); }).filter(Boolean)
      };
    });
    // "Induction" is a title in physics and a word of a maths topic: alone it names neither.
    // "First principles" is half of a title and two words long: that is enough.
    docs.forEach(function (d) {
      String(d.node.title || "").split(/:| and /).forEach(function (t) {
        var part = stems(t).join(" ");
        if (part.indexOf(" ") !== -1) d.names.push(part);
      });
      d.names = d.names.filter(function (t) { return t.indexOf(" ") !== -1 || strongIn[t] === 1; });
    });
    return { docs: docs, rarity: function (w) { return Math.log(docs.length / (seenIn[w] || 1)); }, known: seenIn, strong: strongIn };
  }

  // The codes the text really names: 5.12 only after a word such as "topic" or
  // "quiz", A.2 and R2.2 also on their own when written with a capital.
  function namedCodes(text) {
    var out = {}, m;
    var low = D.fold(text);
    var otherSubject = /physics|chemistry/.test(low) && !/math|\ba[ai] ?(?:hl|sl)\b/.test(low);
    function keep(code) {
      if (!(otherSubject && /^\d/.test(code))) out[code] = true;
    }
    var after = new RegExp("(?:^|[^a-z])(?:topics?|units?|quiz|test|exam|chapters?|sections?|syllabus|codes?|a?hl|sl)[\\s:,.\\-–]*(" + CODES + ")", "g");
    if (new RegExp("^\\s*" + CODES + "[\\s.]*$").test(low)) low = "topics " + low.trim();
    while ((m = after.exec(low))) {
      if (UNIT.test(low.slice(after.lastIndex))) continue;
      m[1].match(new RegExp(CODE, "g")).forEach(keep);
    }
    var alone = /(?:^|[^A-Za-z0-9.])([RS]\d\.\d|[A-E]\.\d)(?!\.?\d)/g;
    while ((m = alone.exec(String(text)))) keep(m[1].toLowerCase());
    return out;
  }

  // The one subject the text names ("Physics quiz: induction"), or "".
  function namedSubject(text) {
    var low = D.fold(text), found = [];
    if (/\bmath/.test(low)) found.push("math");
    if (/\bphysics\b/.test(low)) found.push("physics");
    if (/\bchem(?:istry)?\b/.test(low)) found.push("chemistry");
    return found.length === 1 ? found[0] : "";
  }

  function topicHits(text) {
    var hay = openRanges(String(text || ""));
    if (hay.trim().length < 3) return [];
    var idx = topicIndex || (topicIndex = buildTopicIndex());
    var codes = namedCodes(hay);
    var said = " " + stems(hay).join(" ") + " ";
    var words = Object.keys(toSet(stems(hay)));
    var all = 0, course = 0;
    words.forEach(function (w) { all += idx.rarity(w); if (idx.strong[w]) course++; });
    // One word of the course in a whole sentence ("a warm coat") is no topic.
    var chat = course < 2 && words.length > 6;
    var scored = idx.docs.map(function (d) {
      var s = 0, title = false;
      words.forEach(function (w) {
        if (!idx.known[w]) return;
        var r = idx.rarity(w);
        if (d.strong[w]) { s += 3 * r; if (r > 1.5) title = true; }
        else if (d.weak[w]) s += r;
      });
      var named = codes[String(d.node.syllabus || "").toLowerCase()] ||
        d.names.some(function (t) { return said.indexOf(" " + t + " ") !== -1; });
      return { id: d.node.id, subject: d.node.subject, inTitle: words.some(function (w) { return d.title[w]; }),
        inTags: words.some(function (w) { return d.strong[w]; }),
        named: !!named, title: title, words: s, score: Math.round(10 * s) / 10 + (named ? 1000 : 0) };
    });
    var best = 0;
    scored.forEach(function (d) { if (d.words > best) best = d.words; });
    // The named subject comes first; the others only when nothing fits there.
    var subject = namedSubject(hay), own = subject ? scored.filter(function (d) { return d.subject === subject; }) : [];
    var hits = pick(own);
    return (hits.length ? hits : pick(scored)).sort(function (a, b) { return b.score - a.score || a.id.localeCompare(b.id); })
      .slice(0, 12).map(function (d) { return { id: d.id, score: d.score }; });

    function pick(list) {
      var anyNamed = list.some(function (d) { return d.named; });
      var where = list.some(function (d) { return d.inTitle; }) ? "inTitle" : "inTags";
      return list.filter(function (d) {
        if (d.named) return true;
        // "Chemistry test: moles": with the subject and a word or two, one word of a title is enough,
        // or one of its search words when no title has it.
        if (list === own && words.length < 5 && d[where]) return true;
        // Too little in common: better to say so than to guess a topic.
        if (d.words < 8 || d.words < 0.6 * best) return false;
        return (d.title && !chat) || (!anyNamed && d.words >= 0.35 * all);
      });
    }
  }

  // When each question was last answered.
  function lastTried() {
    var out = {};
    state.attempts.forEach(function (a) { out[a.q] = a.t; });
    return out;
  }

  // Up to eight questions, one per topic before any topic gets a second. Within
  // a topic: open mistakes, then every kind of question once before a second one
  // of a kind: questions not answered yet with the levels mixed, then the ones
  // answered longest ago.
  function questionsForHits(hits) {
    var qs = [], seen = {}, tried = lastTried();
    var topics = hits.slice();
    if (topics.length > 6) {
      // More topics than one set can hold: start with the ones left out longest.
      var met = {};
      state.attempts.forEach(function (a) { met[a.node] = a.t; });
      topics.sort(function (a, b) { return (met[a.id] || 0) - (met[b.id] || 0); });
    }
    var lists = topics.map(function (hit, turn) {
      var perLevel = {};
      var list = D.questionsFor(hit.id).map(function (q) {
        var m = state.mistakes[q.id], open = m && !m.resolved;
        var level = ((q.difficulty - 1 - turn) % 3 + 3) % 3;
        var round = open || tried[q.id] ? 0 : (perLevel[level] = (perLevel[level] || 0) + 1);
        return { q: q, group: open ? 0 : tried[q.id] ? 2 : 1, at: tried[q.id] || 0, round: round, level: level };
      }).sort(function (a, b) {
        return a.group - b.group || a.at - b.at || a.round - b.round || a.level - b.level ||
          a.q.difficulty - b.q.difficulty;
      });
      var open = list.filter(function (it) { return !it.group; }).map(function (it) { return it.q; });
      return open.concat(D.mixKinds(list.slice(open.length).map(function (it) { return it.q; }), open));
    });
    for (var r = 0; r < 8 && qs.length < 8; r++) {
      lists.forEach(function (list) {
        var q = list[r];
        if (q && !seen[q.id] && qs.length < 8) { seen[q.id] = true; qs.push(q); }
      });
    }
    return qs;
  }

  function saveAssessment(text, title) {
    var hits = topicHits(text);
    var questions = questionsForHits(hits);
    if (!hits.length) return { assessment: null, questions: [] };
    var rec = {
      id: "a" + Date.now(),
      title: String(title || "School assessment").trim().slice(0, 80) || "School assessment",
      at: Date.now(),
      nodes: hits.map(function (h) { return h.id; }),
      // Never half a character at the end: the database refuses it.
      excerpt: String(text).replace(/\s+/g, " ").trim().slice(0, 240).replace(/[\uD800-\uDBFF]$/, "")
    };
    act("assessment", rec);
    return { assessment: rec, questions: questions };
  }

  function assessmentQuestions(rec) {
    if (!rec || !rec.nodes) return [];
    return questionsForHits(rec.nodes.map(function (id) { return { id: id, score: 1 }; }));
  }

  // Topics done, started and not started, of one subject or of all. Home, the
  // Lanyard and the numbers for friends all count with this.
  function counts(subject) {
    var out = { total: 0, slimed: 0, working: 0, idle: 0 };
    D.nodes.forEach(function (n) {
      if (subject && n.subject !== subject) return;
      var i = stage(n.id).index;
      out.total++;
      out[i >= 3 ? "slimed" : i >= 1 ? "working" : "idle"]++;
    });
    return out;
  }

  // What a friend is allowed to compare: four scores, no answers.
  function progressShare() {
    function score(subject) {
      var c = counts(subject);
      return c.total ? Math.round(1000 * c.slimed / c.total) / 1000 : 0;
    }
    var st = streak();
    return {
      math: score("math"),
      physics: score("physics"),
      chemistry: score("chemistry"),
      grit: Math.round(1000 * Math.min(1, st.current / 14)) / 1000,
      streak: st.current
    };
  }

  /* ---------------------------------------------------------------- public */
  Slime.store = {
    STAGES: STAGES,
    MISTAKE_TYPES: MISTAKE_TYPES,
    DAY: DAY,
    dayKey: dayKey,
    streak: streak,
    get: function () { return state; },
    node: function (id) { return state.nodes[id] || {}; },
    visit: function (id) {
      if ((state.nodes[id] || {}).visited) return;
      catchUp();
      nodeRec(id).visited = nodeRec(id).visited || Date.now();
      saveQuietly();
    },
    completeLesson: function (id) { act("lesson", id); },
    setConfidence: function (id, v) { act("confidence", { id: id, v: v }); },
    rateLesson: function (id, v) { act("rating", { id: id, v: v }); },
    recordAttempt: recordAttempt,
    sayTheSame: function (qid, t, on) { return act("same", { q: qid, t: t, on: !!on }); },
    attemptsFor: attemptsFor,
    stage: stage,
    nodeStats: nodeStats,
    card: function (qid) { return state.cards[qid] || null; },
    due: due,
    dueDay: dueDay,
    isDue: isDue,
    upcoming: upcoming,
    nextDue: nextDue,
    covered: covered,
    nextUp: nextUp,
    recommend: recommend,
    lastAttempt: function (qid) {
      for (var i = state.attempts.length - 1; i >= 0; i--) if (state.attempts[i].q === qid) return state.attempts[i];
      return null;
    },
    mistakes: function () {
      return Object.keys(state.mistakes).map(function (k) { return state.mistakes[k]; })
        // 0: the one answer it came from was counted as right, see saySame().
        .filter(function (m) { return D.question(m.q) && m.count !== 0; })
        .sort(function (a, b) { return b.t - a.t; });
    },
    repairPack: repairPack,
    repairDone: repairDone,
    similarQuestion: similarQuestion,
    saveAssessment: saveAssessment,
    assessmentQuestions: assessmentQuestions,
    counts: counts,
    progressShare: progressShare,
    setMistake: function (qid, patch) {
      if (state.mistakes[qid]) act("mistake", { q: qid, patch: patch });
    },
    setting: function (k, v) {
      if (arguments.length === 1) return state.settings[k];
      catchUp();
      if (k === "theme") {
        try { localStorage.setItem("slimeib:theme", v); } catch (e) { /* private mode */ }
      } else if (state.settings[k] === v) return;
      else changed("settings." + k, Date.now());
      state.settings[k] = v;
      saveQuietly();
    },
    ledgerKey: function () { return activeKey; },
    ledger: function () { return activeKey === GUEST_KEY ? "browser" : "account"; },
    ledgerUser: function () { return activeKey === GUEST_KEY ? "" : activeKey.slice(accountKey("").length); },
    hasWork: function () { return busy(state); },
    guestHasWork: function () { return busy(readRaw(GUEST_KEY)); },
    syncedAt: function () { return state.syncedAt || 0; },
    workedAt: function () { return workedAt(state); },
    held: function () { return held; },
    waits: function (s) { return !clean(s || state); },
    catchUp: catchUp,
    fromTab: fromTab,
    fromAccount: fromAccount,
    arrived: arrived,
    restamp: restamp,
    join: function (a, b) { return join(normalize(a), normalize(b), 0); },
    whole: whole,
    accountKey: accountKey,
    useLedger: useLedger,
    replace: replaceState,
    readLedger: function (key) { return readRaw(key); },
    guestKey: function () { return GUEST_KEY; },
    exportJSON: function () {
      return JSON.stringify(state, function (k, v) { return this === state && LOCAL[k] ? undefined : v; }, 1);
    },
    // Reads and checks a file without changing anything.
    readExport: function (text) {
      var s = null;
      try { s = JSON.parse(text); } catch (e) { /* not JSON: the sentence below */ }
      if (!s || s.version !== 1 || !Array.isArray(s.attempts)) throw new Error("That file is not a SlimeIB progress export.");
      return s;
    },
    importJSON: function (text) { replaceState(Slime.store.readExport(text)); },
    reset: function () {
      var s = blank();
      s.settings = Object.assign({}, state.settings);
      delete s.settings.dailyDone;   // after a reset today's set starts again
      replaceState(s);
    }
  };
})();
