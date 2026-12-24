/* The topic page: a full lesson in the standard format where one exists,
   otherwise an overview with the topic's connections and any questions. */
(function () {
  "use strict";

  var Slime = window.Slime;
  var D = Slime.data, S = Slime.store, U = Slime.ui, h = U.h;
  var views = Slime.views = Slime.views || {};

  /* ---------------------------------------------- python highlighting */
  var KEYWORDS = /\b(def|return|import|from|for|while|if|elif|else|in|and|or|not|None|True|False|as|with|lambda|class|raise)\b/g;
  var STR_OR_COMMENT = /"""[\s\S]*?"""|'''[\s\S]*?'''|"[^"\n]*"|'[^'\n]*'|#[^\n]*/g;

  function esc(s) { return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  // Only the code pieces get keyword and number markup, so nothing inside a
  // docstring or comment can be mangled.
  function highlight(src) {
    var out = "", last = 0, m;
    STR_OR_COMMENT.lastIndex = 0;
    function code(chunk) {
      return esc(chunk)
        .replace(KEYWORDS, '<span class="tok-kw">$1</span>')
        .replace(/\b(\d+\.?\d*(?:e-?\d+)?)\b/g, '<span class="tok-num">$1</span>');
    }
    while ((m = STR_OR_COMMENT.exec(src)) !== null) {
      out += code(src.slice(last, m.index));
      out += '<span class="' + (m[0].charAt(0) === "#" ? "tok-com" : "tok-str") + '">' + esc(m[0]) + "</span>";
      last = m.index + m[0].length;
    }
    return out + code(src.slice(last));
  }

  function pythonPanel(topicId) {
    var t = (window.TOPICS || []).filter(function (x) { return x.id === topicId; })[0];
    if (!t) return null;
    var code = h("code", { html: highlight(t.source) });
    var status = h("p.sr-only", { role: "status", "aria-live": "polite" });
    var copy = h("button.btn", { type: "button" }, "Copy");
    var dl = h("button.btn.primary", { type: "button" }, "Download .py");
    copy.addEventListener("click", function () {
      navigator.clipboard.writeText(t.source).then(function () {
        copy.textContent = "Copied ✓"; status.textContent = "Source copied to clipboard.";
        setTimeout(function () { copy.textContent = "Copy"; status.textContent = ""; }, 1600);
      }, function () {
        var r = document.createRange(); r.selectNodeContents(code);
        var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
        copy.textContent = "Selected. Press Ctrl+C";
      });
    });
    dl.addEventListener("click", function () {
      var url = URL.createObjectURL(new Blob([t.source], { type: "text/x-python" }));
      var a = h("a", { href: url, download: t.script });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    });
    return h("details.panel.python",
      h("summary", h("span.panel-kicker", "Extension"), " Run it yourself in Python"),
      h("p.hint", "The real file from the repository. Install the two packages with ", h("code", "pip install numpy matplotlib"),
        ", then run ", h("code", "python " + t.script),
        ". It is based on the same science as the simulation above, and its figures can look different."),
      h("div.actions", copy, dl),
      h("pre.code", { tabindex: "0" }, code),
      h("p.hint", "Prefer a notebook? ", h("a", { href: t.notebook_url, target: "_blank", rel: "noopener" }, "View on GitHub"),
        " · ", h("a", { href: t.colab_url, target: "_blank", rel: "noopener" }, "Open in Colab"), "."),
      status
    );
  }

  /* ------------------------------------------------------- confidence */
  var CONF = ["", "Not at all", "A little", "Somewhat", "Fairly", "Very"];

  function confidence(node) {
    var group = h("div.conf-scale", { role: "radiogroup", "aria-label": "How confident do you feel about " + node.title + "?" });
    var note = h("p.conf-note", { "aria-live": "polite" });
    function paint() {
      var v = S.node(node.id).confidence, st = S.stage(node.id);
      group.querySelectorAll("button").forEach(function (b) {
        b.setAttribute("aria-checked", String(Number(b.value) === v));
      });
      note.textContent = !v ? "Self-reported, and kept separate from the progress the questions measure." :
        v >= 4 && st.index <= 2 ? "You feel confident, but the questions haven't shown it yet. A quick practice set would confirm it." :
        v <= 2 && st.index >= 3 ? "You're doing better than you feel: you've answered several questions correctly without help." :
        "Thanks. You can change this at any time.";
    }
    for (var i = 1; i <= 5; i++) {
      var b = h("button.conf-btn", { type: "button", role: "radio", value: i, "aria-label": i + ": " + CONF[i] }, String(i));
      b.addEventListener("click", function (e) { S.setConfidence(node.id, Number(e.currentTarget.value)); paint(); });
      group.appendChild(b);
    }
    paint();
    group.repaint = paint;
    return h("div.conf",
      h("span.conf-q", "How confident do you feel?"),
      h("div.conf-row", h("span.conf-end", "Not at all"), group, h("span.conf-end", "Very")),
      note);
  }

  /* ---------------------------------------------------- worked example */
  function example(ex, i) {
    var steps = h("ol.ex-steps");
    var answer = h("p.ex-answer", { hidden: true }, h("b", "Answer: "), h("span", { html: ex.answer }));
    var shown = 0;
    var next = h("button.btn.primary", { type: "button" }, "Show the first step");
    var all = h("button.btn.ghost", { type: "button" }, "Show all steps");
    function reveal(n) {
      while (shown < n && shown < ex.steps.length) {
        var s = ex.steps[shown];
        steps.appendChild(h("li", h("div.ex-do", { html: s.do }), s.why ? h("div.ex-why", { html: s.why }) : null));
        shown++;
      }
      if (shown >= ex.steps.length) { answer.hidden = false; next.hidden = true; all.hidden = true; }
      else next.textContent = "Show step " + (shown + 1) + " of " + ex.steps.length;
    }
    next.addEventListener("click", function () { reveal(shown + 1); });
    all.addEventListener("click", function () { reveal(ex.steps.length); });
    return h("div.example",
      h("h3", "Example " + (i + 1) + " · " + ex.title),
      h("div.ex-problem", { html: ex.problem }),
      h("p.ex-tip", "Try it on paper first, then reveal the solution one step at a time."),
      steps, answer, h("div.actions", next, all));
  }

  /* Questions about the controls just used, and about an extreme setting.
     Ephemeral: they check the simulation, they do not move the progress stage. */
  var SIM_CHECKS = {
    taylor: [
      {
        id: "sim-taylor-terms", node: "m-5-19", difficulty: 2, minutes: 1, skill: "interpretation", syllabus: "5.19",
        format: "mcq",
        prompt: "You changed the number of terms. What does adding a term actually do to the approximation of sin x?",
        hints: ["Watch the region close to x = 0, then look further out."],
        solution: ["Each new term extends the region where the polynomial stays close to sin x, in both directions.", "Far outside that region the highest power dominates and the curve shoots away."],
        choices: [
          { text: "It extends the region of close agreement in both directions.", correct: true },
          { text: "It makes the approximation exact for every x, immediately.", why: "More terms help near zero. They do not finish the job for all x at once." },
          { text: "It only shifts the whole curve up or down.", why: "The new term is a higher power of x, so it changes the shape, not just the height." },
          { text: "It changes the black curve, which is sin x itself.", why: "sin x stays put. Only the polynomial moves." }
        ]
      },
      {
        id: "sim-taylor-one", node: "m-5-19", difficulty: 2, minutes: 1, skill: "concept", syllabus: "5.19",
        format: "mcq",
        prompt: "Keep sin x and set the slider to the extreme of a single term. What approximation is that?",
        hints: ["The first term of sin x is the small-angle result."],
        solution: ["With one term, sin x ≈ x.", "That is the straight line through the origin."],
        choices: [
          { text: "sin x ≈ x, a straight line through the origin.", correct: true },
          { text: "sin x ≈ 1, a horizontal line.", why: "The constant term of sin x is 0, not 1. That constant belongs to cos x." },
          { text: "sin x ≈ x².", why: "sin x is odd, so the first power is x, not an even power." },
          { text: "sin x ≈ 0 everywhere.", why: "One term is already the line y = x, which is only zero at the origin." }
        ]
      }
    ],
    projectile: [
      {
        id: "sim-proj-drag0", node: "p-a-1", difficulty: 2, minutes: 1, skill: "interpretation", syllabus: "A.1",
        format: "mcq",
        prompt: "You can set the drag coefficient to its lowest extreme, zero. What happens to the two curves?",
        hints: ["One curve is the vacuum parabola. Drag is the only difference."],
        solution: ["With k = 0 the drag force is zero, so the solid curve is the vacuum parabola.", "The two curves lie on top of each other."],
        choices: [
          { text: "They coincide: no drag means the vacuum path.", correct: true },
          { text: "The solid curve becomes a straight line.", why: "Gravity is still there. Zero drag removes air resistance, not the parabola." },
          { text: "The dashed curve disappears.", why: "The dashed curve is the vacuum path. It is the one that remains as the comparison." },
          { text: "Range becomes infinite.", why: "The projectile still returns to the ground. Only the air-resistance loss is gone." }
        ]
      },
      {
        id: "sim-proj-angle", node: "p-a-1", difficulty: 2, minutes: 1, skill: "interpretation", syllabus: "A.1",
        format: "mcq",
        prompt: "Push the launch speed toward the high end, with drag on. What happens to the angle that gives the greatest range?",
        hints: ["In a vacuum the best angle is 45°. Drag punishes the long time in the air."],
        solution: ["Faster launches spend the penalty of drag over a longer flight.", "The best angle drops further below 45°."],
        choices: [
          { text: "It moves further below 45°.", correct: true },
          { text: "It stays at 45°, as in a vacuum.", why: "45° is the vacuum result. Drag makes a flatter launch travel further." },
          { text: "It moves above 45°, so the projectile stays up longer.", why: "Staying up longer means more time for drag to act. The best angle goes down, not up." },
          { text: "Drag stops mattering once the launch is fast enough.", why: "The opposite: a faster launch makes the drag penalty larger, so the best angle moves more." }
        ]
      }
    ],
    boltzmann: [
      {
        id: "sim-bolt-heat", node: "c-r2-2", difficulty: 2, minutes: 1, skill: "interpretation", syllabus: "R2.2",
        format: "mcq",
        prompt: "Nudge the temperature up by a small amount. What changes most?",
        hints: ["Look at the peak of the curve, then at the shaded tail."],
        solution: ["A small temperature rise barely moves the peak.", "The shaded fraction beyond the activation energy grows by much more."],
        choices: [
          { text: "The shaded fraction grows a lot, while the peak barely moves.", correct: true },
          { text: "The peak leaps to a much higher energy and the shaded area stays put.", why: "The peak is sluggish. The tail, which is the shaded area, is the sensitive part." },
          { text: "The area under the whole curve increases.", why: "The curve is a distribution. Its total area stays 1. Only the shape changes." },
          { text: "Nothing visible happens until the temperature has doubled.", why: "The tail is exponential in 1/T, so a small rise already multiplies the shaded area." }
        ]
      },
      {
        id: "sim-bolt-ea", node: "c-r2-2", difficulty: 2, minutes: 1, skill: "concept", syllabus: "R2.2",
        format: "mcq",
        prompt: "Slide the activation energy down, the way a catalyst does, and leave temperature alone. What happens?",
        hints: ["A catalyst changes the threshold, not the energies the molecules already have."],
        solution: ["Lowering Ea moves the shading threshold left.", "The curve itself is unchanged because the temperature did not change."],
        choices: [
          { text: "The shaded area grows, and the curve stays the same.", correct: true },
          { text: "The whole curve shifts to lower energies.", why: "The spread of energies depends on temperature. Ea is a threshold drawn on the same curve." },
          { text: "The total area under the curve shrinks.", why: "The distribution is still normalized. You only shade a different portion of it." },
          { text: "Nothing is shaded unless you also heat the gas.", why: "Heating and lowering Ea both increase the shaded fraction. Either one is enough." }
        ]
      }
    ],
    orbitals: [
      {
        id: "sim-orb-order", node: "c-s1-3", difficulty: 2, minutes: 1, skill: "concept", syllabus: "S1.3",
        format: "mcq",
        prompt: "The fill order on the simulation is diagonal. Which sub-level is filled first?",
        hints: ["Read the diagonal 3p, 4s first, then 3d, 4p, 5s."],
        solution: ["The Aufbau diagonal places 4s before 3d.", "The 3d block starts only after 4s has two electrons, for a neutral atom."],
        choices: [
          { text: "4s is filled before 3d.", correct: true },
          { text: "3d is filled before 4s, because 3 comes before 4.", why: "The number is the shell. The energy order is not the same as that number: 4s comes first." },
          { text: "3p is filled after 3d.", why: "3p is full by argon, before either 4s or 3d." },
          { text: "Every shell is finished before the next shell starts.", why: "That would put all of n = 3, including 3d, before 4s. The diagonal order does not do that." }
        ]
      },
      {
        id: "sim-orb-exception", node: "c-s1-3", difficulty: 2, minutes: 1, skill: "concept", syllabus: "S1.3",
        format: "mcq",
        prompt: "Chromium and copper are the exceptions the simulation picks out. What do they do?",
        hints: ["Compare them with the element just before, and count the 4s electrons."],
        solution: ["Each moves one electron from 4s into 3d.", "Chromium is 3d⁵ 4s¹ and copper is 3d¹⁰ 4s¹."],
        choices: [
          { text: "Each moves one electron from 4s into 3d.", correct: true },
          { text: "Each loses its 4s electrons and leaves 3d untouched.", why: "The 4s count drops by one, and that electron is still in the atom, in 3d." },
          { text: "Each fills 3d before 4s from the start, like every other metal.", why: "Only these two break the usual 4s-then-3d order. The neighbours do not." },
          { text: "Each promotes a 3p electron into 4s.", why: "3p is already full and stays full. The swap is between 4s and 3d." }
        ]
      }
    ],
    secant: [
      {
        id: "sim-sec-h", node: "m-5-1", difficulty: 2, minutes: 1, skill: "interpretation", syllabus: "5.1",
        format: "mcq",
        prompt: "You shrink h, the step from P to Q. What is the secant gradient approaching?",
        hints: ["The readout compares the secant with the derivative at P."],
        solution: ["As h approaches 0, the secant becomes the tangent at P.", "Its gradient approaches f′(P)."],
        choices: [
          { text: "The derivative at P, which is the tangent's gradient.", correct: true },
          { text: "The value of the function at P.", why: "f(P) is the height. The secant is about the slope, not the height." },
          { text: "Zero, for every function.", why: "The limit is f′(P). That is zero only where the tangent is horizontal." },
          { text: "The gradient of the chord from the origin to P.", why: "Q is a step h from P, not the origin. The chord in question is PQ." }
        ]
      },
      {
        id: "sim-sec-neg", node: "m-5-1", difficulty: 2, minutes: 1, skill: "interpretation", syllabus: "5.1",
        format: "mcq",
        prompt: "Drag h through zero to the negative side. What changes about the tangent you approach?",
        hints: ["Q swaps from the right of P to the left."],
        solution: ["A negative h puts Q on the other side of P.", "The secant approaches the same tangent."],
        choices: [
          { text: "Nothing about the tangent: you approach the same one from the other side.", correct: true },
          { text: "The derivative changes sign.", why: "The two one-sided limits agree wherever the derivative exists. The sign of h is not the sign of f′." },
          { text: "The tangent becomes horizontal.", why: "A tangent is horizontal only at a stationary point. A negative step does not make it so." },
          { text: "The secant stops existing, because a step cannot be negative.", why: "A negative step is just Q on the left. The gradient (f(P+h) − f(P)) / h is still defined." }
        ]
      }
    ],
    shm: [
      {
        id: "sim-shm-amp", node: "p-c-1", difficulty: 2, minutes: 1, skill: "concept", syllabus: "C.1",
        format: "mcq",
        prompt: "Double the amplitude slider and leave the mass and the spring alone. What happens to the period?",
        hints: ["T = 2π √(m/k). Amplitude is not in that formula."],
        solution: ["The period depends on m and k only.", "Doubling the amplitude doubles the maximum speed and the maximum acceleration. The curves look the same because they show fractions of the maximum."],
        choices: [
          { text: "The period stays the same. Only the maximum speed and acceleration double.", correct: true },
          { text: "The period doubles, because the mass travels twice as far.", why: "It also moves faster, in proportion. The extra distance and the extra speed cancel." },
          { text: "The period halves.", why: "Nothing in T = 2π √(m/k) got smaller. Amplitude is absent from the formula." },
          { text: "The motion stops being simple harmonic.", why: "A larger amplitude is still the same oscillator, as long as the spring stays ideal." }
        ]
      },
      {
        id: "sim-shm-mass", node: "p-c-1", difficulty: 2, minutes: 1, skill: "calculation", syllabus: "C.1",
        format: "mcq",
        prompt: "Push the mass to four times its value, the high end of that idea. What happens to the period?",
        hints: ["T is proportional to the square root of m."],
        solution: ["T ∝ √m, so multiplying m by 4 multiplies T by 2.", "The spring constant was left alone."],
        choices: [
          { text: "The period doubles, because T ∝ √m.", correct: true },
          { text: "The period quadruples with the mass.", why: "Mass sits under a square root. Four times the mass is twice the period, not four times." },
          { text: "The period is unchanged, like amplitude.", why: "Amplitude drops out. Mass does not: a heavier mass on the same spring is slower." },
          { text: "The period halves, because a heavier mass falls faster.", why: "This is a spring, not free fall. More mass means a longer period." }
        ]
      }
    ],
    decay: [
      {
        id: "sim-decay-n", node: "p-e-3", difficulty: 2, minutes: 1, skill: "interpretation", syllabus: "E.3",
        format: "mcq",
        prompt: "The solid line counts the nuclei that are left, and the smooth dashed curve is the prediction. What does a small sample look like?",
        hints: ["Restart a small sample a couple of times and compare the jaggedness."],
        solution: ["Decay is random for each nucleus.", "A small sample wanders visibly around the smooth exponential. A large one hugs it."],
        choices: [
          { text: "The solid line is jagged and wanders around the smooth curve.", correct: true },
          { text: "The solid line lies exactly on the curve, at every sample size.", why: "The curve is the expected number. A short run of random decays does not hit it exactly." },
          { text: "A small sample decays with a shorter half-life.", why: "Half-life is a property of the nuclide. A small sample is noisier, not faster." },
          { text: "The smooth curve only exists for a large sample.", why: "The prediction is drawn either way. The data is what gets noisy when N is small." }
        ]
      },
      {
        id: "sim-decay-ln", node: "p-e-3", difficulty: 2, minutes: 1, skill: "interpretation", syllabus: "E.3",
        format: "mcq",
        prompt: "Switch the plot to ln N, the extreme that straightens the curve. What is the gradient of that line?",
        hints: ["N = N₀ e^(−λt), so ln N = ln N₀ − λt."],
        solution: ["ln N against t is a straight line.", "The gradient is −λ, the decay constant with a minus sign."],
        choices: [
          { text: "−λ, a straight line sloping down.", correct: true },
          { text: "−T½, the half-life.", why: "The half-life is a time. The gradient of ln N is the decay constant, and λ = ln 2 / T½." },
          { text: "Zero, because half-life is constant.", why: "A constant half-life means a constant gradient, not a zero one. N is still falling." },
          { text: "+λ, sloping up as the nuclei decay.", why: "N falls, so ln N falls. The gradient is negative." }
        ]
      }
    ]
  };

  function readingBits(node) {
    if (!Slime.resources) return null;
    var list = Slime.resources.list(node, 6);
    if (!list) return null;
    return [
      h("p", "Free explanations and simulations for this topic. They are not past papers, and they are not required to finish the lesson."),
      list
    ];
  }

  // Meta line under the title. The subject's short name avoids "Physics HL"
  // sitting beside an "SL & HL" badge, and the minutes cover reading the
  // lesson; the practice questions are counted on their own.
  function syllabusLine(node, subj, lesson) {
    var bits = [node.syllabus, subj.short];
    if (lesson) bits.push("about " + lesson.minutes + " minutes to read");
    var n = D.questionsFor(node.id).length;
    if (n) bits.push(n + " practice question" + (n === 1 ? "" : "s"));
    return bits.join(" · ");
  }

  // A lesson shows its first questions, so that the takeaways and the finish
  // button are near; "Show more" adds the next ones below and leaves the ones
  // on the page alone. As many are open as Back, a reload or a half-typed
  // answer needs.
  var PER_STEP = 8;
  function practiceList(id, qs, onAttempt) {
    var draft = Slime.practice.draft, place = "lesson-open:" + id;
    var list = h("div.practice-list"), shown = 0;
    var more = h("button.btn.search-more", { type: "button" });
    function open(n) {
      qs.slice(shown, n).forEach(function (q) { list.appendChild(Slime.quiz.render(q, { onAttempt: onAttempt })); });
      shown = Math.max(shown, Math.min(qs.length, n));
      more.textContent = "Show more (" + (qs.length - shown) + " left)";
      more.hidden = shown >= qs.length;
    }
    more.addEventListener("click", function () {
      var first = shown;
      open(shown + PER_STEP);
      draft(place, shown);
      var card = list.childNodes[first];
      card.setAttribute("tabindex", "-1");
      card.focus({ preventScroll: true });
      Slime.practice.ignoreDoubleTap(list);
    });
    var need = history.state && history.state.spot ? Number(draft(place)) || 0 : 0;
    qs.forEach(function (q, i) { if (draft("answer:" + q.id)) need = Math.max(need, i + 1); });
    open(Math.max(PER_STEP, need));
    return [list, more];
  }

  /* ------------------------------------------------------- the page */
  views.topic = function (view, id) {
    var node = D.node(id);
    if (!node) return views.missing(view, "#/topic/" + id);
    var lesson = D.lesson(id), subj = D.subject(node.subject);
    var active = null;
    S.visit(id);
    document.title = node.title + " · SlimeIB";

    view.appendChild(h("nav.crumbs", { "aria-label": "Breadcrumb" },
      h("a", { href: "#/map/" + node.subject + "?node=" + id }, "← " + subj.short + " map"),
      h("span", " / " + D.cluster(node.subject, node.cluster).name)));

    var stageSlot = h("span");
    var doneSlot = h("span");
    var conf = confidence(node);
    function paintStage() {
      stageSlot.innerHTML = ""; stageSlot.appendChild(U.stageMeter(S.stage(id)));
      doneSlot.innerHTML = "";
      if (S.node(id).lessonDone) doneSlot.appendChild(h("span.done-badge", "✓ Lesson complete"));
      conf.querySelector(".conf-scale").repaint();
    }
    paintStage();

    view.appendChild(h("header.topic-head",
      h("div.np-tags", U.subjectPill(node.subject), U.levelBadge(node.level), U.specBadge(node.spec)),
      h("h1", { tabindex: "-1" }, node.title),
      lesson && lesson.title !== node.title ? h("p.lesson-focus", "Lesson focus: " + lesson.title) : null,
      h("p.syllabus", syllabusLine(node, subj, lesson)),
      h("div.topic-status", stageSlot, doneSlot),
      conf
    ));

    if (!lesson) {
      view.appendChild(h("section.panel",
        h("h2", "Overview"), h("p", node.summary),
        D.showPendingLessonNotice ? h("p.muted", "The full lesson for this topic is still being written. In the meantime its connections show what it builds on and where it leads.") : null));
      var qs = D.questionsFor(id);
      if (qs.length) {
        var host = h("div.practice-list");
        qs.forEach(function (q) { host.appendChild(Slime.quiz.render(q, { onAttempt: paintStage })); });
        view.appendChild(h("section.panel", h("h2", "Practice"), host));
      }
      var earlyReading = readingBits(node);
      if (earlyReading) view.appendChild(h("section.panel", h("h2", "Further reading"), earlyReading));
      view.appendChild(h("section.panel.conn-panel", Slime.map.panel(node, function (o) { location.hash = "#/topic/" + o; }, { reading: false })));
      return {};
    }

    /* section nav: buttons, not #anchors, because the hash is the route */
    var sections = [];
    function section(key, title) {
      var kids = Array.prototype.slice.call(arguments, 2);
      var el = h("section.panel.lesson-part", { id: "part-" + key, "aria-labelledby": "h-" + key },
        h("h2", { id: "h-" + key }, h("span.panel-kicker", String(sections.length + 1)), " " + title), kids);
      sections.push({ key: key, title: title, el: el });
      return el;
    }

    var parts = [];
    parts.push(section("objectives", "Objectives",
      h("ul.objectives", lesson.objectives.map(function (o) { return h("li", { html: o }); }))));

    parts.push(section("explain", "Explanation", lesson.explanation.map(function (s) {
      return h("div.explain", h("h3", s.heading), s.body.map(function (b) {
        return /^<(p|ul|ol)[ >]/.test(b) ? h("div", { html: b }) : h("p", { html: b });
      }));
    })));

    var demoWrap = null;
    if (lesson.demo && window.hasDemo(lesson.demo.id)) {
      var canvas = h("canvas", { width: 900, height: 480, role: "img", "aria-label": "Interactive simulation" });
      var controls = h("div.demo-controls");
      var readout = h("p.readout", { "aria-live": "off" });
      demoWrap = h("div.demo", canvas, controls, readout);
      var checkHost = h("div.sim-check");
      var checkBtn = h("button.btn", { type: "button" }, "Check what you just did");
      checkBtn.addEventListener("click", function () {
        var qs = SIM_CHECKS[lesson.demo.id] || [];
        checkBtn.hidden = true;
        if (!qs.length) {
          checkHost.appendChild(h("p", "No check for this simulation yet. The practice below covers the same topic."));
          return;
        }
        checkHost.appendChild(h("p", "These ask what a slider does, and what the extreme setting does. They stay with this simulation: they do not change your progress."));
        qs.forEach(function (q) {
          checkHost.appendChild(Slime.quiz.render(q, { showMeta: false, ephemeral: true }));
        });
      });
      parts.push(section("demo", "Interactive demonstration",
        h("p", { html: lesson.demo.intro }), demoWrap,
        h("div.sim-check-row", checkBtn, checkHost),
        lesson.demo.notice ? h("div.notice", h("h3", "Things to notice"),
          h("ul", lesson.demo.notice.map(function (n) { return h("li", { html: n }); }))) : null));
    }

    parts.push(section("examples", "Worked examples", lesson.examples.map(example)));

    var qs2 = D.questionsFor(id);
    var tried = h("p.practice-count", { role: "status" });
    function paintTried() {
      var n = qs2.filter(function (q) { return S.lastAttempt(q.id); }).length;
      tried.textContent = n + " of " + qs2.length + " attempted. Each answer moves your progress ring. Hints and revealed solutions count for less.";
    }
    paintTried();
    var plist = practiceList(id, qs2, function () {
      paintTried(); paintStage();
      if (!S.node(id).lessonDone) paintFinish();
    });
    parts.push(section("practice", "Independent practice",
      h("p", "Questions get harder as you go down. Use hints when you're stuck. Each one you don't need is stronger evidence that you've got it."),
      tried, plist));

    parts.push(section("summary", "Key takeaways",
      h("ul.takeaways", lesson.takeaways.map(function (t) { return h("li", { html: t }); }))));

    var laterReading = readingBits(node);
    if (laterReading) parts.push(section("reading", "Further reading", laterReading));

    var nav = h("nav.lesson-nav", { "aria-label": "Lesson sections" });
    sections.forEach(function (s, i) {
      var b = h("button", { type: "button" }, h("span.n", String(i + 1)), " " + s.title);
      b.addEventListener("click", function () {
        s.el.scrollIntoView({ behavior: "smooth", block: "start" });
        s.el.querySelector("h2").setAttribute("tabindex", "-1");
        s.el.querySelector("h2").focus({ preventScroll: true });
      });
      nav.appendChild(b);
    });
    view.appendChild(nav);
    parts.forEach(function (p) { view.appendChild(p); });

    /* completion */
    var finish = h("section.panel.finish");
    function paintFinish() {
      finish.innerHTML = "";
      var done = S.node(id).lessonDone;
      if (!done) {
        var attempted = qs2.some(function (q) { return S.lastAttempt(q.id); });
        var btn = h("button.btn.primary.big", { type: "button" }, "Mark lesson complete");
        btn.addEventListener("click", function () {
          S.completeLesson(id);
          paintFinish(); paintStage();
          Slime.practice.ignoreDoubleTap(finish);
          finish.querySelector("h2").focus();
        });
        finish.append(h("h2", { tabindex: "-1" }, "Finished?"),
          h("p", attempted ? "Marking the lesson complete unlocks it for daily review and highlights where it leads on the map." :
            "You haven't tried the practice questions yet. You can still mark the lesson complete, but your progress ring only moves when you answer questions."),
          btn);
      } else {
        var nexts = S.nextUp().filter(function (n) {
          return D.links(id).some(function (l) {
            return l.other === n && l.type !== "next" && (l.dir === "out" || l.type === "similarity");
          });
        });
        finish.append(h("h2", { tabindex: "-1" }, "✓ Lesson complete"),
          h("p", "These questions will now come back in daily practice, spaced out further each time you get them right."),
          nexts.length ? h("div", h("h3", "Where this leads"), h("ul.next-list", nexts.map(function (n) {
            var o = D.node(n);
            return h("li", h("a", { href: "#/topic/" + n }, U.glyph(o.subject, 11), " " + o.title),
              h("span.muted", " · " + D.subject(o.subject).short));
          }))) : null,
          h("div.actions",
            h("a.btn.primary", { href: "#/map/" + node.subject + "?node=" + id + "&done=1" }, "See its connections on the map"),
            h("a.btn", { href: "#/practice" }, "Daily Practice")));
      }
    }
    paintFinish();
    view.appendChild(finish);

    var py = lesson.topic ? pythonPanel(lesson.topic) : null;
    if (py) view.appendChild(py);

    /* feedback */
    var rated = S.get().ratings[id];
    var stars = h("div.rating", { role: "radiogroup", "aria-label": "How clear was this lesson?" });
    var thanks = h("span.muted", { "aria-live": "polite" }, rated ? "You rated this lesson." : "");
    ["Very unclear", "Unclear", "OK", "Clear", "Very clear"].forEach(function (label, i) {
      var b = h("button.chip", { type: "button", role: "radio", "aria-checked": String(rated === i + 1) }, label);
      b.addEventListener("click", function () {
        S.rateLesson(id, i + 1);
        stars.querySelectorAll("button").forEach(function (x) { x.setAttribute("aria-checked", String(x === b)); });
        thanks.textContent = "Saved with your progress. To suggest a change, use the report link below.";
      });
      stars.appendChild(b);
    });
    view.appendChild(h("section.panel.feedback",
      h("h2", "How was this lesson?"), stars, thanks,
      h("p.small", "Spotted an error, or something that could be explained better? ",
        h("a", { href: U.reportLink(lesson.title), target: "_blank", rel: "noopener" }, "Report it on GitHub ↗"))));

    view.appendChild(h("section.panel.conn-panel", Slime.map.panel(node, function (o) { location.hash = "#/topic/" + o; }, { reading: false })));

    if (demoWrap) {
      active = window.mountDemo(lesson.demo.id, demoWrap.querySelector("canvas"),
        demoWrap.querySelector(".demo-controls"), demoWrap.querySelector(".readout"));
    }
    function onTheme() { if (active && active.redraw) active.redraw(); }
    window.addEventListener("slime:theme", onTheme);

    return {
      destroy: function () {
        window.removeEventListener("slime:theme", onTheme);
        if (active) active.destroy();
      }
    };
  };
})();
