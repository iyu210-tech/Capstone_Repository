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
  // A single comma with no dot is a decimal comma (0,25 or 1,5), unless it is
  // followed by exactly three digits after a non-zero whole part (1,500).
  function parseNumber(raw) {
    var s = String(raw || "").trim().replace(/[−–]/g, "-");
    if (s.indexOf(".") === -1 && /^[-+]?\d+,\d+/.test(s) && !/,.*,/.test(s) &&
        !/^[-+]?[1-9]\d{0,2},\d{3}(?!\d)/.test(s)) s = s.replace(",", ".");
    s = s.replace(/,/g, "").replace(/\s+/g, "")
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

  // A long answer with several parts can be right in the student's own words:
  // "t = 1.67 s, height 6.38 m, both balls moving downwards" for the stored
  // "𝑡 = 1.67 s; height 6.38 m; both balls are moving downwards".
  // Maths is exact. Once plain-keyboard forms are read (pi, sqrt, inf, >=, <=,
  // !=, +-, ->, ~=, a typed -, f', ^, x or * for ×, U for ∪, \ for ∖, "t in R",
  // lambda, mu, degrees), the numbers, letters, signs, operators and brackets
  // must be exactly the stored ones, in the same order: nothing missing,
  // nothing extra. Words are less strict: small words (the, is, of, and) do
  // not count, but every other stored word must be there in order, and "not"
  // (no, never, isn't, isnt, cannot, fails, lacks ...) and "or" must sit in the
  // same place. To, by, from, into, in and on carry meaning ("decreases to 1"
  // is not "decreases by 1"), so the stored ones must be there in order; an
  // extra one is fine ("equal to") unless it is the opposite of the stored
  // word beside it (in and out). No other word may be added except filler
  // ("Answer:", going, hence) and a stored word after "no" ("no roots" for
  // "none"): a new word ("global", "greater", "anti-") or a stored word said
  // twice ("upper and lower acceleration") could change the meaning, so it is
  // wrong.
  // Anything that cannot be read this way stays "Not quite".
  var SMALL_WORD = /^(?:an?|as|at|be|do|if|is|it|of|so|we|the|and|are|was|were|been|for|with|that|this|then|than|its|has|have|had|each|also|which|there|does|did|can|will)$/;
  var SMALL_CAP = /^(?:It|If|Is|As|At|An|Of|So|We|Do)$/;
  var PREP = /^(?:to|by|from|into|onto|in|on)$/;
  var FILLER = /^(?:answer|answers|going|goes|gives|giving|hence|therefore|thus)$/;
  // Words that are maths, so they must match exactly like a sign.
  var MATH_WORD = Object.assign(Object.create(null), { pi: "π", sqrt: "√", inf: "∞", infinity: "∞",
    approx: "≈", approximately: "≈", deg: "°", degree: "°", degrees: "°", alpha: "α", delta: "δ",
    theta: "θ", lambda: "λ", mu: "μ", tau: "τ", omega: "ω", or: "or", zero: 0, one: 1, two: 2,
    three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 });
  var NEGATION = /^(?:not|no|non|none|never|neither|nor|nothing|nowhere|nobody|without|unable|fail|fails|failed|failing|lack|lacks|lacked|lacking)$/;
  var FUNC = /^(?:arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|sec|csc|cosec|cot|ln|log|exp|lim)$/;
  var PUNCT = /[.,;:∶?"“”‘`…_]/;
  // After these a "+" in front of a number is only its sign: "= +0.8c", "to +∞".
  var OPENS = /^(?:[=(\[{<>≤≥≈≠→∈±∪∩∖]|not|or)$/;
  var OPPOSITE = Object.create(null);
  ("up down|upward downward|positive negative|increase decrease|larger smaller|bigger smaller|" +
   "greater less|greatest least|largest smallest|higher lower|highest lowest|more less|most least|" +
   "maximum minimum|maxima minima|max min|above below|left right|inside outside|forward backward|" +
   "before after|faster slower|rise fall|gain lose|attract repel|attractive repulsive|" +
   "exothermic endothermic|oxidised reduced|oxidized reduced|oxidation reduction|acidic alkaline|" +
   "acidic basic|strong weak|odd even|horizontal vertical|parallel perpendicular|converge diverge|" +
   "convergent divergent|concave convex|true false|same opposite|north south|east west|first second|" +
   "real imaginary|toward away|accelerate decelerate|in out|on off|into out").split("|").forEach(function (pair) {
    var w = pair.split(" ").map(stem);
    OPPOSITE[w[0] + " " + w[1]] = OPPOSITE[w[1] + " " + w[0]] = true;
  });

  function stem(w) {
    return w.length > 3 ? w.replace(/(?:ing|ed|es|e|s|ly)$/, "") : w;
  }

  // Tokens: {n} a number, {m} maths that must match exactly (a letter, sign,
  // bracket, function, "not", "or"), {w} a word. In a stored answer {m: "^",
  // opt} marks a power the import wrote flat (x2, e−x, s−1, 10−3): the student
  // may type the ^ there or leave it out.
  function partTokens(raw, stored) {
    var s = String(raw || "").replace(/<\/?[a-z][a-z0-9]*(?:\s[^<>]*)?>/gi, " ")
      .replace(/(\uD835[\uDC00-\uDFFF])(?=\uD835|[A-Za-z])/g, "$1 ")
      .replace(/([A-Za-z])(?=\uD835[\uDC00-\uDFFF])/g, "$1 ").normalize("NFKC");
    if (stored) s = s.replace(/([A-Za-z)\]])(?=\d|−[\dA-Za-z(])|(×\s?10)(?=−\d)/g, "$1$2\u2063");
    // Typed with or without the apostrophe: can't and cant, isn't and isnt.
    s = s.replace(/\b(ca|wo|sha)n['’]?t\b/gi, function (x, w) {
      return { ca: "can", wo: "will", sha: "shall" }[w.toLowerCase()] + " not";
    }).replace(/n['’]t\b/gi, " not").replace(/\bcannot\b/gi, "can not")
      .replace(/\b(is|are|was|were|does|do|did|has|have|had|could|should|would|must|need|might)nt\b/gi, "$1 not")
      .replace(/([A-Za-z]{2})['’]s\b/g, "$1s")
      // anti-clockwise is one word, so it is never read as "clockwise".
      .replace(/\b(anti|counter)-(?=[A-Za-z])/gi, "$1")
      // A hyphen between words (non-polar, one-sided) is not a minus.
      .replace(/([A-Za-z]{2})-(?=[A-Za-z]{2})/g, "$1 ").replace(/—/g, " ").replace(/[−–]/g, "-")
      .replace(/->/g, "→").replace(/<=|⩽/g, "≤").replace(/>=|⩾/g, "≥").replace(/!=|=\/=/g, "≠")
      .replace(/~=|≃/g, "≈").replace(/\+\/?-/g, "±").replace(/[∘º]/g, "°").replace(/\\/g, "∖")
      .replace(/[*·⋅∙]/g, "×").replace(/(\d)\s*[xX]\s*(?=10)/g, "$1×").replace(/(\d)\s+[xX]\s+(?=\d)/g, "$1 × ")
      .replace(/([)\]}])\s*[Uu]\s*(?=[(\[{])/g, "$1 ∪ ").replace(/(^|[^A-Za-z])([A-Za-z]|[α-ωΔ]|lambda|mu|theta|alpha|tau|omega|delta)\s+in\s+(?=[RZNQC]\b)/gi, "$1$2 ∈ ")
      .replace(/\b(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|sec|csc|cot|lim|ln|log|exp)([xyz])\b/gi, "$1 $2");
    var out = [], m, open = true, re = /(\d+(?:\.\d+)?|\.\d+)|([′'’]+)|([A-Za-z]+)|(\S)/gu;
    function push(t, opens) { out.push(t); open = !!opens; }
    while ((m = re.exec(s))) {
      if (m[1]) push({ n: parseFloat(m[1]) });
      // A prime after a one-letter name (f′, 𝑓 ″, x') is part of the answer.
      else if (m[2]) {
        if (/(?:^|[^A-Za-z])[A-Za-z]\s*$/.test(s.slice(0, m.index))) push({ m: m[2].replace(/./g, "′") });
      } else if (m[3]) {
        var w = m[3], lw = w.toLowerCase(), v = MATH_WORD[lw];
        if (NEGATION.test(lw)) push({ m: "not" }, true);
        else if (typeof v === "number") push({ n: v });
        else if (v) push({ m: v }, OPENS.test(v));
        else if (FUNC.test(lw)) push({ m: lw });
        // to, by, from, in, on: kept, but "IN" in capitals is still letters.
        else if (PREP.test(lw) && !/^[A-Z]{2}$/.test(w)) push({ w: lw, raw: lw, prep: true }, true);
        // Small words do not count; "a" only as a variable ("a ≤ 0", not "a minimum").
        else if (w.length === 1 ? w === "a" && /^\s+[A-Za-z]{3}/.test(s.slice(re.lastIndex))
          : w.length === 2 && /^[A-Z]/.test(w) ? SMALL_CAP.test(w) : SMALL_WORD.test(lw)) open = true;
        else if (w.length > 2 || lw === "up") push({ w: stem(lw), raw: lw }, true);
        // Names, symbols and units go letter by letter: "Vx" = V x, "Cu" = C u.
        else lw.toUpperCase().split("").forEach(function (l) { push({ m: l }); });
      } else if (m[4] === "\u2063") push({ m: "^", opt: true });
      else if (PUNCT.test(m[4])) open = true;
      else if (!(m[4] === "+" && open && /^\s*(?:[\d.∞π√]|inf|pi|sqrt)/i.test(s.slice(re.lastIndex)))) {
        push({ m: m[4].toLowerCase() }, OPENS.test(m[4]));
      }
    }
    // √(3) is √3 and e^(−x) is e^−x.
    for (var i = 0; i < out.length; i++) {
      if ((out[i].m === "√" || out[i].m === "^") && out[i + 1] && out[i + 1].m === "(") {
        var k = out[i + 2] && out[i + 2].m === "-" ? i + 3 : i + 2;
        if (out[k] && (out[k].n !== undefined || /^[A-Zα-ωπ∞]$/.test(out[k].m || "")) &&
            out[k + 1] && out[k + 1].m === ")") { out.splice(k + 1, 1); out.splice(i + 1, 1); }
      }
    }
    return out;
  }

  function sameToken(x, y) {
    if (x.n !== undefined) return y.n !== undefined && sameNumber(y.n, x.n);
    if (x.m !== undefined) return y.m === x.m;
    return y.w === x.w;
  }

  // "invalid" when the stored answer says "valid" (or the other way round),
  // "down" when it says "up".
  var NEG_PREFIX = ["un", "in", "im", "ir", "il", "dis", "non", "anti", "counter"];

  function opposite(a, b) {
    if (!a.w || !b.w || a.w === b.w) return false;
    if (OPPOSITE[a.w + " " + b.w]) return true;
    return !!(a.raw && b.raw) && NEG_PREFIX.some(function (x) {
      return stem(x + a.raw) === b.w || stem(x + b.raw) === a.w;
    });
  }

  function partsMatch(given, text) {
    var said = Object.create(null), need = partTokens(text, true);
    need.forEach(function (t) { if (t.w) said[t.w] = true; });
    if (!need.length) return false;
    var mine = partTokens(given), i = 0;
    for (var j = 0; j < mine.length; j++) {
      var t = mine[j];
      if (i < need.length && need[i].opt) { i++; if (t.m === "^") continue; }
      if (i < need.length && sameToken(need[i], t)) { i++; continue; }
      // Maths, "not" and "or": nothing extra and nothing out of place.
      if (t.w === undefined) return false;
      // A new word ("local and global", "the other choice", "lacks") or a
      // stored word said twice ("upper and lower acceleration") could change
      // the meaning. Only linking words, filler, and a stored word after "no"
      // ("no roots" for "none") may be added.
      if (!t.prep && !FILLER.test(t.raw) && !(said[t.w] && j > 0 && mine[j - 1].m === "not")) return false;
      // "positive, negative" where the stored answer says positive here.
      for (var k = Math.max(i - 1, 0); k <= i && k < need.length; k++) if (opposite(t, need[k])) return false;
    }
    return i === need.length;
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
    if (isNaN(v)) return !pick && text.trim().split(/\s+/).length >= 4 && partsMatch(given, text);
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

  // What this check actually scores. There is no box for working, so the
  // guide cannot award method marks. Shown before the explanation so a
  // retry is still worth attempting.
  function markingPoints(q) {
    var out = [];
    if (q.format === "mcq") {
      out.push("1 mark, all or nothing, for the option that answers the stem.");
      out.push("A close option is still no mark. No working is entered.");
    } else if (q.format === "short" && hasParts(q)) {
      out.push("Each box is checked on its own. Numbers have to fall within " + partTolText(q) + " of the answer, in the unit beside the box.");
      out.push("The mark needs every box right. Any written explanation is in the worked solution, not marked here.");
    } else if (q.format === "short") {
      out.push("1 mark for the term, symbol, or short phrase.");
      out.push("Case does not matter. The wrong unit, charge, or state symbol is no mark.");
    } else {
      var units = q.answer && q.answer.units ? " The unit beside the box is " + q.answer.units + "." : "";
      out.push("This check scores the final number only. There is no place to enter working, so a correct method on its own does not score.");
      out.push("The number has to fall inside the allowed tolerance." + units);
      out.push("A right method with an arithmetic slip is marked wrong when the final number is outside that range.");
      if (q.skill === "multi-step") {
        out.push("Several steps may be needed. Only the final number is checked.");
      }
    }
    out.push("Hints are allowed, and recorded. A correct answer after a hint counts for less than an unaided one.");
    out.push("The explanation comes after this guide. You can retry first.");
    return out;
  }

  // A short question that asks for several values at once can list them in
  // answer.parts, one box each: { label, value, tol, units } for a number,
  // { label, choices: [...], correct } for a pick. answer.text stays the
  // model answer shown with the solution.
  function hasParts(q) {
    return !!(q.answer && Array.isArray(q.answer.parts) && q.answer.parts.length);
  }

  function partTolText(q) {
    var t = 0;
    q.answer.parts.forEach(function (p) { if (p.tol > t) t = p.tol; });
    return t ? Math.round(t * 1000) / 10 + "%" : "rounding";
  }

  function partRight(p, raw) {
    if (p.choices) return raw === p.correct;
    var x = parseNumber(String(raw).normalize("NFKC"));
    return !isNaN(x) && within(x, p);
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
      ? ["Name what the question is asking before you reach for a formula. The marking guide says what this check scores."]
      : []).concat(q.hints || []);

    var root = h("article.quiz", { "aria-labelledby": id + "-p", "data-q": q.id });
    if (opts.showMeta !== false) root.appendChild(meta(q, opts.showNode));
    root.appendChild(h("div.quiz-prompt", { id: id + "-p", html: q.prompt }));

    var form = h("form.quiz-form", { novalidate: true });
    var input = null, radios = [], partInputs = [];
    if (q.format === "mcq") {
      var fs = h("fieldset.choices", h("legend.sr-only", "Choose one answer"));
      shuffle(q.choices).forEach(function (c, i) {
        var r = h("input", { type: "radio", name: id, value: String(q.choices.indexOf(c)), id: id + "-c" + i });
        radios.push(r);
        fs.appendChild(h("label.choice", { for: id + "-c" + i }, r, h("span", { html: c.text })));
      });
      form.appendChild(fs);
    } else if (q.format === "short" && hasParts(q)) {
      var partBox = h("fieldset.parts", h("legend.sr-only", "One box for each value asked for"));
      q.answer.parts.forEach(function (p, i) {
        var pid = id + "-p" + i, el;
        if (p.choices) {
          el = h("select.num-input", { id: pid },
            [h("option", { value: "" }, "Choose…")].concat(p.choices.map(function (c) { return h("option", { value: c }, c); })));
        } else {
          el = h("input.num-input", { type: "text", inputmode: "decimal", autocomplete: "off", id: pid, "aria-describedby": id + "-fmt" });
        }
        partInputs.push(el);
        partBox.appendChild(h("div.num-row.part-row",
          h("label", { for: pid, html: p.label }), el,
          p.units ? h("span.num-units", p.units) : null));
      });
      form.appendChild(partBox);
      form.appendChild(h("p.num-help", { id: id + "-fmt" },
        "One value per box, in the unit shown. Decimals and powers of ten (2.1e-3) work; small rounding differences are fine."));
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
      if (partInputs.length) {
        var vals = partInputs.map(function (el) { return el.value.trim(); });
        return vals.some(function (v) { return v === ""; }) ? "" : vals;
      }
      if (input) return input.value.trim();
      var r = radios.filter(function (x) { return x.checked; })[0];
      return r ? Number(r.value) : null;
    }

    function givenText(g) {
      if (Array.isArray(g)) {
        return q.answer.parts.map(function (p, i) {
          return D.textOf(p.label) + " " + g[i] + (p.units ? " " + p.units : "");
        }).join("; ");
      }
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
      } else if (q.format === "short" && hasParts(q)) {
        bits.push(h("p.why-because", why));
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
      partInputs.forEach(function (el) {
        el.disabled = false;
        // Keep the boxes that were right; clear the ones that were not.
        if (el.parentNode.classList.contains("is-wrong")) el.value = "";
        el.parentNode.classList.remove("is-wrong", "is-right");
      });
      checkBtn.disabled = false;
      feedback.className = "quiz-feedback";
      feedback.innerHTML = "";
      var el = partInputs.filter(function (x) { return !x.value; })[0] || input || radios[0];
      if (el) el.focus();
    }
    retryBtn.addEventListener("click", retryAnswer);

    function lock() {
      radios.forEach(function (r) { r.disabled = true; });
      if (input) input.readOnly = true;
      partInputs.forEach(function (el) { el.disabled = true; });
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
        h("p", h("b", "Saved to "), h("a", { href: "#/mistakes" }, "Mistakes"), h("b", ".")),
        row
      );
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (solved) return;
      var g = given();
      if (g === null || g === "") {
        feedback.className = "quiz-feedback is-info";
        feedback.textContent = q.format === "mcq" ? "Choose an answer first." :
          partInputs.length ? "Fill in every box first." : "Type an answer first.";
        return;
      }

      var correct, why = "";
      if (q.format === "mcq") {
        var choice = q.choices[g];
        correct = !!choice.correct;
        why = choice.why || "";
        root.querySelectorAll(".choice").forEach(function (l) { l.classList.remove("is-wrong"); });
        if (!correct) radios.filter(function (r) { return r.checked; })[0].parentNode.classList.add("is-wrong");
      } else if (q.format === "short" && hasParts(q)) {
        var bad = 0;
        q.answer.parts.forEach(function (p, i) {
          var ok = partRight(p, g[i]);
          if (!ok) bad++;
          partInputs[i].parentNode.classList.toggle("is-wrong", !ok);
          partInputs[i].parentNode.classList.toggle("is-right", ok);
        });
        correct = !bad;
        if (!correct) why = bad + " of " + q.answer.parts.length + " boxes " + (bad === 1 ? "is" : "are") + " not right yet (marked). Check the sign, the unit and your rounding.";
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
      var el = partInputs[0] || input || radios[0];
      if (el) el.focus();
    };
    return root;
  }

  Slime.quiz = {
    render: render, parseNumber: parseNumber, normalizeShort: normalizeShort,
    answerNumber: answerNumber, shortMatch: shortMatch, SKILL_LABEL: SKILL_LABEL
  };
})();
