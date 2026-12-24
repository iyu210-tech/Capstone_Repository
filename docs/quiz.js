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
  // Raised digits and signs (10⁵, s⁻¹) become ^(5), ^(-1) before NFKC would
  // flatten them to 105 and s-1.
  var RAISED = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻";
  function raisedToCaret(s) {
    return String(s).replace(/[⁰¹²³⁴-⁹⁺⁻]+/g, function (run) {
      return "^(" + run.split("").map(function (c) { return "0123456789+-".charAt(RAISED.indexOf(c)); }).join("") + ")";
    });
  }

  // sqrtx, 2pit, xsqrt(2), ipi, arctansqrt2: names typed without a space.
  function unglue(s) {
    return s.replace(/(^|[^A-Za-z])([a-z]|arcsin|arccos|arctan|sin|cos|tan|ln)(sqrt|pi)(?![A-Za-z])/g, "$1$2 $3")
      .replace(/(^|[^A-Za-z])(sqrt|pi|delta)([A-Za-z])(?![A-Za-z])/g, "$1$2 $3")
      .replace(/(^|[^A-Za-z])([xyzt])(ln|log|exp|sin|cos|tan)(?![A-Za-z])/g, "$1$2 $3");
  }

  // The signs students type, brought to one form for calc().
  function tidyMaths(raw) {
    return unglue(raisedToCaret(String(raw === undefined || raw === null ? "" : raw)
      .replace(/(\d)\s*([¼-¾⅐-⅞])/g, "$1 $2"))
      .normalize("NFKC")).replace(/⁄/g, "/").replace(/[−–—]/g, "-")
      .replace(/\*\*/g, "^").replace(/[×⋅·∙]/g, "*").replace(/\^\{([^{}]*)\}/g, "^($1)")
      .replace(/√/g, " √").replace(/(\d\.?|\))\s*x\s*(?=\d)/gi, "$1*")
      // 1.5*10^3, 1.5*10-3 and 1.5*103 (a power copied from flat text).
      .replace(/(\d\.?)\s*\*\s*10\s*(?:\^\s*\(\s*([-+]?\s*\d+)\s*\)|\^\s*([-+]?\s*\d+)|\(\s*([-+]?\s*\d+)\s*\)|([-+]\s*\d+|[1-9]\d*)(?![\d.]))/g,
        function (x, n, a, b, c, d) { return n + "e" + (a || b || c || d).replace(/\s/g, ""); })
      .replace(/(\d\.?)\s*e\s*([-+]?\d)/gi, "$1e$2")
      .replace(/\s+/g, " ").trim();
  }

  function isRatio(x) {
    for (var d = 1; d <= 60; d++) if (Math.abs(x * d - Math.round(x * d)) < 1e-10 * Math.max(1, Math.abs(x * d))) return true;
    return false;
  }

  function times(a, b) { return [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]; }
  function over(a, b) {
    var d = b[0] * b[0] + b[1] * b[1];
    return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
  }
  function power(a, b) {
    if (!a[1] && !b[1] && (a[0] >= 0 || b[0] === Math.round(b[0]))) return [Math.pow(a[0], b[0]), 0];
    var ln = [Math.log(Math.sqrt(a[0] * a[0] + a[1] * a[1])), Math.atan2(a[1], a[0])], p = times(ln, b), r = Math.exp(p[0]);
    return [r * Math.cos(p[1]), r * Math.sin(p[1])];
  }
  var FN = { ln: Math.log, log: function (x) { return Math.log(x) / Math.LN10; }, exp: Math.exp,
    sin: Math.sin, cos: Math.cos, tan: Math.tan, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan };
  var FN_START = /^(?:sqrt|√|∛|cbrt|pi|π|ln|log|exp|sin|cos|tan|arcsin|arccos|arctan)(?![A-Za-z])/i;

  // Reads an exact value at the start of s: numbers, fractions, mixed numbers,
  // powers, √, π, e, ln and the trig functions, with + - * / and brackets.
  // Never eval. Returns { v: [real, imaginary], rest, exact, unclear } or null.
  // opt.i: "i" is the imaginary unit. opt.k: the value of the letter k.
  // opt.tight: 1/2π means 1/(2π); "unclear" says that such a place was met.
  // opt.typed: a sum that is not worked out (2 + 3, 10 * 9.8, √25, sin(π/6),
  // ln(e^2)) is no answer yet, so it is null.
  function calc(s, opt) {
    opt = opt || {};
    var i = 0, exact = false, sums = 0, bars = 0, unclear = false, pis = 0, es = 0, bad = false;

    function skip() { while (s.charAt(i) === " ") i++; }
    function sign() {
      var g = 1, m = /^(?: ?[-+])+/.exec(s.slice(i));
      if (m) { i += m[0].length; if (m[0].split("-").length % 2 === 0) g = -1; }
      return g;
    }
    function primary() {
      skip();
      var t = s.slice(i), m;
      // 13 1/2 is thirteen and a half.
      if ((m = /^(\d+) (\d+) ?\/ ?(\d+)(?![\d.])/.exec(t)) && +m[2] < +m[3]) {
        i += m[0].length; return [+m[1] + m[2] / m[3], 0];
      }
      if ((m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?/i.exec(t))) { i += m[0].length; return [parseFloat(m[0]), 0]; }
      if (t.charAt(0) === "(" || t.charAt(0) === "[") {
        i++;
        var v = sum(); skip();
        if (!v || s.charAt(i) !== (t.charAt(0) === "(" ? ")" : "]")) return null;
        i++; return v;
      }
      if ((m = /^(√|∛|(?:sqrt|cbrt)(?![A-Za-z]))/i.exec(t))) {
        i += m[0].length;
        var r = primary(), third = /^(?:∛|cbrt)$/i.test(m[1]);
        if (!r || r[1] || (r[0] < 0 && !third)) return null;
        r = third ? (r[0] < 0 ? -1 : 1) * Math.pow(Math.abs(r[0]), 1 / 3) : Math.sqrt(r[0]);
        exact = true;
        if (opt.typed && isRatio(r)) bad = true;
        return [r, 0];
      }
      if ((m = /^(?:π|pi(?![A-Za-z]))/i.exec(t))) { i += m[0].length; exact = true; pis++; return [Math.PI, 0]; }
      if ((m = /^(ln|log|exp|sin|cos|tan|arcsin|arccos|arctan)(?![A-Za-z])/i.exec(t))) {
        var name = m[1].toLowerCase(), p0 = pis, e0 = es, a;
        i += m[0].length; skip();
        if (s.charAt(i) === "(") a = primary();
        else {
          // ln 2, arctan √2, sin 2π: up to the next sign, bracket or function.
          a = raised();
          while (a && /^ ?(?:√|sqrt|π|pi(?![A-Za-z]))/i.test(s.slice(i))) { var b = raised(); a = b && times(a, b); }
        }
        if (!a || a[1]) return null;
        var y = FN[name](a[0]);
        if (!isFinite(y)) return null;
        exact = true;
        if (opt.typed && ((/^(?:sin|cos|tan)$/.test(name) && (pis > p0 || /^ ?[°∘º]/.test(s.slice(i)))) || (/^arc/.test(name) && isRatio(y / Math.PI)) ||
            (/^l/.test(name) && (es > e0 || isRatio(y))))) bad = true;
        return [y, 0];
      }
      if (/^e(?![A-Za-z])/.test(t)) { i++; exact = true; es++; return [Math.E, 0]; }
      if (opt.i && /^i(?![A-Za-z])/.test(t)) { i++; exact = true; return [0, 1]; }
      if (opt.k !== undefined && /^k(?![A-Za-z])/.test(t)) { i++; return [opt.k, 0]; }
      return null;
    }
    function raised() {
      var a = primary();
      if (!a) return null;
      var at = i;
      skip();
      if (s.charAt(i) !== "^") { i = at; return a; }
      i++;
      var g = sign(), b = raised();
      if (!b) { i = at; return a; }
      if (!(a[0] === 10 && !a[1])) sums++;
      return power(a, [g * b[0], g * b[1]]);
    }
    function product() {
      var a = raised();
      while (a) {
        var at = i, b, op;
        skip();
        var c = s.charAt(i);
        if (c === "*" || c === "/") {
          i++;
          var g = sign();
          b = raised();
          if (!b) { i = at; break; }
          op = c; b = [g * b[0], g * b[1]];
          if (c === "/") bars++;
          else if (!/^10 ?\^/.test(s.slice(at).replace(/^ ?\* ?/, ""))) sums++;
          // 1/2π and 1/5ln 5: is the last factor above or below the line?
          while (c === "/" && /^(?:[(√π]| √|(?:sqrt|pi|ln|log|e|i)(?![A-Za-z]))/i.test(s.slice(i)) && !/[) ]/.test(s.charAt(i - 1))) {
            unclear = true;
            if (!opt.tight) break;
            var n = raised();
            if (!n) break;
            b = times(b, n);
          }
        } else if (c && !/[\d.]/.test(c)) {
          b = raised();
          if (!b) { i = at; break; }
          op = "*"; sums++;
        } else {
          // "1 2", "π2", ")2": two numbers side by side are not a value.
          if (/^(?:\d|\.\d)/.test(s.slice(i))) bad = true;
          i = at; break;
        }
        a = op === "/" ? over(a, b) : times(a, b);
      }
      return a;
    }
    function sum() {
      var g = sign(), a = product();
      if (!a) return null;
      a = [g * a[0], g * a[1]];
      for (;;) {
        var at = i;
        skip();
        if (!/[-+]/.test(s.charAt(i))) { i = at; break; }
        var h1 = sign(), b = product();
        if (!b) { i = at; break; }
        sums++;
        a = [a[0] + h1 * b[0], a[1] + h1 * b[1]];
      }
      return a;
    }

    // No exact value is this long; a page of brackets must not hang the check.
    var v = s.length < 300 ? sum() : null;
    if (!v || bad || !isFinite(v[0]) || !isFinite(v[1])) return null;
    if (opt.typed && !exact && (sums || bars > 1)) return null;
    return { v: v, rest: s.slice(i).trim(), exact: exact, unclear: unclear };
  }

  // What may stand behind a typed number: a unit or a remark, never the rest
  // of a sum, an inequality or a second value.
  function isTail(rest) {
    return !rest || /^\(\d+ ?(?:s\.? ?f|d\.? ?p|sig|dec)[^\d]*$/i.test(rest) || (/^[A-Za-zΑ-ωµÅ°∘%"'′″(\/.,;*]/.test(rest) && !/^[.,;*\/(]\s*(?:$|[-\d(])/.test(rest) &&
      !/[√∛π∞=<>≤≥≠±+|!∪∖]/.test(rest) && !/\s-\s/.test(rest) && !FN_START.test(rest) && rest !== "i") || /^[.;,]$/.test(rest);
  }

  // Accepts what students actually type: 1.5e3, 1.5×10^3, 1.5 x 10⁵, 3/4,
  // 13 1/2, 13½, a Unicode minus, thousands commas, a unit tacked on the end,
  // and exact values: 10√3, 32π/3, 1 - ln 2, e^2/2.
  // A single comma with no dot is a decimal comma (0,25 or 1,5). Followed by
  // exactly three digits after a non-zero whole part (1,500) it can be both,
  // so both readings are given, thousands first.
  // Gives every reading { x, rest }: rest is what stands behind the number.
  function typedNumbers(raw) {
    var s = tidyMaths(raw), out = [], texts = [s];
    if (s.indexOf(".") === -1 && /^[-+]?\d+,\d+/.test(s) && !/,.*,/.test(s)) {
      if (/^[-+]?[1-9]\d{0,2},\d{3}(?!\d)/.test(s)) texts.push(s.replace(",", "."));
      else texts = [s.replace(",", ".")];
    }
    texts.forEach(function (t) {
      t = t.replace(/(\d),(?=(?:\d\d,|\d{3},)*\d{3}(?!\d))/g, "$1")
        .replace(/(\d) (?=\d{3}(?![\d\/]| ?\/))/g, "$1");
      var r = calc(t, { typed: true });
      if (r && isTail(r.rest)) out.push({ x: r.v[0], rest: r.rest });
      if (r && r.unclear) {
        r = calc(t, { typed: true, tight: true });
        if (r && isTail(r.rest)) out.push({ x: r.v[0], rest: r.rest });
      }
    });
    return out;
  }
  function readNumbers(raw) { return typedNumbers(raw).map(function (r) { return r.x; }); }

  function parseNumber(raw) {
    var all = readNumbers(raw);
    return all.length ? all[0] : NaN;
  }

  /* ------------------------------------------------------------ units */
  // What each unit is worth: [size, powers of m kg s A K mol, tag, prefixes].
  // A tag tells units apart that have the same powers (Hz and rad/s, K and °C).
  var PREFIX = { f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, "μ": 1e-6, m: 1e-3, c: 0.01, d: 0.1, h: 100, k: 1000, M: 1e6, G: 1e9, T: 1e12 };
  var ATOMS = {
    m: [1, [1], "", "fpnuμmcdk"], g: [0.001, [0, 1], "", "nuμmk"], s: [1, [0, 0, 1], "", "pnuμm"],
    A: [1, [0, 0, 0, 1], "", "nuμmk"], K: [1, [0, 0, 0, 0, 1], "kelvin", "m"], mol: [1, [0, 0, 0, 0, 0, 1], "", "nuμmk"],
    N: [1, [1, 1, -2], "", "nuμmkM"], J: [1, [2, 1, -2], "", "nuμmkMG"], W: [1, [2, 1, -3], "", "uμmkMGT"],
    V: [1, [2, 1, -3, -1], "", "uμmkM"], C: [1, [0, 0, 1, 1], "", "pnuμm"], "Ω": [1, [2, 1, -3, -2], "", "mkM"],
    Pa: [1, [-1, 1, -2], "", "mhkMG"], Hz: [1, [0, 0, -1], "Hz", "mkMGT"], Bq: [1, [0, 0, -1], "Bq", "kMGT"],
    T: [1, [0, 1, -2, -1], "", "nuμm"], Wb: [1, [2, 1, -2, -1], "", "uμm"], F: [1, [-2, -1, 4, 2], "", "pnuμm"],
    eV: [1.602e-19, [2, 1, -2], "", "mkMG"], L: [0.001, [3], "", "uμmcd"], M: [1000, [-3, 0, 0, 0, 0, 1], "", "nuμm"],
    bar: [1e5, [-1, 1, -2], "", "m"], atm: [101325, [-1, 1, -2], "", ""], "Å": [1e-10, [1], "", ""],
    AU: [1.496e11, [1], "", ""], pc: [3.086e16, [1], "", "kMG"], ly: [9.461e15, [1], "", ""], t: [1000, [0, 1], "", ""],
    min: [60, [0, 0, 1], "", ""], h: [3600, [0, 0, 1], "", ""], d: [86400, [0, 0, 1], "", ""], yr: [31557600, [0, 0, 1], "", ""],
    "°C": [1, [0, 0, 0, 0, 1], "°C", ""], "°": [1, [], "°", ""], rad: [1, [], "rad", ""], "%": [1, [], "%", ""],
    $: [1, [], "$", ""], cent: [1, [], "cent", ""], euro: [1, [], "€", ""], pound: [1, [], "£", ""], c: [2.998e8, [1, 0, -1], "", ""]
  };
  // Names and other short forms, without a plural s.
  var UNIT_NAME = { metre: "m", meter: "m", gram: "g", gramme: "g", second: "s", sec: "s", minute: "min", hour: "h", hr: "h",
    day: "d", year: "yr", y: "yr", ampere: "A", amp: "A", kelvin: "K", mole: "mol", newton: "N", joule: "J", watt: "W", volt: "V",
    coulomb: "C", ohm: "Ω", pascal: "Pa", hertz: "Hz", becquerel: "Bq", tesla: "T", weber: "Wb", farad: "F", electronvolt: "eV",
    litre: "L", liter: "L", l: "L", molar: "M", angstrom: "Å", au: "AU", parsec: "pc", tonne: "t", celsius: "°C", degree: "°", deg: "°",
    radian: "rad", kohm: "kΩ", percent: "%", dollar: "$", usd: "$" };
  var PREFIX_NAME = { femto: "f", pico: "p", nano: "n", micro: "μ", milli: "m", centi: "c", deci: "d", hecto: "h", kilo: "k", mega: "M", giga: "G", tera: "T" };
  // SYMBOL: exact letters. ANYCASE: small letters -> the symbols they can mean.
  var SYMBOL = Object.create(null), ANYCASE = Object.create(null);
  (function () {
    function add(name, a, size) {
      SYMBOL[name] = { k: a[0] * size, p: a[1], tag: a[2] };
      // mM, mPa and mHz are rare: "mm", "mpa" and "mhz" do not mean them.
      if (/^[nuμm]?M$|^m(?:Pa|Hz)$|^c$/.test(name)) return;
      var low = name.toLowerCase();
      (ANYCASE[low] = ANYCASE[low] || []).push(name);
    }
    Object.keys(ATOMS).forEach(function (n) {
      add(n, ATOMS[n], 1);
      ATOMS[n][3].split("").forEach(function (x) { add(x + n, ATOMS[n], PREFIX[x]); });
    });
    Object.keys(UNIT_NAME).forEach(function (w) {
      var n = UNIT_NAME[w], a = ATOMS[n];
      ANYCASE[w] = [n];
      if (w.length > 1) ANYCASE[w + "s"] = [n];
      if (w.length > 2 && a) Object.keys(PREFIX_NAME).forEach(function (x) {
        if (a[3].indexOf(PREFIX_NAME[x]) >= 0) ANYCASE[x + w] = ANYCASE[x + w + "s"] = [PREFIX_NAME[x] + n];
      });
    });
  })();

  // The ways to read letters written without a space (kgms, Jkg, moldm).
  function glued(w, any) {
    var out = [];
    (function go(at, list) {
      if (at === w.length) { if (list.length > 1) out.push(list); return; }
      if (list.length > 4 || out.length > 40) return;
      for (var n = 1; n <= 4 && at + n <= w.length; n++) {
        var bit = w.slice(at, at + n);
        if (/^[cM]$/.test(bit) || (!at && bit === "K")) continue;
        var one = !any ? SYMBOL[bit] && bit : (ANYCASE[bit.toLowerCase()] || []).length === 1 && ANYCASE[bit.toLowerCase()][0];
        if (one) go(at + n, list.concat(one));
      }
    })(0, []);
    return out;
  }

  // One word of a unit: every list of symbols it can stand for, none for a word
  // that is no unit. mj is none: it can be mJ or MJ. unsure: only good when it
  // is the unit that was asked for.
  function unitWord(w, power) {
    if (/^(?:kmh|kph|kmph)$/i.test(w)) return [["km", "/h"]];
    var out = SYMBOL[w] ? [[w]] : [], any = out.length ? [] : ANYCASE[w.toLowerCase()] || [];
    any = any.filter(function (s, i) { return any.indexOf(s) === i; });
    // Mj is mega, whatever the j is.
    if (any.length > 1 && w.charAt(0) === "M") any = any.filter(function (s) { return s.charAt(0) === "M"; });
    if (any.length > 1) return [];
    // 25 C is 25 °C where degrees are asked for.
    if (/^c$/i.test(w)) out.push(["C"], ["°C"]);
    if (w.length > 2 && /s$/.test(w) && SYMBOL[w.slice(0, -1)]) out.push([w.slice(0, -1)]);
    // ms^-1 is m s^-1, but ms alone is a millisecond.
    if (!SYMBOL[w] || power < 0) out = out.concat(glued(w));
    // Nm is never a nanometre.
    if (any.length && !(out.length && w.charAt(0) === "N")) out.push([any[0]]);
    if (!out.length || (any.length && power < 0)) {
      out.unsure = !out.length;
      glued(w, true).forEach(function (list) { out.push(list); });
    }
    return out;
  }

  // Reads a whole text as a unit: m/s, m s-1, ms⁻¹, metres per second, kJ/mol,
  // J/(kg K). Gives every meaning { k: size, p: powers, tags, n }, none for a
  // text that is no unit; .unsure as above.
  function readUnit(text) {
    var s = raisedToCaret(String(text || "")).normalize("NFKC").replace(/[−–—]/g, "-").replace(/[∘º]/g, "°")
      .replace(/(?:°|\bdeg(?:rees?)?) ?(?:celsius|centigrade|c)(?![a-z])/gi, "°C").replace(/\bper cent\b/gi, "%").replace(/\bcc\b/gi, "cm^3").replace(/[{]/g, "(").replace(/[}]/g, ")")
      .replace(/\belectron[ -]volt/gi, "electronvolt").replace(/[×⋅·∙]/g, "*").replace(/\s+/g, " ").trim().replace(/[.,;]$/, "");
    var ways = [{ k: 1, p: [0, 0, 0, 0, 0, 0], tags: {}, n: 0 }], i = 0, m;
    // under: the next one stands below the line. after: J/kg K, is the K above
    // or below? Both are read.
    var under = false, after = false, open = 0, square = 0, unsure = false;
    if (!s || s.length > 60) return [];
    function times1(way, list, e, sign) {
      var out = { k: way.k, p: way.p.slice(), tags: Object.assign({}, way.tags), n: way.n + 1 };
      list.forEach(function (name, j) {
        // The power belongs to the last letter: ms^-1 is m and s^-1.
        var g = (j === list.length - 1 ? e : 1) * sign, a = SYMBOL[name.replace("/", "")];
        if (name.charAt(0) === "/") g = -g;
        out.k *= Math.pow(a.k, g);
        a.p.forEach(function (x, d) { out.p[d] += x * g; });
        if (a.tag) out.tags[a.tag] = (out.tags[a.tag] || 0) + g;
        if (j) out.n++;
      });
      return out;
    }
    while (i < s.length) {
      var t = s.slice(i);
      if ((m = /^[ *]+|^\.(?=[A-Za-z])/.exec(t)) || (/[A-Za-z]/.test(s.charAt(i - 1)) && (m = /^-(?=[A-Za-z])/.exec(t)))) { i += m[0].length; continue; }
      if ((m = /^(?:\/|per(?![A-Za-z]))/i.exec(t))) { under = true; after = false; i += m[0].length; continue; }
      if ((m = /^(?:square|sq|cubic)(?![A-Za-z])\.?/i.exec(t))) { square = /^c/i.test(m[0]) ? 3 : 2; i += m[0].length; continue; }
      if (t.charAt(0) === "(" && !open) { open = under ? -1 : 1; i++; continue; }
      if (t.charAt(0) === ")" && open) { open = 0; under = false; i++; continue; }
      if (!(m = /^(?:°C|[A-Za-zμΩÅ]+|[°%$])/.exec(t))) return [];
      i += m[0].length;
      var word = m[0], e = 1;
      if ((m = /^ ?\^ ?\(? ?([-+]?\d) ?\)?|^([-+]?\d)(?![\d.])|^ (-\d)(?![\d.])/.exec(s.slice(i)))) {
        e = +(m[1] || m[2] || m[3]);
        i += m[0].length;
      } else if ((m = /^ ?(squared|cubed)(?![A-Za-z])/i.exec(s.slice(i)))) {
        e = /s/i.test(m[1].charAt(0)) ? 2 : 3;
        i += m[0].length;
      }
      if (square) { e = square; square = 0; }
      var names = unitWord(word, e), all = [];
      if (!names.length) return [];
      if (names.unsure) unsure = true;
      (open ? [open] : under ? [-1] : after ? [1, -1] : [1]).forEach(function (sign) {
        ways.forEach(function (w) { names.forEach(function (list) { if (all.length < 200) all.push(times1(w, list, e, sign)); }); });
      });
      ways = all;
      if (under && !open) { under = false; after = true; }
    }
    if (open || square || under || !ways[0].n) return [];
    ways.unsure = unsure;
    return ways;
  }

  // How many of unit b one a is, or 0 when a is another kind of quantity.
  // Hz, Bq and rad may be left out (s^-1); °, %, $ and °C must be as asked.
  function unitRatio(a, b, change) {
    if (a.p.some(function (x, d) { return x !== b.p[d]; })) return 0;
    function tags(u, strict) {
      return Object.keys(u.tags).filter(function (t) {
        if (!u.tags[t] || (/^(?:kelvin|°C)$/.test(t) && (u.n > 1 || change))) return false;
        return strict ? !/^(?:Hz|Bq|rad)$/.test(t) || !u.p.some(Boolean) : true;
      }).sort().join();
    }
    if (tags(a, true) !== tags(b, true)) return 0;
    if (tags(a) && tags(b) && tags(a) !== tags(b)) return 0;
    return a.k / b.k;
  }

  // What is left behind a number once a remark on the rounding is gone.
  var ROUNDED = "(?:(?:to|correct to|rounded to|approx(?:imately)?\\.?|rounded|nearest) ?)*(?:\\d+ ?(?:s\\.? ?f\\.?|d\\.? ?p\\.?|sig(?:nificant)?\\.? ?(?:fig(?:ure)?s?|digits?)?\\.?|dec(?:imal)?s?\\.? ?(?:places?)?))?";
  var ROUNDING = new RegExp("(?: ?\\(" + ROUNDED + "\\)|(?:^|[,;]|[,;]? )" + ROUNDED + ")[ .,;]*$", "i");
  var LOOSE_WORD = /^(?:of|in|the|answer|approx|approximately|about|rounded|units?|solar|square|sq|cubic|squareunits?|squared|cubed)$/i;

  // The unit in a tail: { units, words }. Words of the question may stand there
  // too ("16 electrons", "5 g of water"). null: something else, like a second
  // number or "maybe".
  function readTail(tail, prompt, label) {
    var t = tail.replace(ROUNDING, "").replace(/^[ ,;]+|[ ,;.]+$/g, "");
    function flat(x) { return x.replace(/[⊙☉]/g, "sun").replace(/[\s_()]/g, "").toLowerCase(); }
    // "1 Rsun" for a label like R⊙, which is no unit of the table.
    if (!t || (!readUnit(label).length && flat(t) === flat(label))) return { units: [] };
    var known = " " + bareWords(prompt + " " + label) + " ", bits = t.split(" ");
    for (var n = bits.length; n >= 0; n--) {
      var rest = bits.slice(n), units = n ? readUnit(bits.slice(0, n).join(" ")) : [];
      if (n && !units.length) continue;
      if (rest.every(function (w) {
        w = w.replace(/[.,;()]/g, "");
        return !w || LOOSE_WORD.test(w) || (/^[A-Za-z-]+$/.test(w) && !/^(?:or|and|not|no|nor|to|is|than|maybe)$/i.test(w) && known.indexOf(" " + bareWords(w).trim() + " ") >= 0);
      })) return { units: units };
    }
    return null;
  }

  // Small letters, no plural s, one space between: for looking a word up.
  function bareWords(s) {
    return plainText(s).normalize("NFKC").toLowerCase().replace(/[^a-z]+/g, " ").trim().split(" ")
      .map(function (w) { return w.replace(/s$/, ""); }).join(" ");
  }

  // "Find its velocity, in metres per second." names the unit in the question.
  function promptUnit(prompt) {
    var m = /\bin ([A-Za-z°%][^,.;?]{0,40}?)[.?]?\s*$/.exec(prompt);
    return m && readUnit(m[1]).length ? m[1] : "";
  }

  // Marks a typed number. label: the unit that is asked for, "" when there is
  // none beside the box. fits(x): is x the value? The result has state "right", "wrong",
  // "unit" (another kind of unit) or "note" with a text (nothing is saved);
  // x is the number in the unit asked for; bare: no unit was typed though one
  // belongs there. A label that is no real unit ("balloons") is not checked.
  function checkNumber(raw, label, prompt, fits) {
    raw = String(raw === undefined || raw === null ? "" : raw);
    prompt = plainText(prompt);
    label = String(label || "") || promptUnit(prompt);
    var asked = label ? readUnit(label)[0] : null;
    // $1200 or 1200 $, where the question is about dollars.
    var money = /^(\s*[-−+]?)\s*([$€£])\s*(?=[\d.])/.exec(raw) || /(\d)\s*([$€£])\s*$/.exec(raw);
    if (money && (prompt.indexOf(money[2]) >= 0 || (money[2] === "$" && /dollar/i.test(prompt + label)))) raw = raw.replace(/[$€£]/, "");
    else money = null;
    // 47° for 47 °C: the scale is missing, as when no unit is written.
    if (asked && asked.n === 1 && asked.tags["°C"]) raw = raw.replace(/(\d) ?(?:[°∘º˚]|deg(?:rees?)?)[ .]*$/i, "$1");
    var best = null, rank = { right: 3, note: 2, wrong: 1, unit: 0 };
    typedNumbers(raw).forEach(function (r) {
      var out = { x: r.x, state: "wrong", bare: false }, tail = readTail(r.rest, prompt, label);
      if (!tail) {
        out.state = "note";
        out.text = "“" + r.rest.replace(/^[,;.] ?/, "") + "” could not be read. Type one number only, with its unit if you like. Nothing is saved yet.";
      } else if (!asked || !tail.units.length) {
        out.bare = !!asked && !money;
        if (fits(r.x)) out.state = "right";
      } else {
        var sizes = tail.units.map(function (u) { return unitRatio(u, asked, /temperature[- ](?:change|rise|difference|increase|drop|fall)|change in temperature|(?:warm|cool|heat)(?:s|ed)? by/i.test(prompt)); }).filter(Boolean);
        if (!sizes.length || tail.units.unsure && sizes.every(function (k) { return Math.abs(k - 1) > 1e-9; })) {
          out.state = "unit";
          // M/S: only the capitals are in the way.
          if (tail.units.unsure || readUnit(r.rest.toLowerCase()).some(function (u) { return unitRatio(u, asked); })) {
            out.state = "note";
            out.text = "The unit “" + r.rest + "” could not be read. Check its capitals and try again. Nothing is saved yet.";
          }
        } else {
          sizes.forEach(function (k) {
            if (out.state === "right") return;
            var x = Math.abs(k - 1) < 1e-9 ? r.x : r.x * k;
            out.x = x;
            if (!fits(x)) return;
            out.state = "right";
            // "Convert 5 km to metres" is not answered by 5 km or by 0.5 Mm.
            if (x !== r.x && /^\s*(?:convert|express|change)\b/i.test(prompt)) {
              out.state = "note";
              out.text = "The question asks for the value in " + label + ". Nothing is saved yet.";
            }
          });
        }
      }
      if (!best || rank[out.state] > rank[best.state]) best = out;
    });
    return best;
  }

  // Typing the question back ("ln 7" for "Evaluate ln(7)") is not an answer.
  function isEcho(raw, prompt) {
    function flat(x) {
      return tidyMaths(String(x || "").replace(/<\/?[a-z][^>]*>/gi, "")).toLowerCase()
        .replace(/sqrt/g, "√").replace(/pi/g, "π").replace(/[\s()*_]/g, "");
    }
    var t = flat(raw);
    return t.length > 1 && /√|∛|\^|ln|log|exp|sin|cos|tan/.test(t) && flat(prompt).indexOf(t) >= 0;
  }

  function within(x, a) {
    if (a.abs !== undefined) return Math.abs(x - a.value) <= a.abs + 1e-12;
    if (!a.tol) return Math.abs(x - a.value) < 1e-9;
    return Math.abs(x - a.value) <= Math.abs(a.value) * a.tol + 1e-12;
  }

  // Short-answer matching: case-insensitive, unicode punctuation folded,
  // whitespace collapsed. Accepts the canonical text plus any accept[] aliases.
  function normalizeShort(raw) {
    return raisedToCaret(raw || "")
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
  // Anything else (words, formulas, lists, "1 2") is not a number: null.
  function storedNumber(text) {
    var s = String(text || "").normalize("NFKC").replace(/ ?[∘º°]/g, " °")
      .replace(/[−–]/g, "-").replace(/[×⋅·]/g, "x").replace(/\s+/g, " ").replace(/(\d)\.$/, "$1").trim();
    var m = s.match(/^([-+]?) ?(\d+(?:\.\d+)?)(?: ?[x*] ?10 ?\^? ?\(?([-+]?\d{1,3})\)?)?((?: [A-Za-zµμΩÅ°%]+(?:-?\d+)?\.?)*)$/);
    if (!m || /(?:^| )(?:and|or|to|then|x)\b/i.test(m[4])) return null;
    return { value: parseFloat(m[1] + m[2] + (m[3] ? "e" + m[3] : "")), units: m[4].trim() };
  }
  function answerNumber(text) { var n = storedNumber(text); return n ? n.value : NaN; }

  // tol is purely relative: tiny answers (3.32 × 10⁻¹⁹) never accept 0.
  function sameNumber(x, v, tol) {
    if (!isFinite(x) || !isFinite(v)) return false;
    return x === v || Math.abs(x - v) <= Math.max(1e-9 * Math.max(Math.abs(x), Math.abs(v)), (tol || 0) * Math.abs(v));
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
  var MATH_WORD = Object.assign(Object.create(null), { pi: "π", sqrt: "√", cbrt: "∛", inf: "∞", infinity: "∞", infty: "∞",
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
  // A charge (Al^(2+)) and the power of a unit (s^(−1), cm^(2)) may be typed
  // flat, as they are printed: Al2+, s-1, cm2. In front of a letter (e^(−x))
  // or behind a variable (x^(−3)) the ^ is needed.
  function raisedText(s, stored) {
    var hat = stored ? "\u2063" : "^";
    return s.replace(/\*\*/g, "^").replace(/\^\s*\((\d*[+−-])\)/g, hat + "$1")
      .replace(/(^|[^A-Za-z])(min|mol|[cdkm]?m|kg|m?s|k?J|K|L|N|V|C)\^\(([−-]?\d)\)/g, function (x, a, unit, n) {
        // m^2 alone can be a variable: "(m^2 + 4)".
        return a + unit + (stored && (/[−-]/.test(n) || /^(?:cm|dm|km|mm)$/.test(unit) || (unit === "m" && /\s/.test(a))) ? hat : "^") + n;
      }).replace(/((?:\d|kg|[^A-Za-z][cdkm]) ?m)\^([23])(?![\d.])/g, "$1" + hat + "$2")
      .replace(/(\d)\s*(?:us|mus|microseconds?)\b/g, "$1 μs");
  }

  function partTokens(raw, stored) {
    var s = raisedToCaret(String(raw || "").replace(/<\/?[a-z][a-z0-9]*(?:\s[^<>]*)?>/gi, " "))
      .replace(/(\uD835[\uDC00-\uDFFF])(?=\uD835|[A-Za-z])/g, "$1 ")
      .replace(/([A-Za-z])(?=\uD835[\uDC00-\uDFFF])/g, "$1 ").normalize("NFKC");
    // ^108_48Cd, ¹⁰⁸₄₈Cd: both numbers of a nuclide.
    s = s.replace(/\^\(?(\d{1,3})\)?_?\(?(\d{1,3})\)?(?=[A-Z])/g, "^($1) $2 ");
    s = raisedText(unglue(s), stored);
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
    // 3 * x is 3x: a times sign only counts between two numbers or two letters.
    out = out.filter(function (t, i) {
      var a = out[i - 1], b = out[i + 1];
      return t.m !== "×" || !a || !b || (a.n !== undefined) === (b.n !== undefined) && a.m !== ")" && b.m !== "(";
    });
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
    // In an answer of one to three pieces every word is the answer: only a
    // plural s is forgiven ("reducing" is not "reduced").
    var brief = text.trim().split(/\s+/).length < 4;
    function same(x, y) {
      return sameToken(x, y) && !(brief && x.raw && y.raw && x.raw.replace(/s$/, "") !== y.raw.replace(/s$/, ""));
    }
    var said = Object.create(null), need = partTokens(text, true);
    need.forEach(function (t) { if (t.w) said[t.w] = true; });
    if (!need.length) return false;
    var mine = partTokens(given), i = 0;
    for (var j = 0; j < mine.length; j++) {
      var t = mine[j];
      if (i < need.length && need[i].opt) { i++; if (t.m === "^") continue; }
      if (i < need.length && same(need[i], t)) { i++; continue; }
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

  function plainText(raw) { return String(raw === undefined || raw === null ? "" : raw).replace(/<\/?[a-z][^>]*>/gi, " "); }

  // One full stop at the end belongs to the sentence, not to the answer.
  function noStop(s) { return s.replace(/([^.\s])\s*\.\s*$/, "$1"); }

  // calc() on a typed text, with the words and signs of ranges and lists.
  function mathsText(raw) {
    return noStop(tidyMaths(plainText(raw).replace(/\+\/?[-−]/g, "±")))
      .replace(/<=|⩽/g, "≤").replace(/>=|⩾/g, "≥").replace(/!=|=\/=/g, "≠").replace(/\\/g, "∖")
      .replace(/(^|[^A-Za-z])(?:infinity|infty|inf)(?![A-Za-z])/gi, "$1∞").replace(/['’]/g, "′");
  }

  // f(x), f′(2), dy/dx, x, T: what an "=" can name.
  var NAME = "(?:d[a-z]/d[a-z]|[A-Za-zα-ορ-ωΔ]′*(?: ?\\([A-Za-z0-9.]+\\))?)";
  var NAMED = new RegExp("^(" + NAME + ") ?= ?([^=]+)$");
  var UNIT = /^(?:(?:square units?|units?|°C|[°%Ω]|[cdkmnpμ]?m|[mnpμ]?s|min|h|[kmμ]?g|[kMm]?J|[kMm]?N|[kMGm]?W|[kMm]?V|[kM]?eV|[mμ]?A|K|[kM]?Pa|[km]?mol|m?L|rad(?:ians?)?|C|[kMG]?Hz|T|Wb)(?: ?\^? ?\(?-?\d\)?)?(?: ?[\/*] ?| |$))+$/;

  function inPrompt(name, prompt) {
    var p = tidyMaths(plainText(prompt)), n = name.charAt(0);
    if (/^d/.test(name) && name.length > 1) return /y|f/.test(p);
    return new RegExp("(^|[^A-Za-z])" + n + "(?![A-Za-z])").test(p.replace(/(\d)(?=[A-Za-z])/g, "$1 "));
  }

  // An exact value with an optional unit: { v: [real, imaginary], unit } or null.
  function exactValue(t, typed, k) {
    t = t.trim();
    var r = calc(t, { typed: typed, i: true, k: k });
    if (!r || (r.rest && !UNIT.test(r.rest.replace(/[∘º]/g, "°")) && !(typed && readUnit(r.rest).length))) return null;
    if (typed && Math.abs(r.v[1]) > 1e-12) {
      // One term or a + bi, not a sum that still has to be worked out.
      if (/\) ?[\^*\/(]? ?\(|\) ?\^|\/[^-+]*\([^)]*i|\/ ?i/.test(t.replace(/e ?\^ ?\((?:[^()]|\([^()]*\))*\)/g, "e")) ||
          t.replace(/pi|sin/g, "").split("i").length > 2) return null;
    }
    return { v: r.v, unit: r.rest.replace(/[\s^()*]/g, ""), unitText: r.rest, polar: /e ?\^/.test(t) };
  }

  function sameExact(a, b) {
    var dx = a[0] - b[0], dy = a[1] - b[1];
    return Math.sqrt(dx * dx + dy * dy) <= 1e-9 * Math.sqrt(b[0] * b[0] + b[1] * b[1]) + (b[0] || b[1] ? 0 : 1e-12);
  }

  // 4.30 for √13/2 + 5/2: a rounded number counts, as it does in a number box,
  // unless the question asks for the exact value or for a certain form.
  function roundedMatch(g, need, prompt, a, b) {
    return /[√∛πℯ]|(?:^|[^A-Za-z])(?:sqrt|pi|e|ln|log|arc[a-z]+)(?![a-z])/.test(need) && Math.abs(b[1]) <= 1e-12 &&
      /^[-+]? ?(?:\d*\.\d+|\d{3,})(?![\d.]| ?[\/*^(√π])/.test(g) &&
      !/exact(?!ly (?:one|two|three)\b)|simplif|in terms of|in the form|surd|express/i.test(plainText(prompt)) &&
      Math.abs(a[1]) <= 1e-12 && Math.abs(a[0] - b[0]) <= 0.005 * Math.abs(b[0]);
  }

  // rad/s for a stored rad s⁻¹, m/s^2 for m s⁻².
  function unslash(s) {
    return String(s).replace(/([A-Za-z]\^?\(?[23]?\)?|[²³]) ?\/ ?(s|min|h|k?g|K|V|C|[cdkmnμ]?m|mol)(?:\^?\(?([2-4])\)?|([²³]))?(?![A-Za-z(\d])/g,
      function (all, before, unit, n, high) { return before + " " + unit + "^-" + (n || (high ? "²³".indexOf(high) + 2 : 1)); });
  }

  function valueMatch(g, need, prompt) {
    var b = exactValue(need, false), a = b && exactValue(g, true);
    if (!a) return false;
    // "π/3 rad" where the question says "in radians" and the key has the number only.
    if (a.unit && a.unit !== b.unit && !(!b.unit && /^rad(?:ians?)?$/.test(a.unit) && /radian/i.test(plainText(prompt)))) {
      // √0.05 km for √50000 m, 3 metres per second for 3 m s^-1.
      var asked = b.unit && readUnit(b.unitText)[0], size = 0;
      if (asked) readUnit(a.unitText).forEach(function (u) { size = size || unitRatio(u, asked); });
      if (!size) return false;
      if (Math.abs(size - 1) > 1e-9) a = { v: [a.v[0] * size, a.v[1] * size], polar: a.polar };
    }
    // a + bi and r e^(iθ) are two different things to ask for.
    if (Math.abs(b.v[1]) > 1e-12 && a.polar !== b.polar) return false;
    if (roundedMatch(g, need, prompt, a.v, b.v)) return true;
    return sameExact(a.v, b.v) && (!isEcho(g, prompt) || isEcho(need, prompt));
  }

  // Solutions of one unknown: { name, values, units, braces } or null.
  // "x = 2 or x = -4", "-4, 2", "{2, -4}", "x = ±√2".
  function solutions(t, typed) {
    var m = /^(?:([A-Za-zα-ω]) ?(?:=|∈|in) ?)?\{([^{}]*)\}$/.exec(t);
    var out = { name: m && m[1] || "", values: [], texts: [], units: [], braces: !!m };
    var parts = (m ? m[2] : t).split(/ ?[,;] ?(?:(?:or|and) )?| (?:or|and) /i);
    for (var i = 0; i < parts.length; i++) {
      var p = NAMED.exec(parts[i].trim());
      if (p) {
        if (p[1].length > 1 || (out.name && out.name !== p[1])) return null;
        out.name = p[1];
      }
      var all = [p ? p[2] : parts[i].trim()];
      while (all[0].indexOf("±") >= 0 && all.length < 9) {
        all = all.map(function (x) { return x.replace("±", "+"); }).concat(all.map(function (x) { return x.replace("±", "-"); }));
      }
      for (var j = 0; j < all.length; j++) {
        var v = exactValue(all[j], typed);
        if (!v) return null;
        if (v.unit) out.units.push(v.unit);
        out.values.push(v.v);
        out.texts.push(all[j].trim());
      }
    }
    return out;
  }

  // "z = 2e^(i(π+2πk)/4), k = 0, ... , 3": the roots themselves.
  function rootsOf(t) {
    var m = /^([a-z]) ?= ?(.+?) ?,? ?(?:for )?k ?= ?0 ?,[\d ,.]*?(\d+)$/.exec(t);
    if (!m || +m[3] > 12) return null;
    var out = { name: m[1], values: [], units: [], braces: true };
    for (var k = 0; k <= +m[3]; k++) {
      var v = exactValue(m[2], false, k);
      if (!v) return null;
      out.values.push(v.v);
    }
    return out;
  }

  // The same values, each exact or rounded as a single value may be.
  function sameSet(a, b, prompt) {
    function same(i, j) {
      return sameExact(a.values[i], b.values[j]) ||
        !!(a.texts && b.texts) && roundedMatch(a.texts[i], b.texts[j], prompt, a.values[i], b.values[j]);
    }
    return a.values.length === b.values.length &&
      a.values.every(function (v, i) { return b.values.some(function (w, j) { return same(i, j); }); }) &&
      b.values.every(function (w, j) { return a.values.some(function (v, i) { return same(i, j); }); });
  }

  function solutionsMatch(g, need, prompt) {
    // x cannot be both: "x = 2 and x = 6" is not "x = 2 or x = 6".
    if (/ or /i.test(need) && /=.* and .*=/i.test(g)) return false;
    var b = rootsOf(need) || solutions(need, false);
    if (!b || !(b.braces || (b.name && b.values.length > 1))) return false;
    var a = rootsOf(g) || solutions(g, true);
    if (!a || !sameSet(a, b, prompt)) return false;
    if (a.units.some(function (u) { return b.units.indexOf(u) < 0; })) return false;
    if (!a.name) return !(b.name && /asymptote|equation/i.test(prompt));
    return b.name ? a.name === b.name : inPrompt(a.name, prompt);
  }

  // "(4.24, 2.36)" for (3√2, 3π/4): the same pair, each value exact or rounded.
  function pairMatch(g, need, prompt) {
    var pair = /^\(([^(),]+(?:\([^()]*\)[^(),]*)?), ?([^(),]+(?:\([^()]*\)[^(),]*)?)\)$/;
    var a = pair.exec(g), b = pair.exec(need);
    return !!a && !!b && [1, 2].every(function (i) {
      var x = a[i].trim(), y = b[i].trim(), v = exactValue(x, true), w = exactValue(y, false);
      return !!v && !!w && v.unit === w.unit && (sameExact(v.v, w.v) || roundedMatch(x, y, prompt, v.v, w.v));
    });
  }

  // Ranges of one unknown, as an interval or as an inequality: "[-2, 3]",
  // "-2 <= x <= 3", "x < 1 or x > 3", "]1, 5]", "R \ {1}", "k ≠ 1, 2".
  // A range is a sorted list of [start, end]; each end is [value, side], side
  // -1 just before the value and 1 just after it, so open and closed differ.
  function cmpEnd(p, q) {
    if (p[0] === q[0] || isFinite(p[0]) && isFinite(q[0]) && Math.abs(p[0] - q[0]) <= 1e-9 * Math.max(1, Math.abs(p[0]))) return p[1] - q[1];
    return p[0] - q[0];
  }
  function union(list) {
    var out = [];
    list.slice().sort(function (a, b) { return cmpEnd(a[0], b[0]); }).forEach(function (r) {
      var last = out[out.length - 1];
      if (last && cmpEnd(r[0], last[1]) <= 0) { if (cmpEnd(r[1], last[1]) > 0) last[1] = r[1]; }
      else out.push([r[0], r[1]]);
    });
    return out;
  }
  function common(a, b) {
    var out = [];
    a.forEach(function (x) {
      b.forEach(function (y) {
        var lo = cmpEnd(x[0], y[0]) > 0 ? x[0] : y[0], hi = cmpEnd(x[1], y[1]) < 0 ? x[1] : y[1];
        if (cmpEnd(lo, hi) < 0) out.push([lo, hi]);
      });
    });
    return union(out);
  }
  function equal(a, b) {
    return a.length === b.length && a.every(function (r, i) { return cmpEnd(r[0], b[i][0]) === 0 && cmpEnd(r[1], b[i][1]) === 0; });
  }
  var LOW = [-Infinity, 1], HIGH = [Infinity, -1];
  function allReals(r) { return equal(r, [[LOW, HIGH]]); }
  function without(v) { return [[LOW, [v, -1]], [[v, 1], HIGH]]; }

  function ranges(t, typed) {
    var iv = [], sets = [], ends = [], name = "", unit = "", ineq = false, broken = false;
    function end(x) {
      var m = /^([-+]?) ?∞$/.exec(x.trim());
      if (m) return m[1] === "-" ? -Infinity : Infinity;
      var v = exactValue(x, typed);
      if (!v || v.v[1]) { broken = true; return NaN; }
      if (v.unit) unit = v.unit;
      ends.push({ text: x.trim(), v: v.v });
      return v.v[0];
    }
    function named(x) {
      if (x === "e" || !new RegExp("^" + NAME + "$").test(x)) return false;
      if (name && name !== x) broken = true;
      name = x;
      return true;
    }
    t = t.replace(new RegExp("^(" + NAME + ") ?(?:∈|in) ?(?=[(\\[\\]R])"), function (x, n) { name = n; return ""; });
    var inner = "((?:[^()\\[\\],;]|\\([^()]*\\))*)";
    t = t.replace(new RegExp("([(\\[\\]])" + inner + "," + inner + "([)\\]\\[])", "g"), function (x, a, lo, hi, b) {
      var l = end(lo), h = end(hi);
      if ((l === -Infinity && a === "[") || (h === Infinity && b === "]") || !(l < h)) broken = true;
      iv.push([[[l, a === "[" ? -1 : 1], [h, b === "]" ? 1 : -1]]]);
      return " @" + (iv.length - 1) + " ";
    }).replace(/\{([^{}]*)\}/g, function (x, body) { sets.push(body); return "#" + (sets.length - 1); })
      .replace(/\s+/g, " ").replace(/(@\d+) ?[Uu] ?(?=@)/g, "$1 ∪ ").trim();
    if (!iv.length && !sets.length && !/[<>≤≥≠]|except/.test(t)) return null;

    // One piece: { r: range, ne: "x ≠ 1", iv: written as an interval }.
    function piece(p) {
      p = p.trim();
      var m;
      if ((m = /^(.+?) ?(?:∖|-(?= ?#)|except(?: for| when)?|excluding|but not) ?(.+)$/.exec(p))) {
        var base = piece(m[1]), out = m[2].replace(/^#(\d+)$/, function (x, n) { return sets[n]; });
        if (!base) return null;
        out.split(/ ?, ?(?:and )?| (?:and|or) /).forEach(function (x) {
          var n = NAMED.exec(x.trim());
          if (n) named(n[1]);
          base.r = common(base.r, without(end(n ? n[2] : x)));
        });
        return { r: base.r, ne: m[2].charAt(0) !== "#" };
      }
      if ((m = /^@(\d+)$/.exec(p))) return { r: iv[m[1]], iv: true };
      if (/^(?:x ?∈ ?)?(?:R|reals|(?:all )?real numbers|all reals?(?: values)?(?: of)?(?: [a-z])?)$/.test(p)) return { r: [[LOW, HIGH]] };
      if (!(m = /^([^<>≤≥≠]+)([<>≤≥≠])([^<>≤≥≠]+)(?:([<>≤≥])([^<>≤≥≠]+))?$/.exec(p))) return null;
      ineq = true;
      var a = m[1].trim(), op = m[2], b = m[3].trim(), up = /[<≤]/;
      if (m[4]) {
        // 1 < x ≤ 5 or 5 ≥ x > 1
        if (op === "≠" || up.test(op) !== up.test(m[4]) || !named(b)) return null;
        var one = piece2(b, up.test(op) ? (op === "<" ? ">" : "≥") : (op === ">" ? "<" : "≤"), end(a)), two = piece2(b, m[4], end(m[5]));
        return { r: common(one, two) };
      }
      if (named(a)) return { r: piece2(a, op, end(b)), ne: op === "≠" };
      if (named(b)) return { r: piece2(b, { "<": ">", ">": "<", "≤": "≥", "≥": "≤", "≠": "≠" }[op], end(a)), ne: op === "≠" };
      return null;
    }
    function piece2(n, op, v) {
      if (op === "≠") return without(v);
      if (/[<≤]/.test(op)) return [[LOW, [v, op === "≤" ? 1 : -1]]];
      return [[[v, op === "≥" ? -1 : 1], HIGH]];
    }

    // "[0, 6] or [1, 6]" is two answers, not one range: parts may not overlap.
    function join(a, b) {
      if (common(a, b).length) broken = true;
      return union(a.concat(b));
    }

    var whole = [], groups = t.split(/ ?∪ ?|,? or /i);
    for (var i = 0; i < groups.length; i++) {
      var bits = groups[i].split(/ ?(?:,|;|∩| and |&) ?(?:and )?/), now = null, ne = false, all = null;
      for (var j = 0; j < bits.length; j++) {
        if (!bits[j].trim()) return null;
        var x = piece(bits[j]);
        if (!x) {
          // "k ≠ 1, 2": the 2 belongs to the ≠ before it.
          if (!ne) return null;
          x = { r: without(end(bits[j])), ne: true };
        }
        ne = x.ne;
        // Two intervals side by side are both meant; conditions narrow down,
        // unless that leaves nothing ("x < 1, x > 3").
        if (!now) now = x.r;
        else if (x.iv && all.iv && !/∩/.test(groups[i])) now = join(now, x.r);
        else {
          var both = common(now, x.r);
          // "k < 0, k < 1": a condition that changes nothing is a second answer.
          if (typed && !allReals(now) && !allReals(x.r) && (equal(both, now) || equal(both, x.r))) broken = true;
          now = both.length || !/,/.test(groups[i]) ? both : join(now, x.r);
        }
        all = x;
      }
      whole = join(whole, now);
    }
    if (broken || !whole.length) return null;
    return { r: union(whole), name: name, unit: unit, ineq: ineq, ends: ends };
  }

  // Is "(1, 5)" in this question a range, and not a point or a pair?
  function asksRange(prompt) {
    var p = tidyMaths(plainText(prompt));
    if (/\b(?:find|give) ?(?:all )?\(|ordered pair|\bpoints?\b|coordinates|vertex|intersection|\bas \(|tuple|in that order/i.test(p)) return false;
    return /interval|domain|range|\bwhere\b|solve .*[<>≤≥]|\ball (?:real )?[a-z]\b|\bset (?:of|on)\b|both hold|exactly/i.test(p);
  }

  function rangesMatch(g, need, prompt) {
    var b = ranges(need, false);
    if (!b || !(b.ineq || /[\[\]∪∖∞]/.test(need) || asksRange(prompt))) return false;
    var a = ranges(g, true);
    if (!a) return false;
    // An end typed as a rounded number counts as the stored end.
    var mine = a.r.map(function (r) {
      return r.map(function (e) {
        var hit = b.ends.filter(function (y) {
          return a.ends.some(function (x) { return x.v[0] === e[0] && roundedMatch(x.text, y.text, prompt, x.v, y.v); });
        })[0];
        return hit ? [hit.v[0], e[1]] : e;
      });
    });
    if (!equal(mine, b.r) || (a.unit && a.unit !== b.unit)) return false;
    if (a.name && b.name ? a.name !== b.name : a.name && !/^(?:y|[a-z]\(x\))$/.test(a.name) && !inPrompt(a.name, prompt)) return false;
    return true;
  }

  // Ions, isotopes and radicals: NH4+ or NH4^+ for NH4^(+), HPO4 2- for
  // HPO4^(2−), Mg+2 for Mg^(2+), CH3. for CH3•.
  function ionMatch(given, text) {
    var need = raisedToCaret(text).normalize("NFKC").replace(/[−–]/g, "-").trim();
    if (!/^(?:\^\(\d+\)_?\(?\d+\)?)?\[?[A-Z][A-Za-z0-9()]*\]?(?:\^\(\d*[-+]\)|•)?$/.test(need) || !/[\^•]/.test(need)) return false;
    function flat(s) {
      return s.replace(/[\s_{}]/g, "").replace(/\^?\((\d*[-+]?|[-+]\d)\)/g, "$1").replace(/\^/g, "")
        .replace(/([-+])(\d)$/, "$2$1").replace(/[•.·*∙]$/, "•").toLowerCase();
    }
    return flat(raisedToCaret(given).normalize("NFKC").replace(/[−–]/g, "-")) === flat(need);
  }

  // Electron configurations: 3d^10 4s^1, 3d10 4s1 and 3d104s1 are the same.
  // Only for a stored configuration: in maths 3p2 is not 3p^2.
  function isShells(text) {
    return /\[(?:He|Ne|Ar|Kr|Xe|Rn)\]|(?:^|[^\d])1s\^?\(?[12]/.test(raisedToCaret(text).normalize("NFKC"));
  }
  function shells(s) {
    return raisedToCaret(s).normalize("NFKC").replace(/([1-7][spdf])\s*\^\s*(?:\((\d{1,2})\)|(?=\d))/g, "$1$2")
      .replace(/([1-7](?:s[12]|p[1-6]|d(?:10|[1-9])|f(?:1[0-4]|[1-9])))(?=[1-7][spdf])/g, "$1 ");
  }

  // Everything a typed answer is compared by. prompt: the question, needed to
  // tell a range from a point and a unknown from a wrong name. tol: the room
  // for a rounded number (0.005 is 0.5 %).
  function shortMatch(given, a, prompt, tol) {
    var g = noStop(normalizeShort(given)), i;
    prompt = String(prompt || "");
    if (a.tol !== undefined) tol = a.tol;
    if (!g) return false;
    if (/[A-Za-z](?:⁻[¹²³]|\^?\(?[-−][1-3])/.test(String(a.text || ""))) {
      var flatUnit = unslash(given);
      if (flatUnit !== String(given) && shortMatch(flatUnit, a, prompt, tol)) return true;
    }
    // also: a second right answer, marked in every way as the first one is
    // (worked out with g = 9.8). accept[] only holds other ways to write it.
    if (a.also && shortMatch(given, { text: a.also }, prompt, tol)) return true;
    // Typed answers to the imported A–D questions are stored as "A: <option>".
    // The letter on its own, or the option itself, is the same answer. A key
    // with a second label ("A: 8.00 g; B: 0 g") is a list of results, not an option.
    var text = String(a.text || "");
    var pick = text.match(/^\s*([A-D]):\s+(.+)$/);
    if (pick && /[;,]\s*[A-D]:/.test(pick[2])) pick = null;
    if (pick) {
      var l = pick[1].toLowerCase();
      if ([l, "(" + l + ")", l + ")", l + ":"].indexOf(g) >= 0) return true;
      text = pick[2];
      var own = String(given).match(/^\s*\(?([A-D])\s*[.:)]\s*(\S.*)$/i);
      if (own && own[1].toLowerCase() === l) { given = own[2]; g = noStop(normalizeShort(given)); }
    }
    var opts = [a.text, text].concat(a.accept || []);
    for (i = 0; i < opts.length; i++) {
      if (noStop(normalizeShort(opts[i])) === g) return true;
    }
    if (oneMatch(given, text, prompt, tol)) return true;
    for (i = 2; i < opts.length; i++) {
      if (!pick && partsMatch(given, String(opts[i]))) return true;
    }
    return false;
  }

  function oneMatch(given, text, prompt, tol) {
    text = noStop(plainText(text).trim());
    // A number is checked as a number, so 6 × 10^-3, 6e-3 and 0.006 all match.
    var v = shortNumber(given, text, prompt, tol);
    if (v) return v.state === "right";
    if (isShells(text) ? partsMatch(shells(given), shells(text)) : partsMatch(given, text) || ionMatch(given, text)) return true;
    var need = mathsText(text), g = mathsText(given);
    // "f′(3) ≈ 3": an estimate may be given with = or alone.
    if (/^[^=≈]*≈[^=≈]*$/.test(need)) { need = need.replace("≈", "="); g = g.replace("≈", "="); }
    if (rangesMatch(g, need, prompt) || solutionsMatch(g, need, prompt) || pairMatch(g, need, prompt)) return true;
    // "x = 6": the value alone is enough when one value is asked for, but not
    // when the question wants an equation.
    var n = NAMED.exec(need), mine = NAMED.exec(g);
    if (n && !mine && !/[=<>≤≥≠±]/.test(g) && !(n[1] === "y" ? /equation|asymptote|tangent|normal|\bline\b/i : /equation|asymptote|axis of/i).test(prompt)) {
      return oneMatch(given, text.replace(/^[^=≈]*[=≈]\s*/, ""), prompt, tol);
    }
    if (n && mine) return n[1].replace(/ /g, "") === mine[1].replace(/ /g, "") && !/[±]/.test(g + need) && valueMatch(mine[2], n[2], prompt);
    if (!n && mine) {
      var bare = noName(given, prompt);
      return bare !== given && oneMatch(bare, text, prompt, tol);
    }
    return !/±/.test(g + need) && valueMatch(g, need, prompt);
  }

  // A typed answer whose key is a number with a unit ("4.50 × 10^3 J"), marked by
  // checkNumber; null for every other key.
  function shortNumber(given, text, prompt, tol) {
    var key = storedNumber(noStop(plainText(text).replace(/^\s*[A-D]:\s+/, "").trim()));
    if (!key) return null;
    return checkNumber(noName(given, prompt), key.units, prompt, function (x) { return sameNumber(x, key.value, tol); }) ||
      { state: "wrong", x: NaN, bare: false };
  }

  // Does the question name an unknown at all? "a line", "I", e and i are none.
  function namesLetter(prompt) {
    var p = tidyMaths(plainText(prompt)).replace(/(\d)(?=[A-Za-z])/g, "$1 ").replace(/(^|[^A-Za-z])(?:[Aa](?= [A-Za-z]{2})|[Iei](?![A-Za-z]))/g, "$1");
    return /(^|[^A-Za-z])[A-Za-zα-ορ-ωΔ](?![A-Za-z])/.test(p);
  }

  // "x = 6" where 6 is asked: the name must be one the question uses, or any
  // letter in front of the value when the question names none.
  function noName(given, prompt) {
    var m = NAMED.exec(mathsText(given));
    return m && (inPrompt(m[1], prompt) || (/^[A-Za-z]$/.test(m[1]) && !/[ei]/.test(m[1]) && !namesLetter(prompt) && exactValue(m[2], true))) ? String(given).replace(/^[^=]*=\s*/, "") : given;
  }

  // "x = 3" in a number box is the number 3 when the question ends by asking for x.
  function askedNumber(given, prompt) {
    var ask = /(?:find|value of|for real|integer|what is) ([A-Za-z])[.?]?\s*$/i.exec(tidyMaths(plainText(prompt)));
    var named = /^\s*([A-Za-z])\s*=\s*(.*)$/.exec(tidyMaths(given));
    return ask && named && ask[1] === named[1] ? named[2] : given;
  }

  // A wrong number usually has a recognizable shape. Saying which one is far
  // more useful than "incorrect".
  function numericNudge(x, a, prompt) {
    var v = a.value;
    if (v !== 0 && within(-x, a)) return "Right size, wrong sign. Check the direction or the order of subtraction.";
    if (v !== 0 && x !== 0) {
      var r = x / v, k = Math.round(Math.log(Math.abs(r)) / Math.LN10);
      if (k !== 0 && Math.abs(Math.abs(r) / Math.pow(10, k) - 1) < 0.03)
        return "Off by a factor of 10" + (Math.abs(k) > 1 ? "^" + Math.abs(k) : "") +
          ". Check powers of ten and unit conversions (cm/m, kJ/J, minutes/seconds).";
      if (Math.abs(r - 2) < 0.03 || Math.abs(r - 0.5) < 0.03)
        return "Out by a factor of 2. Check for a missing ½ or a doubled term.";
      // Counting questions: there is nothing to round in "18 electrons".
      if (Math.abs(r - 1) < 0.1 && x === Math.round(x) && v === Math.round(v) && !a.units &&
          !/round|nearest|decimal place|significant|approximat|estimate/i.test(prompt || ""))
        return "Close, but not it. Check for one too many or too few, or a slip in the arithmetic.";
      if (Math.abs(r - 1) < 0.1) return "Close. Check your rounding, or carry more significant figures through the working.";
    }
    return "Not quite. Try a hint, or compare your working with the solution.";
  }

  var WRONG_UNIT = "The unit does not fit what is asked for. Check the unit, then the number.";
  var NOT_A_NUMBER = "That doesn't look like a number. Try something like 0.25, 1/4 or 2.5e-1.";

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
      out.push("Each box is checked on its own. Numbers have to fall within " + partTolText(q) + " of the answer, in the unit beside the box or in the one you type with it.");
      out.push("The mark needs every box right. Any written explanation is in the worked solution, not marked here.");
    } else if (q.format === "short") {
      out.push("1 mark for the term, symbol, or short phrase.");
      out.push("Capitals do not matter, except where they change a unit (mJ and MJ). The wrong unit, charge, or state symbol is no mark.");
      if (storedNumber(noStop(plainText(q.answer.text).trim()))) out.push("A number may have another prefix, if the value is the same (4.5 kJ for 4500 J).");
      if (isWords(q)) out.push("Your own words can be right and still not match. Then open the explanation, compare, and correct the mark yourself.");
    } else {
      var units = q.answer && q.answer.units ? " The unit beside the box is " + q.answer.units + "." +
        (readUnit(q.answer.units).length ? " You can type it too, also with another prefix if the value is the same (4.5 kJ for 4500 J). A wrong unit is no mark." : "") : "";
      out.push("This check scores the final number only. There is no place to enter working, so a correct method on its own does not score.");
      out.push("The number has to fall inside the allowed tolerance." + units);
      out.push("A right method with an arithmetic slip is marked wrong when the final number is outside that range.");
      if (q.skill === "multi-step") {
        out.push("Several steps may be needed. Only the final number is checked.");
      }
    }
    out.push("Hints are allowed, and recorded. A correct answer after a hint or a wrong try counts for less than an unaided one.");
    out.push("The explanation comes after this guide. You can retry first.");
    return out;
  }

  // A short question that asks for several values at once can list them in
  // answer.parts, one box each: { label, value, tol, units } for a number,
  // { label, choices: [...], correct } for a pick. also: a second right value
  // with the same tol. answer.text stays the model answer shown with the solution.
  function hasParts(q) {
    return !!(q.answer && Array.isArray(q.answer.parts) && q.answer.parts.length);
  }

  function partTolText(q) {
    var t = 0;
    q.answer.parts.forEach(function (p) { if (p.tol > t) t = p.tol; });
    return t ? Math.round(t * 1000) / 10 + "%" : "rounding";
  }

  function checkPart(p, raw, prompt) {
    if (p.choices) return { state: raw === p.correct ? "right" : "wrong" };
    return checkNumber(raw, p.units, prompt, function (x) {
      return within(x, p) || p.also !== undefined && within(x, { value: p.also, tol: p.tol, abs: p.abs });
    }) || { state: "note", text: NOT_A_NUMBER };
  }

  // Is the stored answer in words, so that a student can say the same in other
  // words? Not a number, formula, unit or point, and not one of the A to D
  // options: there must be more letters in words than other signs.
  function isWords(q) {
    if (q.format !== "short" || hasParts(q) || !q.answer) return false;
    var text = plainText(q.answer.text);
    if (/^\s*[A-D]:\s/.test(text)) return false;
    var letters = 0;
    // Letters of maths (𝑥) are signs here.
    var rest = text.replace(/\uD835[\uDC00-\uDFFF]/g, "#").normalize("NFKC").replace(/(^|[^A-Za-z])([A-Za-z]?[a-z]{2,})(?![A-Za-z])/g, function (all, before, w) {
      if (w.length < 3 || FUNC.test(w.toLowerCase()) || /^(?:and|the|are|for|with|only|sqrt|respectively|uniquely)$/.test(w) || SYMBOL[w]) return all;
      letters += w.length;
      return before;
    });
    return letters > rest.replace(/[\s.,;:()'’-]/g, "").length;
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
    var missed = null, sameEl = null, hintsUsed = 0, recorded = false, solved = false, revealed = false, guideShown = false, guideAt = 0;
    var hintBank = q.hints || [];

    var root = h("article.quiz", { "aria-labelledby": id + "-p", "data-q": q.id });
    if (opts.showMeta !== false) root.appendChild(meta(q, opts.showNode));
    // The same for every question, so it is no hint and is not counted.
    if (opts.assist) root.appendChild(h("p.quiz-tip", "Name what the question is asking before you reach for a formula. The marking guide says what this check scores."));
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
          el = h("input.num-input", { type: "text", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", id: pid, "aria-describedby": id + "-fmt" });
        }
        partInputs.push(el);
        partBox.appendChild(h("div.num-row.part-row",
          h("label", { for: pid, html: p.label }), el,
          p.units ? h("span.num-units", p.units) : null));
      });
      form.appendChild(partBox);
      form.appendChild(h("p.num-help", { id: id + "-fmt" },
        "One value per box, in the unit shown. You can type the unit too; a wrong one is no mark. Decimals and powers of ten (2.1e-3) work; small rounding differences are fine."));
    } else if (q.format === "short") {
      input = h("input.num-input", {
        type: "text", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", id: id + "-in",
        "aria-describedby": id + "-fmt"
      });
      form.appendChild(h("div.num-row",
        h("label", { for: id + "-in" }, "Your answer"),
        input
      ));
      form.appendChild(h("p.num-help", { id: id + "-fmt" },
        "Spelling and units matter; spaces do not, and capitals only in units. You can type pi, inf, sqrt, <=, mu, and ^ for a power."));
    } else {
      input = h("input.num-input", {
        type: "text", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", id: id + "-in",
        "aria-describedby": id + "-fmt"
      });
      form.appendChild(h("div.num-row",
        h("label", { for: id + "-in" }, "Your answer"),
        input,
        q.answer && q.answer.units ? h("span.num-units", q.answer.units) : null
      ));
      form.appendChild(h("p.num-help", { id: id + "-fmt" }, "Decimals, fractions (3/4), powers of ten (2.1e-3 or 2.1×10^-3) and exact values (2sqrt(3), pi/6) all work." +
        (q.answer && readUnit(q.answer.units).length ? " You can type the unit too; a wrong one is no mark." : "")));
    }

    var checkBtn = h("button.btn.primary", { type: "submit" }, "Check");
    var hintBtn = h("button.btn", { type: "button" });
    var retryBtn = h("button.btn", { type: "button", hidden: true }, "Retry");
    var solBtn = h("button.btn.ghost", { type: "button" }, "How this is marked");
    form.appendChild(h("div.quiz-actions", checkBtn, hintBtn, retryBtn, solBtn));
    root.appendChild(form);

    // A half-typed answer comes back after a reload or another page. Once it is
    // checked it is gone, so it cannot be counted a second time.
    var boxes = partInputs.length ? partInputs : input ? [input] : [];
    function draft(value) {
      return Slime.practice && Slime.practice.draft ? Slime.practice.draft("answer:" + q.id, value) : null;
    }
    var half = draft();
    if (half && half.length === boxes.length) boxes.forEach(function (el, i) { el.value = half[i]; });
    form.addEventListener("input", function () {
      if (recorded || !boxes.length) return;
      var typed = boxes.map(function (el) { return el.value; });
      draft(typed.some(Boolean) ? typed : null);
    });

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
      var again = recorded;
      recorded = true;
      draft(null);
      // helped: right, but with a hint or after a wrong try on this card.
      var out = { q: q, correct: correct && !revealed, hints: hintsUsed, helped: hintsUsed > 0 || again, revealed: revealed, card: null };
      if (!opts.ephemeral) {
        var res = S.recordAttempt({
          q: q.id, correct: correct, hints: hintsUsed, revealed: revealed, retry: again,
          ms: Date.now() - started, given: g === null || g === undefined ? "" : givenText(g)
        });
        out.card = res.card;
        out.t = res.t;
      }
      if (opts.onAttempt) opts.onAttempt(out);
      // A wrong answer in words can be corrected once the right one is shown.
      missed = !correct && !revealed && isWords(q) ? out : null;
      return out;
    }

    function showGuide() {
      if (guideShown) return;
      guideShown = true;
      guideAt = Date.now();
      guide.hidden = false;
      guide.append(
        h("h3", "How this is marked"),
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
        // "Not quite" is no reason, and the heading above already says it.
        var noReason = /^Not quite\. /.test(why);
        bits.push(h("p.why-because", noReason ? null : h("b", "Why that's wrong. "),
          h("span", { html: noReason ? why.slice(11) : why })));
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
      retryBtn.hidden = true;
      paintHintBtn();
    }

    function showSolution() {
      solution.innerHTML = "";
      solution.appendChild(h("h3", "Worked solution"));
      solution.appendChild(h("ol.steps", q.solution.map(function (s) { return h("li", { html: s }); })));
      if (q.format === "numeric") {
        solution.appendChild(h("p.sol-answer", "Answer: ",
          // An exact answer (3/8, 10√3 cm²) is shown as written; the number behind it marks.
          h("b", { html: q.answer.text || String(q.answer.value).replace("-", "−") + (q.answer.units ? " " + q.answer.units : "") })));
      }
      if (q.format === "short") {
        solution.appendChild(h("p.sol-answer", "Answer: ", h("b", { html: q.answer.text })));
        if (missed) solution.appendChild(sameBox());
      }
      if (q.misconceptions && q.misconceptions.length) {
        solution.appendChild(h("h3", "Common misconceptions"));
        solution.appendChild(h("ul", q.misconceptions.map(function (s) { return h("li", { html: s }); })));
      }
      solution.hidden = false;
      solBtn.hidden = true;
    }

    // "My answer says the same": the student corrects the mark of an answer in
    // words, and can take that back. It never counts as unaided.
    function sameBox() {
      var mine = missed, before = null;
      var btn = h("button.btn", { type: "button" }, "My answer says the same");
      // The mark itself stands above the solution, off the screen on a phone.
      var done = h("span", { "aria-hidden": "true" });
      var box = h("div.same-box", btn, done);
      sameEl = box;
      btn.addEventListener("click", function () {
        var on = !before;
        if (!opts.ephemeral) S.sayTheSame(q.id, mine.t, on);
        if (on) {
          before = { cls: feedback.className, kids: Array.prototype.slice.call(feedback.childNodes), box: mistakeBox.hidden };
          feedback.innerHTML = "";
          feedback.className = "quiz-feedback is-right";
          feedback.append(h("b", "✓ Counted as right."), " You said your answer means the same.");
          mistakeBox.hidden = true;
        } else {
          feedback.innerHTML = "";
          feedback.className = before.cls;
          before.kids.forEach(function (k) { feedback.appendChild(k); });
          mistakeBox.hidden = before.box;
          before = null;
        }
        solved = on;
        checkBtn.disabled = on;
        if (input) input.readOnly = on;
        btn.textContent = on ? "Undo" : "My answer says the same";
        done.textContent = on ? "Counted as right." : "";
        if (opts.onAttempt) opts.onAttempt(Object.assign({}, mine, { correct: on, helped: on || mine.helped }));
      });
      return box;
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

      var correct, why = "", bare = false;
      function showNote(text) {
        feedback.className = "quiz-feedback is-info";
        feedback.textContent = text;
      }
      if (q.format === "mcq") {
        var choice = q.choices[g];
        correct = !!choice.correct;
        why = choice.why || "";
        root.querySelectorAll(".choice").forEach(function (l) { l.classList.remove("is-wrong"); });
        if (!correct) radios.filter(function (r) { return r.checked; })[0].parentNode.classList.add("is-wrong");
      } else if (q.format === "short" && hasParts(q)) {
        // Text that is no number gets the same note as a single box, and
        // nothing is saved.
        var marks = q.answer.parts.map(function (p, i) { return checkPart(p, g[i], q.prompt); });
        var odd = marks.map(function (m) { return m.state === "note"; });
        if (odd.indexOf(true) >= 0) {
          partInputs.forEach(function (el, i) {
            el.parentNode.classList.remove("is-right");
            el.parentNode.classList.toggle("is-wrong", odd[i]);
          });
          feedback.className = "quiz-feedback is-info";
          feedback.textContent = marks[odd.indexOf(true)].text;
          partInputs[odd.indexOf(true)].focus();
          return;
        }
        var bad = 0;
        q.answer.parts.forEach(function (p, i) {
          var ok = marks[i].state === "right";
          if (!ok) bad++;
          partInputs[i].parentNode.classList.toggle("is-wrong", !ok);
          partInputs[i].parentNode.classList.toggle("is-right", ok);
        });
        correct = !bad;
        bare = marks.some(function (m) { return m.bare; });
        if (!correct) why = bad + " of " + q.answer.parts.length + " boxes " + (bad === 1 ? "is" : "are") + " not right yet (marked). Check the sign, the unit and your rounding.";
      } else if (q.format === "short") {
        // Physics and chemistry answers are rounded: the same 0.5 % as in the number boxes.
        var tol = q.answer.tol !== undefined ? q.answer.tol : /^[pc]-/.test(q.id) ? 0.005 : 0;
        var num = shortNumber(g, q.answer.text, q.prompt, tol);
        correct = shortMatch(g, q.answer, q.prompt, tol);
        bare = !!(num && num.bare);
        if (!correct && num && num.state === "note") return showNote(num.text);
        if (!correct) why = num && num.state === "unit" ? WRONG_UNIT : "Check spelling, notation and units, then try again.";
      } else {
        g = askedNumber(g, q.prompt);
        if (isEcho(g, q.prompt)) return showNote("That is still the question. Work out its value first.");
        var res1 = checkNumber(g, q.answer.units, q.prompt, function (x) { return within(x, q.answer); });
        if (!res1 || res1.state === "note") return showNote(res1 ? res1.text : NOT_A_NUMBER);
        correct = res1.state === "right";
        bare = res1.bare;
        if (!correct) why = res1.state === "unit" ? WRONG_UNIT : numericNudge(res1.x, q.answer, q.prompt);
      }

      var firstTime = !recorded;
      var res = record(correct, g);
      // The button was about the answer before this one.
      if (sameEl) sameEl.hidden = true;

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
        // The unit counts in the exam; here the number alone is enough.
        feedback.append(h("b", bare ? "✓ Right." : "✓ Correct."), bare ? " In the exam, write the unit." : "", note);
        if (res && res.card && !revealed) {
          feedback.append(" ", h("span.muted", "Next review " + Slime.ui.relTime(S.dueDay(res.card)) + "."));
        }
        mistakeBox.hidden = !(mistakeBox.firstChild && S.get().mistakes[q.id] && !S.get().mistakes[q.id].resolved);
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
      // The button has just changed from "How this is marked" to "Show the
      // explanation": the second tap of a double tap must not open it.
      if (guideShown && Date.now() - guideAt < 600) return;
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

    root.focusFirst = function (how) {
      var el = partInputs[0] || input || radios[0];
      if (el) el.focus(how);
    };
    return root;
  }

  Slime.quiz = {
    render: render, parseNumber: parseNumber, normalizeShort: normalizeShort,
    readNumbers: readNumbers, answerNumber: answerNumber, checkNumber: checkNumber, readUnit: readUnit,
    shortMatch: shortMatch, isWords: isWords, SKILL_LABEL: SKILL_LABEL
  };
})();
