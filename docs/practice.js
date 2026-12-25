/* Daily Practice, the question bank and the Mistake Notebook. */
(function () {
  "use strict";

  var Slime = window.Slime;
  var D = Slime.data, S = Slime.store, U = Slime.ui, h = U.h;
  var views = Slime.views = Slime.views || {};

  var TARGET_MIN = 8, MAX_MIN = 10, MAX_Q = 8;

  /* ----------------------------------------------------- session build */
  // One question from each topic in turn, so the counts differ by at most one
  // whenever every topic still has questions left. Within a topic every kind of
  // question comes once before a second one of any kind.
  function pickEven(ids, n) {
    var buckets = ids.map(function (id) {
      return D.mixKinds(shuffle(D.questionsFor(id)));
    }).filter(function (list) { return list.length; });
    var picked = [];
    while (picked.length < n) {
      var live = buckets.filter(function (list) { return list.length; });
      if (!live.length) break;
      shuffle(live).some(function (list) {
        picked.push(list.shift());
        return picked.length >= n;
      });
    }
    return picked;
  }

  // Interleave so consecutive questions come from different topics where
  // possible: switching methods is part of what is being practiced.
  function interleave(qs) {
    var out = [], pool = qs.slice();
    while (pool.length) {
      var prev = out.length ? out[out.length - 1].node : null;
      var i = pool.findIndex(function (q) { return q.node !== prev; });
      out.push(pool.splice(i === -1 ? 0 : i, 1)[0]);
    }
    return out;
  }

  function buildSession(extra) {
    var picked = [], minutes = 0, seen = {};
    function take(q, kind) {
      if (seen[q.id] || picked.length >= MAX_Q || minutes + q.minutes > MAX_MIN) return false;
      seen[q.id] = true; picked.push({ q: q, kind: kind }); minutes += q.minutes;
      return true;
    }
    S.due().forEach(function (id) { if (minutes < TARGET_MIN) take(D.question(id), "review"); });

    // New questions from covered topics, round-robin by topic, easiest first and
    // the kinds not asked yet before the ones that were.
    // The topic that has gone longest without a new question starts, so every
    // topic already met gets its turn.
    var known = {}, lastNew = {};
    S.get().attempts.forEach(function (a) {
      if (!known[a.q]) { known[a.q] = true; lastNew[a.node] = a.t; }
    });
    var byNode = S.covered().sort(function (a, b) {
      return (lastNew[a] || 0) - (lastNew[b] || 0);
    }).map(function (nid) {
      var all = D.questionsFor(nid);
      return D.mixKinds(all.filter(function (q) { return !S.card(q.id); }), all.filter(function (q) { return S.card(q.id); }));
    }).filter(function (l) { return l.length; });
    var round = 0;
    while (minutes < TARGET_MIN && byNode.some(function (l) { return l[round]; })) {
      byNode.forEach(function (l) { if (l[round] && minutes < TARGET_MIN) take(l[round], "new"); });
      round++;
    }

    // "Practice anyway": pull forward the reviews due soonest.
    if (extra && minutes < TARGET_MIN) {
      Object.keys(S.get().cards).sort(function (a, b) { return S.card(a).due - S.card(b).due; })
        .forEach(function (id) { if (minutes < TARGET_MIN && D.question(id)) take(D.question(id), "early"); });
    }
    var order = interleave(picked.map(function (p) { return p.q; }));
    var kinds = {};
    picked.forEach(function (p) { kinds[p.q.id] = p.kind; });
    return { items: order.map(function (q) { return { q: q, kind: kinds[q.id] }; }), minutes: minutes };
  }

  function weekStrip() {
    var days = S.get().daily, today = new Date(), out = h("ol.week", { "aria-label": "Practice this week" });
    var monday = new Date(today); monday.setHours(0, 0, 0, 0);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    var count = 0;
    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach(function (name, i) {
      var d = new Date(monday); d.setDate(monday.getDate() + i);
      var rec = days[S.dayKey(d.getTime())];
      if (rec) count++;
      var future = d > today;
      out.appendChild(h("li" + (rec ? ".on" : "") + (future ? ".future" : "") +
        (S.dayKey(d.getTime()) === S.dayKey(today.getTime()) ? ".today" : ""),
        { title: rec ? rec.n + " questions" : "" },
        h("span.wk-dot", { "aria-hidden": "true" }, rec ? "✓" : ""),
        h("span.wk-day", name), h("span.sr-only", rec ? ": practiced, " + rec.n + " questions" : ": no practice")));
    });
    return h("div.week-wrap", out, h("p.muted.small",
      count ? "Practiced " + U.plural(count, "day") + " this week."
        : "You haven't practiced this week!"));
  }

  /* ---------------------------------------------------------- daily */
  function mountDaily(host, opts) {
    opts = opts || {};
    // Under the home page's own "Daily Practice" heading these are h3s.
    var hx = opts.nested ? "h3" : "h2";
    // A set belongs to its day; yesterday's is not offered again.
    var place = "daily:" + S.dayKey(Date.now());
    var offer = resumeOffer(place, function (qs, d) {
      run(qs.map(function (q, i) { return { q: q, kind: (d.kinds || [])[i] }; }), d);
    }, "set");
    // A finished set is noted with its day in the copy, so the other device
    // knows it too. One answer in a lesson or a test is no finished set.
    function doneToday() { return S.setting("dailyDone") === S.dayKey(Date.now()); }
    function dueLeft() {
      var left = S.due().length;
      return left ? U.plural(left, "more review") + (left === 1 ? " is" : " are") + " due." : "";
    }
    function intro(extra) {
      host.innerHTML = "";
      var s = buildSession(extra);
      var due = s.items.filter(function (i) { return i.kind === "review"; }).length;
      var fresh = s.items.filter(function (i) { return i.kind === "new"; }).length;
      var allDue = S.due().length;
      var card = h("section.panel.daily-intro");
      var more = !extra && !allDue && doneToday() && buildSession(true).items;
      if (more && more.length) {
        var later = S.nextDue();
        card.append(h(hx, "You're all caught up"),
          h("p", "You finished today's set." + (later ? " Your next reviews are due " + U.relTime(later) + "." : "")),
          h("div.actions", buttonTo("More practice", function () { run(more); }, "primary")));
      } else if (!s.items.length) {
        var covered = S.covered().length;
        if (!covered) {
          card.append(h(hx, "Nothing to review yet"),
            h("p", "You haven't answered any questions yet! Start with a lesson:"),
            recList(), h("a.btn", { href: "#/map/all" }, "Explore the maps"));
        } else {
          var next = S.nextDue();
          card.append(h(hx, "You're all caught up"),
            h("p", next ? "Your next reviews are due " + U.relTime(next) + "." :
              "Nothing is scheduled yet."),
            h("div.actions",
              buttonTo("Practice anyway", function () { intro(true); }),
              h("a.btn", { href: "#/questions" }, "Create a practice test")));
        }
      } else {
        card.append(
          h(hx, extra ? "Extra practice" : "Today's set"),
          h("p.daily-sum", h("b", U.plural(s.items.length, "question")), " · about ", h("b", s.minutes + " minutes")),
          h("ul.daily-mix",
            due ? h("li", (allDue > due ? due + " of " : "") + U.plural(allDue > due ? allDue : due, "review") + " due") : null,
            fresh ? h("li", fresh + " new from topics you've covered") : null,
            s.items.length - due - fresh ? h("li", (s.items.length - due - fresh) + " brought forward early") : null,
            h("li", "Mixed across " + U.plural(new Set(s.items.map(function (i) { return i.q.node; })).size, "topic"))),
          buttonTo("Start", function () { run(s.items); }, "primary big"));
      }
      offer.paint();
      card.insertBefore(offer.el, card.firstChild);
      host.append(card, h("section.panel", h(hx, "This week"), weekStrip()));
    }

    function run(items, from) {
      // A set that runs past midnight belongs to the day it was started on.
      var day = from ? place.slice(6) : S.dayKey(Date.now());
      runSession(host, items, {
        againLabel: "Another set",
        onAgain: function () { intro(true); },
        homeHref: opts.homeHref || "#/",
        nested: opts.nested,
        homeLabel: opts.homeLabel || "Back to today",
        onFinish: function (results) {
          if (results.length) S.setting("dailyDone", day);
        },
        after: dueLeft,
        draft: place
      }, from);
    }
    intro(false);
    return offer;
  }

  views.practice = function (view) {
    document.title = "Daily Practice · SlimeIB";
    view.appendChild(h("header.page-head",
      h("h1", { tabindex: "-1" }, "Daily Practice"),
      h("p.lede", "A short set from topics you've already met.")));
    var stage = h("div.daily");
    view.appendChild(stage);
    return { destroy: mountDaily(stage).destroy };
  };

  // The second tap of a double tap lands on whatever was just drawn under the
  // finger. Taps inside the redrawn block count again after a moment; keyboard
  // presses (detail 0) always count.
  function ignoreDoubleTap(host) {
    function stop(e) {
      if (!e.detail) return;
      e.preventDefault();
      e.stopPropagation();
    }
    host.addEventListener("click", stop, true);
    setTimeout(function () { host.removeEventListener("click", stop, true); }, 400);
  }

  Slime.practice = { mountDaily: mountDaily, ignoreDoubleTap: ignoreDoubleTap, draft: draft };

  // What was left open (a running test, pasted or half-typed text, ticked
  // topics) is kept in this tab, for the account it belongs to. draft(place) reads, null as the value clears.
  function draft(place, value) {
    var u = Slime.account && Slime.account.user && Slime.account.user();
    // Before the sign-in library has answered, the open copy already says who is here.
    var key = "slimeib:open:" + (u ? u.id : S.ledgerUser() || "guest") + ":" + place;
    try {
      if (value === undefined) return JSON.parse(sessionStorage.getItem(key) || "null");
      if (value) sessionStorage.setItem(key, JSON.stringify(value));
      else sessionStorage.removeItem(key);
    } catch (e) { /* private mode */ }
    return null;
  }

  // Signing out takes what that account left open with it.
  var lastUser = null;
  document.addEventListener("auth:change", function (e) {
    var id = (e.detail && e.detail.user && e.detail.user.id) || null;
    if (lastUser && id !== lastUser) {
      try {
        Object.keys(sessionStorage).forEach(function (k) {
          if (k.indexOf("slimeib:open:" + lastUser + ":") === 0) sessionStorage.removeItem(k);
        });
      } catch (err) { /* private mode */ }
    }
    lastUser = id;
  });

  // "Go on with your test", repainted when the sign-in arrives after a reload.
  function resumeOffer(place, go, noun) {
    noun = noun || "test";
    var box = h("div.resume-offer");
    function paint() {
      box.innerHTML = "";
      var d = draft(place);
      var qs = d && Array.isArray(d.ids) ? d.ids.map(function (id) { return D.question(id); }) : [];
      if (!qs.length || !qs.every(Boolean)) return;
      box.appendChild(h("p", "You left a " + noun + " at question " + (d.i + 1) + " of " + d.n + "."));
      box.appendChild(buttonTo("Go on with your " + noun, function () {
        d.results = d.results.filter(function (r) { return D.question(r.q); }).map(function (r) {
          return { q: D.question(r.q), correct: r.correct, helped: r.helped || r.hints > 0 };
        });
        go(qs, d);
      }));
    }
    paint();
    document.addEventListener("auth:change", paint);
    return { el: box, paint: paint, destroy: function () { document.removeEventListener("auth:change", paint); } };
  }

  function kindLabel(kind) {
    return kind === "review" ? "Review" : kind === "new" ? "New" : kind === "early" ? "Early review" : "Practice";
  }

  function noteResult(results, r) {
    for (var i = 0; i < results.length; i++) {
      if (results[i].q.id === r.q.id) { results[i] = r; return; }
    }
    results.push(r);
  }

  function finishSession(host, results, opts, skipped) {
    opts = opts || {};
    if (opts.onFinish) opts.onFinish(results);
    var right = results.filter(function (r) { return r.correct && !r.helped; }).length;
    var helped = results.filter(function (r) { return r.correct && r.helped; }).length;
    var missed = results.length - right - helped;
    var after = opts.after ? opts.after() : "";
    var home = h("a.btn.primary", { href: opts.homeHref || "#/questions" }, opts.homeLabel || "Back");
    // On the page it links to, the address does not change, so redraw it here.
    home.addEventListener("click", function (e) {
      if (location.hash !== home.getAttribute("href")) return;
      e.preventDefault();
      Slime.route();
    });
    host.append(h("section.panel.daily-done",
      h(opts.nested ? "h3" : "h2", { tabindex: "-1" }, results.length ? "Session complete" : "Session skipped"),
      h("ul.tally",
        h("li", h("b", String(right)), " correct unaided"),
        h("li", h("b", String(helped)), " correct with hints or after another try"),
        h("li", h("b", String(missed)), " to revisit"),
        skipped ? h("li", h("b", String(skipped)), " skipped") : null),
      missed ? (opts.listBelow ? h("p", "Missed ones are in the list below.") :
        h("p", "Missed ones are in ", h("a", { href: "#/mistakes" }, "Mistakes"), ".")) :
        results.length && !skipped ? h("p", "Nice work.") : null,
      after ? h("p", after) : null,
      h("div.actions",
        home,
        opts.onAgain ? buttonTo(opts.againLabel || "Another set", opts.onAgain) : null)));
    // Home shows this line itself.
    if (!opts.nested && Slime.keepNote) host.append(Slime.keepNote() || "");
    host.querySelector("h2, h3").focus();
  }

  // Shows n questions one after the other. nextItem(results, done) gives the next
  // { q, label, quiz } or null; from is a kept draft to go on with.
  function runSet(host, n, opts, nextItem, from) {
    from = from || {};
    var i = from.i || 0, skipped = from.skipped || 0;
    var results = from.results || [], done = from.done || [];
    function keep(at) {
      if (!opts.draft) return;
      draft(opts.draft, at >= n ? null : {
        ids: opts.ids, kinds: opts.kinds, n: n, i: at, skipped: skipped, done: done, topics: opts.topics,
        results: results.map(function (r) { return { q: r.q.id, correct: r.correct, helped: r.helped }; })
      });
    }
    function show() {
      host.innerHTML = "";
      var item = i < n ? nextItem(results, done, i) : null;
      if (!item) { keep(n); return finishSession(host, results, opts, skipped); }
      keep(i);
      var where = "Question " + (i + 1) + " of " + n;
      var bar = h("div.progress-bar", { role: "progressbar", "aria-label": where, "aria-valuemin": 0, "aria-valuemax": n, "aria-valuenow": i },
        h("span", { style: "width:" + (100 * i / n) + "%" }));
      var next = h("button.btn.primary", { type: "button", hidden: true }, i + 1 < n ? "Next question →" : "Finish");
      var skip = h("button.btn.ghost", { type: "button" }, "Skip");
      var quiz = Slime.quiz.render(item.q, Object.assign({
        showNode: true,
        onAttempt: function (r) {
          noteResult(results, r);
          if (done.indexOf(item.q.id) === -1) done.push(item.q.id);
          keep(i + 1);
          next.hidden = false; skip.hidden = true;
        }
      }, item.quiz));
      next.addEventListener("click", function () { i++; show(); ignoreDoubleTap(host); });
      skip.addEventListener("click", function () {
        i++; skipped++; done.push(item.q.id);
        draft("answer:" + item.q.id, null);
        show(); ignoreDoubleTap(host);
      });
      var head = h("div.session-head", h("span", where), h("span.muted", item.label));
      host.append(head);
      if (i === 0 && opts.note) host.append(h("p.muted.small", opts.note));
      host.append(bar, h("section.panel", quiz), h("div.actions.session-actions", skip, next));
      // Read the question first: the focus must not pull the page to the answers.
      quiz.focusFirst({ preventScroll: true });
      head.scrollIntoView({ block: "start" });
    }
    show();
  }

  function runSession(host, items, opts, from) {
    opts = opts || {};
    opts.ids = items.map(function (it) { return it.q.id; });
    opts.kinds = items.map(function (it) { return it.kind; });
    runSet(host, items.length, opts, function (results, done, i) {
      return { q: items[i].q, label: kindLabel(items[i].kind) };
    }, from);
  }

  // Five (or fewer) questions from a pool. A miss pulls the next one toward
  // the same topic and skill; a clean answer moves to a different topic.
  // opts.spread: every topic of the pool gets a question before any gets two.
  function runAdaptive(host, pool, opts, from) {
    opts = opts || {};
    opts.ids = pool.map(function (q) { return q.id; });
    var n = from ? from.n : Math.min(opts.count || 5, pool.length);
    function rank(q, last, met) {
      var m = S.get().mistakes[q.id];
      var s = m && !m.resolved ? (m.count || 1) * 3 : 1;
      // Of a topic, a kind that was asked in this set waits, an open mistake does not.
      if (opts.spread && met[D.kind(q.id)] && s === 1) s -= 1000;
      var card = S.card(q.id);
      if (card && S.isDue(card)) s += 2;
      if (opts.spread && !met[q.node]) s += 10000;
      if (!last) return s;
      if (!last.correct) {
        if (q.node === last.q.node) s += 6;
        if (q.skill === last.q.skill) s += 2;
        if (q.difficulty <= last.q.difficulty) s += 2;
      } else if (!last.helped) {
        if (q.node !== last.q.node) s += 4;
        if (q.difficulty >= last.q.difficulty) s += 1;
      } else if (q.node !== last.q.node) s += 2;
      return s;
    }
    runSet(host, n, opts, function (results, done) {
      var best = null, bestS = -Infinity, met = {};
      done.forEach(function (id) { if (D.question(id)) met[D.question(id).node] = met[D.kind(id)] = true; });
      pool.forEach(function (q) {
        if (done.indexOf(q.id) !== -1) return;
        var s = rank(q, results[results.length - 1], met);
        if (s > bestS) { bestS = s; best = q; }
      });
      return best && { q: best, label: opts.kindLabel || "From your mistakes", quiz: { assist: true } };
    }, from);
  }

  function buttonTo(label, fn, cls) {
    var b = h("button.btn" + (cls ? "." + cls.split(" ").join(".") : ""), { type: "button" }, label);
    b.addEventListener("click", fn);
    return b;
  }

  function recList() {
    return h("ul.rec-list", S.recommend(3).map(function (r) {
      return h("li.subj-" + r.node.subject,
        h("a", { href: "#/topic/" + r.node.id },
          U.glyph(r.node.subject, 11), " ",
          h("strong", r.node.title + ":"), " ",
          h("span.why", r.why)));
    }));
  }
  views.recList = recList;

  /* ---------------------------------------------------- question rows */
  function status(q) {
    var a = S.lastAttempt(q.id);
    if (!a) return { key: "new", label: "Not tried" };
    if (a.correct && !a.revealed && a.same) return { key: "helped", label: "Counted as right" };
    if (a.correct && !a.revealed && a.hints) return { key: "helped", label: "Correct with hints" };
    if (a.correct && !a.revealed && a.retry) return { key: "helped", label: "Correct after another try" };
    if (a.correct && !a.revealed) return { key: "right", label: "✓ Correct" };
    return { key: "wrong", label: "✗ Missed last time" };
  }

  function questionRow(q, opts) {
    opts = opts || {};
    var n = D.node(q.node), mark = h("span");
    function paintMark() {
      var st = status(q);
      mark.className = "qstatus qs-" + st.key;
      mark.textContent = st.label;
    }
    paintMark();
    var body = h("div.qrow-body", { hidden: true });
    var toggle = h("button.qrow-head", { type: "button", "aria-expanded": "false" },
      h("span.qrow-prompt", { html: D.textOf(q.prompt) }),
      h("span.qrow-meta",
        U.subjectPill(n.subject, n.title), U.diffDots(q.difficulty),
        h("span", Slime.quiz.SKILL_LABEL[q.skill]), h("span", "~" + q.minutes + " min"),
        h("span", q.syllabus), mark));
    toggle.addEventListener("click", function () {
      var open = body.hidden;
      body.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      if (open && !body.firstChild) {
        var quiz = Slime.quiz.render(q, { showMeta: false, onAttempt: function (r) {
          paintMark();
          if (opts.onAttempt) opts.onAttempt(r);
        } });
        body.appendChild(quiz);
        quiz.focusFirst();
      }
    });
    return h("li.qrow.subj-" + n.subject, toggle, body);
  }
  views.questionRow = questionRow;

  /* ----------------------------------------------------------- bank */
  function shuffle(arr) {
    var a = arr.slice(), i, j, t;
    for (i = a.length - 1; i > 0; i--) {
      j = Math.floor(Math.random() * (i + 1));
      t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function poolForTopics(ids) {
    var pool = [], seen = {};
    ids.forEach(function (id) {
      D.questionsFor(id).forEach(function (q) {
        if (!seen[q.id]) { seen[q.id] = true; pool.push(q); }
      });
    });
    return pool;
  }

  views.questions = function (view, params) {
    document.title = "Question Bank · SlimeIB";
    var selected = {};
    var filter = { q: "", subject: "" };
    var countVal = 5;
    // A reload or Back brings the ticks back; a new link to a topic starts afresh.
    var kept = (!params.node && !params.subject || (history.state && history.state.spot)) && draft("questions-picks");
    if (kept) {
      kept.ids.forEach(function (id) { if (D.node(id)) selected[id] = true; });
      filter = { q: kept.q, subject: kept.subject };
      countVal = kept.n;
    } else {
      if (params.node && D.node(params.node)) selected[params.node] = true;
      if (params.subject && D.subject(params.subject)) filter.subject = params.subject;
    }
    function keepPicks() {
      var ids = selectedIds();
      draft("questions-picks", ids.length || filter.q || filter.subject || params.node || params.subject ?
        { ids: ids, q: filter.q, subject: filter.subject, n: countVal } : null);
    }

    view.appendChild(h("header.page-head",
      h("h1", { tabindex: "-1" }, "Question Bank"),
      h("p.lede", "Create your own practice test!")));

    var stage = h("div.bank-stage");
    view.appendChild(stage);
    var testOpts = {
      againLabel: "Build another",
      onAgain: function () { showBuilder(); },
      homeHref: "#/questions",
      homeLabel: "Back to builder",
      onFinish: function () { draft("questions-picks", null); },
      draft: "questions"
    };
    var offer = resumeOffer("questions", function (qs, d) {
      runSession(stage, qs.map(function (q) { return { q: q, kind: "bank" }; }), testOpts, d);
    });
    showBuilder(true);

    function selectedIds() {
      return Object.keys(selected).filter(function (id) { return selected[id] && D.questionsFor(id).length; });
    }

    function showBuilder(first) {
      stage.innerHTML = "";
      if (first) stage.appendChild(offer.el);
      var search = h("input.bank-search", {
        type: "search", placeholder: "Search topics…", value: filter.q,
        "aria-label": "Search topics"
      });
      var subjBar = h("div.bank-subj-filters", { role: "group", "aria-label": "Filter by subject" });
      function subjChip(id, label) {
        var b = h("button.bank-subj" + (id ? ".subj-" + id : "") + (filter.subject === id ? ".is-on" : ""),
          { type: "button", "aria-pressed": filter.subject === id ? "true" : "false" },
          id ? U.glyph(id, 11) : null, id ? " " + label : label);
        b.addEventListener("click", function () {
          filter.subject = filter.subject === id ? "" : id;
          paintTopics();
          paintChips();
          keepPicks();
        });
        return b;
      }
      function paintChips() {
        subjBar.innerHTML = "";
        subjBar.append(
          subjChip("", "All"),
          subjChip("math", "Math"),
          subjChip("physics", "Physics"),
          subjChip("chemistry", "Chemistry"));
      }
      paintChips();

      var topics = h("div.topic-picks.by-subject");
      var emptyNote = h("p.bank-empty", { hidden: true }, "No topics match.");

      function paintTopics() {
        topics.innerHTML = "";
        var q = D.fold(filter.q).trim();
        var shown = 0;
        D.subjects.forEach(function (s) {
          if (filter.subject && s.id !== filter.subject) return;
          var nodes = D.nodesOf(s.id).filter(function (n) {
            if (!q) return true;
            return n.title.toLowerCase().indexOf(q) !== -1 ||
              (n.syllabus || "").toLowerCase().indexOf(q) !== -1 ||
              (n.summary || "").toLowerCase().indexOf(q) !== -1;
          });
          if (!nodes.length) return;
          shown += nodes.length;
          var group = h("fieldset.topic-group.subj-" + s.id,
            h("legend", U.glyph(s.id, 12), " " + s.short));
          nodes.forEach(function (n) {
            var nQ = D.questionsFor(n.id).length;
            var ready = nQ > 0;
            var box = h("input", {
              type: "checkbox", id: "tq-" + n.id,
              checked: selected[n.id] ? true : null,
              disabled: ready ? null : true
            });
            box.addEventListener("change", function () {
              selected[n.id] = box.checked;
              paintChosen();
              updateMeta();
            });
            group.appendChild(h("label.topic-check" + (ready ? "" : ".is-soon"),
              box, h("span", n.title),
              h("span.count-soft", ready ? String(nQ) : "soon")));
          });
          topics.appendChild(group);
        });
        emptyNote.hidden = shown > 0;
      }

      // The chosen topics stay named here, also when their tick is out of sight.
      var chosen = h("div.chips.bank-chosen", { role: "group", "aria-label": "Chosen topics" });
      function paintChosen() {
        chosen.innerHTML = "";
        selectedIds().forEach(function (id) {
          var name = D.node(id).title;
          var b = h("button.chip", { type: "button", "aria-label": "Remove " + name }, name + " ×");
          b.addEventListener("click", function () {
            selected[id] = false;
            var box = document.getElementById("tq-" + id);
            if (box) box.checked = false;
            paintChosen();
            updateMeta();
            (chosen.querySelector("button") || search).focus();
          });
          chosen.appendChild(b);
        });
      }

      var countReadout = h("span.stepper-val", { id: "bank-n", "aria-live": "polite" }, String(countVal));
      var dec = h("button.stepper-btn", { type: "button", "aria-label": "Fewer questions" }, "−");
      var inc = h("button.stepper-btn", { type: "button", "aria-label": "More questions" }, "+");
      var stepper = h("div.num-stepper", countReadout, h("div.stepper-btns", dec, inc));
      var avail = h("p.bank-avail", { role: "status", "aria-live": "polite" });
      var start = h("button.btn.primary.big", { type: "button" }, "Start test");
      var err = h("p.bank-err", { role: "alert", hidden: true });

      function clampCount(max) {
        if (max > 0) countVal = Math.max(1, Math.min(countVal, max));
        countReadout.textContent = String(countVal);
      }

      function updateMeta() {
        var pool = poolForTopics(selectedIds());
        var max = pool.length;
        clampCount(max);
        avail.textContent = max
          ? U.plural(max, "question") + " available across " + U.plural(selectedIds().length, "topic")
          : "Pick a topic that has questions.";
        start.disabled = !max;
        dec.disabled = countVal <= 1;
        inc.disabled = !max || countVal >= max;
        err.hidden = true;
        keepPicks();
      }

      dec.addEventListener("click", function () { countVal--; updateMeta(); });
      inc.addEventListener("click", function () { countVal++; updateMeta(); });
      search.addEventListener("input", function () {
        filter.q = search.value;
        paintTopics();
        keepPicks();
      });
      start.addEventListener("click", function () {
        var pool = poolForTopics(selectedIds());
        var n = Math.max(1, Math.min(countVal, pool.length));
        if (!pool.length) {
          err.hidden = false;
          err.textContent = "Pick a topic that has questions.";
          return;
        }
        var items = interleave(pickEven(selectedIds(), n)).map(function (q) {
          return { q: q, kind: "bank" };
        });
        runSession(stage, items, testOpts);
      });

      stage.appendChild(h("section.panel.bank-builder",
        h("h2", "Topics"),
        h("div.bank-filters", search, subjBar),
        topics,
        emptyNote,
        h("div.bank-count",
          h("span", "Questions"),
          stepper),
        chosen,
        avail,
        err,
        h("div.actions", start)));
      paintTopics();
      paintChosen();
      updateMeta();
      // Coming from a topic on the map: bring its tick into the list box.
      var tick = first && params.node && document.getElementById("tq-" + params.node);
      if (tick) topics.scrollTop += tick.getBoundingClientRect().top - topics.getBoundingClientRect().top - 40;
    }
    return { destroy: offer.destroy };
  };

  /* ------------------------------------------------------- mistakes */
  function adaptiveOpts() {
    return {
      count: 5,
      listBelow: true,
      homeHref: "#/mistakes",
      homeLabel: "Back to the notebook"
    };
  }

  views.mistakes = function (view) {
    document.title = "Mistakes · SlimeIB";
    var f = { category: "", subject: "", resolved: false };
    view.appendChild(h("header.page-head",
      h("h1", { tabindex: "-1" }, "Mistakes")));

    var repairHost = h("div.repair-mount");
    var assessHost = h("div.assess-mount");
    function mistakeOpts(host) {
      var opts = adaptiveOpts();
      // The set just finished stays on the screen; everything else catches up.
      opts.onFinish = function () {
        if (host !== repairHost) paintRepair();
        paint();
      };
      return opts;
    }
    // "Mistakes" links in a question point to this page: go to the list instead.
    [repairHost, assessHost].forEach(function (host) {
      host.addEventListener("click", function (e) {
        var a = e.target.closest && e.target.closest("a[href='#/mistakes']");
        if (!a || e.defaultPrevented) return;
        e.preventDefault();
        paint();
        summaryHost.scrollIntoView({ block: "start" });
      });
    });
    function startRepair(pool, from) {
      var opts = mistakeOpts(repairHost);
      opts.draft = repairPlace;
      runAdaptive(repairHost, pool, opts, from);
    }
    var repairPlace = "repair:" + S.dayKey(Date.now());
    var repairOffer = resumeOffer(repairPlace, startRepair, "set");
    function paintRepair() {
      repairHost.innerHTML = "";
      var open = S.mistakes().filter(function (m) { return !m.resolved; });
      var pool = S.repairPack();
      var card = h("section.panel.repair-panel");
      if (!open.length || !pool.length) {
        card.append(
          h("h2", "Today's five"),
          h("p", S.repairDone() ? "Done for today." : "Nothing yet."));
      } else {
        var n = Math.min(5, pool.length);
        card.append(
          h("h2", "Today's five"),
          h("p.daily-sum", h("b", U.plural(n, "question"))),
          buttonTo("Start", function () {
            startRepair(pool);
          }, "primary big"));
      }
      repairOffer.paint();
      card.insertBefore(repairOffer.el, card.firstChild);
      repairHost.appendChild(card);
    }
    // topics: the ids found in the test. Each gets a question, up to six a set.
    function startTargeted(host, questions, topics, from) {
      if (!questions.length) return;
      var opts = mistakeOpts(host);
      opts.kindLabel = "From your assessment";
      opts.spread = true;
      opts.draft = "assessment";
      opts.topics = topics;
      opts.count = Math.max(5, Math.min(6, topics.length));
      var names = topics.map(function (id) { return D.node(id) && D.node(id).title; }).filter(Boolean);
      opts.note = "Topics found: " + names.join(", ") + "." +
        (names.length > 6 ? " This set asks about six of them. Start it again from the list for the others." : "");
      runAdaptive(host, questions, opts, from);
    }
    var offer = resumeOffer("assessment", function (qs, d) {
      startTargeted(assessHost, qs, d.topics || [], d);
    });
    function paintAssess() {
      assessHost.innerHTML = "";
      var title = h("input.assess-title", { type: "text", maxlength: "80", placeholder: "Name", "aria-label": "Assessment name" });
      var box = h("textarea.assess-text", { rows: "6", placeholder: "Paste the questions.", "aria-label": "Assessment text" });
      var file = h("input", { type: "file", accept: ".txt,.md,.csv,text/plain", hidden: true });
      var err = h("p.bank-err", { role: "alert", hidden: true });
      var typed = draft("assessment-text");
      if (typed) { title.value = typed.title || ""; box.value = typed.text || ""; }
      function keepTyped() {
        draft("assessment-text", title.value || box.value ? { title: title.value, text: box.value.slice(0, 20000) } : null);
      }
      title.addEventListener("input", keepTyped);
      box.addEventListener("input", keepTyped);
      function go(text, name) {
        err.hidden = true;
        var pack = S.saveAssessment(text, name || title.value);
        if (!pack.questions.length) {
          err.hidden = false;
          err.textContent = "Nothing matched. Include a syllabus code or a topic name.";
          return;
        }
        draft("assessment-text", null);
        startTargeted(assessHost, pack.questions, pack.assessment.nodes);
      }
      file.addEventListener("change", function () {
        var f = file.files && file.files[0];
        if (!f) return;
        if (f.size > 200000) {
          err.hidden = false;
          err.textContent = "File is too long. Paste the questions instead.";
          return;
        }
        f.text().then(function (t) {
          if (!t || t.indexOf("\u0000") !== -1) {
            err.hidden = false;
            err.textContent = "Not a text file. Paste the questions instead.";
            return;
          }
          if (!title.value) title.value = f.name.replace(/\.[^.]+$/, "").slice(0, 80);
          box.value = t.slice(0, 20000);
          go(box.value, title.value);
        });
      });
      var past = (S.get().assessments || []).slice(0, 5);
      assessHost.appendChild(h("section.panel",
        h("h2", "Assessment"),
        offer.el,
        h("p", "Paste questions or upload a text file."),
        title,
        box,
        h("div.actions",
          h("button.btn.primary", { type: "button", onclick: function () { go(box.value, title.value); } }, "Build practice from this"),
          h("button.btn", { type: "button", onclick: function () { file.click(); } }, "Upload a text file"),
          file),
        err,
        past.length ? h("ul.assess-past", past.map(function (a) {
          return h("li",
            h("button.linkish", { type: "button", onclick: function () {
              startTargeted(assessHost, S.assessmentQuestions(a), a.nodes || []);
            } }, a.title),
            h("span.muted.small", " · " + new Date(a.at).toLocaleDateString()));
        })) : null));
    }
    paintRepair();
    paintAssess();
    view.append(repairHost, assessHost);

    var summaryHost = h("div.mistake-summary");
    var catSel = h("select", { "aria-label": "Mistake type" }, h("option", { value: "" }, "All mistake types"),
      h("option", { value: "none" }, "Not labeled yet"),
      S.MISTAKE_TYPES.map(function (t) { return h("option", { value: t.key }, t.label); }));
    var subjSel = h("select", { "aria-label": "Subject" }, h("option", { value: "" }, "All Subjects"),
      D.subjects.map(function (s) { return h("option", { value: s.id }, s.short); }));
    var resolvedBox = h("input", { type: "checkbox", id: "show-resolved" });
    catSel.addEventListener("change", function () { f.category = catSel.value; paint(); });
    subjSel.addEventListener("change", function () { f.subject = subjSel.value; paint(); });
    resolvedBox.addEventListener("change", function () { f.resolved = resolvedBox.checked; paint(); });
    var list = h("div.mistakes");
    view.append(summaryHost, h("div.filter-bar", catSel, subjSel,
      h("label.check", resolvedBox, " Show resolved")), list);

    // Notes still to be saved: a moment after the last key, at once on leaving
    // the box, the page or the site.
    var unsaved = {}, unsavedIn = null, noteTimer = null;
    function saveNotes() {
      clearTimeout(noteTimer);
      if (S.get() === unsavedIn) {
        Object.keys(unsaved).forEach(function (id) { S.setMistake(id, { note: unsaved[id] }); });
      }
      unsaved = {};
    }
    window.addEventListener("pagehide", saveNotes);

    // The entries on the page, by question id, so an answer can update one of
    // them without closing the question that is open in it.
    var entries = {};
    function answered() {
      paintSummary();
      Object.keys(entries).forEach(function (id) { entries[id].paintHead(); });
      S.mistakes().filter(matches).forEach(function (m) {
        if (!entries[m.q]) list.appendChild(entry(m));
      });
    }

    function entry(m) {
      var q = D.question(m.q), n = D.node(m.node);
      var slot = h("div.m-slot");
      var cat = h("select", { "aria-label": "What went wrong?" }, h("option", { value: "" }, "What went wrong?"),
        S.MISTAKE_TYPES.map(function (t) { return h("option", { value: t.key, selected: m.category === t.key ? true : null }, t.label); }));
      cat.addEventListener("change", function () { S.setMistake(m.q, { category: cat.value || null }); paintSummary(); });
      var note = h("textarea", { rows: 2, placeholder: "Note", "aria-label": "Note" });
      note.value = m.note || "";
      note.addEventListener("input", function () {
        unsaved[m.q] = note.value; unsavedIn = S.get();
        clearTimeout(noteTimer);
        noteTimer = setTimeout(saveNotes, 400);
      });
      note.addEventListener("change", saveNotes);

      var retry = buttonTo("Retry", function () {
        slot.innerHTML = "";
        var quiz = Slime.quiz.render(q, { showMeta: false, onAttempt: answered });
        slot.appendChild(quiz); quiz.focusFirst();
      }, "primary");
      // Chosen at the press, so each press brings another question.
      var simBtn = S.similarQuestion(q) ? buttonTo("Similar question", function () {
        slot.innerHTML = "";
        var quiz = Slime.quiz.render(S.similarQuestion(q), { onAttempt: answered });
        slot.append(h("p.muted.small", "Same topic."), quiz);
        quiz.focusFirst();
      }) : null;

      var state = h("span"), given = h("p.m-given");
      var el = h("article.panel.mistake",
        h("div.m-head", U.subjectPill(n.subject, n.title), U.diffDots(q.difficulty), state),
        h("div.quiz-prompt", { html: q.prompt }),
        given,
        h("div.m-tools", cat, note),
        h("div.actions", retry, simBtn, D.lesson(n.id) ? h("a.btn.ghost", { href: "#/topic/" + n.id }, "Open lesson") : null),
        slot);
      function paintHead() {
        var now = S.get().mistakes[m.q] || m;
        el.classList.toggle("is-resolved", !!now.resolved);
        state.className = now.resolved ? "badge badge-ok" : "muted small";
        state.textContent = now.resolved ? "✓ Resolved" :
          "Missed " + U.plural(now.count, "time") + " · last " + new Date(now.t).toLocaleDateString();
        given.innerHTML = "";
        if (now.given) given.append("Your answer: ", h("b", now.given));
        else given.append("You revealed the solution.");
      }
      paintHead();
      entries[m.q] = { paintHead: paintHead };
      return el;
    }

    function paintSummary() {
      var open = S.mistakes().filter(function (m) { return !m.resolved; });
      summaryHost.innerHTML = "";
      if (!S.mistakes().length) return;
      var counts = {};
      open.forEach(function (m) { var k = m.category || "none"; counts[k] = (counts[k] || 0) + 1; });
      var max = Math.max.apply(null, [1].concat(Object.keys(counts).map(function (k) { return counts[k]; })));
      summaryHost.appendChild(h("section.panel",
        h("h2", U.plural(open.length, "open mistake")),
        open.length ? h("ul.bars", S.MISTAKE_TYPES.concat([{ key: "none", label: "Not labeled yet" }]).filter(function (t) { return counts[t.key]; })
          .map(function (t) {
            return h("li", h("span.bar-label", t.label),
              h("span.bar", h("span", { style: "width:" + (100 * counts[t.key] / max) + "%" })), h("b", String(counts[t.key])));
          })) : h("p", "Everything is resolved. 🎉")));
    }

    function matches(m) {
      if (!f.resolved && m.resolved) return false;
      if (f.subject && D.node(m.node).subject !== f.subject) return false;
      if (f.category === "none" && m.category) return false;
      if (f.category && f.category !== "none" && m.category !== f.category) return false;
      return true;
    }

    function paint() {
      saveNotes();
      paintSummary();
      list.innerHTML = "";
      entries = {};
      var all = S.mistakes();
      var ms = all.filter(matches);
      if (!all.length) {
        list.appendChild(h("section.panel.empty-state", h("h2", "No mistakes yet"),
          h("p", "Wow. Real impressive."),
          h("a.btn", { href: "#/practice" }, "Go to Daily Practice")));
        return;
      }
      if (!ms.length) list.appendChild(h("p.empty", "Nothing matches these filters."));
      ms.forEach(function (m) { list.appendChild(entry(m)); });
    }
    paint();
    return { destroy: function () {
      saveNotes();
      window.removeEventListener("pagehide", saveNotes);
      offer.destroy();
      repairOffer.destroy();
    } };
  };
})();
