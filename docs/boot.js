/* The first script of the page. The others load one after another, and when one
   does not arrive the page stays empty or shows 0% without a word. This says so.
   A file of its own, because the security policy allows no new inline script. */
(function () {
  "use strict";

  // The three fonts; Comic Neue is for phones, which have no Comic Sans. Linked
  // in the page they keep it white while Google is slow or silent. Safari
  // waits for a stylesheet added by script too, but not for one that is only for
  // print, so it is made one for the screen when it is there.
  var fonts = document.createElement("link");
  fonts.rel = "stylesheet";
  fonts.href = "https://fonts.googleapis.com/css2?family=Comfortaa:wght@400;500;600;700&family=Comic+Neue:wght@400;700&family=Montserrat:wght@400;500;600;700&display=swap";
  fonts.media = "print";
  fonts.addEventListener("load", function () { fonts.media = "all"; });
  document.head.appendChild(fonts);

  var shown = false;
  window.addEventListener("error", function (e) {
    var el = e.target;
    if (shown || !el || el.tagName !== "SCRIPT" || !el.src || el.src.indexOf(location.origin + "/") !== 0) return;
    shown = true;
    var bar = document.createElement("div");
    bar.className = "site-note";
    bar.setAttribute("role", "alert");
    var line = document.createElement("p");
    line.textContent = "A part of the page did not load. ";
    var again = document.createElement("button");
    again.type = "button";
    again.className = "btn";
    again.textContent = "Reload";
    again.addEventListener("click", function () { location.reload(); });
    line.appendChild(again);
    bar.appendChild(line);
    var view = document.getElementById("view");
    view.parentNode.insertBefore(bar, view);
  }, true);
}());
