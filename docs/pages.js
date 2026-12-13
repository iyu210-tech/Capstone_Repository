/* Home, the map page, search, progress and the not-found page. */
(function () {
  "use strict";

  var Slime = window.Slime;
  var D = Slime.data, S = Slime.store, U = Slime.ui, h = U.h;
  var views = Slime.views = Slime.views || {};

  function slimeLegend() {
    return h("ul.slime-legend",
      h("li", h("i.swatch.swatch-slimed"), " Slimed", h("span.slime-plain", "Done")),
      h("li", h("i.swatch.swatch-working"), " Sliming", h("span.slime-plain", "Practicing")),
      h("li", h("i.swatch.swatch-idle"), " To be slimed", h("span.slime-plain", "Not started")));
  }

  function slimeCounts() {
    var total = D.nodes.length, slimed = 0, working = 0, idle = 0;
    D.nodes.forEach(function (n) {
      var i = S.stage(n.id).index;
      if (i >= 3) slimed++;
      else if (i >= 1) working++;
      else idle++;
    });
    return { total: total, slimed: slimed, working: working, idle: idle };
  }

  function slimeProgressPanel() {
    var c = slimeCounts();
    var pct = c.total ? Math.round(100 * c.slimed / c.total) : 0;
    var wSlimed = c.total ? (100 * c.slimed / c.total) : 0;
    var wWorking = c.total ? (100 * c.working / c.total) : 0;
    var wIdle = c.total ? (100 * c.idle / c.total) : 0;
    var onAccount = S.ledger() === "account";
    var whose = onAccount ? "On your account" : "On this browser";
    var shift = null;
    if (onAccount && !S.hasWork() && S.guestHasWork()) {
      shift = h("p.slime-shift", "This account has no slime yet. ",
        h("a", { href: "#/profile" }, "This browser still does."));
    }
    var fresh = c.slimed === 0 && c.working === 0;
    if (fresh) {
      return h("section.panel.slime-progress.is-fresh",
        h("div.slime-progress-head",
          h("h2", "All subjects"),
          h("p.slime-pct", h("b", "Start"), " with one topic")),
        h("p.slime-whose", whose),
        shift,
        h("p.slime-welcome", "Nothing is slimed yet, and that is a normal place to begin. Finish one topic and this bar starts to fill. Opening a lesson counts as practicing, not as done."),
        h("div.slime-bar.slime-bar-fresh", {
          role: "img",
          "aria-label": "Not started. The bar fills as you finish topics. Slimed means done, sliming means practicing, to be slimed means not started."
        }, h("span.seg-fresh", { style: "width:100%" })),
        slimeLegend(),
        h("p.slime-go", h("a.btn", { href: "#/map/all" }, "Pick a first topic")));
    }
    var headline = c.slimed
      ? h("p.slime-pct", h("b", pct + "%"), " slimed")
      : h("p.slime-pct", h("b", String(c.working)), " practicing");
    return h("section.panel.slime-progress",
      h("div.slime-progress-head",
        h("h2", "All Subjects"),
        headline),
      h("p.slime-whose", whose),
      shift,
      h("div.slime-bar", {
        role: "img",
        "aria-label":
          U.plural(c.slimed, "topic") + " done (slimed), " +
          U.plural(c.working, "topic") + " practicing (sliming), " +
          U.plural(c.idle, "topic") + " not started."
      },
        wSlimed ? h("span.seg-slimed", { style: "width:" + wSlimed + "%" }) : null,
        wWorking ? h("span.seg-working", { style: "width:" + wWorking + "%" }) : null,
        wIdle ? h("span.seg-idle", { style: "width:" + wIdle + "%" }) : null),
      slimeLegend());
  }

  function streakPanel() {
    var st = S.streak();
    var sub = st.current
      ? (st.best > st.current ? "Best: " + st.best + " · " : "") + U.plural(st.days, "day") + " practiced all time"
      : (st.best ? "Best: " + st.best + ". Practice today to start again." : "Practice today to start a streak.");
    return h("section.panel.streak-panel",
      h("div.streak-main",
        h("p.streak-count", h("b", String(st.current)), h("span", " day streak")),
        h("p.streak-sub", sub)));
  }

  /* ----------------------------------------------------------- home */
  views.home = function (view) {
    document.title = "SlimeIB";
    view.appendChild(h("header.page-head.home-head",
      h("img.home-mark", { src: "logo.png", alt: "", width: 56, height: 56 }),
      h("h1.home-title", { tabindex: "-1" },
        h("span.home-slime", "Slime"), "IB")));

    view.append(slimeProgressPanel(), streakPanel());

    var dailyHost = h("div.daily.home-daily");
    view.appendChild(h("section.home-daily-wrap",
      h("h2.section-title", "Daily Practice"),
      dailyHost));
    if (Slime.practice && Slime.practice.mountDaily) Slime.practice.mountDaily(dailyHost, { homeHref: "#/" });
    return {};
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
    var f = { q: params.q || "", subject: params.subject || "", cluster: "", difficulty: "", syllabus: "", spec: "" };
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
    var specSel = h("select", { "aria-label": "Syllabus version" }, h("option", { value: "" }, "All content"),
      h("option", { value: "current" }, "Current syllabus"), h("option", { value: "extension" }, "Extension"));
    var syl = h("input", { type: "search", placeholder: "Syllabus ref, e.g. R2.2", "aria-label": "Syllabus reference" });
    view.appendChild(h("div.filter-bar", subjSel, clusterSel, diffSel, specSel, syl));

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
      var filt = { q: f.q, subject: f.subject || (cl[0] || ""), cluster: cl[1] || "", difficulty: diffSel.value, syllabus: syl.value.trim(), spec: specSel.value };
      var any = filt.q || filt.subject || filt.cluster || filt.difficulty || filt.syllabus || filt.spec;
      results.innerHTML = "";
      if (!any) { results.appendChild(h("p.muted", "Type a word or a question, or pick a filter.")); return; }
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
      if (!qs.length) ql.appendChild(h("li.empty", "No questions match."));
      results.append(ql, moreQuestions);
      history.replaceState(null, "", "#/search" + (f.q ? "?q=" + encodeURIComponent(f.q) : ""));
    }
    input.addEventListener("input", function () { f.q = input.value.trim(); paint(); });
    subjSel.addEventListener("change", function () { f.subject = subjSel.value; paintClusters(); paint(); });
    [clusterSel, diffSel, specSel].forEach(function (s) { s.addEventListener("change", paint); });
    syl.addEventListener("input", paint);
    paint();
    setTimeout(function () { input.focus(); }, 0);
    return {};
  };

  /* -------------------------------------------------------- progress */
  views.progress = function (view) {
    document.title = "Progress · SlimeIB";
    view.appendChild(h("header.page-head",
      h("h1", { tabindex: "-1" }, "Progress"),
      h("p.lede", "The bar on the home page is the only progress bar. This page is what the stages mean, and when your reviews are due.")));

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
    view.appendChild(h("section.panel",
      h("h2", "Upcoming reviews"),
      up.some(Boolean) ? h("ul.bars.bars-v", up.map(function (n, i) {
        return h("li", h("span.bar", h("span", { style: "height:" + (100 * n / max) + "%" })), h("b", String(n)), h("span.bar-label", days[i]));
      })) : h("p.muted", "No reviews scheduled yet.")));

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
      f.text().then(function (t) {
        try { S.importJSON(t); U.toast("Progress imported."); Slime.route(); }
        catch (e) { U.toast(e.message || "Could not read that file."); }
      });
    });
    reset.addEventListener("click", function () {
      if (confirm("Delete all progress saved in this browser? This cannot be undone. Export first if you might want it back.")) {
        S.reset(); U.toast("Progress reset."); Slime.route();
      }
    });
    var onAccount = S.ledger() === "account";
    view.appendChild(h("section.panel",
      h("h2", "Your data"),
      h("p", onAccount
        ? "This page is the account's slime. Signing out puts this browser's slime back, which is why the bar moves. Export keeps a file either way."
        : "This page is the slime saved in this browser. Sign in and the account keeps its own."),
      h("div.actions", exp, imp, reset, file,
        onAccount ? h("a.btn", { href: "#/profile" }, "Open your lanyard") : null)));
    return {};
  };

  /* --------------------------------------------------------- profile */
  var SUBJECTS = [
    { id: "math", label: "Math" },
    { id: "physics", label: "Physics" },
    { id: "chemistry", label: "Chemistry" }
  ];

  function subjectScore(id) {
    var nodes = D.nodes.filter(function (n) { return n.subject === id; });
    if (!nodes.length) return 0;
    var sum = 0;
    nodes.forEach(function (n) { sum += S.stage(n.id).index; });
    return sum / (nodes.length * 4);
  }

  function radarChart(overlay) {
    var streak = S.streak();
    var axes = [
      { id: "math", label: "Math", score: subjectScore("math") },
      { id: "physics", label: "Physics", score: subjectScore("physics") },
      { id: "chemistry", label: "Chemistry", score: subjectScore("chemistry") },
      { id: "grit", label: "Perseverance", score: Math.min(1, streak.current / 14) }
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
      ];
      var fpts = friendScores.map(function (sc, i) {
        return at(i, Math.max(0.04, Math.min(1, sc))).map(function (n) { return n.toFixed(1); }).join(",");
      }).join(" ");
      svg.appendChild(U.svg("polygon", { points: fpts, class: "radar-fill-friend" }));
      svg.setAttribute("aria-label", svg.getAttribute("aria-label") +
        " Dashed outline: " + (overlay.name || "a friend") + ".");
    }
    axes.forEach(function (ax, i) {
      var p = at(i, Math.max(0.04, ax.score));
      svg.appendChild(U.svg("circle", {
        cx: p[0].toFixed(1), cy: p[1].toFixed(1), r: "4.5", class: "radar-dot radar-dot-" + ax.id
      }));
    });
    function pct(i) { return Math.round(axes[i].score * 100) + "%"; }
    return h("figure.radar-fig",
      h("div.radar-wrap",
        h("span.rl.rl-math", "Math " + pct(0)),
        h("span.rl.rl-grit", "Perseverance"),
        svg,
        h("span.rl.rl-physics", "Physics " + pct(1)),
        h("span.rl.rl-chem", "Chemistry " + pct(2))),
      h("figcaption",
        (overlay && overlay.name ? "Filled shape: you. Dashed outline: " + overlay.name + ". " : "") +
        (streak.current
          ? "Perseverance is your " + U.plural(streak.current, "day") + " streak. The point fills at 14 days."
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
      h("p.lede", "The card behind your name in the header. Paint a 32×32 slime, write a short goal, and the chart shows Math, Physics, Chemistry, and how long you have kept practicing.")));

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
    function renderSprite() {
      px.paint(badgeCanvas, grid);
      px.paint(editor, grid);
    }
    renderSprite();

    var painting = false;
    function paintAt(ev) {
      var r = editor.getBoundingClientRect();
      var x = Math.floor((ev.clientX - r.left) / r.width * 32);
      var y = Math.floor((ev.clientY - r.top) / r.height * 32);
      if (x < 0 || y < 0 || x > 31 || y > 31) return;
      var next = color;
      if (grid[y * 32 + x] === next) return;
      grid[y * 32 + x] = next;
      renderSprite();
    }
    editor.addEventListener("pointerdown", function (ev) {
      painting = true;
      editor.setPointerCapture(ev.pointerId);
      paintAt(ev);
    });
    editor.addEventListener("pointermove", function (ev) {
      if (painting) paintAt(ev);
    });
    function stopPaint() { painting = false; }
    editor.addEventListener("pointerup", stopPaint);
    editor.addEventListener("pointercancel", stopPaint);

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

    var msg = h("p.dish-msg", { role: "status" });
    var emailId = (user.identities || []).some(function (i) { return i.provider === "email"; });
    function say(text) { msg.textContent = text || ""; }

    function paint(profile) {
      profile = profile || {};
      nameInput.value = profile.display_name || "";
      goalsInput.value = profile.note || "";
      sessionInput.value = profile.exam_session || "";
      grid = px.gridFrom(profile.sprite || "");
      renderSprite();
      syncBadge();
      picked = {};
      (profile.subjects || []).forEach(function (id) { picked[id] = true; });
      sitting.querySelectorAll(".sit").forEach(function (b) {
        b.setAttribute("aria-pressed", picked[b._subject] ? "true" : "false");
      });
    }

    var form = h("form.lanyard-layout", { onsubmit: function (e) {
      e.preventDefault();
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
          h("p.badge-session"))),
      h("div.studio",
        h("p.catalog", user.email || "No email on this login"),
        h("p.studio-lead", "Each square is one pixel. Drag across the grid."),
        editor,
        palette,
        h("div.studio-tools",
          h("button.btn", { type: "button", onclick: function () {
            grid = px.emptyGrid();
            renderSprite();
          } }, "Clear pixels"),
          h("button.btn", { type: "button", onclick: function () {
            grid = px.defaultGrid();
            renderSprite();
          } }, "Start from the blob")),
        h("label.field", h("span", "Name"), nameInput),
        h("label.field", h("span", "Goals"), goalsInput),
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
          } }, "Clear the lanyard"))));

    sessionInput.addEventListener("input", function () {
      form.querySelector(".badge-session").textContent = sessionInput.value.trim();
    });

    view.appendChild(form);
    view.appendChild(h("section.panel.radar-panel",
      h("h2", "How it's going"),
      radarChart(),
      h("p", h("a", { href: "#/friends" }, "Compare with a friend"))));
    view.appendChild(msg);

    if (Slime.store.guestHasWork()) {
      view.appendChild(h("section.panel.pour",
        h("h2", "Browser slime"),
        h("p", "Practice saved on this browser is separate from the account. Pouring it in replaces the account's progress with this browser's. Signing out still shows the browser bar afterwards."),
        h("button.btn", { type: "button", onclick: function () {
          if (!confirm("Replace the account's progress with the slime on this browser?")) return;
          say("Pouring…");
          Slime.account.pourGuest().then(function () { say("Poured. The account bar matches this browser."); },
            function (err) { say(err.message || "Could not pour."); });
        } }, "Pour this browser in")));
    }

    if (emailId) {
      var pw = h("input", { type: "password", autocomplete: "new-password", minlength: "6", "aria-label": "New password" });
      view.appendChild(h("section.panel",
        h("h2", "Password"),
        h("p", "Email sign-in only. Google accounts change their password with Google."),
        h("div.actions",
          pw,
          h("button.btn", { type: "button", onclick: function () {
            if (pw.value.length < 6) { say("Passwords need at least 6 characters."); return; }
            say("Updating the password…");
            Slime.account.setPassword(pw.value).then(function () {
              pw.value = "";
              say("Password updated.");
            }, function (err) { say(err.message); });
          } }, "Update password"))));
    }

    var confirmWord = h("input.dissolve-input", {
      type: "text", autocomplete: "off", spellcheck: "false",
      "aria-label": "Type SLIME to confirm"
    });
    view.appendChild(h("section.dissolve",
      h("h2", "Dissolve the account"),
      h("p", "Deletes the login, the lanyard, and the account's progress. Practice saved only in this browser stays. This cannot be undone."),
      h("label.dissolve-field",
        h("span", "Type SLIME to confirm"),
        confirmWord),
      h("button.btn.dissolve-btn", { type: "button", onclick: function () {
        if (confirmWord.value.trim() !== "SLIME") { say("Type SLIME, in capitals, to dissolve the account."); return; }
        say("Dissolving…");
        Slime.account.deleteAccount().then(function () { say(""); }, function (err) { say(err.message); });
      } }, "Dissolve")));

    Slime.account.loadProfile().then(function (profile) {
      paint(profile);
      form.querySelector(".badge-session").textContent = sessionInput.value.trim();
    }, function (err) { say(err.message); });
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
