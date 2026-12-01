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

  window.addEventListener("slime:progress", function () {
    if (!ready || !user || Slime.store.ledger() !== "account") return;
    clearTimeout(timer);
    timer = setTimeout(push, 700);
  });

  function need() {
    if (!sb || !user) return Promise.reject(new Error("Sign in first."));
    return Promise.resolve();
  }

  function friendly(error) {
    var m = (error && error.message) || "Something went wrong.";
    if (/learner_state|profiles|schema cache|does not exist|delete_own_account/i.test(m)) {
      return "That part of the database is not there yet. Run supabase/migrations/20261201000000_profile.sql in the Supabase SQL editor, then try again.";
    }
    return m;
  }

  Slime.account = {
    user: function () { return user; },
    flush: function () {
      clearTimeout(timer);
      return push();
    },
    loadProfile: function () {
      return need().then(function () {
        return sb.from("profiles").select("display_name,note,exam_session,subjects,updated_at").maybeSingle();
      }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
        return res.data || { display_name: "", note: "", exam_session: "", subjects: [] };
      });
    },
    saveProfile: function (fields) {
      var row = {
        user_id: user.id,
        display_name: String(fields.display_name || "").trim().slice(0, 80),
        note: String(fields.note || "").trim().slice(0, 280),
        exam_session: String(fields.exam_session || "").trim().slice(0, 40),
        subjects: (fields.subjects || []).filter(function (s) {
          return s === "math" || s === "physics" || s === "chemistry";
        }),
        updated_at: new Date().toISOString()
      };
      return need().then(function () {
        return sb.from("profiles").upsert(row, { onConflict: "user_id" });
      }).then(function (res) {
        if (res.error) throw new Error(friendly(res.error));
        return sb.auth.updateUser({ data: { slime_name: row.display_name } });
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
        return sb.auth.updateUser({ data: { slime_name: "" } });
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
