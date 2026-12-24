/* The privacy page, #/privacy.

   Two facts are missing. Ian fills them in here, between the quotes, and only
   after supabase/migrations/20261224210000_delete_unused_accounts.sql has been
   run, because the page promises the 12 months:
     CONTACT  the address of the project mailbox that answers questions
     COUNTRY  the country the database is in, written as in "in Norway":
              Supabase -> Project Settings -> General shows the region
   While one of them is empty there is no page and no link. With both, the page
   opens, and a link to it stands in the footer and in the sign-in window.

   Everything it says was read from the code. Whoever changes what is saved
   (store.js, account.js), who can see it (supabase/migrations) or what is
   loaded from elsewhere (boot.js, auth.js) changes the sentence here too. */
(function () {
  "use strict";

  var CONTACT = "";
  var COUNTRY = "";

  if (!CONTACT || !COUNTRY) return;

  var Slime = window.Slime;
  var h = Slime.ui.h;

  function mail() { return h("a", { href: "mailto:" + CONTACT }, CONTACT); }

  Slime.views.privacy = function (view) {
    document.title = "Privacy · SlimeIB";
    view.append(
      h("header.page-head",
        h("h1", { tabindex: "-1" }, "Privacy"),
        h("p.lede", "What SlimeIB keeps about you, who can see it, and how to delete it. Questions? Write to ", mail(), ".")),

      h("section.panel",
        h("h2", "What is kept"),
        h("p", h("b", "Without an account"), " every lesson and question is open, and your progress stays in this browser: your answers and results, " +
          "notes on mistakes, ratings and settings, and the title and first 240 characters of a school test you paste in. " +
          "Unfinished tests and texts are gone when you close the tab."),
        h("p", h("b", "With an account"), " that same progress is saved on the account, with your email address, a password or the details Google sends " +
          "(such as your name), your lanyard, your friends, friend requests and blocked people. An older version of the site also saved topic marks and simulation settings. " +
          "The person who runs SlimeIB can open all of this, except your password. Accounts are for students aged 16 or over.")),

      h("section.panel",
        h("h2", "What other students see"),
        h("p", "Your email address, answers and notes: nobody."),
        h("p", "The name on your lanyard and your slime: signed-in students who search for two letters or more of that name, anybody you have a friend request with, and anybody who blocked you. " +
          "Without a name on it, the search does not find you."),
        h("p", "Your whole lanyard, how much of each subject you have done, your streak and the day it was last saved: only friends, once the request is accepted.")),

      h("section.panel",
        h("h2", "Who else gets something"),
        h("p", h("b", "Supabase"), ", in " + COUNTRY + ", stores the accounts and everything saved on them."),
        h("p", h("b", "Google"), " sends the fonts on every visit. If you sign in with Google, it also knows that you use SlimeIB."),
        h("p", h("b", "esm.sh"), " sends the sign-in program when you open the sign-in window or are signed in. ", h("b", "Vercel"), " sends the pages."),
        h("p", "Each of them sees your internet address. The site has no ads and no visitor counter.")),

      h("section.panel",
        h("h2", "How to delete it"),
        h("p", h("b", "Progress: "), "press Reset all progress on the ", h("a", { href: "#/progress" }, "Progress"),
          " page. Signed in, it is deleted on the account and all your devices; signed out, in this browser."),
        h("p", h("b", "Account: "), "press Dissolve on your ", h("a", { href: "#/profile" }, "Lanyard"),
          ". The login and everything saved on the account go at once. If you cannot sign in, write to ", mail(), "."),
        h("p", h("b", "Signing out"), " deletes nothing from the account. It takes the account's copy out of this browser, unless your last answers could not be saved: " +
          "then the copy stays until you sign in here again."),
        h("p", h("b", "Not used for 12 months: "), "the account is deleted with everything on it. No email comes first, so export your progress on the Progress page if you want to keep it.")));
    return {};
  };

  function link() { return h("a", { href: "#/privacy" }, "Privacy"); }

  document.querySelector(".site-foot p").append(" ", link());

  // On the page itself the address does not change, so the window is closed here.
  var inWindow = link();
  inWindow.addEventListener("click", function () { document.getElementById("auth-dialog").close(); });
  document.querySelector(".auth-lede").append(" ", inWindow);
}());
