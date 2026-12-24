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

  var STAGES = [
    { key: "none", label: "Not started", blurb: "Nothing yet." },
    { key: "explored", label: "Explored", blurb: "You have opened the lesson or tried the topic." },
    { key: "practicing", label: "Practicing", blurb: "You have attempted questions on it." },
    { key: "independent", label: "Independent", blurb: "You answer several different questions correctly without hints." },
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
      attempts: [],   // { q, node, t, correct, hints, revealed, ms, given }
      cards: {},      // question id -> spaced-repetition card
      mistakes: {},   // question id -> notebook entry
      daily: {},      // YYYY-MM-DD -> { n, correct }
      ratings: {},    // lesson id -> clarity 1..5
      settings: {},
      lastCompleted: null,
      repair: {},     // day -> question ids for that day's mistake set
      assessments: [] // { id, title, at, nodes, excerpt } from a pasted formative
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
  var state = readRaw(activeKey);

  // An account's copy is held until account.js has read what the account itself
  // has. Work done before that is noted in state.early, to be repeated on top.
  var held = activeKey !== GUEST_KEY;
  // Something a page noted by itself (a topic opened, the last map) is not sent yet.
  var drawn = false;
  // When the student last chose to replace everything: import, reset or pour.
  // state.chosen says the same and stays, also through a reload, until the
  // account has the choice.
  var chosenAt = 0;
  var storageFailed = false;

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
    var b = blank();
    Object.keys(b).forEach(function (k) { if (s[k] === undefined) s[k] = b[k]; });
    if (!s.syncedAt) s.syncedAt = 0;
    if (s.early && !Array.isArray(s.early.acts)) delete s.early;
    return s;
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
    try { localStorage.setItem(activeKey, JSON.stringify(state)); } catch (e) {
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

  // For everything that is not new work: another tab may have saved more since.
  function persistUnlessOlder() {
    if (workedAt(readRaw(activeKey)) <= workedAt(state)) persist();
  }

  // Before a page notes something: go on from what another tab of this browser
  // has saved since. True when there was something newer.
  function catchUp() {
    var s = readRaw(activeKey), theme = state.settings && state.settings.theme;
    if (workedAt(s) <= workedAt(state) || (s.early && !held)) return false;
    Object.keys(state).forEach(function (k) { delete state[k]; });
    Object.keys(s).forEach(function (k) { state[k] = s[k]; });
    if (theme) state.settings.theme = theme;
    return true;
  }

  // Always later than the copy it follows, also when this clock runs behind
  // the device that saved the account last.
  function stamp() { return Math.max(Date.now(), (state.syncedAt || 0) + 1); }

  function save() {
    state.syncedAt = state.markedAt = stamp();
    persist();
    window.dispatchEvent(new CustomEvent("slime:progress"));
  }

  // For what a page notes while it is drawn. It is kept here, but the copy does
  // not count as newer: opening a page must never replace what the account has.
  function saveQuietly() {
    drawn = true;
    persistUnlessOlder();
    window.dispatchEvent(new CustomEvent("slime:progress"));
  }

  // Everything a student does goes through act(), so that work from before the
  // account's own progress arrived can be repeated on top of it (adopt).
  function act(name, args) {
    var now = Date.now();
    if (held) {
      if (!state.early) state.early = { from: baseAt(), acts: [] };
      state.early.acts.push([name, args, now]);
    }
    var out = ACTS[name](args, now);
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
    if (!opts.discard) persistUnlessOlder();
    activeKey = key;
    held = key !== GUEST_KEY;
    drawn = false;
    chosenAt = 0;
    state = readRaw(key);
    if (theme) {
      state.settings = state.settings || {};
      state.settings.theme = theme;
    }
    window.dispatchEvent(new CustomEvent("slime:progress"));
    if (window.Slime && Slime.ui && Slime.ui.applyTheme) Slime.ui.applyTheme();
    return true;
  }

  function replaceState(s) {
    var at = stamp();
    state = normalize(s);
    delete state.early;
    chosenAt = Date.now();
    delete state.chosen;
    if (activeKey !== GUEST_KEY) state.chosen = chosenAt;
    state.syncedAt = state.markedAt = at;
    persist();
    window.dispatchEvent(new CustomEvent("slime:progress"));
  }

  // The time stamp of this copy without the work of state.early.
  function baseAt() { return state.early ? state.early.from : workedAt(state); }

  // Gives this copy a stamp later than the row on the account.
  function restamp(after) {
    state.syncedAt = state.markedAt = Math.max(stamp(), after + 1);
    persistUnlessOlder();
  }

  // The account's progress has been read and is newer than this copy: take it,
  // then repeat what was done here before it arrived. Its mark stays as it is:
  // a row that only a visit has stamped must not turn into real work here.
  function adopt(s, at) {
    var early = state.early, mine = state.settings || {};
    held = false;
    drawn = false;
    state = normalize(s);
    delete state.early;
    delete state.chosen;
    state.syncedAt = at;
    Object.keys(mine).forEach(function (k) { state.settings[k] = mine[k]; });
    if (!early) {
      persistUnlessOlder();
      window.dispatchEvent(new CustomEvent("slime:progress"));
      return;
    }
    early.acts.forEach(function (x) { if (ACTS[x[0]]) ACTS[x[0]](x[1], x[2]); });
    state.attempts.sort(function (a, b) { return a.t - b.t; });
    save();
  }

  // The account's progress has been read and this copy already stands on it.
  function settle() {
    held = false;
    if (state.early) { delete state.early; persistUnlessOlder(); }
  }

  // The account has the choice now.
  function choiceSaved() {
    if (state.chosen) { delete state.chosen; persistUnlessOlder(); }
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
    if (a.hints > 0) return 3;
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
      q: a.q, correct: !!a.correct, hints: a.hints || 0, revealed: !!a.revealed,
      ms: a.ms || 0, given: a.given == null ? "" : String(a.given)
    });
  }

  // The oldest answers go once there are too many. What the stage of a topic
  // needs to know about them stays on the topic.
  function forget(a) {
    var r = nodeRec(a.node);
    var old = r.old || (r.old = { right: [], recent: [], first: null, last: null });
    var ok = unaided(a);
    if (ok) {
      if (old.right.length < 3 && old.right.indexOf(a.q) === -1) old.right.push(a.q);
      if (old.first === null) old.first = a.t;
      old.last = a.t;
    }
    old.recent = old.recent.concat(ok ? 1 : 0).slice(-5);
  }

  function addAttempt(a, now) {
    var q = D.question(a.q);
    // Another tab may have repeated this early answer already.
    if (!q || state.attempts.some(function (x) { return x.t === now && x.q === a.q; })) return null;
    var rec = {
      q: a.q, node: q.node, t: now, correct: !!a.correct, hints: a.hints || 0,
      revealed: !!a.revealed, ms: a.ms || 0, given: a.given == null ? "" : String(a.given)
    };
    state.attempts.push(rec);
    if (state.attempts.length > MAX_ATTEMPTS) {
      state.attempts.splice(0, state.attempts.length - MAX_ATTEMPTS).forEach(forget);
    }

    state.cards[a.q] = schedule(state.cards[a.q], quality(rec, q), now);
    nodeRec(q.node).visited = nodeRec(q.node).visited || now;

    var day = state.daily[dayKey(now)] || (state.daily[dayKey(now)] = { n: 0, correct: 0 });
    day.n++;
    if (rec.correct && !rec.revealed) day.correct++;

    var m = state.mistakes[a.q];
    var newMistake = false;
    if (!rec.correct || rec.revealed) {
      if (!m || m.resolved) {
        state.mistakes[a.q] = {
          q: a.q, node: q.node, t: now, given: rec.given, category: m ? m.category : null,
          note: m ? m.note : "", resolved: null, count: (m ? m.count : 0) + 1
        };
        newMistake = true;
      } else {
        m.count++; m.given = rec.given; m.t = now;
      }
    } else if (m && !m.resolved && rec.hints === 0) {
      m.resolved = now;
    }

    return { card: state.cards[a.q], newMistake: newMistake, mistake: state.mistakes[a.q] || null };
  }

  function attemptsFor(nodeId) {
    return state.attempts.filter(function (a) { return a.node === nodeId; });
  }

  function unaided(a) { return a.correct && !a.revealed && a.hints === 0; }

  var ACTS = {
    attempt: addAttempt,
    lesson: function (id, now) {
      var r = nodeRec(id);
      r.lessonDone = r.lessonDone || now;
      r.visited = r.visited || r.lessonDone;
      state.lastCompleted = { node: id, t: now };
    },
    confidence: function (a, now) {
      var r = nodeRec(a.id);
      r.confidence = a.v; r.confidenceAt = now;
    },
    rating: function (a) { state.ratings[a.id] = a.v; },
    assessment: function (rec) {
      if (!Array.isArray(state.assessments)) state.assessments = [];
      if (state.assessments.some(function (x) { return x.id === rec.id; })) return;
      state.assessments.unshift(rec);
      state.assessments = state.assessments.slice(0, 12);
    },
    mistake: function (a) {
      var m = state.mistakes[a.q];
      if (m) Object.keys(a.patch).forEach(function (k) { m[k] = a.patch[k]; });
    }
  };

  /* ----------------------------------------------------------------- stage */
  function stage(nodeId) {
    var rec = state.nodes[nodeId] || {};
    var at = attemptsFor(nodeId);
    var old = rec.old;   // answers dropped at the limit, see forget()
    var i = 0;
    if (rec.visited || rec.lessonDone) i = 1;
    if (at.length || old) i = 2;

    if (i === 2) {
      var available = D.questionsFor(nodeId).length;
      var need = Math.max(1, Math.min(3, available));
      var distinct = {}, first = null, last = null;
      if (old) {
        old.right.forEach(function (q) { distinct[q] = true; });
        first = old.first; last = old.last;
      }
      at.forEach(function (a) {
        if (!unaided(a)) return;
        distinct[a.q] = true;
        if (first === null) first = a.t;
        last = Math.max(last || 0, a.t);
      });
      var recent = (old ? old.recent : []).concat(at.map(function (a) { return unaided(a) ? 1 : 0; })).slice(-5);
      var rate = recent.reduce(function (sum, x) { return sum + x; }, 0) / recent.length;
      if (Object.keys(distinct).length >= need && rate >= 0.6) i = 3;
      if (i === 3 && last - first >= 7 * DAY && recent[recent.length - 1]) i = 4;
    }
    var s = STAGES[i];
    return { index: i, key: s.key, label: s.label, blurb: s.blurb };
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
  var GENERIC = /^(higher|first|principl|structur|point|test|quiz|exam|unit|topic|paper|mark|quest|chapter|sect|syllabu|formative|assessment|math|physic|chemistry)$/;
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
  // a topic: open mistakes, then questions not answered yet with the levels
  // mixed, then the ones answered longest ago.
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
      return D.questionsFor(hit.id).map(function (q) {
        var m = state.mistakes[q.id], open = m && !m.resolved;
        var level = ((q.difficulty - 1 - turn) % 3 + 3) % 3;
        var round = open || tried[q.id] ? 0 : (perLevel[level] = (perLevel[level] || 0) + 1);
        return { q: q, group: open ? 0 : tried[q.id] ? 2 : 1, at: tried[q.id] || 0, round: round, level: level };
      }).sort(function (a, b) {
        return a.group - b.group || a.at - b.at || a.round - b.round || a.level - b.level ||
          a.q.difficulty - b.q.difficulty;
      });
    });
    for (var r = 0; r < 8 && qs.length < 8; r++) {
      lists.forEach(function (list) {
        var it = list[r];
        if (it && !seen[it.q.id] && qs.length < 8) { seen[it.q.id] = true; qs.push(it.q); }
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

  // What a friend is allowed to compare: four scores, no answers.
  function progressShare() {
    function score(subject) {
      var nodes = D.nodes.filter(function (n) { return n.subject === subject; });
      if (!nodes.length) return 0;
      var sum = 0;
      nodes.forEach(function (n) { sum += stage(n.id).index; });
      return Math.round(1000 * sum / (nodes.length * 4)) / 1000;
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
        .filter(function (m) { return D.question(m.q); })
        .sort(function (a, b) { return b.t - a.t; });
    },
    repairPack: repairPack,
    repairDone: repairDone,
    similarQuestion: similarQuestion,
    saveAssessment: saveAssessment,
    assessmentQuestions: assessmentQuestions,
    progressShare: progressShare,
    setMistake: function (qid, patch) {
      if (state.mistakes[qid]) act("mistake", { q: qid, patch: patch });
    },
    setting: function (k, v) {
      if (arguments.length === 1) return state.settings[k];
      catchUp();
      state.settings[k] = v;
      if (k === "theme") {
        try { localStorage.setItem("slimeib:theme", v); } catch (e) { /* private mode */ }
      }
      saveQuietly();
    },
    ledger: function () { return activeKey === GUEST_KEY ? "browser" : "account"; },
    ledgerUser: function () { return activeKey === GUEST_KEY ? "" : activeKey.slice(accountKey("").length); },
    hasWork: function () { return busy(state); },
    guestHasWork: function () { return busy(readRaw(GUEST_KEY)); },
    syncedAt: function () { return state.syncedAt || 0; },
    held: function () { return held; },
    hasEarly: function () { return Boolean(state.early); },
    baseAt: baseAt,
    workedAt: workedAt,
    catchUp: catchUp,
    restamp: restamp,
    chosenAt: function () { return Math.max(chosenAt, state.chosen || 0); },
    choiceWaits: function () { return Boolean(state.chosen); },
    choiceSaved: choiceSaved,
    adopt: adopt,
    settle: settle,
    drawn: function (v) { if (v !== undefined) drawn = v; return drawn; },
    accountKey: accountKey,
    useLedger: useLedger,
    replace: replaceState,
    readLedger: function (key) { return readRaw(key); },
    guestKey: function () { return GUEST_KEY; },
    exportJSON: function () {
      return JSON.stringify(state, function (k, v) { return this === state && (k === "early" || k === "chosen") ? undefined : v; }, 1);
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
      s.settings = state.settings;
      replaceState(s);
    }
  };
})();
