/* Friends: find an account, request access, and lay their chart over yours.
   Scores live in progress_public, which only an accepted friend can read.
   The SQL is supabase/migrations/20261213100000_friends.sql; declining for good and
   blocking came with 20261224200000_friends_decline_and_block.sql. */
(function () {
  "use strict";

  var Slime = window.Slime;
  var U = Slime.ui, h = U.h;
  var views = Slime.views = Slime.views || {};

  function me() {
    return Slime.account && Slime.account.user && Slime.account.user();
  }

  function sprite(code) {
    var c = h("canvas.friend-sprite", { width: "32", height: "32", "aria-hidden": "true" });
    if (Slime.pixels) Slime.pixels.paint(c, Slime.pixels.gridFrom(code || ""));
    return c;
  }

  function signIn() {
    var b = document.querySelector("#account button");
    if (b) b.click();
  }

  function otherId(row, mine) {
    return row.requester === mine ? row.addressee : row.requester;
  }

  views.friends = function (view) {
    document.title = "Friends · SlimeIB";
    view.appendChild(h("header.page-head",
      h("h1", { tabindex: "-1" }, "Friends"),
      h("p.lede", "Find someone by the name on their lanyard. Once you are both connected, their chart is drawn over yours.")));

    var user = me();
    if (!user) {
      view.appendChild(h("section.panel",
        h("h2", "Sign in to look people up"),
        h("p", "Accounts are how a chart can follow a person. Signed out, there is no one to find."),
        h("button.btn.primary", { type: "button", onclick: signIn }, "Sign in")));
      return {};
    }

    var msg = h("p.auth-msg", { role: "status", hidden: true });
    var results = h("ul.friend-results");
    var lists = h("div.friend-lists");
    var q = h("input.big-search", { type: "search", placeholder: "Their display name", "aria-label": "Search for a friend" });

    function say(text) { msg.textContent = text || ""; msg.hidden = !text; }

    // One press counts: the button rests while the site waits for the answer.
    function action(label, cls, work, done) {
      var b = h("button.btn" + cls, { type: "button" }, label);
      b.addEventListener("click", function () {
        if (b.disabled) return;
        b.disabled = true;
        work().then(function (res) { done(b, res); paint(); }, function (err) { b.disabled = false; say(err.message); paint(); });
      });
      return b;
    }
    function compare(id) { return h("a.btn", { href: "#/friend/" + id }, "Compare"); }

    function paintPerson(person, action) {
      var name = person.display_name || "Unnamed slime";
      return h("li.friend-row",
        sprite(person.sprite),
        h("span.friend-name", name),
        action);
    }

    // Two calls can overlap: only the newest answer fills the page.
    var paintNo = 0, searchNo = 0;
    function paint() {
      var no = ++paintNo;
      Promise.all([Slime.account.listFriends(), Slime.account.blockedPeople()]).then(function (got) {
        if (no !== paintNo) return;
        var pack = got[0], blocked = got[1];
        lists.innerHTML = "";
        var incoming = [], outgoing = [], accepted = [];
        pack.rows.forEach(function (row) {
          var id = otherId(row, user.id);
          var person = pack.profiles[id] || { user_id: id, display_name: "A slime", sprite: "" };
          person.user_id = id;
          person.declined = row.status === "declined";
          if (row.status === "accepted") accepted.push(person);
          else if (row.addressee === user.id) incoming.push(person);
          else outgoing.push(person);
        });
        function section(title, people, empty, actionFor) {
          return h("section.panel",
            h("h2", title),
            people.length ? h("ul.friend-results", people.map(function (p) {
              return paintPerson(p, actionFor(p));
            })) : h("p.muted", empty));
        }
        // No list, no button: the database does not know about blocking yet.
        function block(p) {
          var name = p.display_name || "Unnamed slime";
          return blocked && action("Block", ".ghost", function () {
            if (!confirm("Block " + name + "? You will not see each other any more, and " + name + " cannot ask again.")) return Promise.resolve(false);
            return Slime.account.blockPerson(p.user_id).then(function () { results.innerHTML = ""; say(name + " is blocked."); });
          }, function () {});
        }
        lists.append(
          section("Requests", incoming, "No requests waiting.", function (p) {
            return h("span.friend-actions",
              action("Accept", ".primary", function () { return Slime.account.acceptFriend(p.user_id); },
                function () { say("Connected."); }),
              action("Decline", ".ghost", function () { return Slime.account.declineFriend(p.user_id); },
                function () { say("Request declined."); }),
              block(p));
          }),
          section("Waiting on them", outgoing, "You have not sent a request.", function (p) {
            if (p.declined) return h("span.muted", "Request sent");
            return action("Cancel", ".ghost", function () { return Slime.account.endFriend(p.user_id); },
              function () { say("Request cancelled."); });
          }),
          section("Connected", accepted, "Search for a name to send the first request.", function (p) {
            var name = p.display_name || "Unnamed slime";
            return h("span.friend-actions", compare(p.user_id),
              action("Remove", ".ghost", function () {
                if (!confirm("Remove " + name + " from your friends?")) return Promise.resolve(false);
                return Slime.account.endFriend(p.user_id).then(function () { say("Removed."); });
              }, function () {}),
              block(p));
          }));
        if (blocked && blocked.length) {
          lists.append(section("Blocked", blocked, "", function (p) {
            return action("Unblock", ".ghost", function () { return Slime.account.unblockPerson(p.user_id); },
              function () { say("Unblocked."); });
          }));
        }
      }, function (err) { if (no === paintNo) say(err.message); });
    }

    var form = h("form.friend-search", { onsubmit: function (e) {
      e.preventDefault();
      var term = q.value.trim(), no = ++searchNo;
      results.innerHTML = "";
      if (term.length < 2) { say("Type at least two letters of their name."); return; }
      say("Searching…");
      Slime.account.listFriends().then(function (pack) {
        var linked = {};
        pack.rows.forEach(function (row) { linked[otherId(row, user.id)] = row; });
        return Slime.account.searchPeople(term).then(function (people) {
          if (no !== searchNo) return;
          results.innerHTML = "";
          // The database sends at most 12 names.
          say(!people.length ? "No lanyard uses that name." : people.length >= 12
            ? "Only the first 12 names are shown. Type more of the name to narrow it down." : "");
          people.forEach(function (p) {
            var row = linked[p.user_id];
            var side;
            if (row && row.status === "accepted") {
              side = compare(p.user_id);
            } else if (row && row.addressee === user.id) {
              side = action("Accept", ".primary", function () { return Slime.account.acceptFriend(p.user_id); },
                function (b) { say("Connected."); b.replaceWith(compare(p.user_id)); });
            } else if (row) {
              side = h("span.muted", "Request sent");
            } else {
              side = action("Add", "", function () { return Slime.account.requestFriend(p.user_id); }, function (b, connected) {
                say(connected ? "Connected." : "Request sent. They choose whether you can see their chart.");
                b.replaceWith(connected ? compare(p.user_id) : h("span.muted", "Request sent"));
              });
            }
            results.appendChild(paintPerson(p, side));
          });
        });
      }).catch(function (err) { if (no === searchNo) say(err.message); });
    } }, q, h("button.btn.primary", { type: "submit" }, "Search"));

    view.append(form, msg, results, lists);
    paint();
    return {};
  };

  views.friend = function (view, id) {
    document.title = "Friend · SlimeIB";
    view.appendChild(h("header.page-head",
      h("h1", { tabindex: "-1" }, "Comparison"),
      h("p.lede", h("a", { href: "#/friends" }, "← Friends"))));
    var host = h("div");
    view.appendChild(host);
    var user = me();
    if (!user) {
      host.appendChild(h("section.panel",
        h("p", "Sign in to open a friend's chart."),
        h("button.btn.primary", { type: "button", onclick: signIn }, "Sign in")));
      return {};
    }
    Slime.account.openFriend(id).then(function (info) {
      host.innerHTML = "";
      if (!info.status) {
        host.appendChild(h("section.panel",
          h("h2", "No access yet"),
          h("p", "You can open a chart after the request is accepted."),
          h("a.btn", { href: "#/friends" }, "Back to friends")));
        return;
      }
      // Somebody without a lanyard has no profile; the friendship still counts.
      var profile = info.profile || { display_name: "A slime", sprite: "" };
      var name = profile.display_name || "Unnamed slime";
      var subjects = (profile.subjects || []).join(", ");
      host.appendChild(h("section.panel.friend-card",
        sprite(profile.sprite),
        h("div",
          h("h2", name),
          profile.note ? h("p", profile.note) : null,
          subjects ? h("p.muted", subjects) : null)));
      if (info.status !== "accepted") {
        host.appendChild(h("section.panel",
          h("p", info.incoming ? "Accept the request to lay their chart over yours." : "Waiting for them to accept. The chart stays hidden until then."),
          info.incoming ? h("button.btn.primary", { type: "button", onclick: function () {
            Slime.account.acceptFriend(id).then(function () { Slime.route(); }, function (err) {
              host.appendChild(h("p", err.message));
            });
          } }, "Accept") : null));
        return;
      }
      host.appendChild(h("section.panel.radar-panel",
        h("h2", "Overlaid"),
        info.share
          ? [Slime.charts.radar({ name: name, share: info.share }),
            info.sharedAt ? h("p.muted.small", "Last saved on " +
              new Date(info.sharedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long" }) + ".") : null]
          : h("p", "Their chart has not been saved yet. Yours is on your lanyard. Theirs appears after they next practice while signed in."),
        info.share ? null : Slime.charts.radar(),
        h("button.btn.ghost", { type: "button", onclick: function () {
          if (!confirm("Remove " + name + " from your friends?")) return;
          Slime.account.endFriend(id).then(function () { location.hash = "#/friends"; }, function (err) {
            host.appendChild(h("p", err.message));
          });
        } }, "Remove friend")));
    }, function (err) {
      host.appendChild(h("section.panel", h("p", err.message)));
    });
    return {};
  };
})();
