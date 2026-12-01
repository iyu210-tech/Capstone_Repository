/* Home, the map page, search, progress and the not-found page. */
(function () {
  "use strict";

  var Slime = window.Slime;
  var D = Slime.data, S = Slime.store, U = Slime.ui, h = U.h;
  var views = Slime.views = Slime.views || {};

  function slimeProgressPanel() {
    var total = D.nodes.length, slimed = 0, working = 0, idle = 0;
    D.nodes.forEach(function (n) {
      var i = S.stage(n.id).index;
      if (i >= 3) slimed++;
      else if (i >= 1) working++;
      else idle++;
    });
    var pct = total ? Math.round(100 * slimed / total) : 0;
    var wSlimed = total ? (100 * slimed / total) : 0;
    var wWorking = total ? (100 * working / total) : 0;
    var wIdle = total ? (100 * idle / total) : 0;
    var onAccount = S.ledger() === "account";
    var whose = onAccount ? "Account dish" : "Browser dish";
    var shift = null;
    if (onAccount && !S.hasWork() && S.guestHasWork()) {
      shift = h("p.slime-shift", "This account dish is still clean. ",
        h("a", { href: "#/profile" }, "The browser dish still has your slime."));
    }
    return h("section.panel.slime-progress",
      h("div.slime-progress-head",
        h("h2", "All Subjects"),
        h("p.slime-pct", h("b", pct + "%"), " slimed")),
      h("p.slime-whose", whose),
      shift,
      h("div.slime-bar", {
        role: "img",
        "aria-label": pct + "% slimed. " +
          U.plural(slimed, "topic") + " slimed, " +
          U.plural(working, "topic") + " sliming, " +
          U.plural(idle, "topic") + " to be slimed."
      },
        wSlimed ? h("span.seg-slimed", { style: "width:" + wSlimed + "%" }) : null,
        wWorking ? h("span.seg-working", { style: "width:" + wWorking + "%" }) : null,
        wIdle ? h("span.seg-idle", { style: "width:" + wIdle + "%" }) : null),
      h("ul.slime-legend",
        h("li", h("i.swatch.swatch-slimed"), " Slimed"),
        h("li", h("i.swatch.swatch-working"), " Sliming"),
        h("li", h("i.swatch.swatch-idle"), " To Be Slimed")));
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

    function paint() {
      var cl = clusterSel.value.split("/");
      var filt = { q: f.q, subject: f.subject || (cl[0] || ""), cluster: cl[1] || "", difficulty: diffSel.value, syllabus: syl.value.trim(), spec: specSel.value };
      var any = filt.q || filt.subject || filt.cluster || filt.difficulty || filt.syllabus || filt.spec;
      results.innerHTML = "";
      if (!any) { results.appendChild(h("p.muted", "Type a word or a question, or pick a filter.")); return; }
      var nodes = D.searchNodes(filt), qs = D.searchQuestions(filt);
      results.appendChild(h("h2.section-title", U.plural(nodes.length, "topic")));
      var ul = h("ul.topic-results");
      nodes.slice(0, 30).forEach(function (n) {
        ul.appendChild(h("li", h("a.topic-result.subj-" + n.subject, { href: "#/topic/" + n.id },
          h("span.tr-head", U.subjectPill(n.subject), h("b", n.title), D.lesson(n.id) ? h("span.badge", "Lesson") : null, U.specBadge(n.spec)),
          h("span.muted", n.syllabus + " · " + n.summary),
          U.stageMeter(S.stage(n.id), { compact: true }))));
      });
      if (!nodes.length) ul.appendChild(h("li.empty", "No topics match."));
      results.appendChild(ul);
      results.appendChild(h("h2.section-title", U.plural(qs.length, "question")));
      var ql = h("ul.qlist");
      qs.slice(0, 30).forEach(function (q) { ql.appendChild(views.questionRow(q)); });
      if (!qs.length) ql.appendChild(h("li.empty", "No questions match."));
      results.appendChild(ql);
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
      h("h1", { tabindex: "-1" }, "Progress")));
    view.appendChild(slimeProgressPanel());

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
        ? "This page is the account dish. Signing out puts the browser dish back, which is why the bar moves. Export keeps a file either way."
        : "This page is the browser dish. It stays on this device until you sign in. The account has its own dish."),
      h("div.actions", exp, imp, reset, file,
        onAccount ? h("a.btn", { href: "#/profile" }, "Open the dish") : null)));
    return {};
  };

  /* --------------------------------------------------------- profile */
  var SUBJECTS = [
    { id: "math", label: "Math", tilt: "-7deg" },
    { id: "physics", label: "Physics", tilt: "4deg" },
    { id: "chemistry", label: "Chem", tilt: "-2deg" }
  ];

  views.profile = function (view) {
    document.title = "The dish · SlimeIB";
    var user = Slime.account && Slime.account.user && Slime.account.user();

    view.appendChild(h("header.page-head.dish-head",
      h("p.catalog", "Specimen"),
      h("h1", { tabindex: "-1" }, "The dish")));

    if (!user) {
      view.appendChild(h("section.slide.slide-empty",
        h("p.puddle-name", "Empty"),
        h("p", "Sign in and this slide gets a label: your name, the subjects stuck to it, and a line in the margin. The slime bar on the home page is the browser dish until then."),
        h("button.btn.primary", { type: "button", onclick: function () {
          var b = document.getElementById("open-auth");
          if (b) b.click();
        } }, "Sign in")));
      return {};
    }

    var picked = {};
    var nameInput = h("input.dish-name-input", {
      type: "text", maxlength: "80", autocomplete: "nickname",
      "aria-label": "Name on the dish",
      placeholder: "What should the header call you?"
    });
    var nameShow = h("p.puddle-name", "…");
    nameInput.addEventListener("input", function () {
      nameShow.textContent = nameInput.value.trim() || "Untitled";
    });

    var stains = h("div.stains", { role: "group", "aria-label": "Subjects on this dish" });
    SUBJECTS.forEach(function (s) {
      var b = h("button.stain.subj-" + s.id, {
        type: "button",
        style: "--tilt:" + s.tilt,
        "aria-pressed": "false"
      }, s.label);
      b.addEventListener("click", function () {
        picked[s.id] = !picked[s.id];
        b.setAttribute("aria-pressed", picked[s.id] ? "true" : "false");
      });
      b._subject = s.id;
      stains.appendChild(b);
    });

    var sessionInput = h("input.stamp-input", {
      type: "text", maxlength: "40", placeholder: "May 2027",
      "aria-label": "Exam session"
    });
    var noteInput = h("textarea.margin-note", {
      maxlength: "280", rows: "5",
      placeholder: "A line for the margin. What you are sitting, or what keeps going wrong.",
      "aria-label": "Margin note"
    });
    var msg = h("p.dish-msg", { role: "status" });
    var emailId = (user.identities || []).some(function (i) { return i.provider === "email"; });

    function say(text) { msg.textContent = text || ""; }

    function paint(profile) {
      profile = profile || {};
      nameInput.value = profile.display_name || "";
      nameShow.textContent = nameInput.value.trim() || "Untitled";
      noteInput.value = profile.note || "";
      sessionInput.value = profile.exam_session || "";
      picked = {};
      (profile.subjects || []).forEach(function (id) { picked[id] = true; });
      stains.querySelectorAll(".stain").forEach(function (b) {
        b.setAttribute("aria-pressed", picked[b._subject] ? "true" : "false");
      });
    }

    var blobs = U.svg("svg", { viewBox: "0 0 200 240", "aria-hidden": "true", class: "dish-blobs" });
    blobs.appendChild(U.svg("path", { class: "blob blob-a", d: "M30 150c10-70 50-110 90-90 30 15 50 10 60 40 12 40-10 80-40 100-40 26-100 10-110-50z" }));
    blobs.appendChild(U.svg("path", { class: "blob blob-b", d: "M20 80c30-40 90-20 100 20 8 30-20 50-50 48-28-2-60-28-50-68z" }));

    var form = h("form.slide", { onsubmit: function (e) {
      e.preventDefault();
      say("Pressing the label…");
      Slime.account.saveProfile({
        display_name: nameInput.value,
        note: noteInput.value,
        exam_session: sessionInput.value,
        subjects: SUBJECTS.map(function (s) { return s.id; }).filter(function (id) { return picked[id]; })
      }).then(function () { say("Label set."); }, function (err) { say(err.message); });
    } },
      h("div.puddle",
        blobs,
        nameShow,
        stains),
      h("div.ruled",
        h("p.catalog", "Catalog no. ", user.email || "no email"),
        h("label.field", h("span", "Name on the label"), nameInput),
        h("label.field.stamp-field", h("span", "Exam session"), sessionInput),
        h("label.field", h("span", "Margin"), noteInput),
        h("div.actions",
          h("button.btn.primary", { type: "submit" }, "Set the label"),
          h("button.btn", { type: "button", onclick: function () {
            if (!confirm("Scrape the label off this dish? The login and the slime stay.")) return;
            say("Scraping…");
            Slime.account.clearProfile().then(function () {
              paint({});
              say("Label scraped. The login is still here.");
            }, function (err) { say(err.message); });
          } }, "Scrape the label"))));

    view.appendChild(form);
    view.appendChild(msg);

    if (Slime.store.guestHasWork()) {
      view.appendChild(h("section.panel.pour",
        h("h2", "Browser slime"),
        h("p", "This browser has a dish of its own. Pouring it in replaces the account dish with that one. Signing out still shows the browser dish afterwards."),
        h("button.btn", { type: "button", onclick: function () {
          if (!confirm("Replace the account dish with the slime on this browser?")) return;
          say("Pouring…");
          Slime.account.pourGuest().then(function () { say("Poured. The account bar matches this browser."); },
            function (err) { say(err.message || "Could not pour."); });
        } }, "Pour the browser dish in")));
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
    } else {
      view.appendChild(h("section.panel",
        h("h2", "Sign-in"),
        h("p", "This login came from Google. The name on the dish is yours to change; the Google password is not.")));
    }

    var confirmWord = h("input.dissolve-input", {
      type: "text", autocomplete: "off", spellcheck: "false",
      "aria-label": "Type SLIME to confirm",
      placeholder: "SLIME"
    });
    view.appendChild(h("section.dissolve",
      h("h2", "Dissolve the account"),
      h("p", "Deletes the login, the label, and the account dish. The browser dish on this device stays. This cannot be undone."),
      h("label.field", h("span", "Type SLIME"), confirmWord),
      h("button.btn.dissolve-btn", { type: "button", onclick: function () {
        if (confirmWord.value.trim() !== "SLIME") { say("Type SLIME, in capitals, to dissolve the account."); return; }
        say("Dissolving…");
        Slime.account.deleteAccount().then(function () { say(""); }, function (err) { say(err.message); });
      } }, "Dissolve")));

    Slime.account.loadProfile().then(paint, function (err) { say(err.message); });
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
