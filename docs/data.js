/* Indexes over the generated content.js: lookups, neighbours, search.
   Read-only. Anything about the learner lives in store.js. */
(function () {
  "use strict";

  // Topics that have no lesson yet: false hides the "still being written" notice
  // (the overview, practice questions and connections stay); set true to show it again.
  var SHOW_PENDING_LESSON_NOTICE = false;

  var C = window.CONTENT || { subjects: [], nodes: [], edges: [], lessons: {}, questions: [] };
  var Slime = window.Slime = window.Slime || {};

  var byId = {}, subjects = {}, clusters = {}, qById = {}, qByNode = {}, links = {};

  C.subjects.forEach(function (s) {
    subjects[s.id] = s;
    s.clusters.forEach(function (c) { clusters[s.id + "/" + c.id] = c; });
  });
  C.nodes.forEach(function (n) { byId[n.id] = n; links[n.id] = []; qByNode[n.id] = []; });
  C.questions.forEach(function (q) { qById[q.id] = q; qByNode[q.node].push(q); });
  Object.keys(qByNode).forEach(function (k) {
    qByNode[k].sort(function (a, b) { return a.difficulty - b.difficulty; });
  });

  // The kind of a question: its text without numbers and signs. "Find the
  // coefficient of x² in (1 + 2x)⁵" and "... of x in (1 + 3x)⁶" are one kind.
  // A question that is no longer in the bank is a kind of its own.
  var kinds = {}, kindsByNode = {};
  function kind(id) {
    if (!qById[id]) return id;
    return kinds[id] || (kinds[id] = textOf(qById[id].prompt).normalize("NFKC").toLowerCase()
      .replace(/[^a-z\u0370-\u03ff]+/g, " ").trim() || id);
  }
  function kindCount(nodeId) {
    var seen = {};
    if (!kindsByNode[nodeId]) {
      (qByNode[nodeId] || []).forEach(function (q) { seen[kind(q.id)] = true; });
      kindsByNode[nodeId] = Object.keys(seen).length;
    }
    return kindsByNode[nodeId];
  }
  // The same questions, every kind once before a second one of any kind.
  // first: the ones that count as asked already.
  function mixKinds(qs, first) {
    var met = {}, rounds = [];
    (first || []).forEach(function (q) { met[kind(q.id)] = (met[kind(q.id)] || 0) + 1; });
    qs.forEach(function (q) {
      var n = met[kind(q.id)] = (met[kind(q.id)] || 0) + 1;
      (rounds[n] || (rounds[n] = [])).push(q);
    });
    return rounds.reduce(function (all, r) { return all.concat(r); }, []);
  }

  // Each edge is stored once per end, tagged with the direction it is seen from,
  // so "builds on" and "leads to" fall out of a single list.
  C.edges.forEach(function (e) {
    var cross = byId[e.from].subject !== byId[e.to].subject;
    links[e.from].push({ other: e.to, type: e.type, dir: "out", cross: cross, note: e.note || "" });
    links[e.to].push({ other: e.from, type: e.type, dir: "in", cross: cross, note: e.note || "" });
  });

  // "Builds on" is only for what is needed first. The other links say what they
  // are: an idea that is used, a similar one, or just the order of the syllabus.
  var RELATIONS = {
    prerequisite: { "in": "Builds on", out: "Leads to" },
    application: { "in": "Uses ideas from", out: "Applied in" },
    similarity: { "in": "Similar to", out: "Similar to" },
    next: { "in": "Before it in the syllabus", out: "Next in the syllabus" }
  };
  function relation(link) { return RELATIONS[link.type][link.dir]; }

  /* ------------------------------------------------------------ search */
  // Everyday words and named laws that the titles, overviews and tags do not
  // contain. Only the topic search reads them; an import never touches them.
  var SEARCH_WORDS = {
    "m-1-2": "arithmetic sequence series common difference sigma",
    "m-1-3": "geometric sequence series common ratio sigma",
    "m-1-4": "compound interest finance loan investment inflation",
    "m-1-5": "exponent exponents index indices log logs logarithm",
    "m-1-6": "proof prove algebra identity",
    "m-1-7": "log logs logarithm exponent",
    "m-1-8": "convergent geometric series sum to infinity",
    "m-1-9": "binomial theorem expansion pascal triangle",
    "m-1-10": "permutation combination factorial counting",
    "m-1-12": "imaginary argand modulus argument conjugate",
    "m-1-13": "euler form cis argument",
    "m-1-14": "de moivre roots of unity",
    "m-1-15": "proof by induction prove",
    "m-1-16": "simultaneous equations gaussian elimination row operations",
    "m-2-1": "gradient slope intercept parallel perpendicular",
    "m-2-2": "domain range inverse function",
    "m-2-4": "asymptote intercept maximum minimum",
    "m-2-5": "composite function inverse function",
    "m-2-6": "quadratic parabola vertex completing the square",
    "m-2-7": "quadratic formula discriminant factorise",
    "m-2-8": "asymptote hyperbola rational function",
    "m-2-9": "exponential growth",
    "m-2-11": "translation stretch reflection shift",
    "m-2-12": "factor theorem remainder theorem sum and product of roots",
    "m-2-13": "asymptote oblique rational function",
    "m-2-14": "odd even function self inverse",
    "m-2-16": "absolute value modulus",
    "m-3-1": "distance midpoint volume surface area sphere cone pyramid",
    "m-3-2": "sine rule cosine rule trig trigonometry soh cah toa",
    "m-3-3": "bearing bearings angle of elevation depression trigonometry",
    "m-3-4": "radian arc length sector area",
    "m-3-5": "exact values sine cosine tangent",
    "m-3-6": "pythagorean identity double angle trig",
    "m-3-7": "sine cosine tangent amplitude period trig",
    "m-3-8": "trig solve",
    "m-3-9": "sec cosec cot arcsin arccos arctan trig",
    "m-3-10": "compound angle double angle trig",
    "m-3-12": "vectors magnitude unit vector",
    "m-3-13": "dot product angle between vectors",
    "m-3-14": "vector equation of a line",
    "m-3-15": "skew parallel intersecting",
    "m-3-16": "cross product",
    "m-3-17": "planes normal vector",
    "m-4-1": "bias outlier sample population",
    "m-4-2": "histogram box plot cumulative frequency",
    "m-4-3": "mean median mode standard deviation variance quartile",
    "m-4-4": "regression pearson line of best fit scatter",
    "m-4-5": "venn sample space",
    "m-4-6": "tree diagram union intersection mutually exclusive",
    "m-4-7": "random variable expected value",
    "m-4-8": "binomial distribution",
    "m-4-9": "normal distribution bell curve",
    "m-4-10": "regression",
    "m-4-12": "z score z-value inverse normal",
    "m-4-13": "bayes theorem",
    "m-4-14": "probability density function pdf",
    "m-5-1": "limit derivative gradient differentiation",
    "m-5-3": "power rule differentiation",
    "m-5-5": "integration integral trapezoidal area under a curve",
    "m-5-6": "chain rule product rule quotient rule",
    "m-5-7": "concave concavity",
    "m-5-8": "maximum minimum stationary turning point point of inflection",
    "m-5-9": "velocity acceleration displacement",
    "m-5-10": "integration by inspection",
    "m-5-11": "area under a curve integration",
    "m-5-13": "l'hopital rule",
    "m-5-15": "partial fractions",
    "m-5-16": "u-substitution",
    "m-5-17": "volume of revolution",
    "m-5-18": "euler method separable integrating factor",
    "m-5-19": "taylor series power series",
    "p-a-1": "velocity speed acceleration suvat projectile free fall",
    "p-a-2": "newton newton's first second third law force friction drag impulse momentum collision hooke hooke's law circular motion centripetal weight tension",
    "p-a-3": "kinetic energy potential energy hooke hooke's law spring",
    "p-a-4": "torque moment of inertia angular momentum",
    "p-a-5": "einstein time dilation length contraction lorentz",
    "p-b-1": "specific heat latent heat stefan boltzmann wien black body temperature",
    "p-b-2": "albedo climate global warming emissivity black body",
    "p-b-3": "boyle boyle's charles charles's law pressure ideal gas",
    "p-b-4": "entropy heat engine carnot first law second law of thermodynamics",
    "p-b-5": "series parallel circuit ohm ohm's law kirchhoff kirchhoff's law electricity voltage resistance resistor battery electric current",
    "p-c-1": "shm pendulum spring oscillation",
    "p-c-2": "wavelength frequency amplitude sound light",
    "p-c-3": "interference refraction reflection diffraction snell snell's law double slit young",
    "p-c-4": "standing wave harmonic damping",
    "p-c-5": "redshift blueshift",
    "p-d-1": "gravity gravitation newton's law of gravitation kepler kepler's law orbit satellite escape velocity",
    "p-d-2": "coulomb coulomb's law electricity magnet magnetism electric field magnetic field",
    "p-d-3": "magnetism magnetic force lorentz force",
    "p-d-4": "faraday faraday's law lenz lenz's law magnetism electromagnetic induction generator",
    "p-e-1": "rutherford bohr nucleus energy levels emission spectrum",
    "p-e-2": "photoelectric effect photon planck de broglie compton",
    "p-e-3": "radioactivity alpha beta gamma half-life nuclear",
    "p-e-4": "nuclear reactor chain reaction",
    "p-e-5": "nuclear star stars hertzsprung russell",
    "c-s1-1": "element compound mixture states of matter chromatography",
    "c-s1-2": "isotope proton neutron electron nucleus mass spectrum mass spectrometry",
    "c-s1-3": "orbital ionization energy aufbau hund pauli",
    "c-s1-4": "mole moles molar avogadro avogadro's constant avogadro's law concentration empirical formula",
    "c-s1-5": "ideal gas law pressure boyle charles",
    "c-s2-1": "ionic bond lattice",
    "c-s2-2": "covalent bond vsepr lewis hydrogen bond polarity intermolecular hybridization resonance structure",
    "c-s2-3": "metallic bond alloy",
    "c-s2-4": "polymer polymers plastic alloy electronegativity bonding triangle",
    "c-s3-1": "electronegativity ionization energy periodicity transition metals",
    "c-s3-2": "organic chemistry alkane alkene alcohol ester isomer spectroscopy nmr infrared",
    "c-r1-1": "calorimetry exothermic endothermic enthalpy",
    "c-r1-2": "hess hess's law bond energy bond enthalpy born-haber",
    "c-r1-3": "combustion fuel cell alkane alcohol",
    "c-r1-4": "gibbs free energy",
    "c-r2-1": "stoichiometry moles limiting reactant yield",
    "c-r2-2": "rate of reaction heating speed collision theory catalyst activation energy arrhenius kinetics",
    "c-r2-3": "equilibrium le chatelier le chatelier's principle",
    "c-r3-1": "acid acids base bases ph poh buffer titration neutralization",
    "c-r3-2": "redox oxidation reduction oxidising reducing electrolysis electrode",
    "c-r3-3": "radical radicals alkane halogenation",
    "c-r3-4": "nucleophile electrophile nucleophilic substitution alkene addition"
  };

  var STOP = ("a an the is are do does did why how what when which of for to in on and or my i it " +
    "its this that with you your be can about at as by from if not so up more than").split(" ");

  // NFKC folds look-alike forms to plain letters ("\ufb03" -> "ffi"), so "affine"
  // finds text stored with a PDF ligature. Used on the query and on the index.
  function fold(s) { return String(s || "").normalize("NFKC").toLowerCase(); }

  // Apostrophes go without leaving a gap ("Newton's" -> "newtons"), so no lone "s" is
  // left that would match everything. A dot stays only inside a ref or number (A.1, 0.5).
  function strip(q) {
    return fold(q).replace(/['`\u2018\u2019\u02bc]/g, "").replace(/[^a-z0-9.\u00c0-\u024f ]/g, " ")
      .replace(/\.(?![0-9])/g, " ");
  }

  // The words left once single letters and the stop words are dropped.
  function keepWords(q) {
    return strip(q).split(/\s+/)
      .filter(function (w) { return w && !/^[a-z]$/.test(w) && STOP.indexOf(w) === -1; });
  }

  // The same words with one space around each, so a match can ask for the start of a word.
  function plain(s) { return " " + strip(s).split(/\s+/).filter(Boolean).join(" ") + " "; }

  // A query needs a word of 2+ letters or digits, or a syllabus ref like "3.5", and at
  // least one word that is not a stop word: "<b>" strips to "b" and "the" or "<the>"
  // to a stop word, which would match nearly everything, so they count as empty.
  function usableQuery(q) {
    return /[a-z0-9\u00c0-\u024f]{2}|[a-z0-9]\.\d/.test(strip(q)) && keepWords(q).length > 0;
  }

  function words(q) { return usableQuery(q) ? keepWords(q) : []; }

  function textOf(html) { return String(html || "").replace(/<\/?[a-z][^<>]*>/gi, ""); }

  // Short words sit inside many longer ones ("ph" in "graph", "log" in "biology"): 1-2
  // letters must be the whole word, 3 the start of one. Refs like "2.2" match anywhere.
  function has(hay, w) {
    if (w.length > 3 || w.indexOf(".") !== -1) return hay.indexOf(w) !== -1;
    return hay.indexOf(w.length === 3 ? " " + w : " " + w + " ") !== -1;
  }

  function hit(hay, w) {
    if (has(hay, w)) return true;
    var one = /[^s]s$/.test(w) ? w.slice(0, -1) : "";     // moles -> mole, logs -> log
    if (one.length > 2 && has(hay, one)) return true;
    var stem = w.replace(/(ing|ed|es)$/, "");
    return stem !== w && stem.length > 3 && has(hay, stem);
  }

  // Rank by how many meaningful words hit rather than demanding all of them,
  // so a typed-out question still finds the right topic. A hit in strong (the
  // title and the search words of a topic) counts three times.
  function score(hay, ws, strong) {
    if (!ws.length) return 1;
    var hits = 0;
    ws.forEach(function (w) {
      if (strong && hit(strong, w)) hits += 3;
      else if (hit(hay, w)) hits++;
    });
    return hits;
  }

  var nodeHay = {}, nodeStrong = {}, nodeTitle = {}, qHay = {};
  C.nodes.forEach(function (n) {
    var l = C.lessons[n.id];
    nodeHay[n.id] = [n.title, n.summary, n.syllabus, n.tags.join(" "), subjects[n.subject].name,
      clusters[n.subject + "/" + n.cluster].name, l ? l.title + " " + l.objectives.join(" ") : ""]
      .join(" ");
    nodeHay[n.id] = plain(nodeHay[n.id]);
    nodeTitle[n.id] = plain(n.title);
    nodeStrong[n.id] = nodeTitle[n.id] + plain(SEARCH_WORDS[n.id]);
  });
  C.questions.forEach(function (q) {
    var n = byId[q.node];
    qHay[q.id] = plain([textOf(q.prompt), q.syllabus, q.skill, n.title, n.tags.join(" ")].join(" "));
  });

  /* filters: { q, subject, cluster, difficulty, syllabus, spec }; any may be empty */
  function nodeMatches(n, f) {
    if (f.subject && n.subject !== f.subject) return false;
    if (f.cluster && n.cluster !== f.cluster) return false;
    if (f.difficulty && n.difficulty !== Number(f.difficulty)) return false;
    if (f.spec && (n.spec || "current") !== f.spec) return false;
    if (f.syllabus && n.syllabus.toLowerCase().indexOf(f.syllabus.toLowerCase()) === -1) return false;
    return true;
  }

  function searchNodes(f) {
    var ws = words(f.q || ""), whole = plain(f.q);
    return C.nodes.filter(function (n) { return nodeMatches(n, f); })
      .map(function (n) {
        // A name or a syllabus ref typed in full always comes first.
        var exact = ws.length && (whole === nodeTitle[n.id] || whole === plain(n.syllabus));
        return { node: n, score: exact ? Infinity : score(nodeHay[n.id], ws, nodeStrong[n.id]) };
      })
      .filter(function (r) { return r.score > 0; })
      .sort(function (a, b) { return b.score - a.score; })
      .map(function (r) { return r.node; });
  }

  function searchQuestions(f) {
    var ws = words(f.q || "");
    return C.questions.filter(function (q) {
      var n = byId[q.node];
      if (!nodeMatches(n, { subject: f.subject, cluster: f.cluster, spec: f.spec })) return false;
      if (f.node && q.node !== f.node) return false;
      if (f.difficulty && q.difficulty !== Number(f.difficulty)) return false;
      if (f.skill && q.skill !== f.skill) return false;
      if (f.maxMinutes && q.minutes > Number(f.maxMinutes)) return false;
      if (f.syllabus && q.syllabus.toLowerCase().indexOf(f.syllabus.toLowerCase()) === -1) return false;
      return true;
    }).map(function (q) { return { q: q, score: score(qHay[q.id], ws) }; })
      .filter(function (r) { return r.score > 0; })
      .sort(function (a, b) { return b.score - a.score || a.q.difficulty - b.q.difficulty; })
      .map(function (r) { return r.q; });
  }

  Slime.data = {
    raw: C,
    subjects: C.subjects,
    subject: function (id) { return subjects[id]; },
    cluster: function (subject, id) { return clusters[subject + "/" + id]; },
    nodes: C.nodes,
    node: function (id) { return byId[id]; },
    nodesOf: function (subject) { return C.nodes.filter(function (n) { return n.subject === subject; }); },
    lesson: function (id) { return C.lessons[id] || null; },
    lessonIds: Object.keys(C.lessons),
    showPendingLessonNotice: SHOW_PENDING_LESSON_NOTICE,
    questions: C.questions,
    question: function (id) { return qById[id]; },
    questionsFor: function (nodeId) { return qByNode[nodeId] || []; },
    kind: kind,
    kindCount: kindCount,
    mixKinds: mixKinds,
    links: function (id) { return links[id] || []; },
    relation: relation,
    edges: C.edges,
    searchNodes: searchNodes,
    searchWords: function (id) { return SEARCH_WORDS[id] || ""; },
    searchQuestions: searchQuestions,
    usableQuery: usableQuery,
    fold: fold,
    textOf: textOf,
    SKILLS: ["concept", "calculation", "interpretation", "multi-step"],
    DIFFICULTY: ["", "Foundation", "Standard", "Demanding", "Hardest"]
  };
})();
