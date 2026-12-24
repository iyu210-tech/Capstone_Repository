/* Bottom navigation for phones.
 *
 * The bar sits within thumb reach and stays reachable from halfway down a long
 * lesson. app.js marks the current tab (it owns every [data-nav] link), so all
 * that is left here is the account tab.
 *
 * It is display:none above 860px, where the header has room to do its job.
 */
(function () {
  "use strict";

  var btn = document.getElementById("mnav-account");
  if (btn) {
    // The header button is the one auth.js owns; clicking it here keeps a single
    // implementation rather than a second copy of the sign-in logic.
    btn.addEventListener("click", function () {
      var slot = document.getElementById("account");
      if (slot && slot.dataset.signed === "in") {
        location.hash = "#/profile";
        return;
      }
      var b = document.querySelector("#account button");
      if (b) b.click();
    });
  }

  // The header's "Other" menu, and the phone bar's copy of it.
  wireMenu(document.querySelector(".nav-more-btn"), document.getElementById("nav-more-menu"));
  wireMenu(document.getElementById("mnav-more-btn"), document.getElementById("mnav-more-menu"));

  function wireMenu(moreBtn, moreMenu) {
    if (!moreBtn || !moreMenu) return;
    function closeMore() {
      moreMenu.hidden = true;
      moreBtn.setAttribute("aria-expanded", "false");
    }
    moreBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      var open = moreMenu.hidden;
      moreMenu.hidden = !open;
      moreBtn.setAttribute("aria-expanded", open ? "true" : "false");
    });
    document.addEventListener("click", function (e) {
      if (moreMenu.hidden || moreMenu.contains(e.target) || moreBtn.contains(e.target)) return;
      closeMore();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape" || moreMenu.hidden) return;
      var inside = moreMenu.contains(document.activeElement);
      closeMore();
      if (inside) moreBtn.focus();
    });
    // Tabbing past the last entry leaves the menu, so it closes. A press on
    // something without a focus has no relatedTarget; the click above covers it.
    [moreBtn, moreMenu].forEach(function (el) {
      el.addEventListener("focusout", function (e) {
        var to = e.relatedTarget;
        if (to && !moreMenu.contains(to) && !moreBtn.contains(to)) closeMore();
      });
    });
    window.addEventListener("hashchange", closeMore);
  }
}());
