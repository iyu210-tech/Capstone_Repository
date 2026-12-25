/* A prompt the student can paste into a chatbot: original practice on the
   topics they are currently missing, with a chosen count and difficulty. */
(function () {
  "use strict";

  var Slime = window.Slime;
  var D = Slime.data, S = Slime.store, U = Slime.ui, h = U.h;
  var views = Slime.views = Slime.views || {};

  var DIFFS = [
    { id: "foundation", label: "Foundation", line: "Foundation only (difficulty 1). One idea per question." },
    { id: "standard", label: "Standard", line: "Standard (difficulty 2). A short calculation or a careful reading of a graph." },
    { id: "demanding", label: "Demanding", line: "Demanding (difficulty 3). Multi-step, and the obvious first move is not always the right one." },
    { id: "mixed", label: "Mixed", line: "A mix: about a third foundation, a third standard, a third demanding." }
  ];

  function openCount(id) {
    return S.mistakes().filter(function (m) { return m.node === id && !m.resolved; }).length;
  }

  function issueIds() {
    var ids = {};
    S.mistakes().forEach(function (m) { if (!m.resolved) ids[m.node] = true; });
    D.nodes.forEach(function (n) {
      if (S.stage(n.id).index === 2) ids[n.id] = true;
    });
    return ids;
  }

  function buildPrompt(nodes, count, diff) {
    var lines = [];
    lines.push("Write " + count + " original practice questions for the IB topics below.");
    lines.push("Difficulty: " + diff.line);
    lines.push("");
    lines.push("Rules:");
    lines.push("- Write new questions. Do not copy past-paper wording, markschemes, or pages from sites that republish them.");
    lines.push("- The links are background for which ideas matter. Do not quote them.");
    lines.push("- Number the questions 1 to " + count + " and list them all first, with no hints, answers or solutions next to them.");
    lines.push("- After the last question, add a separate section headed \"Answers\" with the answer and a short worked solution for each question, numbered to match.");
    lines.push("- Multiple choice has exactly one correct choice. In the answers, say what is wrong with each other choice, not a generic sentence.");
    lines.push("- Give numeric answers with units when the quantity has units.");
    lines.push("- Spread the questions across the topics. If there is more than one topic, do not put every question on the first one.");
    lines.push("- Use plain text, not JSON or code.");
    lines.push("");
    lines.push("Topics:");
    nodes.forEach(function (n) {
      var sub = D.subject(n.subject);
      var missed = openCount(n.id);
      lines.push("- node " + n.id + " | " + sub.short + " " + n.syllabus + " | " + n.title +
        (missed ? " | missed " + missed + " question" + (missed === 1 ? "" : "s") + " recently" : ""));
      lines.push("  " + n.summary);
      var links = Slime.resources ? Slime.resources.forNode(n).slice(0, 3) : [];
      if (links.length) {
        lines.push("  Background: " + links.map(function (r) { return r.name + " (" + r.url + ")"; }).join("; "));
      }
    });
    return lines.join("\n");
  }

  views.prompt = function (view) {
    document.title = "Prompting · SlimeIB";
    var picked = issueIds();
    var count = 10;
    var diffId = "mixed";
    var filter = "";
    // What was chosen here before a reload or another page. "Reset" forgets it.
    var draft = Slime.practice.draft, kept = draft("prompt");
    if (kept) {
      picked = {};
      kept.ids.forEach(function (id) { picked[id] = true; });
      count = kept.n;
      diffId = kept.diff;
    }
    function keep() {
      draft("prompt", { ids: Object.keys(picked).filter(function (id) { return picked[id]; }), n: count, diff: diffId });
    }

    view.appendChild(h("header.page-head.prompt-head",
      h("h1", { tabindex: "-1" }, "Prompting"),
      h("p.lede", "Pick topics, then copy the prompt.")));

    var search = h("input.bank-search", {
      type: "search", placeholder: "Filter topics…", "aria-label": "Filter topics"
    });
    var topics = h("div.topic-picks.prompt-topics.by-subject");
    var countRead = h("span.stepper-val", { "aria-live": "polite" }, String(count));
    var diffBar = h("div.prompt-diffs", { role: "group", "aria-label": "Difficulty" });
    var out = h("textarea.prompt-out", { readonly: true, rows: "16", "aria-label": "Prompt to copy" });
    var status = h("p.prompt-status", { role: "status" });

    function selectedNodes() {
      return D.nodes.filter(function (n) { return picked[n.id]; });
    }

    function paintDiffs() {
      diffBar.innerHTML = "";
      DIFFS.forEach(function (d) {
        var b = h("button.bank-subj" + (diffId === d.id ? ".is-on" : ""), {
          type: "button", "aria-pressed": diffId === d.id ? "true" : "false"
        }, d.label);
        b.addEventListener("click", function () { diffId = d.id; keep(); paintDiffs(); paintPrompt(); });
        diffBar.appendChild(b);
      });
    }

    function paintTopics() {
      topics.innerHTML = "";
      var q = D.fold(filter).trim();
      D.subjects.forEach(function (s) {
        var nodes = D.nodesOf(s.id).filter(function (n) {
          if (!q) return true;
          return n.title.toLowerCase().indexOf(q) !== -1 ||
            (n.syllabus || "").toLowerCase().indexOf(q) !== -1;
        });
        if (!nodes.length) return;
        var group = h("fieldset.topic-group.subj-" + s.id,
          h("legend", U.glyph(s.id, 12), " " + s.short));
        nodes.forEach(function (n) {
          var missed = openCount(n.id);
          var box = h("input", { type: "checkbox", checked: picked[n.id] ? true : null });
          box.addEventListener("change", function () {
            picked[n.id] = box.checked;
            keep();
            paintPrompt();
          });
          group.appendChild(h("label.topic-check",
            box,
            h("span", n.syllabus + " " + n.title),
            missed ? h("span.count-soft", "missed " + missed) : null));
        });
        topics.appendChild(group);
      });
      if (!topics.firstChild) topics.appendChild(h("p.muted", "No topic matches."));
    }

    function paintPrompt() {
      var nodes = selectedNodes();
      var diff = DIFFS.filter(function (d) { return d.id === diffId; })[0];
      if (!nodes.length) {
        out.value = "";
        status.textContent = "Tick at least one topic.";
        return;
      }
      out.value = buildPrompt(nodes, count, diff);
      status.textContent = U.plural(nodes.length, "topic") + ", " + count + " questions, " + diff.label.toLowerCase() + ".";
    }

    function setCount(n) {
      count = Math.max(5, Math.min(40, n));
      countRead.textContent = String(count);
      keep();
      paintPrompt();
    }

    var dec = h("button.stepper-btn", { type: "button", "aria-label": "Fewer questions" }, "−");
    var inc = h("button.stepper-btn", { type: "button", "aria-label": "More questions" }, "+");
    dec.addEventListener("click", function () { setCount(count - 1); });
    inc.addEventListener("click", function () { setCount(count + 1); });
    search.addEventListener("input", function () { filter = search.value; paintTopics(); });

    var copy = h("button.btn.primary", { type: "button" }, "Copy prompt");
    copy.addEventListener("click", function () {
      if (!out.value) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(out.value).then(function () { U.toast("Prompt copied."); }, function () {
          out.focus(); out.select();
        });
      } else {
        out.focus(); out.select();
      }
    });

    var useIssues = h("button.btn", { type: "button" }, "Reset to topics I'm missing");
    useIssues.addEventListener("click", function () {
      picked = issueIds();
      keep();
      paintTopics();
      paintPrompt();
    });

    paintDiffs();
    paintTopics();
    paintPrompt();

    var flagged = Object.keys(issueIds()).length;
    view.append(
      h("section.panel",
        h("h2", "Topics"),
        h("p", flagged
          ? "Open mistakes and topics you are still practicing start ticked. Add or remove any."
          : "Nothing is flagged from your mistakes yet. Tick the topics you want practice on."),
        h("div.actions", useIssues),
        search,
        topics),
      h("section.panel",
        h("h2", "What to ask for"),
        h("div.bank-count", h("span", "Questions"), h("div.num-stepper", countRead, h("div.stepper-btns", dec, inc))),
        h("p.muted.small", "Between 5 and 40."),
        diffBar,
        status,
        out,
        h("div.actions", copy)));
    return {};
  };
})();
