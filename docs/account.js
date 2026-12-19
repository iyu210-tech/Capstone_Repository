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
  // 32×32 slime. One hex digit per pixel, index into PALETTE. 0 is empty.
  var PALETTE = ["", "#000000", "#ffffff", "#2c7a25", "#6cc551", "#e2b000", "#c82828", "#285ac8", "#d7f5c8", "#143d12"];

  function emptyGrid() {
    var g = new Array(1024);
    for (var i = 0; i < 1024; i++) g[i] = 0;
    return g;
  }

  // Sampled from docs/logo.png: light green body, black outline, white shine.
  var LOGO_BLOB = "0000000000011111111110000000000000000000011111144111111000000000000000011114444444444111000000000000001114444444444444411100000000000114444444444444444411100000000011442222444444444444441100000001114222224444444444444411000000011422222244444444444444411000001144222224444444444444444411000014442224444444444444444444110001144444444444444444444444444100011444444444444444444444444441000144444444444444444111444444411001444444441114444411114444444410114444444411144444111144444444111144444444111444444111444444441111444444444444444444444444444411114444444444444444444444444444111144444444444114411444444444441111444444444441111144444444444411114444444444444444444444444444111144444444444444444444444444441111444444444444444444444444444411014444444444444444444444444444100144444444444444444444444444411001144444444444444444444444444110001144444444444444444444444411000001444444444444444444444444100000001144444444444444444444110000000000111111111111111111110000000000000000000000000000000000000000000000000000000000000000000000";

  function defaultGrid() {
    var g = emptyGrid();
    for (var i = 0; i < 1024; i++) g[i] = parseInt(LOGO_BLOB.charAt(i), 16) || 0;
    return g;
  }

  function gridFrom(code) {
    if (!code || code.length !== 1024 || !/^[0-9a-f]{1024}$/.test(code)) return defaultGrid();
    var g = emptyGrid();
    for (var i = 0; i < 1024; i++) g[i] = parseInt(code.charAt(i), 16);
    return g;
  }

  function encodeGrid(grid) {
    var s = "";
    for (var i = 0; i < 1024; i++) s += (grid[i] & 15).toString(16);
    return s;
  }

  function paintGrid(canvas, grid) {
    var ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, 32, 32);
    for (var i = 0; i < 1024; i++) {
      var col = PALETTE[grid[i]];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(i % 32, (i / 32) | 0, 1, 1);
    }
  }

  var sb = null;
  var user = null;
  var ready = false;
  var timer = null;
  var pullGen = 0;

  function userKey(id) { return "slimeib:user:" + id; }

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

  function push() {
    if (!sb || !user || Slime.store.ledger() !== "account") return Promise.resolve();
    var at = new Date(Slime.store.syncedAt() || Date.now()).toISOString();
    return sb.from("learner_state").upsert({
      user_id: user.id,
      payload: JSON.parse(Slime.store.exportJSON()),
      updated_at: at
    }, { onConflict: "user_id" }).then(warn, function (err) {
      console.warn("account:", err && err.message);
    });
  }

  function pull() {
    if (!sb || !user) return;
    var gen = ++pullGen;
    var id = user.id;
    ready = false;
    sb.from("learner_state").select("payload,updated_at").maybeSingle().then(function (res) {
      if (gen !== pullGen || !user || user.id !== id) return;
      if (res.error) {
        console.warn("account:", res.error.message);
        ready = true;
        return;
      }
      var row = res.data;
      var remoteAt = row ? (Date.parse(row.updated_at) || 0) : 0;
      if (row && row.payload && row.payload.version === 1 && remoteAt >= Slime.store.syncedAt()) {
        Slime.store.replace(row.payload, remoteAt);
        if (Slime.route) Slime.route();
      } else {
        push();
      }
      ready = true;
      pushShare();
    }, function (err) {
      console.warn("account:", err && err.message);
      ready = true;
    });
  }

  function refresh() {
    if (Slime.route) Slime.route();
  }

  document.addEventListener("auth:change", function (e) {
    var next = e.detail.user || null;
    var nextId = next && next.id;
    sb = e.detail.client || sb;
    if (nextId && user && user.id === nextId) {
      user = next;
      return;
    }
    user = next;
    ready = false;
    if (user) {
      Slime.store.useLedger(userKey(user.id));
      refresh();
      pull();
    } else {
      Slime.store.useLedger(Slime.store.guestKey());
      ready = false;
      refresh();
    }
  });

  function pushShare() {
    if (!sb || !user || Slime.store.ledger() !== "account") return;
    sb.from("progress_public").upsert({
      user_id: user.id,
      share: Slime.store.progressShare(),
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id" }).then(warn, function (err) {
      console.warn("account:", err && err.message);
    });
  }

  window.addEventListener("slime:progress", function () {
    if (!ready || !user || Slime.store.ledger() !== "account") return;
    clearTimeout(timer);
    timer = setTimeout(function () { push(); pushShare(); }, 700);
  });

  function need() {
    if (!sb || !user) return Promise.reject(new Error("Sign in first."));
    return Promise.resolve();
  }

  function friendly(error) {
    var m = (error && error.message) || "Something went wrong.";
    if (/learner_state|profiles|friendships|progress_public|search_profiles|schema cache|does not exist|delete_own_account/i.test(m)) {
      return "That part of the database is not there yet. Run the SQL files in supabase/migrations/ in the Supabase SQL editor, then try again.";
    }
    return m;
  }

  Slime.pixels = {
    PALETTE: PALETTE,
    emptyGrid: emptyGrid,
    defaultGrid: defaultGrid,
    gridFrom: gridFrom,
    encode: encodeGrid,
    paint: paintGrid
  };

  Slime.account = {
    user: function () { return user; },
    flush: function () {
      clearTimeout(timer);
      return push();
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
        return row;
      });
    },
    saveProfile: function (fields) {
      var sprite = String(fields.sprite || "");
      if (!/^[0-9a-f]{1024}$/.test(sprite)) sprite = "";
      var row = {
        user_id: user.id,
        display_name: String(fields.display_name || "").trim().slice(0, 80),
        note: String(fields.note || "").trim().slice(0, 120),
        exam_session: String(fields.exam_session || "").trim().slice(0, 40),
        subjects: (fields.subjects || []).filter(function (s) {
          return s === "math" || s === "physics" || s === "chemistry";
        }),
        sprite: sprite,
        updated_at: new Date().toISOString()
      };
      return need().then(function () {
        return sb.from("profiles").upsert(row, { onConflict: "user_id" }).then(function (res) {
          if (res.error && /sprite/i.test(res.error.message || "")) {
            var copy = {
              user_id: row.user_id, display_name: row.display_name, note: row.note,
              exam_session: row.exam_session, subjects: row.subjects, updated_at: row.updated_at
            };
            return sb.from("profiles").upsert(copy, { onConflict: "user_id" });
          }
          return res;
        });
      }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
        return sb.auth.updateUser({ data: { slime_name: row.display_name, slime_sprite: sprite } });
      }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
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
      var guest = Slime.store.readLedger(Slime.store.guestKey());
      Slime.store.replace(guest, Date.now());
      return push().then(function () { refresh(); });
    },
    searchPeople: function (q) {
      return need().then(function () {
        return sb.rpc("search_profiles", { q: String(q || "").slice(0, 80) });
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
        var rows = res.data || [];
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
        return sb.from("friendships").insert({ requester: user.id, addressee: id, status: "pending" });
      }).then(function (res) {
        if (res.error) {
          if (/duplicate|unique/i.test(res.error.message || "")) throw new Error("That request is already there.");
          throw new Error(friendly(res.error));
        }
      });
    },
    acceptFriend: function (id) {
      return need().then(function () {
        return sb.from("friendships").update({ status: "accepted" })
          .eq("requester", id).eq("addressee", user.id);
      }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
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
    openFriend: function (id) {
      return need().then(function () {
        if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("That account id is not valid.");
        return Promise.all([
          sb.from("profiles").select("user_id,display_name,note,exam_session,subjects,sprite").eq("user_id", id).maybeSingle(),
          sb.from("progress_public").select("share").eq("user_id", id).maybeSingle(),
          sb.from("friendships").select("status,requester,addressee").or(
            "and(requester.eq." + id + ",addressee.eq." + user.id + "),and(requester.eq." + user.id + ",addressee.eq." + id + ")"
          )
        ]);
      }).then(function (res) {
        res.forEach(function (r) { if (r.error) throw new Error(friendly(r.error)); });
        var link = (res[2].data || [])[0] || null;
        if (res[0].data || !link) return { link: link, profile: res[0].data, share: res[1].data };
        return cards([id]).then(function (extra) {
          return { link: link, profile: extra[id] || null, share: res[1].data };
        });
      }).then(function (got) {
        var link = got.link;
        return {
          profile: got.profile,
          share: got.share ? got.share.share : null,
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
        ready = false;
        user = null;
        Slime.store.useLedger(Slime.store.guestKey(), { discard: true });
        if (key) {
          try { localStorage.removeItem(key); } catch (e) { /* private mode */ }
        }
        return sb.auth.signOut();
      });
    }
  };
}());
