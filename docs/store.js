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

  // Two dishes. The browser dish is what you see signed out. Each account
  // has its own dish, so signing out puts the bar back where it was.
  var activeKey = GUEST_KEY;
  migrateLegacy();
  var state = readRaw(activeKey);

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
    try { localStorage.setItem(activeKey, JSON.stringify(state)); } catch (e) { /* private mode */ }
  }

  function save() {
    state.syncedAt = Date.now();
    persist();
    window.dispatchEvent(new CustomEvent("slime:progress"));
  }

  function busy(s) {
    if (!s) return false;
    if (s.attempts && s.attempts.length) return true;
    if (s.nodes && Object.keys(s.nodes).length) return true;
    if (s.daily && Object.keys(s.daily).length) return true;
    return false;
  }

  // opts.discard: drop the dish we are leaving (used when the account is deleted).
  function useLedger(key, opts) {
    opts = opts || {};
    if (key === activeKey) return false;
    var theme = state.settings && state.settings.theme;
    if (!opts.discard) persist();
    activeKey = key;
    state = readRaw(key);
    if (theme) {
      state.settings = state.settings || {};
      state.settings.theme = theme;
    }
    window.dispatchEvent(new CustomEvent("slime:progress"));
    if (window.Slime && Slime.ui && Slime.ui.applyTheme) Slime.ui.applyTheme();
    return true;
  }

  function replaceState(s, syncedAt) {
    state = normalize(s);
    state.syncedAt = syncedAt || Date.now();
    persist();
    window.dispatchEvent(new CustomEvent("slime:progress"));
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

  /* -------------------------------------------------------------- attempts */
  function recordAttempt(a) {
    var now = Date.now();
    var q = D.question(a.q);
    var rec = {
      q: a.q, node: q.node, t: now, correct: !!a.correct, hints: a.hints || 0,
      revealed: !!a.revealed, ms: a.ms || 0, given: a.given == null ? "" : String(a.given)
    };
    state.attempts.push(rec);
    if (state.attempts.length > MAX_ATTEMPTS) state.attempts.splice(0, state.attempts.length - MAX_ATTEMPTS);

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

    save();
    return { card: state.cards[a.q], newMistake: newMistake, mistake: state.mistakes[a.q] || null };
  }

  function attemptsFor(nodeId) {
    return state.attempts.filter(function (a) { return a.node === nodeId; });
  }

  function unaided(a) { return a.correct && !a.revealed && a.hints === 0; }

  /* ----------------------------------------------------------------- stage */
  function stage(nodeId) {
    var rec = state.nodes[nodeId] || {};
    var at = attemptsFor(nodeId);
    var i = 0;
    if (rec.visited || rec.lessonDone || at.length) i = 1;
    if (at.length) i = 2;

    if (at.length) {
      var available = D.questionsFor(nodeId).length;
      var need = Math.max(1, Math.min(3, available));
      var distinct = {};
      at.forEach(function (a) { if (unaided(a)) distinct[a.q] = true; });
      var recent = at.slice(-5);
      var rate = recent.filter(unaided).length / recent.length;
      if (Object.keys(distinct).length >= need && rate >= 0.6) i = 3;

      if (i === 3) {
        var first = null;
        at.forEach(function (a) { if (unaided(a) && first === null) first = a.t; });
        var later = at.some(function (a) { return unaided(a) && a.t - first >= 7 * DAY; });
        if (later && unaided(at[at.length - 1])) i = 4;
      }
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
      .filter(function (id) { return D.question(id) && state.cards[id].due <= now; })
      .sort(function (a, b) { return state.cards[a].due - state.cards[b].due; });
  }

  function upcoming(days) {
    var out = [], today = startOfDay(Date.now());
    for (var i = 0; i < days; i++) out.push(0);
    Object.keys(state.cards).forEach(function (id) {
      var d = Math.floor((state.cards[id].due - today) / DAY);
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
      return (r && r.lessonDone) || attemptsFor(n.id).length;
    }).map(function (n) { return n.id; });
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
    pool.sort(function (a, b) {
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
        return m.count * 3 + (m.category ? 0 : 1) + (card && card.due <= Date.now() ? 2 : 0);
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

  // Stable for the calendar day. Resolved questions drop out; the rest stay,
  // so finishing one does not shuffle the other four.
  function repairPack() {
    var key = dayKey(Date.now());
    if (!state.repair || typeof state.repair !== "object" || Array.isArray(state.repair)) state.repair = {};
    if (!state.repair[key]) {
      var built = buildRepairPool();
      state.repair[key] = built.map(function (q) { return q.id; });
      if (built.length) save();
      return built;
    }
    return state.repair[key].map(function (id) { return D.question(id); }).filter(function (q) {
      if (!q) return false;
      var m = state.mistakes[q.id];
      return !m || !m.resolved;
    });
  }

  /* ---------------------------------------------------- school assessments */
  // Match a pasted formative to topics by syllabus code, then by title words.
  function topicHits(text) {
    var hay = String(text || "").toLowerCase();
    if (hay.trim().length < 8) return [];
    var scored = [];
    D.nodes.forEach(function (n) {
      var s = 0;
      var syl = String(n.syllabus || "").toLowerCase();
      if (syl && syl.length >= 2 && hay.indexOf(syl) !== -1) s += 6;
      String(n.title || "").toLowerCase().split(/[^a-z0-9]+/).forEach(function (w) {
        if (w.length > 4 && hay.indexOf(w) !== -1) s += 2;
      });
      (n.tags || []).forEach(function (t) {
        var w = String(t).toLowerCase();
        if (w.length > 3 && hay.indexOf(w) !== -1) s += 2;
      });
      if (s) scored.push({ id: n.id, score: s });
    });
    scored.sort(function (a, b) { return b.score - a.score || a.id.localeCompare(b.id); });
    return scored.slice(0, 6);
  }

  function questionsForHits(hits) {
    var qs = [], seen = {};
    hits.forEach(function (hit) {
      var list = D.questionsFor(hit.id).slice().sort(function (a, b) {
        var ma = state.mistakes[a.id] && !state.mistakes[a.id].resolved ? 0 : 1;
        var mb = state.mistakes[b.id] && !state.mistakes[b.id].resolved ? 0 : 1;
        if (ma !== mb) return ma - mb;
        return a.difficulty - b.difficulty;
      });
      list.slice(0, 3).forEach(function (q) {
        if (!seen[q.id]) { seen[q.id] = true; qs.push(q); }
      });
    });
    return qs.slice(0, 8);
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
      excerpt: String(text).replace(/\s+/g, " ").trim().slice(0, 240)
    };
    if (!Array.isArray(state.assessments)) state.assessments = [];
    state.assessments.unshift(rec);
    state.assessments = state.assessments.slice(0, 12);
    save();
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
      var r = nodeRec(id);
      if (!r.visited) { r.visited = Date.now(); save(); }
    },
    completeLesson: function (id) {
      var r = nodeRec(id);
      r.lessonDone = r.lessonDone || Date.now();
      r.visited = r.visited || r.lessonDone;
      state.lastCompleted = { node: id, t: Date.now() };
      save();
    },
    setConfidence: function (id, v) {
      var r = nodeRec(id);
      r.confidence = v; r.confidenceAt = Date.now();
      save();
    },
    rateLesson: function (id, v) { state.ratings[id] = v; save(); },
    recordAttempt: recordAttempt,
    attemptsFor: attemptsFor,
    stage: stage,
    nodeStats: nodeStats,
    card: function (qid) { return state.cards[qid] || null; },
    due: due,
    upcoming: upcoming,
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
    saveAssessment: saveAssessment,
    assessmentQuestions: assessmentQuestions,
    progressShare: progressShare,
    setMistake: function (qid, patch) {
      var m = state.mistakes[qid];
      if (!m) return;
      Object.keys(patch).forEach(function (k) { m[k] = patch[k]; });
      save();
    },
    setting: function (k, v) {
      if (arguments.length === 1) return state.settings[k];
      state.settings[k] = v;
      if (k === "theme") {
        try { localStorage.setItem("slimeib:theme", v); } catch (e) { /* private mode */ }
      }
      save();
    },
    ledger: function () { return activeKey === GUEST_KEY ? "browser" : "account"; },
    hasWork: function () { return busy(state); },
    guestHasWork: function () { return busy(readRaw(GUEST_KEY)); },
    syncedAt: function () { return state.syncedAt || 0; },
    useLedger: useLedger,
    replace: replaceState,
    readLedger: function (key) { return readRaw(key); },
    guestKey: function () { return GUEST_KEY; },
    exportJSON: function () { return JSON.stringify(state, null, 1); },
    importJSON: function (text) {
      var s = JSON.parse(text);
      if (!s || s.version !== 1 || !Array.isArray(s.attempts)) throw new Error("That file is not a SlimeIB progress export.");
      var b = blank();
      Object.keys(b).forEach(function (k) { if (s[k] === undefined) s[k] = b[k]; });
      state = s; save();
    },
    reset: function () {
      var keep = state.settings;
      state = blank(); state.settings = keep; save();
    }
  };
})();
