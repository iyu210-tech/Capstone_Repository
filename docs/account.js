/* Account dish: the slime bar follows the person, not the browser.

   Signed out, the bar is this browser's dish. Signed in, it is that
   account's dish, kept in Supabase (learner_state) and cached locally.
   Signing out swaps the browser dish back, so the bar moves.

   Profiles live in public.profiles. Creating, reading, updating and
   deleting them, and deleting the login itself, all go through here.
   The SQL is supabase/migrations/20261201000000_profile.sql.
 */
(function () {
  "use strict";

  var Slime = window.Slime = window.Slime || {};
  // A slime is 32, 64 or 128 pixels on a side. One hex digit per pixel, index
  // into PALETTE. 0 is empty. The length of the saved string is the size.
  var PALETTE = ["", "#000000", "#ffffff", "#2c7a25", "#6cc551", "#e2b000", "#c82828", "#285ac8", "#d7f5c8", "#143d12"];

  function sideOf(grid) {
    var n = grid && grid.length;
    if (n === 4096) return 64;
    if (n === 16384) return 128;
    return 32;
  }

  function sideFromCode(code) {
    if (!code) return 0;
    if (code.length === 1024) return 32;
    if (code.length === 4096) return 64;
    if (code.length === 16384) return 128;
    return 0;
  }

  function emptyGrid(side) {
    side = side === 64 || side === 128 ? side : 32;
    var n = side * side, g = new Array(n);
    for (var i = 0; i < n; i++) g[i] = 0;
    return g;
  }

  // Sampled from docs/logo.png: light green body, black outline, white shine.
  var LOGO_BLOB = "0000000000011111111110000000000000000000011111144111111000000000000000011114444444444111000000000000001114444444444444411100000000000114444444444444444411100000000011442222444444444444441100000001114222224444444444444411000000011422222244444444444444411000001144222224444444444444444411000014442224444444444444444444110001144444444444444444444444444100011444444444444444444444444441000144444444444444444111444444411001444444441114444411114444444410114444444411144444111144444444111144444444111444444111444444441111444444444444444444444444444411114444444444444444444444444444111144444444444114411444444444441111444444444441111144444444444411114444444444444444444444444444111144444444444444444444444444441111444444444444444444444444444411014444444444444444444444444444100144444444444444444444444444411001144444444444444444444444444110001144444444444444444444444411000001444444444444444444444444100000001144444444444444444444110000000000111111111111111111110000000000000000000000000000000000000000000000000000000000000000000000";

  function scaleGrid(grid, side) {
    side = side === 64 || side === 128 ? side : 32;
    var from = sideOf(grid);
    if (!grid || grid.length !== from * from) grid = defaultGrid();
    if (from === side) return grid.slice();
    var out = emptyGrid(side);
    for (var y = 0; y < side; y++) {
      for (var x = 0; x < side; x++) {
        var sx = Math.min(from - 1, Math.floor(x * from / side));
        var sy = Math.min(from - 1, Math.floor(y * from / side));
        out[y * side + x] = grid[sy * from + sx] || 0;
      }
    }
    return out;
  }

  function defaultGrid(side) {
    var g = emptyGrid(32);
    for (var i = 0; i < 1024; i++) g[i] = parseInt(LOGO_BLOB.charAt(i), 16) || 0;
    return side === 64 || side === 128 ? scaleGrid(g, side) : g;
  }

  function gridFrom(code) {
    var side = sideFromCode(code);
    if (!side || !/^[0-9a-f]+$/.test(code)) return defaultGrid();
    var g = emptyGrid(side);
    for (var i = 0; i < code.length; i++) g[i] = parseInt(code.charAt(i), 16);
    return g;
  }

  function encodeGrid(grid) {
    var side = sideOf(grid);
    if (!grid || grid.length !== side * side) return "";
    var s = "";
    for (var i = 0; i < grid.length; i++) s += (grid[i] & 15).toString(16);
    return s;
  }

  function paintGrid(canvas, grid) {
    if (!grid || !grid.length) grid = defaultGrid();
    var side = sideOf(grid);
    if (canvas.width !== side || canvas.height !== side) {
      canvas.width = side;
      canvas.height = side;
    }
    var ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, side, side);
    for (var i = 0; i < grid.length; i++) {
      var col = PALETTE[grid[i]];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(i % side, (i / side) | 0, 1, 1);
    }
  }

  function validSprite(code) {
    return code === "" || (/^[0-9a-f]+$/.test(code) && sideFromCode(code) > 0);
  }

  var sb = null;
  var user = null;
  var ready = false;
  var timer = null;
  var pullGen = 0;

  function userKey(id) { return Slime.store.accountKey(id); }

  // True until this account has stored a lanyard name. An empty stored name
  // means they cleared the card, so that name is left alone.
  function neverNamed() {
    var meta = (user && user.user_metadata) || {};
    return !Object.prototype.hasOwnProperty.call(meta, "slime_name");
  }

  // The name Google put on the login, until this account has stored a lanyard
  // name of its own.
  function loginName() {
    if (!neverNamed()) return "";
    var meta = (user && user.user_metadata) || {};
    return String(meta.full_name || meta.name || "").trim().slice(0, 80);
  }

  // Email sign-up has no name. The first session with none goes to the lanyard,
  // once, and only when Google did not give a name to save.
  function askForName() {
    if (!user || !neverNamed() || loginName()) return;
    var key = "slimeib:lanyard:" + user.id;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch (e) { return; }
    if (typeof location === "undefined") return;
    var id = user.id;
    setTimeout(function () {
      if (!user || user.id !== id) return;
      if ((location.hash || "") === "#/profile") return;
      location.hash = "#/profile";
    }, 250);
  }

  function warn(res) {
    var err = res && res.error;
    if (err) console.warn("account:", err.message);
    return res;
  }

  // Name and slime only, for people you have a request with. Before the
  // 19 Dec SQL is run the function is missing; the profile read covers them then.
  function cards(ids) {
    if (!ids.length) return Promise.resolve({});
    return sb.rpc("request_cards", { ids: ids }).then(function (res) {
      var out = {};
      if (res.error) { console.warn("account:", res.error.message); return out; }
      (res.data || []).forEach(function (row) { out[row.user_id] = row; });
      return out;
    }, function () { return {}; });
  }

  var whole = Slime.store.whole;
  function payload(json) {
    return JSON.parse(json, function (k, v) { return typeof v === "string" ? whole(v) : v; });
  }

  // No request may hang for ever: after a while it counts as failed and is called off.
  function within(query, ms) {
    var stop = typeof AbortController === "function" ? new AbortController() : null;
    if (stop && query.abortSignal) query = query.abortSignal(stop.signal);
    return new Promise(function (ok, no) {
      var t = setTimeout(function () { if (stop) stop.abort(); no(new Error("timeout")); }, ms);
      query.then(function (r) { clearTimeout(t); ok(r); }, function (e) { clearTimeout(t); no(e); });
    }).then(function (r) { return r || {}; }, function (err) { return { error: err || new Error("failed") }; });
  }

  /* ---------------------------------------------------------------- sync
     The rule: nothing is written to the account before the account's own row
     has been read once (ready). A failed read is never taken for an empty
     account; it is tried again. Work done before that is kept by the store.
     Two copies are never put in each other's place, they are joined (join() in
     store.js): when the account is read, when the page comes back to the front,
     and when a write finds that somebody else has written since. For that every
     write names the stamp it follows, so it can never land on such a row; the
     row is read, joined, and the write is made again. Only an import, a reset
     or a pour wins as a whole, over what was there before it. */
  var REQUEST_MS = 15000;
  var accountAt = 0;        // time stamp of the row on the account, as last seen or written
  var accountStamp = "";    // the same as the database spells it, "" without a row
  var sharedFor = -1;       // the last real work that friends have the numbers of
  var unsaved = false;      // the last write failed
  var failed = false;       // the first read failed
  var stale = false;        // the page still shows the copy from before
  var reading = null;
  var sending = Promise.resolve(true);
  var retryTimer = null, tries = 0;

  function tell() {
    if (!Slime.note) return;
    Slime.note("load", failed && !ready ? "Your progress could not be loaded yet. Trying again." : "");
    Slime.note("save", unsaved ? "Not saved to your account yet. Trying again." : "");
  }

  function retryLater() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(retry, Math.min(30000, 2000 * Math.pow(2, tries)));
    tries++;
  }

  function retry() {
    if (!user) return;
    if (!ready) pull();
    else if (unsaved) push();
    else look();
  }

  // Has another device saved since? The stamp is small, the progress is not.
  function look() {
    var gen = pullGen;
    within(sb.from("learner_state").select("updated_at").maybeSingle(), REQUEST_MS).then(function (seen) {
      if (gen === pullGen && !seen.error && seen.data && seen.data.updated_at !== accountStamp) pull();
    });
  }

  // The page is in front again: what other tabs and other devices did comes in.
  function front() {
    if (Slime.store.fromTab()) freshen();
    retry();
  }
  window.addEventListener("online", retry);
  window.addEventListener("pageshow", function (e) { if (e.persisted) front(); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) front(); });
  window.addEventListener("storage", function (e) {
    if ((!e.key || e.key === Slime.store.ledgerKey()) && Slime.store.fromTab()) freshen();
  });

  // Resolves to true when the account has everything this copy has. One at a
  // time, so an older copy can never arrive after a newer one.
  // A long history on a slow line needs longer: 5 KB a second is enough. auth.js does the same.
  function sendMs(json) { return REQUEST_MS + json.length / 5; }

  function push() {
    sending = sending.then(send, send);
    return sending;
  }

  function send() {
    var S = Slime.store;
    if (!sb || !user || !ready || S.ledger() !== "account") return false;
    if (!S.waits()) return true;
    if (S.syncedAt() <= accountAt) S.restamp(accountAt);
    return write(1);
  }

  function write(round) {
    var S = Slime.store, at = S.syncedAt(), t = Date.now();
    var gen = pullGen, stamp = new Date(at).toISOString(), table = sb.from("learner_state");
    var json = S.exportJSON(), row = { payload: payload(json), updated_at: stamp };
    if (!accountStamp) row.user_id = user.id;
    return within((accountStamp
      ? table.update(row).eq("user_id", user.id).eq("updated_at", accountStamp)
      : table.insert(row)).select("user_id"), sendMs(json)).then(function (res) {
      if (gen !== pullGen) return false;
      var taken = res.error && String(res.error.code) === "23505";   // there is a row by now
      if (res.error && !taken) return notSaved(res);
      if (!taken && res.data && res.data.length) return saved(at, stamp, t);
      // Nothing was written: the account is not what this copy follows any more.
      return read().then(function (seen) {
        if (gen !== pullGen) return false;
        if (seen.error || round > 3) return notSaved(seen);
        if (joined(seen.data || null)) freshen();
        // Also when an earlier try did arrive and only its answer was lost.
        if (!S.waits()) { sent(); share(); return true; }
        if (S.syncedAt() <= accountAt) S.restamp(accountAt);
        return write(round + 1);
      });
    });
  }

  function read() {
    return within(sb.from("learner_state").select("payload,updated_at").maybeSingle(), sendMs(Slime.store.exportJSON()));
  }

  // Joins the account's row with this copy. True when this copy got something from it.
  function joined(row) {
    var has = Boolean(row && row.payload && row.payload.version === 1);
    accountAt = has ? Date.parse(row.updated_at) || 1 : 0;
    accountStamp = row ? row.updated_at : "";
    return Slime.store.fromAccount(has ? row.payload : null, accountAt);
  }

  // Nothing is waiting to be sent any more.
  function sent() {
    unsaved = false;
    tries = 0;
    clearTimeout(retryTimer);
    tell();
  }

  function saved(at, stamp, t) {
    accountAt = at;
    accountStamp = stamp;
    Slime.store.arrived(at, t);
    if (!Slime.store.waits()) sent();
    else {
      // Something was done while this was on its way.
      clearTimeout(timer);
      timer = setTimeout(push, 700);
    }
    share();
    return true;
  }

  // New numbers for friends only after real work, not after a page was opened.
  function share() {
    var at = Slime.store.workedAt();
    if (at === sharedFor) return;
    sharedFor = at;
    pushShare();
  }

  function notSaved(res) {
    warn(res);
    unsaved = true;
    tell();
    retryLater();
    return false;
  }

  // Reads the account's row. Resolves to true when this copy and the account agree.
  function pull() {
    if (!sb || !user) return Promise.resolve(false);
    if (reading) return reading;
    var gen = pullGen;
    clearTimeout(retryTimer);
    reading = read().then(function (res) {
      if (gen !== pullGen) return false;
      reading = null;
      if (!res.error) return took(res.data || null);
      warn(res);
      var first = !ready && !failed;
      if (!ready) failed = true;
      tell();
      retryLater();
      if (first && stale) redraw();
      return false;
    });
    return reading;
  }

  function took(row) {
    var first = !ready, news = joined(row);
    ready = true;
    failed = false;
    tries = 0;
    tell();
    if (!Slime.store.waits()) share();   // otherwise it goes with the save
    var done = push();
    if (first && (news || stale)) redraw();
    else if (news) freshen();
    stale = false;
    return done;
  }

  function refresh() {
    if (Slime.refresh) Slime.refresh();
    else if (Slime.route) Slime.route();
  }

  // The data behind the page changed. Somebody in the middle of a question keeps it.
  function redraw() {
    if (!Slime.midWork || !Slime.midWork()) refresh();
  }

  // The same for what comes in later: a lesson, a map or a form stays as it is.
  function freshen() {
    if (Slime.freshen) Slime.freshen();
    else redraw();
  }

  function pause() {
    pullGen++;
    clearTimeout(timer);
    clearTimeout(retryTimer);
    ready = false; unsaved = false; failed = false; stale = false;
    reading = null;
    accountAt = 0;
    accountStamp = "";
    sharedFor = -1;
    tries = 0;
    tell();
  }

  // auth.js leaves "<user id>|saved|<time stamp>" here when Sign out was pressed
  // and all up to that stamp was saved. Every open tab compares with the same
  // stamp, so none drops work that the account does not have. 0: nothing to drop.
  function leftAt(id) {
    try {
      var left = (localStorage.getItem("slimeib:left") || "").split("|");
      return left[0] === id && left[1] === "saved" ? Number(left[2]) || 0 : 0;
    } catch (e) { return 0; }
  }

  // Does the copy in this browser hold work that is later than that stamp?
  function ahead(id, at) {
    var s = Slime.store.readLedger(userKey(id));
    return at !== Infinity && s.syncedAt > at && Slime.store.waits(s);
  }

  document.addEventListener("auth:change", function (e) {
    var next = e.detail.user || null;
    var S = Slime.store;
    sb = e.detail.client || sb;
    if (next && user && user.id === next.id) {
      user = next;
      return;
    }
    // Nobody was here and nobody is: the page has no reason to change.
    if (!next && !user && S.ledger() === "browser") return;
    var was = user;
    pause();
    user = next;
    if (user) {
      try { localStorage.removeItem("slimeib:left"); } catch (err) { /* private mode */ }
      stale = S.useLedger(userKey(user.id)) || !S.hasWork();
      // The pages about the account show it at once; the others wait for its progress.
      if (Slime.needsUser && Slime.needsUser()) refresh();
      pull();
      Slime.account.loadProfile().then(function (row) {
        if (!String(row.display_name || "").trim()) askForName();
        if (!row.display_name && !row.sprite) return;
        document.dispatchEvent(new CustomEvent("slime:profile", {
          detail: { display_name: row.display_name || "", sprite: row.sprite || "" }
        }));
      }, function () { /* the header keeps the login name */ });
    } else {
      var at = was ? leftAt(was.id) : 0;
      S.useLedger(S.guestKey(), { discard: at === Infinity || S.syncedAt() <= at || (at && !S.waits()) });
      if (at && !ahead(was.id, at)) {
        try { localStorage.removeItem(userKey(was.id)); } catch (err) { /* private mode */ }
      }
      refresh();
    }
  });

  // The numbers for friends, only with a real save: they carry the time of now.
  function pushShare() {
    if (!sb || !user || !ready || Slime.store.ledger() !== "account") return;
    within(sb.from("progress_public").upsert({
      user_id: user.id,
      share: Slime.store.progressShare(),
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id" }), REQUEST_MS).then(warn);
  }

  window.addEventListener("slime:progress", function () {
    if (!ready || !user || Slime.store.ledger() !== "account") return;
    clearTimeout(timer);
    timer = setTimeout(push, 700);
  });

  function need() {
    if (!sb || !user) return Promise.reject(new Error("Sign in first."));
    return Promise.resolve();
  }

  var NOT_CLIPPED = "Your lanyard is not saved yet. Stay on this page and try again.";

  // The words of a server are for developers: they go to the console, and the
  // student reads whether to wait or to try again.
  // down: the sentence for a service that does not answer, where the page keeps nothing.
  function friendly(error, down) {
    var m = (error && error.message) || "";
    var code = String((error && error.code) || ""), status = error && error.status;
    if (m) console.warn("account:", code, m);
    if (/different from the old/i.test(m)) return "Pick a password you have not used here before.";
    if (/password should be at least/i.test(m)) return "Passwords need to be at least 6 characters.";
    if (status === 0 || status >= 500 || /^(PGRST0|PGRST2|42P01|42883|08|53|57|XX)/.test(code) ||
        /fetch|load failed|network|timeout|timed out|abort|upstream|schema|does not exist|unavailable|gateway/i.test(m)) {
      return down || "The account service does not answer right now. Your work is safe in this browser. Try again in a few minutes.";
    }
    return "That did not work. Try again.";
  }

  // The four numbers are only saved while that person uses the site. A streak
  // nobody has saved for more than two days is over.
  function liveShare(row) {
    var share = {}, at = Date.parse(row.updated_at);
    Object.keys(row.share || {}).forEach(function (k) { share[k] = row.share[k]; });
    if (at && Date.now() - at > 2 * Slime.store.DAY) { share.grit = 0; share.streak = 0; }
    return share;
  }

  // The database does not have this function yet.
  function noFunction(error) {
    return Boolean(error) && /^(PGRST202|42883)$/.test(String(error.code || ""));
  }

  // Resolves to true when there was a request from this person to accept.
  function accept(id) {
    return sb.from("friendships").update({ status: "accepted" })
      .eq("requester", id).eq("addressee", user.id).select("requester").then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
        return Boolean(res.data && res.data.length);
      });
  }

  // Two people who both asked have two rows. One person is one row: the accepted
  // one, or else the request that can be answered here.
  function onePerPerson(rows) {
    var best = {};
    function rank(r) { return r.status === "accepted" ? 2 : r.addressee === user.id ? 1 : 0; }
    rows.forEach(function (r) {
      var id = r.requester === user.id ? r.addressee : r.requester;
      if (!best[id] || rank(r) > rank(best[id])) best[id] = r;
    });
    return Object.keys(best).map(function (id) { return best[id]; });
  }

  Slime.pixels = {
    PALETTE: PALETTE,
    emptyGrid: emptyGrid,
    defaultGrid: defaultGrid,
    gridFrom: gridFrom,
    encode: encodeGrid,
    paint: paintGrid,
    sideOf: sideOf,
    scaleGrid: scaleGrid
  };

  Slime.account = {
    user: function () { return user; },
    friendly: friendly,
    // Resolves to true when everything in this browser is on the account, also
    // what another tab has not sent.
    flush: function () {
      clearTimeout(timer);
      if (ready) Slime.store.catchUp();
      return push().then(function (ok) { return Boolean(ok && user) && !ahead(user.id, accountAt); });
    },
    savedAt: function () { return Slime.store.waits() ? accountAt : Math.max(accountAt, Slime.store.syncedAt()); },
    unsaved: function () { return unsaved || Slime.store.waits(); },
    failed: function () { return failed; },
    // auth.js: a session is stored, but the sign-in library or the server is out of reach.
    unreachable: function () {
      if (user || Slime.store.ledger() !== "account" || failed) return;
      failed = true;
      tell();
      if (!Slime.store.hasWork()) redraw();
    },
    loadProfile: function () {
      return need().then(function () {
        // Filter to the signed-in user: friends' profiles are readable too (friends.sql),
        // so without it maybeSingle() sees several rows and fails.
        return sb.from("profiles").select("display_name,note,exam_session,subjects,sprite,updated_at").eq("user_id", user.id).maybeSingle()
          .then(function (res) {
            if (res.error && /sprite/i.test(res.error.message || "")) {
              return sb.from("profiles").select("display_name,note,exam_session,subjects,updated_at").eq("user_id", user.id).maybeSingle();
            }
            return res;
          });
      }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
        var row = res.data || { display_name: "", note: "", exam_session: "", subjects: [] };
        if (!row.sprite && user.user_metadata && user.user_metadata.slime_sprite) {
          row.sprite = user.user_metadata.slime_sprite;
        }
        // Friends only see a saved lanyard name. Google already gave one, and
        // the header shows it, but the card is empty until the student saves.
        // Write that name once, and leave a name they chose, or cleared, alone.
        var given = loginName();
        if (String(row.display_name || "").trim() || !given) return row;
        return Slime.account.saveProfile({
          display_name: given,
          note: row.note,
          exam_session: row.exam_session,
          subjects: row.subjects,
          sprite: row.sprite
        }).then(function () {
          row.display_name = given;
          return row;
        }, function () { return row; });
      });
    },
    saveProfile: function (fields) {
      var sprite = String(fields.sprite || "");
      if (!validSprite(sprite)) sprite = "";
      var row = {
        user_id: user.id,
        display_name: whole(String(fields.display_name || "").trim().slice(0, 80)),
        note: whole(String(fields.note || "").trim().slice(0, 120)),
        exam_session: whole(String(fields.exam_session || "").trim().slice(0, 40)),
        subjects: (fields.subjects || []).filter(function (s) {
          return s === "math" || s === "physics" || s === "chemistry";
        }),
        sprite: sprite,
        updated_at: new Date().toISOString()
      };
      return need().then(function () {
        return sb.from("profiles").upsert(row, { onConflict: "user_id" }).then(function (res) {
          // An older database has no sprite column. A refused picture is not
          // that case: saving the card without it would throw the drawing away.
          if (res.error && /column .*sprite|sprite.*does not exist|Could not find the 'sprite'/i.test(res.error.message || "")) {
            var copy = {
              user_id: row.user_id, display_name: row.display_name, note: row.note,
              exam_session: row.exam_session, subjects: row.subjects, updated_at: row.updated_at
            };
            return sb.from("profiles").upsert(copy, { onConflict: "user_id" });
          }
          return res;
        });
      }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error, NOT_CLIPPED));
        // A 64 or 128 picture is too long for the login metadata. The header
        // reads it from the profile. A 32 picture is still copied there, so an
        // older page can show it.
        var metaSprite = sprite.length === 1024 ? sprite : "";
        if (user) {
          user.user_metadata = Object.assign({}, user.user_metadata || {}, {
            slime_name: row.display_name,
            slime_sprite: metaSprite
          });
        }
        document.dispatchEvent(new CustomEvent("slime:profile", {
          detail: { display_name: row.display_name, sprite: sprite }
        }));
        // The card is already stored. The header name is a copy on the login,
        // so a failure there must not undo the save.
        return sb.auth.updateUser({ data: { slime_name: row.display_name, slime_sprite: metaSprite } })
          .then(function (upd) {
            if (upd && upd.error) return sb.auth.updateUser({ data: { slime_name: row.display_name } });
            return upd;
          }, function () { return { error: null }; });
      }).then(function (res) {
        if (res && res.error) console.warn("account:", res.error.message);
        return row;
      });
    },
    clearProfile: function () {
      return need().then(function () {
        return sb.from("profiles").delete().eq("user_id", user.id);
      }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
        return sb.auth.updateUser({ data: { slime_name: "", slime_sprite: "" } });
      });
    },
    setPassword: function (password) {
      return need().then(function () {
        return sb.auth.updateUser({ password: password });
      }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
      });
    },
    pourGuest: function () {
      return need().then(function () {
        return ready || pull();
      }).then(function () {
        if (!ready) throw new Error("Your account's progress has not loaded yet, so nothing was changed. Try again in a moment.");
        Slime.store.replace(Slime.store.readLedger(Slime.store.guestKey()));
        clearTimeout(timer);
        return push();
      }).then(function (saved) {
        refresh();
        if (!saved) throw new Error("Poured here, but not saved to your account yet." + (unsaved ? " Trying again." : ""));
      });
    },
    searchPeople: function (q) {
      return need().then(function () {
        return sb.rpc("search_profiles", { q: whole(String(q || "").slice(0, 80)) });
      }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
        return res.data || [];
      });
    },
    listFriends: function () {
      return need().then(function () {
        return sb.from("friendships").select("requester,addressee,status,created_at");
      }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
        var rows = onePerPerson(res.data || []);
        var ids = {};
        rows.forEach(function (r) {
          ids[r.requester === user.id ? r.addressee : r.requester] = true;
        });
        var list = Object.keys(ids);
        if (!list.length) return { rows: rows, profiles: {} };
        return sb.from("profiles").select("user_id,display_name,sprite,subjects,note").in("user_id", list)
          .then(function (p) {
            if (p.error) throw new Error(friendly(p.error));
            var profiles = {};
            (p.data || []).forEach(function (row) { profiles[row.user_id] = row; });
            // A pending request can't read the profile (friends_pending_private.sql),
            // only the name and slime through request_cards.
            var missing = list.filter(function (id) { return !profiles[id]; });
            return cards(missing).then(function (extra) {
              Object.keys(extra).forEach(function (id) { profiles[id] = extra[id]; });
              return { rows: rows, profiles: profiles };
            });
          });
      });
    },
    requestFriend: function (id) {
      return need().then(function () {
        if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("That account id is not valid.");
        if (id === user.id) throw new Error("That is your own account.");
        // They may have asked first. Accepting that keeps it one connection.
        return accept(id);
      }).then(function (accepted) {
        if (accepted) return true;
        return sb.from("friendships").insert({ requester: user.id, addressee: id, status: "pending" }).then(function (res) {
          if (res.error) {
            if (/duplicate|unique/i.test(res.error.message || "")) throw new Error("That request is already there.");
            if (/too many open requests/i.test(res.error.message || "")) {
              throw new Error("You have 20 requests waiting. Cancel one before you send another.");
            }
            throw new Error(friendly(res.error));
          }
          return false;
        });
      });
    },
    acceptFriend: function (id) {
      return need().then(function () { return accept(id); }).then(function (accepted) {
        if (!accepted) throw new Error("This request was taken back.");
      });
    },
    endFriend: function (id) {
      return need().then(function () {
        if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("That account id is not valid.");
        return sb.from("friendships").delete().or(
          "and(requester.eq." + id + ",addressee.eq." + user.id + "),and(requester.eq." + user.id + ",addressee.eq." + id + ")"
        );
      }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
      });
    },
    // The request stays declined, so it cannot be sent again. Before
    // friends_decline_and_block.sql has run it is deleted, as it always was.
    declineFriend: function (id) {
      return need().then(function () { return sb.rpc("decline_request", { who: id }); }).then(function (res) {
        if (noFunction(res.error)) return Slime.account.endFriend(id);
        if (res.error) throw new Error(friendly(res.error));
      });
    },
    // The people this person blocked, or null before that file has run.
    blockedPeople: function () {
      return need().then(function () { return sb.rpc("blocked_people"); }).then(function (res) {
        if (noFunction(res.error)) return null;
        if (res.error) throw new Error(friendly(res.error));
        return res.data || [];
      });
    },
    blockPerson: function (id) {
      return need().then(function () { return sb.rpc("block_person", { who: id }); }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
        if (!res.data) throw new Error("This person is no longer on your list.");
      });
    },
    unblockPerson: function (id) {
      return need().then(function () {
        return sb.from("friend_blocks").delete().eq("blocker", user.id).eq("blocked", id);
      }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
      });
    },
    openFriend: function (id) {
      return need().then(function () {
        if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("That account id is not valid.");
        return Promise.all([
          sb.from("profiles").select("user_id,display_name,note,subjects,sprite").eq("user_id", id).maybeSingle(),
          sb.from("progress_public").select("share,updated_at").eq("user_id", id).maybeSingle(),
          sb.from("friendships").select("status,requester,addressee").or(
            "and(requester.eq." + id + ",addressee.eq." + user.id + "),and(requester.eq." + user.id + ",addressee.eq." + id + ")"
          )
        ]);
      }).then(function (res) {
        res.forEach(function (r) { if (r.error) throw new Error(friendly(r.error)); });
        var link = onePerPerson(res[2].data || [])[0] || null;
        if (res[0].data || !link) return { link: link, profile: res[0].data, share: res[1].data };
        return cards([id]).then(function (extra) {
          return { link: link, profile: extra[id] || null, share: res[1].data };
        });
      }).then(function (got) {
        var link = got.link;
        return {
          profile: got.profile,
          share: got.share ? liveShare(got.share) : null,
          sharedAt: got.share ? Date.parse(got.share.updated_at) || 0 : 0,
          status: link ? link.status : null,
          incoming: link ? link.addressee === user.id : false
        };
      });
    },
    deleteAccount: function () {
      var id = user && user.id;
      var key = id && userKey(id);
      return need().then(function () {
        return sb.rpc("delete_own_account");
      }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
        pause();
        user = null;
        Slime.store.useLedger(Slime.store.guestKey(), { discard: true });
        try { localStorage.setItem("slimeib:left", id + "|saved|Infinity"); } catch (e) { /* private mode */ }
        if (key) {
          try { localStorage.removeItem(key); } catch (e) { /* private mode */ }
        }
        return sb.auth.signOut();
      }).then(refresh);
    }
  };
}());
