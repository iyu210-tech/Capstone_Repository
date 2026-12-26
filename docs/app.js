/* Hash router. Every view is a function that fills #view and may return
   { destroy } so demos and observers are stopped when the route changes. */
(function () {
  "use strict";

  var Slime = window.Slime;
  var V = Slime.views;
  var view = document.getElementById("view");
  var current = null, booted = false;

  // Links shared before the lessons existed went to #/<topic-id>.
  var LEGACY = {};
  Slime.data.lessonIds.forEach(function (id) {
    var t = Slime.data.lesson(id).topic;
    if (t) LEGACY[t] = id;
  });

  // Supabase OAuth / recovery returns with #access_token=... (or ?code=).
  // That must not be treated as a page route.
  function isAuthCallback() {
    var h = location.hash || "", s = location.search || "";
    // A page chosen from the menu while the address still carries the sign-in part.
    if (/^#\/./.test(h)) return false;
    if (/(?:^|[?&#])(?:access_token|refresh_token|code|error|error_description|type)=/.test(h + s)) return true;
    if (/^#(?:access_token|error)=/.test(h)) return true;
    return false;
  }

  // A stray % (a link like #/search?q=50%) makes decodeURIComponent throw,
  // which left the page on its loading boxes. Keep such text as typed.
  function decode(s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  }

  function parse() {
    var raw = location.hash.replace(/^#\/?/, "");
    var q = raw.indexOf("?"), path = q === -1 ? raw : raw.slice(0, q);
    var params = {};
    if (q !== -1) {
      raw.slice(q + 1).split("&").forEach(function (kv) {
        var p = kv.split("=");
        if (p[0]) params[decode(p[0])] = decode(p[1] || "");
      });
    }
    return { parts: path.split("/").filter(Boolean), params: params };
  }

  // True while somebody is in the middle of a question or a test on this page.
  var typed = false;
  function quizTouched(e) {
    if (e.target.closest && e.target.closest(".quiz, textarea")) typed = true;
  }
  view.addEventListener("input", quizTouched);
  view.addEventListener("click", quizTouched);
  Slime.midWork = function () { return typed || Boolean(view.querySelector(".session-head")); };

  // The Lanyard and Friends are about the account, so they wait for nobody else.
  Slime.needsUser = function () { return /^#\/(profile|friends?)(\/|$)/.test(location.hash); };

  // Draws the same page again, for new data, without losing the place on it.
  Slime.refresh = function () {
    var y = window.scrollY;
    route();
    window.scrollTo(0, y);
  };

  // Progress came in from another tab or device while the page was open. Only the
  // pages that are all about progress are drawn again.
  Slime.freshen = function () {
    if (/^(#\/?(home|practice|mistakes|progress)?(\?.*)?)?$/.test(location.hash) && !Slime.midWork()) Slime.refresh();
  };

  /* One line under the header for what the student has to know until it is
     over: Slime.note(key, text, button label, action). No text takes it away. */
  var notes = {}, noteBox = document.getElementById("note");
  Slime.note = function (key, text, label, action) {
    if (text) notes[key] = { text: text, label: label, action: action };
    else delete notes[key];
    if (!noteBox) return;
    var n = notes.load || notes.save || notes.out || notes.storage;
    noteBox.hidden = !n;
    noteBox.textContent = "";
    if (!n) return;
    noteBox.appendChild(Slime.ui.h("p", n.text,
      n.label ? " " : null,
      n.label ? Slime.ui.h("button.btn", { type: "button", onclick: n.action }, n.label) : null));
  };
  window.addEventListener("slime:nostorage", function () {
    if (Slime.store.ledger() === "browser") {
      Slime.note("storage", "This browser cannot save your progress. Sign in, or export it on the Progress page.");
    }
  });

  function route() {
    if (current && current.destroy) current.destroy();
    current = null;
    typed = false;

    // Auth tokens live in the hash until auth.js consumes them. Show home
    // rather than a 404 that prints the token string on screen.
    if (isAuthCallback()) {
      view.innerHTML = "";
      window.scrollTo(0, 0);
      current = V.home(view);
      booted = true;
      return;
    }

    var r = parse(), p = r.parts;

    if (p.length === 1 && LEGACY[p[0]]) { location.replace("#/topic/" + LEGACY[p[0]]); return; }
    if (p[0] === "map" && !p[1]) { location.replace("#/map/" + (Slime.store.setting("lastMap") || "all")); return; }

    view.innerHTML = "";
    window.scrollTo(0, 0);
    var name = p[0] || "home";
    if (!p[0] || name === "home") current = V.home(view);
    else if (name === "map") current = V.map(view, p[1], r.params);
    else if (name === "topic" && p[1]) current = V.topic(view, p[1]);
    else if (name === "practice") current = V.practice(view);
    else if (name === "questions") current = V.questions(view, r.params);
    else if (name === "mistakes") current = V.mistakes(view);
    else if (name === "search") current = V.search(view, r.params);
    else if (name === "progress") current = V.progress(view);
    else if (name === "friends") current = V.friends(view);
    else if (name === "friend" && p[1]) current = V.friend(view, p[1]);
    else if (name === "prompt") current = V.prompt(view);
    else if (name === "profile") current = V.profile(view);
    else if (name === "flashcards") current = V.flashcards(view);
    else if (name === "privacy" && V.privacy) current = V.privacy(view);   // see privacy.js
    else current = V.missing(view, location.hash);

    var navKey = name === "friend" ? "friends" : name;
    document.querySelectorAll("[data-nav]").forEach(function (a) {
      var on = a.dataset.nav === navKey || (a.dataset.nav === "home" && (!p[0] || name === "home"));
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    var moreBtn = document.querySelector(".nav-more-btn");
    if (moreBtn) {
      if (navKey === "prompt" || navKey === "progress" || navKey === "friends" || navKey === "flashcards") moreBtn.setAttribute("aria-current", "page");
      else moreBtn.removeAttribute("aria-current");
    }
    // The two buttons of the phone bar stand for the pages behind them.
    markButton("mnav-more-btn", navKey === "questions" || navKey === "prompt" || navKey === "friends" || navKey === "flashcards");
    markButton("mnav-account", navKey === "profile");
    var brand = document.querySelector(".brand");
    if (brand) {
      if (!p[0] || name === "home") brand.setAttribute("aria-current", "page");
      else brand.removeAttribute("aria-current");
    }

    // Move focus to the new heading so the change of view is announced,
    // rather than leaving a keyboard user at the top of the document.
    if (booted) {
      var h1 = view.querySelector("h1[tabindex]");
      if (h1) h1.focus({ preventScroll: true });
    }
    booted = true;
  }
  Slime.route = route;

  function markButton(id, on) {
    var b = document.getElementById(id);
    if (!b) return;
    if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  }

  // The skip link must not go through the address: every #... there is a page.
  var skip = document.querySelector(".skip-link");
  if (skip) {
    skip.addEventListener("click", function (e) {
      e.preventDefault();
      view.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    });
  }

  /* header search */
  var form = document.getElementById("head-search");
  if (form) {
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var q = form.querySelector("input").value.trim();
      location.hash = "#/search" + (q ? "?q=" + encodeURIComponent(q) : "");
    });
  }

  // "/" jumps to search, the way most documentation sites behave.
  document.addEventListener("keydown", function (e) {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    var el = document.activeElement, tag = el && el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (el && el.isContentEditable)) return;
    e.preventDefault();
    var box = document.querySelector(".big-search") || document.querySelector("#head-search input");
    if (box && box.offsetParent !== null) { box.focus(); box.select(); }
    else location.hash = "#/search";
  });

  var themeBtn = document.getElementById("theme-btn");
  if (themeBtn) themeBtn.addEventListener("click", Slime.ui.cycleTheme);
  Slime.ui.applyTheme();

  // The streak sits by the account, small, on every page.
  function paintStreak() {
    var st = Slime.store.streak();
    var words = st.current + " day streak";
    var head = document.getElementById("head-streak");
    if (head) {
      head.textContent = words;
      head.title = st.best > st.current ? "Best: " + st.best : words;
    }
    var phone = document.getElementById("mnav-streak");
    if (phone) {
      phone.textContent = st.current + "d";
      phone.setAttribute("aria-label", words);
    }
  }
  paintStreak();
  window.addEventListener("slime:progress", paintStreak);

  /* Back and Forward return to the place on the page; a clicked link starts at
     the top. Each entry of the history carries a number, its place is kept here. */
  var SPOTS_KEY = "slimeib:spots";
  var spots = {}, spot = 0;
  try { spots = JSON.parse(sessionStorage.getItem(SPOTS_KEY)) || {}; } catch (e) { /* private mode */ }
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";

  function enter() {
    var known = history.state && history.state.spot;
    route();
    if (known) spot = known;
    else {
      spot = Date.now();
      while (spots[spot] !== undefined) spot++;
      spots[spot] = 0;
      history.replaceState({ spot: spot }, "");
    }
    if (known && spots[spot]) window.scrollTo(0, spots[spot]);
  }
  window.addEventListener("hashchange", function () {
    spots[spot] = window.scrollY;
    enter();
  });
  window.addEventListener("pagehide", function () {
    spots[spot] = window.scrollY;
    try { sessionStorage.setItem(SPOTS_KEY, JSON.stringify(spots)); } catch (e) { /* private mode */ }
  });
  enter();
})();
