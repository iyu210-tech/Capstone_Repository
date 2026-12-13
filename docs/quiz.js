/* One assessed question: answer, progressive hints, worked solution,
   misconception feedback and mistake capture. Used by lessons, daily
   practice, the question bank and the Mistake Notebook alike, so a question
   behaves the same wherever it appears. */
(function () {
  "use strict";

  var Slime = window.Slime;
  var h = Slime.ui.h, D = Slime.data, S = Slime.store;
  var uid = 0;

  var SKILL_LABEL = {
    concept: "Concept", calculation: "Calculation",
    interpretation: "Interpretation", "multi-step": "Multi-step"
  };

  /* ----------------------------------------------------- numeric input */
  // Accepts what students actually type: 1.5e3, 1.5×10^3, 1.5 x 10^3, 3/4,
  // a Unicode minus, thousands commas, and a unit tacked on the end.
  function parseNumber(raw) {
    var s = String(raw || "").trim()
      .replace(/[−–]/g, "-").replace(/,/g, "").replace(/\s+/g, "")
      .replace(/(?:×|x|\*)10\^?\(?([-+]?\d+)\)?/i, "e$1");
    var m = s.match(/^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(?:\/([-+]?(?:\d+\.?\d*|\.\d+)))?/i);
    if (!m) return NaN;
    var v = parseFloat(m[1]);
    if (m[2] !== undefined) v = v / parseFloat(m[2]);
    return v;
  }

  function within(x, a) {
    if (a.abs !== undefined) return Math.abs(x - a.value) <= a.abs + 1e-12;
    if (!a.tol) return Math.abs(x - a.value) < 1e-9;
    return Math.abs(x - a.value) <= Math.abs(a.value) * a.tol + 1e-12;
  }

  // Short-answer matching: case-insensitive, unicode punctuation folded,
  // whitespace collapsed. Accepts the canonical text plus any accept[] aliases.
  function normalizeShort(raw) {
    return String(raw || "")
      .normalize("NFKC")
      .replace(/[−–—]/g, "-")
      .replace(/[×⋅·]/g, "x")
      .replace(/[‘’‛′]/g, "'")
      .replace(/[“”„″]/g, "\"")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  // A stored short answer that is really a number: "6 × 10−3", "1.28 × 103
  // kJ mol−1", "− 3", "0.100". The question import flattened powers of ten,
  // so "× 10" followed by digits is read as the exponent (6 × 10−3 = 0.006).
  // A unit after the number is allowed, as numeric questions allow it.
  // Anything else (words, formulas, lists, "1 2") is not a number: NaN.
  function answerNumber(text) {
    var s = String(text || "").normalize("NFKC")
      .replace(/[−–]/g, "-").replace(/[×⋅·]/g, "x").replace(/\s+/g, " ").trim();
    var m = s.match(/^([-+]?) ?(\d+(?:\.\d+)?)(?: ?[x*] ?10 ?\^? ?\(?([-+]?\d{1,3})\)?)?((?: [A-Za-zµμΩÅ°%]+(?:-?\d+)?\.?)*)$/);
    if (!m || /(?:^| )(?:and|or|to|then|x)\b/i.test(m[4])) return NaN;
    return parseFloat(m[1] + m[2] + (m[3] ? "e" + m[3] : ""));
  }

  function sameNumber(x, v) {
    if (!isFinite(x) || !isFinite(v)) return false;
    return x === v || Math.abs(x - v) <= 1e-9 * Math.max(Math.abs(x), Math.abs(v));
  }

  function shortMatch(given, a) {
    var g = normalizeShort(given);
    if (!g) return false;
    var opts = [a.text].concat(a.accept || []);
    for (var i = 0; i < opts.length; i++) {
      if (normalizeShort(opts[i]) === g) return true;
    }
    // Typed answers to the imported A–D questions are stored as "A: <option>".
    // The letter on its own, or the option itself, is the same answer.
    var text = String(a.text || "");
    var pick = text.match(/^\s*([A-D]):\s+(.+)$/);
    if (pick) {
      var l = pick[1].toLowerCase();
      if ([l, "(" + l + ")", l + ".", l + ")", l + ":"].indexOf(g) >= 0) return true;
      if (normalizeShort(pick[2]) === g) return true;
      text = pick[2];
    }
    // A number is checked as a number, so 6 × 10^-3, 6e-3 and 0.006 all match.
    var v = answerNumber(text);
    if (isNaN(v)) return false;
    return sameNumber(parseNumber(String(given).normalize("NFKC").replace(/⁄/g, "/")), v);
  }

  // A wrong number usually has a recognizable shape. Saying which one is far
  // more useful than "incorrect".
  function numericNudge(x, a) {
    var v = a.value;
    if (v !== 0 && within(-x, a)) return "Right size, wrong sign. Check the direction or the order of subtraction.";
    if (v !== 0 && x !== 0) {
      var r = x / v, k = Math.round(Math.log(Math.abs(r)) / Math.LN10);
      if (k !== 0 && Math.abs(Math.abs(r) / Math.pow(10, k) - 1) < 0.03)
        return "Off by a factor of 10" + (Math.abs(k) > 1 ? "^" + Math.abs(k) : "") +
          ". Check powers of ten and unit conversions (cm/m, kJ/J, minutes/seconds).";
      if (Math.abs(r - 2) < 0.03 || Math.abs(r - 0.5) < 0.03)
        return "Out by a factor of 2. Check for a missing ½ or a doubled term.";
      if (Math.abs(r - 1) < 0.1) return "Close. Check your rounding, or carry more significant figures through the working.";
    }
    return "Not quite. Try a hint, or compare your working with the solution.";
  }

  function genericWhy(why) {
    return !why || /not the best match for the stem/i.test(why);
  }

  // What a mark is for, without the working. Shown before the explanation
  // so a retry is still worth attempting.
  function markingPoints(q) {
    var steps = (q.solution || []).length;
    var out = [];
    if (q.format === "mcq") {
      out.push("1 mark, all or nothing, for the option that answers the stem.");
      out.push("A close option is still no mark. No working is required.");
    } else if (q.format === "short") {
      out.push("1 mark for the term, symbol, or short phrase.");
      out.push("Case does not matter. The wrong unit, charge, or state symbol is no mark.");
    } else {
      var method = Math.max(1, steps > 1 ? Math.min(steps, 4) - 1 : 1);
      var units = q.answer && q.answer.units ? " (" + q.answer.units + ")" : "";
      out.push("About " + (method + 1) + " marks: " + method + " for method and 1 for the final value" + units + ".");
      out.push("A correct setup with an arithmetic slip can still earn the method marks. The answer mark needs the value inside the allowed tolerance.");
      out.push("The right number from a wrong method does not earn the method marks.");
    }
    if (q.skill === "multi-step") {
      out.push("Each mark has to follow from the line before it. A later number that ignores an earlier result does not score.");
    }
    out.push("Hints are allowed, and recorded. A correct answer after a hint counts for less than an unaided one.");
    out.push("The explanation comes after this guide. You can retry first.");
    return out;
  }

  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* ------------------------------------------------------------ meta */
  function meta(q, showNode) {
    var n = D.node(q.node);
    return h("div.quiz-meta",
      showNode ? h("a.quiz-node", { href: "#/topic/" + n.id }, Slime.ui.subjectPill(n.subject), " " + n.title) : null,
      Slime.ui.diffDots(q.difficulty),
      h("span", SKILL_LABEL[q.skill] || q.skill),
      h("span", "~" + q.minutes + " min"),
      h("span", q.syllabus)
    );
  }

  /* ---------------------------------------------------------- render */
  // opts.onAttempt(result) fires each time an attempt is stored. A retry that
  // gets there replaces the first miss; the caller can keep the latest one.
  function render(q, opts) {
    opts = opts || {};
    var id = "q" + (++uid);
    var started = Date.now();
    var hintsUsed = 0, recorded = false, solved = false, revealed = false, guideShown = false;
    var hintBank = (opts.assist
      ? ["Name what the question is asking before you reach for a formula. The marking guide says which move earns the mark."]
      : []).concat(q.hints || []);

    var root = h("article.quiz", { "aria-labelledby": id + "-p", "data-q": q.id });
    if (opts.showMeta !== false) root.appendChild(meta(q, opts.showNode));
    root.appendChild(h("div.quiz-prompt", { id: id + "-p", html: q.prompt }));

    var form = h("form.quiz-form", { novalidate: true });
    var input = null, radios = [];
    if (q.format === "mcq") {
      var fs = h("fieldset.choices", h("legend.sr-only", "Choose one answer"));
      shuffle(q.choices).forEach(function (c, i) {
        var r = h("input", { type: "radio", name: id, value: String(q.choices.indexOf(c)), id: id + "-c" + i });
        radios.push(r);
        fs.appendChild(h("label.choice", { for: id + "-c" + i }, r, h("span", { html: c.text })));
      });
      form.appendChild(fs);
    } else if (q.format === "short") {
      input = h("input.num-input", {
        type: "text", autocomplete: "off", id: id + "-in",
        "aria-describedby": id + "-fmt"
      });
      form.appendChild(h("div.num-row",
        h("label", { for: id + "-in" }, "Your answer"),
        input
      ));
      form.appendChild(h("p.num-help", { id: id + "-fmt" },
        "Type the short answer exactly (spelling and units matter; case does not)."));
    } else {
      input = h("input.num-input", {
        type: "text", inputmode: "decimal", autocomplete: "off", id: id + "-in",
        "aria-describedby": id + "-fmt"
      });
      form.appendChild(h("div.num-row",
        h("label", { for: id + "-in" }, "Your answer"),
        input,
        q.answer && q.answer.units ? h("span.num-units", q.answer.units) : null
      ));
      form.appendChild(h("p.num-help", { id: id + "-fmt" }, "Decimals, fractions (3/4) and powers of ten (2.1e-3 or 2.1×10^-3) all work."));
    }

    var checkBtn = h("button.btn.primary", { type: "submit" }, "Check");
    var hintBtn = h("button.btn", { type: "button" });
    var retryBtn = h("button.btn", { type: "button", hidden: true }, "Retry");
    var solBtn = h("button.btn.ghost", { type: "button" }, "How this is marked");
    form.appendChild(h("div.quiz-actions", checkBtn, hintBtn, retryBtn, solBtn));
    root.appendChild(form);

    var hintList = h("ol.quiz-hints", { "aria-live": "polite" });
    var feedback = h("div.quiz-feedback", { role: "status", "aria-live": "polite" });
    var guide = h("div.quiz-guide", { hidden: true });
    var mistakeBox = h("div.quiz-mistake", { hidden: true });
    var solution = h("div.quiz-solution", { hidden: true, tabindex: "-1" });
    root.append(hintList, feedback, guide, mistakeBox, solution);

    function paintHintBtn() {
      var left = hintBank.length - hintsUsed;
      hintBtn.textContent = left ? "Hint " + (hintsUsed + 1) + " of " + hintBank.length : "No more hints";
      hintBtn.disabled = !left || solved;
    }
    paintHintBtn();

    hintBtn.addEventListener("click", function () {
      if (hintsUsed >= hintBank.length) return;
      hintList.appendChild(h("li", { html: hintBank[hintsUsed] }));
      hintsUsed++;
      paintHintBtn();
    });

    function given() {
      if (input) return input.value.trim();
      var r = radios.filter(function (x) { return x.checked; })[0];
      return r ? Number(r.value) : null;
    }

    function givenText(g) {
      return q.format === "mcq" ? D.textOf(q.choices[g].text) : g;
    }

    function record(correct, g) {
      // A later correct retry is stored. A second miss, or anything after the
      // explanation, is not: the first miss already counts.
      if (recorded && !(correct && !revealed)) return null;
      recorded = true;
      var out = { q: q, correct: correct && !revealed, hints: hintsUsed, revealed: revealed, card: null };
      if (!opts.ephemeral) {
        var res = S.recordAttempt({
          q: q.id, correct: correct, hints: hintsUsed, revealed: revealed,
          ms: Date.now() - started, given: g === null || g === undefined ? "" : givenText(g)
        });
        out.card = res.card;
      }
      if (opts.onAttempt) opts.onAttempt(out);
      return out;
    }

    function showGuide() {
      if (guideShown) return;
      guideShown = true;
      guide.hidden = false;
      guide.append(
        h("h4", "How this is marked"),
        h("ol.mark-points", markingPoints(q).map(function (p) { return h("li", p); }))
      );
      solBtn.textContent = "Show the explanation";
      if (!solved) retryBtn.hidden = false;
    }

    function explainWrong(g, why) {
      var bits = [];
      var yours = g === null || g === undefined || g === "" ? "" : givenText(g);
      if (yours) bits.push(h("p.why-you", "You answered: ", h("b", yours)));
      if (!genericWhy(why)) {
        bits.push(h("p.why-because", h("b", "Why that's wrong. "), h("span", { html: why })));
      } else if (q.format === "mcq") {
        bits.push(h("p.why-because", "That option is about the same topic, but it does not answer this stem. Use the marking guide, then retry before you open the explanation."));
      } else if (q.format === "short") {
        bits.push(h("p.why-because", "That doesn't match. Check the symbol, the charge, or the exact term. Extra words are fine; a different idea is not."));
      } else {
        bits.push(h("p.why-because", why || "That value is outside the range that earns the answer mark."));
      }
      return bits;
    }

    function retryAnswer() {
      if (solved || revealed) return;
      radios.forEach(function (r) {
        r.disabled = false;
        r.checked = false;
        r.parentNode.classList.remove("is-wrong", "is-right");
      });
      if (input) { input.readOnly = false; input.value = ""; }
      checkBtn.disabled = false;
      feedback.className = "quiz-feedback";
      feedback.innerHTML = "";
      var el = input || radios[0];
      if (el) el.focus();
    }
    retryBtn.addEventListener("click", retryAnswer);

    function lock() {
      radios.forEach(function (r) { r.disabled = true; });
      if (input) input.readOnly = true;
      checkBtn.disabled = true;
      paintHintBtn();
    }

    function showSolution() {
      solution.innerHTML = "";
      solution.appendChild(h("h4", "Worked solution"));
      solution.appendChild(h("ol.steps", q.solution.map(function (s) { return h("li", { html: s }); })));
      if (q.format === "numeric") {
        solution.appendChild(h("p.sol-answer", "Answer: ",
          h("b", String(q.answer.value).replace("-", "−") + (q.answer.units ? " " + q.answer.units : ""))));
      }
      if (q.format === "short") {
        solution.appendChild(h("p.sol-answer", "Answer: ", h("b", { html: q.answer.text })));
      }
      if (q.misconceptions && q.misconceptions.length) {
        solution.appendChild(h("h4", "Common misconceptions"));
        solution.appendChild(h("ul", q.misconceptions.map(function (s) { return h("li", { html: s }); })));
      }
      solution.hidden = false;
      solBtn.hidden = true;
    }

    function askCategory() {
      var m = S.get().mistakes[q.id];
      if (!m) return;
      mistakeBox.innerHTML = "";
      mistakeBox.hidden = false;
      var row = h("div.chips", { role: "group", "aria-label": "What went wrong?" });
      S.MISTAKE_TYPES.forEach(function (t) {
        var b = h("button.chip", { type: "button", "aria-pressed": String(m.category === t.key) }, t.label);
        b.addEventListener("click", function () {
          S.setMistake(q.id, { category: t.key });
          row.querySelectorAll(".chip").forEach(function (c) { c.setAttribute("aria-pressed", String(c === b)); });
        });
        row.appendChild(b);
      });
      mistakeBox.append(
        h("p", h("b", "Saved to your "), h("a", { href: "#/mistakes" }, "Mistake Notebook"), h("b", ".")),
        row
      );
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (solved) return;
      var g = given();
      if (g === null || g === "") {
        feedback.className = "quiz-feedback is-info";
        feedback.textContent = q.format === "mcq" ? "Choose an answer first." : "Type an answer first.";
        return;
      }

      var correct, why = "";
      if (q.format === "mcq") {
        var choice = q.choices[g];
        correct = !!choice.correct;
        why = choice.why || "";
        root.querySelectorAll(".choice").forEach(function (l) { l.classList.remove("is-wrong"); });
        if (!correct) radios.filter(function (r) { return r.checked; })[0].parentNode.classList.add("is-wrong");
      } else if (q.format === "short") {
        correct = shortMatch(g, q.answer);
        if (!correct) why = "Check spelling, notation and units, then try again.";
      } else {
        var x = parseNumber(g);
        if (isNaN(x)) {
          feedback.className = "quiz-feedback is-info";
          feedback.textContent = "That doesn't look like a number. Try something like 0.25, 1/4 or 2.5e-1.";
          return;
        }
        correct = within(x, q.answer);
        if (!correct) why = numericNudge(x, q.answer);
      }

      var firstTime = !recorded;
      var res = record(correct, g);

      if (correct) {
        solved = true;
        lock();
        if (q.format === "mcq") radios.filter(function (r) { return r.checked; })[0].parentNode.classList.add("is-right");
        feedback.className = "quiz-feedback is-right";
        feedback.innerHTML = "";
        var note = opts.ephemeral ? (firstTime ? "" : " Got there on the retry.") :
          revealed ? " You had seen the solution, so this one will come back for review soon." :
          !firstTime ? " Got there. It will come back for review, since the first try missed." :
          hintsUsed ? " With " + Slime.ui.plural(hintsUsed, "hint") + ". Next time, try it unaided." :
          " Unaided, too.";
        feedback.append(h("b", "✓ Correct."), note);
        if (res && res.card && !revealed) {
          feedback.append(" ", h("span.muted", "Next review " + Slime.ui.relTime(res.card.due) + "."));
        }
        mistakeBox.hidden = !(S.get().mistakes[q.id] && !S.get().mistakes[q.id].resolved);
      } else {
        feedback.className = "quiz-feedback is-wrong";
        feedback.innerHTML = "";
        feedback.append(h("b", "Not quite."));
        explainWrong(g, why).forEach(function (bit) { feedback.appendChild(bit); });
        showGuide();
        if (firstTime) askCategory();
      }
    });

    solBtn.addEventListener("click", function () {
      if (!guideShown) {
        showGuide();
        return;
      }
      if (!recorded) {
        revealed = true;
        record(false, null);
        askCategory();
      }
      revealed = true;
      retryBtn.hidden = true;
      showSolution();
      solution.focus();
    });

    root.focusFirst = function () {
      var el = input || radios[0];
      if (el) el.focus();
    };
    return root;
  }

  Slime.quiz = {
    render: render, parseNumber: parseNumber, normalizeShort: normalizeShort,
    answerNumber: answerNumber, shortMatch: shortMatch, SKILL_LABEL: SKILL_LABEL
  };
})();
