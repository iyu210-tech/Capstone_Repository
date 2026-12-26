/* Home, the map page, search, progress and the not-found page. */
(function () {
  "use strict";

  var Slime = window.Slime;
  var D = Slime.data, S = Slime.store, U = Slime.ui, h = U.h;
  var views = Slime.views = Slime.views || {};

  function slimeLegend() {
    return h("ul.slime-legend",
      h("li", h("i.swatch.swatch-slimed"), " Done"),
      h("li", h("i.swatch.swatch-working"), " Started"));
  }

  function slimeProgressPanel() {
    var c = S.counts();
    var pct = c.total ? Math.round(100 * c.slimed / c.total) : 0;
    var wSlimed = c.total ? (100 * c.slimed / c.total) : 0;
    var wWorking = c.total ? (100 * c.working / c.total) : 0;
    var shift = null;
    if (S.ledger() === "account" && !S.hasWork() && S.guestHasWork()) {
      shift = h("p.slime-shift", "Nothing on this account. ",
        h("a", { href: "#/profile" }, "Browser copy"));
    }
    var fresh = c.slimed === 0 && c.working === 0;
    return h("section.panel.slime-progress",
      h("div.slime-progress-head",
        h("h2", "All subjects"),
        h("p.slime-pct", h("b", pct + "%"), " done")),
      h("div.slime-bar", {
        role: "img",
        "aria-label":
          U.plural(c.slimed, "topic") + " done, " +
          U.plural(c.working, "topic") + " started, " +
          U.plural(c.idle, "topic") + " not started."
      },
        wSlimed ? h("span.seg-slimed", { style: "width:" + wSlimed + "%" }) : null,
        wWorking ? h("span.seg-working", { style: "width:" + wWorking + "%" }) : null),
      fresh ? null : slimeLegend(),
      shift);
  }

  // Until the account's progress is here, "0% done" would not be true.
  function waitingPanel() {
    return h("section.panel.slime-progress",
      h("h2", "All subjects"),
      h("p", Slime.account && Slime.account.failed() ? "Your progress could not be loaded yet." : "Loading your progress…"));
  }

  // For visitors: where their work is kept, and how to keep it longer.
  Slime.keepNote = function () {
    if (S.ledger() !== "browser" || !S.hasWork()) return null;
    return h("p.keep-note", "Saved only in this browser. Safari deletes it after 7 days without a visit. ",
      h("button.linkish", { type: "button", onclick: function () { if (Slime.signIn) Slime.signIn(); } }, "Sign in"),
      " and press Pour this browser in on your lanyard, or ",
      h("a", { href: "#/progress" }, "export your progress"), ".");
  };

  function nextLessonPanel() {
    var rec = S.recommend(1)[0];
    if (!rec) {
      return h("section.panel.next-lesson",
        h("h2", "Next lesson"),
        h("p", "Every lesson is marked complete."));
    }
    return h("section.panel.next-lesson",
      h("h2", "Next lesson"),
      h("p.next-lesson-title",
        h("a", { href: "#/topic/" + rec.node.id },
          U.glyph(rec.node.subject, 11), " ", rec.node.title)),
      h("p.next-lesson-why", rec.why),
      h("a.btn.primary", { href: "#/topic/" + rec.node.id }, "Open lesson"));
  }

  /* ----------------------------------------------------------- home */
  views.home = function (view) {
    document.title = "SlimeIB";
    view.appendChild(h("header.page-head.home-head",
      h("img.home-mark", { src: "logo.png", alt: "", width: 56, height: 56 }),
      h("div",
        h("h1.home-title", { tabindex: "-1" },
          h("span.home-slime", "Slime"), "IB"),
        h("p.lede.home-lede", "Interactive lessons, practice and spaced review for IB Math AA HL, Physics HL and Chemistry HL."))));

    // The first part of the page. An answer changes it; the running set below
    // is left alone.
    function topPart() {
      var parts = S.held() && !S.hasWork() ? [waitingPanel()] : [slimeProgressPanel(), nextLessonPanel()];
      var keep = Slime.keepNote();
      return keep ? parts.concat(keep) : parts;
    }
    var top = topPart();
    top.forEach(function (el) { view.appendChild(el); });
    function repaint() {
      var next = topPart();
      next.forEach(function (el) { view.insertBefore(el, top[0]); });
      top.forEach(function (el) { el.remove(); });
      top = next;
    }
    window.addEventListener("slime:progress", repaint);

    var dailyHost = h("div.daily.home-daily");
    view.appendChild(h("section.home-daily-wrap",
      h("h2.section-title", "Daily Practice"),
      dailyHost));
    var daily = Slime.practice && Slime.practice.mountDaily ? Slime.practice.mountDaily(dailyHost, { homeHref: "#/", nested: true }) : null;
    return { destroy: function () { window.removeEventListener("slime:progress", repaint); if (daily) daily.destroy(); } };
  };

  /* ------------------------------------------------------------ map */
  views.map = function (view, subject, params) {
    if (subject !== "all" && !D.subject(subject)) return views.missing(view, "#/map/" + subject);
    S.setting("lastMap", subject);
    var name = subject === "all" ? "All Subjects" : D.subject(subject).name;
    document.title = name + " map · SlimeIB";
    var tabs = h("nav.subject-tabs", { "aria-label": "Choose a map" });
    D.subjects.map(function (s) { return [s.id, s.short]; }).concat([["all", "All Subjects"]]).forEach(function (t) {
      tabs.appendChild(h("a.subj-tab" + (t[0] !== "all" ? ".subj-" + t[0] : ""),
        { href: "#/map/" + t[0], "aria-current": t[0] === subject ? "page" : null },
        t[0] !== "all" ? U.glyph(t[0], 12) : null, " " + t[1]));
    });
    view.append(
      h("header.page-head.map-head", h("h1", { tabindex: "-1" }, name)),
      tabs);
    var host = h("div.map-host");
    view.appendChild(host);
    var m = Slime.map.render(host, { subject: subject, focus: params.node, justDone: params.done === "1" });
    if (params.done === "1") U.toast("Lesson complete. The highlighted topics are where it leads.");
    return m;
  };

  /* ---------------------------------------------------------- search */
  views.search = function (view, params) {
    document.title = "Search · SlimeIB";
    var f = { q: params.q || "", subject: D.subject(params.subject) ? params.subject : "", cluster: "", difficulty: "", syllabus: "", spec: "" };
    var input = h("input.big-search", { type: "search", value: f.q, placeholder: "Search topics, lessons and questions. Try “half-life” or “why does heating speed up a reaction”", "aria-label": "Search" });
    view.appendChild(h("header.page-head", h("h1", { tabindex: "-1" }, "Search"), input));

    var subjSel = h("select", { "aria-label": "Subject" }, h("option", { value: "" }, "All Subjects"),
      D.subjects.map(function (s) { return h("option", { value: s.id, selected: f.subject === s.id ? true : null }, s.short); }));
    var clusterSel = h("select", { "aria-label": "Syllabus theme" });
    function paintClusters() {
      clusterSel.innerHTML = "";
      clusterSel.appendChild(h("option", { value: "" }, "Any theme"));
      D.subjects.filter(function (s) { return !f.subject || s.id === f.subject; }).forEach(function (s) {
        s.clusters.forEach(function (c) { clusterSel.appendChild(h("option", { value: s.id + "/" + c.id }, c.name)); });
      });
    }
    paintClusters();
    var diffSel = h("select", { "aria-label": "Difficulty" }, h("option", { value: "" }, "Any difficulty"),
      h("option", { value: "1" }, "Foundation"), h("option", { value: "2" }, "Standard"),
      h("option", { value: "3" }, "Demanding"), h("option", { value: "4" }, "Hardest"));
    // Only worth showing once some topic is outside the current syllabus.
    var hasSpecs = D.nodes.some(function (n) { return n.spec && n.spec !== "current"; });
    var specSel = h("select", { "aria-label": "Syllabus version" }, h("option", { value: "" }, "All content"),
      h("option", { value: "current" }, "Current syllabus"), h("option", { value: "extension" }, "Extension"));
    var syl = h("input", { type: "search", placeholder: "Syllabus ref, e.g. R2.2", "aria-label": "Syllabus reference" });
    view.appendChild(h("div.filter-bar", subjSel, clusterSel, diffSel, hasSpecs ? specSel : null, syl));
    // The filters are in the address, so Back brings them back. An unknown
    // value falls back to the first choice.
    [[clusterSel, params.theme], [diffSel, params.difficulty], [specSel, hasSpecs && params.version]].forEach(function (p) {
      p[0].value = p[1] || "";
      if (p[0].selectedIndex < 0) p[0].value = "";
    });
    syl.value = params.ref || "";

    var results = h("div.search-results", { "aria-live": "polite" });
    view.appendChild(results);

    // Long lists show 30 results at a time, with a button for the next 30, so
    // every result the heading counts can be reached.
    function paged(list, items, row) {
      var shown = 0;
      var more = h("button.btn.search-more", { type: "button" }, "Show more");
      function next() {
        var first = null;
        items.slice(shown, shown + 30).forEach(function (it) {
          var li = row(it);
          first = first || li;
          list.appendChild(li);
        });
        shown = Math.min(items.length, shown + 30);
        more.hidden = shown >= items.length;
        return first;
      }
      more.addEventListener("click", function () {
        var first = next(), target = first && first.querySelector("a, button");
        if (target) target.focus();
      });
      next();
      return more;
    }

    function paint() {
      var cl = clusterSel.value.split("/");
      var filt = { q: D.usableQuery(f.q) ? f.q : "", subject: f.subject || (cl[0] || ""), cluster: cl[1] || "", difficulty: diffSel.value, syllabus: syl.value.trim(), spec: specSel.value };
      var any = filt.q || filt.subject || filt.cluster || filt.difficulty || filt.syllabus || filt.spec;
      results.innerHTML = "";
      if (!any) { saveAddress(); results.appendChild(h("p.muted", "Type a word or a question, or pick a filter.")); return; }
      var nodes = D.searchNodes(filt), qs = D.searchQuestions(filt);
      results.appendChild(h("h2.section-title", U.plural(nodes.length, "topic")));
      var ul = h("ul.topic-results");
      var moreTopics = paged(ul, nodes, function (n) {
        return h("li", h("a.topic-result.subj-" + n.subject, { href: "#/topic/" + n.id },
          h("span.tr-head", U.subjectPill(n.subject), h("b", n.title), D.lesson(n.id) ? h("span.badge", "Lesson") : null, U.specBadge(n.spec)),
          h("span.muted", n.syllabus + " · " + n.summary),
          U.stageMeter(S.stage(n.id), { compact: true })));
      });
      if (!nodes.length) ul.appendChild(h("li.empty", "No topics match."));
      results.append(ul, moreTopics);
      results.appendChild(h("h2.section-title", U.plural(qs.length, "question")));
      var ql = h("ul.qlist");
      var moreQuestions = paged(ql, qs, function (q) { return views.questionRow(q); });
      if (!qs.length) ql.appendChild(h("li.empty",
        filt.difficulty === "4" && nodes.length && !D.questions.some(function (q) { return q.difficulty === 4; })
          ? "Practice questions go up to Demanding. Open a topic above to practice it." : "No questions match."));
      results.append(ql, moreQuestions);
      saveAddress();
    }
    function saveAddress() {
      var bits = [["q", f.q], ["subject", f.subject], ["theme", clusterSel.value], ["difficulty", diffSel.value],
        ["version", hasSpecs ? specSel.value : ""], ["ref", syl.value.trim()]].filter(function (p) { return p[1]; })
        .map(function (p) { return p[0] + "=" + encodeURIComponent(p[1]); });
      history.replaceState(history.state, "", "#/search" + (bits.length ? "?" + bits.join("&") : ""));
    }
    input.addEventListener("input", function () { f.q = input.value.trim(); paint(); });
    subjSel.addEventListener("change", function () { f.subject = subjSel.value; paintClusters(); paint(); });
    [clusterSel, diffSel, specSel].forEach(function (s) { s.addEventListener("change", paint); });
    syl.addEventListener("input", paint);
    paint();
    // Without scrolling: Back has just put the list where it was.
    setTimeout(function () { input.focus({ preventScroll: true }); }, 0);
    return {};
  };

  /* -------------------------------------------------------- progress */
  views.progress = function (view) {
    document.title = "Progress · SlimeIB";
    view.appendChild(h("header.page-head",
      h("h1", { tabindex: "-1" }, "Progress")));

    view.appendChild(h("section.panel",
      h("h2", "The four stages"),
      h("ol.stage-explain", S.STAGES.slice(1).map(function (st, i) {
        return h("li", U.stageMeter({ index: i + 1, key: st.key, label: st.label, blurb: st.blurb }), h("span", st.blurb));
      }))));

    var up = S.upcoming(7), max = Math.max.apply(null, [1].concat(up));
    var days = ["Today", "Tomorrow"];
    for (var i = 2; i < 7; i++) {
      var d = new Date(); d.setDate(d.getDate() + i);
      days.push(d.toLocaleDateString(undefined, { weekday: "short" }));
    }
    var later = S.nextDue();
    view.appendChild(h("section.panel",
      h("h2", "Upcoming reviews"),
      up.some(Boolean) ? h("ul.bars.bars-v", up.map(function (n, i) {
        return h("li", h("span.bar", h("span", { style: "height:" + (100 * n / max) + "%" })), h("b", String(n)), h("span.bar-label", days[i]));
      })) : h("p.muted", later ? "Nothing in the next 7 days. Next review " + U.relTime(later) + "." : "No reviews scheduled yet.")));

    var file = h("input", { type: "file", accept: "application/json,.json", hidden: true });
    var exp = h("button.btn", { type: "button" }, "Export progress");
    var imp = h("button.btn", { type: "button" }, "Import progress");
    var reset = h("button.btn.danger", { type: "button" }, "Reset all progress");
    exp.addEventListener("click", function () {
      var url = URL.createObjectURL(new Blob([S.exportJSON()], { type: "application/json" }));
      var a = h("a", { href: url, download: "slimeib-progress-" + S.dayKey(Date.now()) + ".json" });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    });
    imp.addEventListener("click", function () { file.click(); });
    file.addEventListener("change", function () {
      var f = file.files[0];
      if (!f) return;
      file.value = "";   // so the same file can be chosen again
      var reader = new FileReader();
      reader.onerror = function () { U.toast("Could not read that file."); };
      reader.onload = function () {
        try {
          var next = S.readExport(reader.result), here = S.get().attempts.length;
          if (notLoaded()) return;
          if (S.hasWork() && !confirm("Replace the " + U.plural(here, "answer") + " " + (onAccount ? "on this account" : "in this browser") +
              " by the " + next.attempts.length + " in this file? This cannot be undone.")) return;
          S.importJSON(reader.result); U.toast("Progress imported."); Slime.route();
        } catch (e) { U.toast(e.message || "Could not read that file."); }
      };
      reader.readAsText(f);
    });
    var onAccount = S.ledger() === "account";
    // Replacing progress nobody has seen yet is no choice.
    function notLoaded() {
      if (S.held()) U.toast("Your account's progress has not loaded yet. Try again in a moment.");
      return S.held();
    }
    reset.addEventListener("click", function () {
      if (notLoaded()) return;
      var where = onAccount ? "this account, on every device" : "this browser";
      if (confirm("Delete all progress on " + where + "? This cannot be undone.")) {
        S.reset(); U.toast("Progress reset."); Slime.route();
      }
    });
    view.appendChild(h("section.panel",
      h("h2", "Backup"),
      h("div.actions", exp, imp, reset, file,
        onAccount ? h("a.btn", { href: "#/profile" }, "Lanyard") : null),
      Slime.keepNote()));
    return {};
  };

  /* --------------------------------------------------------- profile */
  var SUBJECTS = [
    { id: "math", label: "Math" },
    { id: "physics", label: "Physics" },
    { id: "chemistry", label: "Chemistry" }
  ];

  function radarChart(overlay) {
    // The same numbers that friends get.
    var streak = S.streak(), mine = S.progressShare();
    var axes = [
      { id: "math", label: "Math", score: mine.math },
      { id: "physics", label: "Physics", score: mine.physics },
      { id: "chemistry", label: "Chemistry", score: mine.chemistry },
      { id: "grit", label: "Perseverance", score: mine.grit }
    ];
    var cx = 100, cy = 100, R = 78;
    var svg = U.svg("svg", {
      viewBox: "0 0 200 200",
      class: "radar",
      role: "img",
      "aria-label": axes.map(function (a) {
        return a.label + " " + Math.round(a.score * 100) + "%";
      }).join(", ") + ". Perseverance is a " + streak.current + " day streak, full at 14 days."
    });
    function at(i, scale) {
      var a = -Math.PI / 2 + i * Math.PI / 2;
      return [cx + R * scale * Math.cos(a), cy + R * scale * Math.sin(a)];
    }
    for (var ring = 1; ring <= 4; ring++) {
      var pts = [];
      for (var i = 0; i < 4; i++) pts.push(at(i, ring / 4).map(function (n) { return n.toFixed(1); }).join(","));
      svg.appendChild(U.svg("polygon", { points: pts.join(" "), class: "radar-ring" }));
    }
    for (var s = 0; s < 4; s++) {
      var tip = at(s, 1);
      svg.appendChild(U.svg("line", {
        x1: cx, y1: cy, x2: tip[0].toFixed(1), y2: tip[1].toFixed(1), class: "radar-spoke"
      }));
    }
    var data = axes.map(function (ax, i) {
      return at(i, Math.max(0.04, ax.score)).map(function (n) { return n.toFixed(1); }).join(",");
    }).join(" ");
    svg.appendChild(U.svg("polygon", { points: data, class: "radar-fill" }));
    var friendScores = null;
    if (overlay && overlay.share) {
      friendScores = [
        Number(overlay.share.math) || 0,
        Number(overlay.share.physics) || 0,
        Number(overlay.share.chemistry) || 0,
        Number(overlay.share.grit) || 0
      ].map(function (n) { return Math.max(0, Math.min(1, n)); });
      var fpts = friendScores.map(function (sc, i) {
        return at(i, Math.max(0.04, Math.min(1, sc))).map(function (n) { return n.toFixed(1); }).join(",");
      }).join(" ");
      svg.appendChild(U.svg("polygon", { points: fpts, class: "radar-fill-friend" }));
      svg.setAttribute("aria-label", svg.getAttribute("aria-label") +
        " Dashed outline: " + (overlay.name || "a friend") + ", " + axes.map(function (a, i) {
          return a.label + " " + Math.round(friendScores[i] * 100) + "%";
        }).join(", ") + ".");
    }
    axes.forEach(function (ax, i) {
      var p = at(i, Math.max(0.04, ax.score));
      svg.appendChild(U.svg("circle", {
        cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: "4.5", class: "radar-dot radar-dot-" + ax.id
      }));
    });
    // With a friend drawn over it, both numbers are written, each with its owner.
    function label(i) {
      var mine = Math.round(axes[i].score * 100) + "%";
      if (!friendScores) return axes[i].label + " " + mine;
      return [axes[i].label + ": You " + mine + ", ", h("span.rl-name", overlay.name || "friend"),
        " " + Math.round(friendScores[i] * 100) + "%"];
    }
    return h("figure.radar-fig",
      h("div.radar-wrap",
        h("span.rl.rl-math", label(0)),
        h("span.rl.rl-grit", "Perseverance"),
        svg,
        h("span.rl.rl-physics", label(1)),
        h("span.rl.rl-chem", label(2))),
      h("figcaption", overlay
        ? (overlay.name ? "Filled shape: you. Dashed outline: " + overlay.name + "." : "")
        : "The percentages count the topics that are done, as on Home. " +
          (streak.current
            ? "Perseverance is your " + streak.current + "-day streak. The point fills at 14 days."
            : "Perseverance is your streak. Practice today and the left point starts to grow.")));
  }

  Slime.charts = { radar: radarChart };

  views.profile = function (view) {
    document.title = "Lanyard · SlimeIB";
    var user = Slime.account && Slime.account.user && Slime.account.user();
    var px = Slime.pixels;

    view.appendChild(h("header.page-head",
      h("p.catalog", "Worn on your name"),
      h("h1", { tabindex: "-1" }, "Lanyard"),
      h("p.lede", "The card behind your name in the header. Paint a slime, write a short goal, and the chart shows Math, Physics, Chemistry, and how long you have kept practicing.")));

    if (!user) {
      view.appendChild(h("section.lanyard-empty",
        h("p", "Sign in to make one. Until then the header just says Sign in, and the slime bar is whatever is on this browser."),
        h("button.btn.primary", { type: "button", onclick: function () {
          var b = document.getElementById("open-auth");
          if (b) b.click();
        } }, "Sign in")));
      return {};
    }

    var picked = {};
    var grid = px.defaultGrid();
    var color = 3;
    var past = [], future = [];
    var nameInput = h("input.lanyard-input", {
      type: "text", maxlength: "80", autocomplete: "nickname",
      "aria-label": "Name on the lanyard",
      placeholder: "Name on the lanyard"
    });
    var goalsInput = h("input.lanyard-input", {
      type: "text", maxlength: "120",
      "aria-label": "Goals",
      placeholder: "One short line. What you are aiming at."
    });
    var sessionInput = h("input.lanyard-input", {
      type: "text", maxlength: "40", placeholder: "May 2027",
      "aria-label": "Exam session"
    });
    var badgeName = h("p.badge-name", "Your name");
    var badgeGoals = h("p.badge-goals", "A short goal shows here.");
    function syncBadge() {
      badgeName.textContent = nameInput.value.trim() || "Your name";
      badgeGoals.textContent = goalsInput.value.trim() || "A short goal shows here.";
    }
    nameInput.addEventListener("input", syncBadge);
    goalsInput.addEventListener("input", syncBadge);

    var badgeCanvas = h("canvas.badge-sprite", { width: "32", height: "32", "aria-hidden": "true" });
    var editor = h("canvas.pixel-stage", { width: "32", height: "32", "aria-label": "32 by 32 slime. Click and drag to paint." });
    function side() { return px.sideOf ? px.sideOf(grid) : 32; }
    function sameGrid(a, b) {
      if (!a || !b || a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
      return true;
    }
    function renderSprite() {
      var n = side();
      editor.setAttribute("aria-label", n + " by " + n + " slime. Click and drag to paint.");
      px.paint(badgeCanvas, grid);
      px.paint(editor, grid);
    }
    renderSprite();

    var undoBtn = h("button.btn", { type: "button" }, "Undo");
    var redoBtn = h("button.btn", { type: "button" }, "Redo");
    function syncHistory() {
      undoBtn.disabled = !loaded || !past.length;
      redoBtn.disabled = !loaded || !future.length;
    }
    function remember() {
      past.push(grid.slice());
      if (past.length > 80) past.shift();
      future = [];
      syncHistory();
    }
    function undo() {
      if (!loaded || !past.length) return;
      future.push(grid.slice());
      grid = past.pop();
      renderSprite();
      syncQuality();
      syncHistory();
    }
    function redo() {
      if (!loaded || !future.length) return;
      past.push(grid.slice());
      grid = future.pop();
      renderSprite();
      syncQuality();
      syncHistory();
    }
    undoBtn.addEventListener("click", undo);
    redoBtn.addEventListener("click", redo);

    var quality = h("div.quality", { role: "group", "aria-label": "Picture quality" });
    function syncQuality() {
      var n = side();
      quality.querySelectorAll("button").forEach(function (b) {
        b.setAttribute("aria-pressed", Number(b.dataset.side) === n ? "true" : "false");
      });
    }
    [32, 64, 128].forEach(function (n) {
      var b = h("button.btn", { type: "button", "aria-pressed": n === 32 ? "true" : "false" }, n + "×" + n);
      b.dataset.side = String(n);
      b.addEventListener("click", function () {
        if (!loaded || side() === n) return;
        if (n < side() && !confirm("A smaller picture loses detail. Continue?")) return;
        remember();
        grid = px.scaleGrid(grid, n);
        renderSprite();
        syncQuality();
      });
      quality.appendChild(b);
    });

    var painting = false, last = null, strokeStart = null;
    // A fast stroke only reports a few points, so the squares between the last
    // one and this one are filled too.
    function paintAt(ev) {
      var n = side();
      var r = editor.getBoundingClientRect();
      var x = Math.floor((ev.clientX - r.left) / r.width * n);
      var y = Math.floor((ev.clientY - r.top) / r.height * n);
      var from = last || { x: x, y: y };
      var steps = Math.max(Math.abs(x - from.x), Math.abs(y - from.y), 1);
      for (var i = 0; i <= steps; i++) {
        var px1 = Math.round(from.x + (x - from.x) * i / steps);
        var py1 = Math.round(from.y + (y - from.y) * i / steps);
        if (px1 >= 0 && py1 >= 0 && px1 < n && py1 < n) grid[py1 * n + px1] = color;
      }
      last = { x: x, y: y };
      renderSprite();
    }
    editor.addEventListener("pointerdown", function (ev) {
      if (!loaded) return;
      painting = true;
      last = null;
      strokeStart = grid.slice();
      editor.setPointerCapture(ev.pointerId);
      paintAt(ev);
    });
    editor.addEventListener("pointermove", function (ev) {
      if (painting) paintAt(ev);
    });
    function stopPaint() {
      if (painting && strokeStart && !sameGrid(strokeStart, grid)) {
        past.push(strokeStart);
        if (past.length > 80) past.shift();
        future = [];
      }
      painting = false;
      last = null;
      strokeStart = null;
      syncHistory();
    }
    editor.addEventListener("pointerup", stopPaint);
    editor.addEventListener("pointercancel", stopPaint);

    function onHistoryKey(ev) {
      if (!loaded || !(ev.metaKey || ev.ctrlKey) || String(ev.key).toLowerCase() !== "z") return;
      var tag = ev.target && ev.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      ev.preventDefault();
      if (ev.shiftKey) redo();
      else undo();
    }
    document.addEventListener("keydown", onHistoryKey);

    var palette = h("div.palette", { role: "group", "aria-label": "Colors" });
    function addSwatch(index, label, extra) {
      var b = h("button.swatch-btn" + (extra || ""), {
        type: "button",
        "aria-label": label,
        "aria-pressed": index === color ? "true" : "false",
        title: label
      });
      if (px.PALETTE[index]) b.style.background = px.PALETTE[index];
      b.addEventListener("click", function () {
        color = index;
        palette.querySelectorAll(".swatch-btn").forEach(function (el) {
          el.setAttribute("aria-pressed", el === b ? "true" : "false");
        });
      });
      palette.appendChild(b);
    }
    addSwatch(0, "Erase", ".swatch-erase");
    for (var ci = 1; ci < px.PALETTE.length; ci++) addSwatch(ci, "Color " + ci);

    var sitting = h("div.sitting", { role: "group", "aria-label": "Subjects you are sitting" });
    SUBJECTS.forEach(function (s) {
      var b = h("button.sit.subj-" + s.id, { type: "button", "aria-pressed": "false" }, s.label);
      b.addEventListener("click", function () {
        picked[s.id] = !picked[s.id];
        b.setAttribute("aria-pressed", picked[s.id] ? "true" : "false");
      });
      b._subject = s.id;
      sitting.appendChild(b);
    });

    // Each part of the page answers right under its own buttons.
    function answerLine() {
      var el = h("p.dish-msg", { role: "status" });
      el.say = function (text) {
        el.textContent = text || "";
        if (text) el.scrollIntoView({ block: "nearest" });
      };
      return el;
    }
    var msg = answerLine();
    var emailId = (user.identities || []).some(function (i) { return i.provider === "email"; });
    var say = msg.say;
    var badgeSession = h("p.badge-session");
    function syncSession() { badgeSession.textContent = sessionInput.value.trim(); }
    var loaded = false;

    function paint(profile) {
      profile = profile || {};
      nameInput.value = profile.display_name || "";
      goalsInput.value = profile.note || "";
      sessionInput.value = profile.exam_session || "";
      grid = px.gridFrom(profile.sprite || "");
      past = [];
      future = [];
      renderSprite();
      syncQuality();
      syncHistory();
      syncBadge();
      syncSession();
      picked = {};
      (profile.subjects || []).forEach(function (id) { picked[id] = true; });
      sitting.querySelectorAll(".sit").forEach(function (b) {
        b.setAttribute("aria-pressed", picked[b._subject] ? "true" : "false");
      });
    }

    var form = h("form.lanyard-layout", { onsubmit: function (e) {
      e.preventDefault();
      // A failed load leaves the form blank; saving it would wipe the real lanyard.
      if (!loaded) { say("Your lanyard didn't load, so saving now would blank it. Reload the page and try again."); return; }
      say("Clipping it on…");
      Slime.account.saveProfile({
        display_name: nameInput.value,
        note: goalsInput.value,
        exam_session: sessionInput.value,
        subjects: SUBJECTS.map(function (s) { return s.id; }).filter(function (id) { return picked[id]; }),
        sprite: px.encode(grid)
      }).then(function () { say("Lanyard saved. Your name in the header is the card."); }, function (err) { say(err.message); });
    } },
      h("div.lanyard",
        h("div.strap", { "aria-hidden": "true" }),
        h("div.clip", { "aria-hidden": "true" }),
        h("article.badge",
          h("div.badge-hole", { "aria-hidden": "true" }),
          badgeCanvas,
          badgeName,
          badgeGoals,
          badgeSession)),
      h("div.studio",
        h("p.catalog", user.email || "No email on this login"),
        h("p.studio-lead", "Each square is one pixel. Drag across the grid."),
        h("p.field-label", "Quality"),
        quality,
        editor,
        palette,
        h("div.studio-tools",
          undoBtn,
          redoBtn,
          h("button.btn", { type: "button", onclick: function () {
            remember();
            grid = px.emptyGrid(side());
            renderSprite();
          } }, "Clear pixels"),
          h("button.btn", { type: "button", onclick: function () {
            remember();
            grid = px.defaultGrid(side());
            renderSprite();
          } }, "Start from the blob")),
        h("label.field", h("span", "Name"), nameInput),
        h("p.field-note", "Other signed-in students can find this name."),
        h("label.field", h("span", "Goals"), goalsInput),
        h("p.field-note", "Friends see your goal, subjects and chart."),
        h("label.field", h("span", "Exam session"), sessionInput),
        h("p.field-label", "Sitting"),
        sitting,
        h("div.actions",
          h("button.btn.primary", { type: "submit" }, "Clip it on"),
          h("button.btn", { type: "button", onclick: function () {
            if (!confirm("Clear the lanyard? The login and your practice stay.")) return;
            say("Clearing…");
            Slime.account.clearProfile().then(function () {
              paint({});
              say("Lanyard cleared. You are still signed in.");
            }, function (err) { say(err.message); });
          } }, "Clear the lanyard")),
        msg));

    sessionInput.addEventListener("input", syncSession);

    // What is typed or drawn before the saved lanyard arrives would be thrown
    // away, so the form waits for it.
    function setReady(on) {
      loaded = on;
      form.querySelectorAll("input, button").forEach(function (el) { el.disabled = !on; });
      syncHistory();
    }

    view.appendChild(form);
    view.appendChild(h("section.panel.radar-panel",
      h("h2", "How it's going"),
      radarChart(),
      h("p", h("a", { href: "#/friends" }, "Compare with a friend"))));

    if (Slime.store.guestHasWork()) {
      var pourMsg = answerLine();
      view.appendChild(h("section.panel.pour",
        h("h2", "Browser slime"),
        h("p", "Practice saved on this browser is separate from the account. Pouring it in replaces the account's progress with this browser's. Signing out still shows the browser bar afterwards."),
        h("button.btn", { type: "button", onclick: function () {
          if (!confirm("Replace the account's progress with the slime on this browser?")) return;
          pourMsg.say("Pouring…");
          // Pouring can redraw the page, and this line with it.
          Slime.account.pourGuest().then(function () {
            pourMsg.say("");
            U.toast("Poured. The account bar matches this browser.");
          }, function (err) {
            var text = err.message || "Could not pour.";
            if (document.body.contains(pourMsg)) pourMsg.say(text); else U.toast(text);
          });
        } }, "Pour this browser in"),
        pourMsg));
    }

    if (emailId) {
      var pwMsg = answerLine();
      var pw = h("input", { type: "password", autocomplete: "new-password", minlength: "6", "aria-label": "New password" });
      view.appendChild(h("section.panel",
        h("h2", "Password"),
        h("p", "Email sign-in only. Google accounts change their password with Google."),
        h("div.actions",
          pw,
          h("button.btn", { type: "button", onclick: function () {
            if (pw.value.length < 6) { pwMsg.say("Passwords need at least 6 characters."); return; }
            pwMsg.say("Updating the password…");
            Slime.account.setPassword(pw.value).then(function () {
              pw.value = "";
              pwMsg.say("Password updated.");
            }, function (err) { pwMsg.say(err.message); });
          } }, "Update password")),
        pwMsg));
    }

    // The header has no room for this button on a phone.
    view.appendChild(h("section.panel",
      h("h2", "Sign out"),
      h("p", "Your progress is saved first. This device then shows its own slime again."),
      h("button.btn", { type: "button", onclick: function () { if (Slime.signOut) Slime.signOut(); } }, "Sign out")));

    var confirmWord = h("input.dissolve-input", {
      type: "text", autocomplete: "off", spellcheck: "false",
      "aria-label": "Type SLIME to confirm"
    });
    var goneMsg = answerLine();
    view.appendChild(h("section.dissolve",
      h("h2", "Dissolve the account"),
      h("p", "Deletes the login, the lanyard, and the account's progress. Practice saved only in this browser stays. This cannot be undone."),
      h("label.dissolve-field",
        h("span", "Type SLIME to confirm"),
        confirmWord),
      h("button.btn.dissolve-btn", { type: "button", onclick: function () {
        if (confirmWord.value.trim() !== "SLIME") { goneMsg.say("Type SLIME, in capitals, to dissolve the account."); return; }
        goneMsg.say("Dissolving…");
        Slime.account.deleteAccount().then(function () { goneMsg.say(""); }, function (err) { goneMsg.say(err.message); });
      } }, "Dissolve"),
      goneMsg));

    setReady(false);
    msg.textContent = "Loading your lanyard…";
    Slime.account.loadProfile().then(function (profile) {
      paint(profile);
      setReady(true);
      msg.textContent = "";
    }, function (err) {       msg.textContent = "Your lanyard didn't load. " + err.message + " Reload the page to try again.";
    });
    return { destroy: function () { document.removeEventListener("keydown", onHistoryKey); } };
  };

  /* ------------------------------------------------------ flashcards */
  views.flashcards = function (view) {
    document.title = "Flashcards · SlimeIB";
    view.appendChild(h("header.page-head",
      h("h1", { tabindex: "-1" }, "Flashcards"),
      h("p", "This section is under development.")));
    return {};
  };

  /* --------------------------------------------------------- missing */
  views.missing = function (view, wanted) {
    document.title = "Not found · SlimeIB";
    // Never echo OAuth token hashes into the page.
    var label = /access_token|refresh_token|error_description/.test(String(wanted || ""))
      ? "that sign-in link"
      : wanted;
    view.appendChild(h("section.notfound",
      h("h1", { tabindex: "-1" }, "That page is not here"),
      h("p", "Nothing matches ", h("code", label), ". It may have been renamed since the link was shared."),
      h("p", h("a", { href: "#/" }, "Go to the home page →"))));
    return {};
  };
})();
