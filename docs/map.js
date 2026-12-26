/* The subject maps: layout, drawing, pan/zoom, keyboard navigation, the
   node panel and the list view that stands in for the map on small screens. */
(function () {
  "use strict";

  var Slime = window.Slime;
  var D = Slime.data, S = Slime.store, U = Slime.ui, h = U.h, svg = U.svg;
  var R = 16;                     // node radius in layout units

  /* ------------------------------------------------------------ layout */
  // Columns, not orbits. A theme is a vertical list in syllabus order, and
  // themes sit side by side. The same content always lands in the same place.
  var COL_W = 172, ROW_H = 92, PER_COL = 8, CLUSTER_PAD_X = 28, CLUSTER_GAP = 48, HEADER = 36;
  var cache = {};

  function syllabusKey(n) {
    return String(n.syllabus || n.id).split(/[^0-9A-Za-z]+/).filter(Boolean).map(function (p) {
      return /^\d+$/.test(p) ? ("0000" + p).slice(-4) : p;
    }).join(".");
  }

  function packCluster(nodes, ox, oy) {
    var sorted = nodes.slice().sort(function (a, b) {
      var ka = syllabusKey(a), kb = syllabusKey(b);
      if (ka < kb) return -1;
      if (ka > kb) return 1;
      return a.title < b.title ? -1 : 1;
    });
    var cols = Math.max(1, Math.ceil(sorted.length / PER_COL));
    var rows = Math.min(PER_COL, sorted.length);
    var pos = {};
    sorted.forEach(function (n, i) {
      var col = Math.floor(i / PER_COL), row = i % PER_COL;
      pos[n.id] = {
        x: ox + CLUSTER_PAD_X + col * COL_W + COL_W / 2,
        y: oy + HEADER + row * ROW_H + ROW_H / 2
      };
    });
    return {
      pos: pos,
      w: CLUSTER_PAD_X * 2 + cols * COL_W,
      h: HEADER + rows * ROW_H + 28
    };
  }

  function packSubject(sid, ox, oy) {
    var nodes = D.nodesOf(sid), pos = {}, groups = [], x = ox, maxH = 0;
    D.subject(sid).clusters.forEach(function (c) {
      var members = nodes.filter(function (n) { return n.cluster === c.id; });
      if (!members.length) return;
      var packed = packCluster(members, x, oy);
      Object.keys(packed.pos).forEach(function (id) { pos[id] = packed.pos[id]; });
      groups.push({ subject: sid, id: c.id, name: c.name, x: x, y: oy, w: packed.w, h: packed.h });
      maxH = Math.max(maxH, packed.h);
      x += packed.w + CLUSTER_GAP;
    });
    return { pos: pos, groups: groups, width: Math.max(0, x - ox - CLUSTER_GAP), height: maxH };
  }

  function layoutSubject(sid) {
    if (cache[sid]) return cache[sid];
    cache[sid] = packSubject(sid, 0, 0);
    return cache[sid];
  }

  function layoutAll() {
    if (cache.all) return cache.all;
    var pos = {}, groups = [], y = 0, width = 0;
    D.subjects.forEach(function (s) {
      var packed = packSubject(s.id, 0, y);
      Object.keys(packed.pos).forEach(function (id) { pos[id] = packed.pos[id]; });
      groups = groups.concat(packed.groups);
      width = Math.max(width, packed.width);
      y += packed.height + 90;
    });
    cache.all = { pos: pos, groups: groups, width: width, height: Math.max(0, y - 90) };
    return cache.all;
  }

  // 22 letters a line: with fewer, the longest names need a fourth line and lose it.
  function wrapLabel(text) {
    var ws = text.split(" "), lines = [], cur = "";
    ws.forEach(function (w) {
      if ((cur + " " + w).trim().length > 22 && cur) { lines.push(cur); cur = w; }
      else cur = (cur + " " + w).trim();
    });
    if (cur) lines.push(cur);
    return lines.slice(0, 3);
  }

  function arc(r, a0, a1) {
    var x0 = r * Math.cos(a0), y0 = r * Math.sin(a0), x1 = r * Math.cos(a1), y1 = r * Math.sin(a1);
    return "M" + x0.toFixed(2) + "," + y0.toFixed(2) + "A" + r + "," + r + " 0 0,1 " + x1.toFixed(2) + "," + y1.toFixed(2);
  }

  /* ------------------------------------------------------------ panel */
  function panel(node, onPick, opts) {
    opts = opts || {};
    var st = S.stage(node.id), rec = S.node(node.id), lesson = D.lesson(node.id);
    var qs = D.questionsFor(node.id);
    var wrap = h("div.np");
    wrap.append(
      h("div.np-tags", U.subjectPill(node.subject), U.levelBadge(node.level), U.specBadge(node.spec)),
      h("h2.np-title", { tabindex: "-1" }, node.title),
      h("p.np-syl", node.syllabus + " · " + D.cluster(node.subject, node.cluster).name),
      h("p.np-sum", node.summary));
    wrap.append(
      h("div.np-progress",
        U.stageMeter(st),
        rec.lessonDone ? h("span.done-badge", "✓ Lesson complete") : null)
    );

    var actions = h("div.np-actions");
    if (lesson) {
      actions.appendChild(h("a.btn.primary", { href: "#/topic/" + node.id },
        rec.lessonDone ? "Review lesson" : st.index ? "Continue lesson" : "Start lesson"));
    } else {
      actions.appendChild(h("a.btn", { href: "#/topic/" + node.id }, "Topic overview"));
    }
    if (qs.length) actions.appendChild(h("a.btn", { href: "#/questions?node=" + node.id }, "Practice test · " + U.plural(qs.length, "question")));
    wrap.appendChild(actions);
    if (!lesson && D.showPendingLessonNotice) wrap.appendChild(h("p.muted.small", "The full lesson for this topic is still being written."));

    var groups = {};
    D.links(node.id).forEach(function (l) {
      var rel = D.relation(l);
      (groups[rel] = groups[rel] || []).push(l);
    });
    var order = ["Builds on", "Uses ideas from", "Leads to", "Applied in", "Similar to",
      "Before it in the syllabus", "Next in the syllabus"];
    var conn = h("div.np-conn", h("h3", "Connections"));
    order.forEach(function (rel) {
      if (!groups[rel]) return;
      var ul = h("ul");
      groups[rel].forEach(function (l) {
        var o = D.node(l.other);
        var btn = h("button.conn-link", { type: "button" },
          U.glyph(o.subject, 11), " ", o.title,
          l.cross ? h("span.conn-subj", " · " + D.subject(o.subject).short) : null);
        btn.addEventListener("click", function () { onPick(o.id); });
        ul.appendChild(h("li.conn-" + l.type, btn, l.note ? h("p.conn-note", l.note) : null));
      });
      conn.append(h("h4", rel), ul);
    });
    if (!Object.keys(groups).length) conn.appendChild(h("p.muted", "No connections yet."));
    wrap.appendChild(conn);
    // Last, so that links to other sites do not push the lesson button off the screen.
    if (opts.reading !== false) {
      var reading = furtherReading(node, 4);
      if (reading) wrap.appendChild(reading);
    }
    return wrap;
  }

  /* ------------------------------------------------------------- list */
  function listView(sid, filter) {
    var subjects = sid === "all" ? D.subjects : [D.subject(sid)];
    var root = h("div.map-list");
    var nexts = S.nextUp();
    subjects.forEach(function (s) {
      if (sid === "all") root.appendChild(h("h2.list-subj", U.glyph(s.id, 14), " " + s.name));
      s.clusters.forEach(function (c) {
        var nodes = D.nodesOf(s.id).filter(function (n) { return n.cluster === c.id && filter(n); });
        if (!nodes.length) return;
        var ul = h("ul.list-nodes");
        nodes.forEach(function (n) {
          ul.appendChild(h("li", h("a.list-node.subj-" + n.subject, { href: "#/topic/" + n.id },
            h("span.list-main",
              h("span.list-title", U.glyph(n.subject, 11), " ", n.title)),
            h("span.list-side",
              nexts.indexOf(n.id) !== -1 ? h("span.badge.badge-next", "Next up") : null,
              S.node(n.id).lessonDone ? h("span.done-badge", "✓") : null,
              U.stageMeter(S.stage(n.id), { compact: true })))));
        });
        root.append(h("h3.list-cluster", c.name), ul);
      });
    });
    if (!root.querySelector("li")) root.appendChild(h("p.empty", "No topics match these filters."));
    return root;
  }

  /* ------------------------------------------------------------- map */
  // Map or list is a choice for this screen, so it stays in this browser and is
  // not synced with the account (a phone would turn the laptop's maps into lists).
  var VIEW_KEY = "slimeib:mapview";
  function savedMode(v) {
    try {
      if (v) localStorage.setItem(VIEW_KEY, v);
      else v = localStorage.getItem(VIEW_KEY);
    } catch (err) { /* storage is blocked: the default for this width applies */ }
    return v === "list" || v === "map" ? v : "";
  }

  function render(host, opts) {
    var sid = opts.subject;
    var laid = sid === "all" ? layoutAll() : layoutSubject(sid);
    // A copy: opening a topic moves its neighbours, and the cached places must stay.
    var pos = Object.assign({}, laid.pos);
    var nodes = (sid === "all" ? D.nodes : D.nodesOf(sid)).slice();
    var inMap = {};
    nodes.forEach(function (n) { inMap[n.id] = true; });
    var edges = D.edges.filter(function (e) { return inMap[e.from] && inMap[e.to]; });
    var nexts = {};
    S.nextUp().forEach(function (id) { nexts[id] = true; });

    var filters = { q: "", theme: "" };
    var selected = null, view = { k: 1, x: 0, y: 0 }, cleanup = [];
    var viewMode = savedMode() || (window.innerWidth < 640 ? "list" : "map");

    /* toolbar */
    var search = h("input.map-search", { type: "search", placeholder: "Find a topic on this map…", "aria-label": "Find a topic on this map" });
    var viewBtn = h("button.btn", { type: "button" });
    var toolbar = h("div.map-toolbar", search, viewBtn);
    var countEl = h("p.map-count", { role: "status", "aria-live": "polite" });

    /* stage */
    var svgEl = svg("svg", { class: "map-svg", role: "group", "aria-label": "Topic map. Tab through topics, use arrow keys to move between nearby topics, Enter to open." });
    var defs = svg("defs");
    ["n", "hot"].forEach(function (k) {
      var m = svg("marker", { id: "arrow-" + k + "-" + sid, viewBox: "0 0 10 10", refX: "9", refY: "5",
        markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" });
      m.appendChild(svg("path", { d: "M0,1 L9,5 L0,9 z", class: "arrow-" + k }));
      defs.appendChild(m);
    });
    svgEl.appendChild(defs);
    var vp = svg("g", { class: "map-vp" });
    var gClusters = svg("g", { class: "map-clusters" }), gEdges = svg("g", { class: "map-edges" }), gNodes = svg("g", { class: "map-nodes" });
    vp.append(gClusters, gEdges, gNodes);
    svgEl.appendChild(vp);

    var zoomIn = h("button.map-zoom", { type: "button", "aria-label": "Zoom in" }, "+");
    var zoomOut = h("button.map-zoom", { type: "button", "aria-label": "Zoom out" }, "−");
    var zoomFit = h("button.map-zoom", { type: "button", "aria-label": "Fit map to screen" }, "⤢");
    var backBtn = h("button.map-nav", { type: "button", "aria-label": "Back to the previous topic", disabled: true }, "←");
    var fwdBtn = h("button.map-nav", { type: "button", "aria-label": "Forward to the next topic", disabled: true }, "→");
    var stageEl = h("div.map-stage", svgEl,
      h("div.map-navs", backBtn, fwdBtn),
      h("div.map-zooms", zoomIn, zoomOut, zoomFit),
      h("p.map-hint", "Drag or scroll to move · pinch or Ctrl + scroll to zoom · Tab and arrow keys to navigate"));
    var side = h("aside.map-panel", { hidden: true, "aria-label": "Topic details" });
    var closeBtn = h("button.np-close", { type: "button", "aria-label": "Close topic details" }, "✕");
    var listHost = h("div.map-list-host");
    var body = h("div.map-body", stageEl, side);
    var themeBar = h("div.map-themes", { role: "group", "aria-label": sid === "all" ? "Subjects" : "Syllabus themes" });
    var themeButtons = [];
    function addTheme(id, label, subjectId) {
      var b = h("button.map-theme" + (subjectId ? ".subj-" + subjectId : ""), {
        type: "button", "aria-pressed": id ? "false" : "true"
      }, label);
      b.dataset.theme = id;
      b.addEventListener("click", function () {
        filters.theme = id;
        themeButtons.forEach(function (x) {
          x.setAttribute("aria-pressed", x.dataset.theme === id ? "true" : "false");
        });
        refilter();
      });
      themeButtons.push(b);
      themeBar.appendChild(b);
    }
    addTheme("", "All");
    if (sid === "all") D.subjects.forEach(function (s) { addTheme(s.id, s.short, s.id); });
    else D.subject(sid).clusters.forEach(function (c) { addTheme(c.id, c.name, sid); });
    var organize = h("p.map-organize", sid === "all"
      ? "Each row is a subject. Topics run down a column in syllabus order."
      : "Topics run down each column in syllabus order.");
    host.append(toolbar, organize, themeBar, countEl, body, listHost, legend(sid));

    /* clusters: one box per syllabus theme */
    var groupEls = [];
    laid.groups.forEach(function (g) {
      var rect = svg("rect", {
        x: g.x, y: g.y, width: g.w, height: g.h, rx: "14", ry: "14",
        class: "cluster cluster-box subj-" + g.subject,
        "data-cluster": g.id, "data-subject": g.subject
      });
      var t = svg("text", {
        x: g.x + 16, y: g.y + 22, class: "cluster-label", "text-anchor": "start",
        "data-cluster": g.id, "data-subject": g.subject
      });
      t.textContent = sid === "all" ? D.subject(g.subject).short + " · " + g.name : g.name;
      gClusters.append(rect, t);
      groupEls.push(rect, t);
    });

    /* edges */
    // A link runs from its stored start to its stored end, so the arrow still
    // points the right way. lane bends it slightly to the left of the direction
    // away from the selected topic, and only by a fixed amount, so long links
    // stay almost straight instead of weaving across the map.
    function edgeD(e, hubId, lane) {
      var a = pos[e.from], b = pos[e.to];
      var dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy) || 1;
      var ux = dx / dist, uy = dy / dist, pad = R + 7;
      var x1 = a.x + ux * pad, y1 = a.y + uy * pad, x2 = b.x - ux * pad, y2 = b.y - uy * pad;
      var dpath = "M" + x1.toFixed(1) + "," + y1.toFixed(1);
      if (lane && dist > 48) {
        var hub = pos[hubId] || a;
        var other = (e.from === hubId ? b : a);
        var ax = other.x - hub.x, ay = other.y - hub.y, ad = Math.hypot(ax, ay) || 1;
        var bend = lane * 12;
        var mx = (x1 + x2) / 2 - (ay / ad) * bend;
        var my = (y1 + y2) / 2 + (ax / ad) * bend;
        dpath += "Q" + mx.toFixed(1) + "," + my.toFixed(1) + " " + x2.toFixed(1) + "," + y2.toFixed(1);
      } else dpath += "L" + x2.toFixed(1) + "," + y2.toFixed(1);
      return dpath;
    }
    var edgeEls = edges.map(function (e) {
      var cross = D.node(e.from).subject !== D.node(e.to).subject;
      var p = svg("path", { d: edgeD(e, e.from, 0), class: "edge e-" + e.type + (cross ? " is-cross" : "") });
      if (e.type !== "similarity") p.setAttribute("marker-end", "url(#arrow-n-" + sid + ")");
      p.__e = e;
      gEdges.appendChild(p);
      return p;
    });

    /* nodes */
    var nodeEls = {};
    nodes.forEach(function (n) {
      var p = pos[n.id], st = S.stage(n.id), rec = S.node(n.id), lesson = D.lesson(n.id);
      var g = svg("g", {
        class: "mnode subj-" + n.subject + " stage-" + st.key + (lesson ? " has-lesson" : " no-lesson") +
          (rec.lessonDone ? " is-done" : "") + (nexts[n.id] ? " is-next" : ""),
        transform: "translate(" + p.x.toFixed(1) + "," + p.y.toFixed(1) + ")",
        tabindex: "0", role: "button", "data-id": n.id,
        "aria-label": n.title + ", " + D.subject(n.subject).short + ". " + st.label + "." +
          (rec.lessonDone ? " Lesson complete." : lesson ? " Lesson available." : " Lesson coming soon.") +
          (nexts[n.id] ? " Suggested next." : "")
      });
      g.appendChild(svg("circle", { r: R + 11, class: "halo" }));
      g.appendChild(svg("path", { d: U.shapePath(U.difficultySides(n.difficulty), R), class: "shape" }));
      for (var i = 0; i < 4; i++) {
        var a0 = -Math.PI / 2 + i * Math.PI / 2 + 0.16, a1 = a0 + Math.PI / 2 - 0.32;
        g.appendChild(svg("path", { d: arc(R + 6, a0, a1), class: "ring" + (i < st.index ? " on" : "") }));
      }
      if (rec.lessonDone) {
        g.appendChild(svg("circle", { cx: R * 0.85, cy: -R * 0.85, r: 7, class: "done-dot" }));
        var ck = svg("path", { d: "M" + (R * 0.85 - 3.2) + "," + (-R * 0.85) + "l2.2,2.4l4,-4.6", class: "done-tick" });
        g.appendChild(ck);
      }
      if (!lesson) {
        var inner = svg("circle", { r: 4, class: "no-lesson-dot" });
        g.appendChild(inner);
      }
      var code = svg("text", { class: "mcode", "text-anchor": "middle", y: R + 22 });
      code.textContent = n.syllabus || "";
      g.appendChild(code);
      var lines = wrapLabel(n.title);
      var t = svg("text", { class: "mlabel", "text-anchor": "middle", y: R + 22 });
      lines.forEach(function (ln, i) {
        var ts = svg("tspan", { x: 0, dy: i ? "1.15em" : "0" });
        ts.textContent = ln;
        t.appendChild(ts);
      });
      g.appendChild(t);
      if (nexts[n.id]) {
        // Beside the ring: above it, the last line of the name in the row above is in the way.
        var nt = svg("text", { class: "next-tag", "text-anchor": "start", x: R + 14, y: 4 });
        nt.textContent = "NEXT";
        g.appendChild(nt);
      }
      var title = svg("title");
      title.textContent = n.title + ": " + st.label;
      g.appendChild(title);
      gNodes.appendChild(g);
      nodeEls[n.id] = g;
    });

    // Syllabus positions. A selected topic's neighbours are moved into a mind
    // map and put back here when it closes.
    var home = {};
    nodes.forEach(function (n) { home[n.id] = { x: pos[n.id].x, y: pos[n.id].y }; });
    var mindIds = null, savedView = null;
    // Names are 13 units high, so at this zoom they are still over 10 px.
    var MIND_K = 0.8;
    function stageW() { return svgEl.clientWidth || 800; }
    // The frame size the picture was last fitted to, so the observer below
    // refits after a real change (a turned phone) and not after its own panel.
    var frame = "";
    function frameSize() { return svgEl.clientWidth + "x" + svgEl.clientHeight; }

    function placeNode(id, x, y) {
      pos[id] = { x: x, y: y };
      nodeEls[id].setAttribute("transform", "translate(" + x.toFixed(1) + "," + y.toFixed(1) + ")");
    }

    function orientLabel(el, side) {
      var label = el.querySelector(".mlabel");
      if (!label) return;
      var spans = label.querySelectorAll("tspan");
      var n = spans.length || 1;
      var anchor = "middle", x = 0, y = R + 18;
      if (side === "above") y = -(R + 8) - (n - 1) * 15;
      else if (side === "right") { anchor = "start"; x = R + 10; y = 5 - (n - 1) * 8; }
      else if (side === "left") { anchor = "end"; x = -(R + 10); y = 5 - (n - 1) * 8; }
      label.setAttribute("text-anchor", anchor);
      label.setAttribute("y", y);
      var tag = el.querySelector(".next-tag");
      if (tag) {                    // on the side the name leaves free
        tag.setAttribute("text-anchor", side === "right" ? "end" : "start");
        tag.setAttribute("x", side === "right" ? -(R + 14) : R + 14);
      }
      for (var i = 0; i < spans.length; i++) {
        spans[i].setAttribute("x", x);
        spans[i].setAttribute("dy", i ? "1.15em" : "0");
      }
    }

    // How far a name sticks out from its topic, so the next row can clear it.
    function labelReach(id) {
      return R + 10 + (wrapLabel(D.node(id).title).length - 1) * 15;
    }

    // What this topic builds on or uses sits above it. Where it leads sits below.
    // mindDir records which way the one solid arrow should point.
    var mindDir = {};
    function layoutMind(id) {
      var hx = home[id].x, hy = home[id].y;
      var seen = {};
      D.links(id).forEach(function (l) {
        if (!inMap[l.other] || !nodeEls[l.other]) return;
        if (!seen[l.other] || l.dir === "in") seen[l.other] = l.dir === "in" ? "in" : "out";
      });
      mindDir = seen;
      nodes.forEach(function (n) {
        if (n.id !== id) placeNode(n.id, home[n.id].x, home[n.id].y);
        orientLabel(nodeEls[n.id], "below");
      });
      var above = [], below = [];
      Object.keys(seen).forEach(function (oid) { (seen[oid] === "in" ? above : below).push(oid); });
      function byHome(a, b) {
        var sa = D.node(a).subject, sb = D.node(b).subject;
        if (sa !== sb) return sa < sb ? -1 : 1;
        return home[a].y - home[b].y || (a < b ? -1 : 1);
      }
      above.sort(byHome);
      below.sort(byHome);
      function narrow() { return stageW() < 640; }
      function placeArc(arr, which) {
        var n = arr.length;
        if (!n) return;
        // Even angles across the half away from the other side, so each link
        // leaves the open topic at the same turn as the next.
        var pad = Math.PI / 14;
        var start = which === "above" ? -Math.PI + pad : pad;
        var end = which === "above" ? -pad : Math.PI - pad;
        var step = n === 1 ? 0 : (end - start) / (n - 1);
        var reach = 0;
        arr.forEach(function (oid) { reach = Math.max(reach, labelReach(oid)); });
        var radius = 128 + reach * 0.35;
        if (n > 1) radius = Math.max(radius, 158 / (2 * Math.sin(step / 2)));
        // Keep the fan inside a phone screen at the smallest zoom that still
        // leaves names at 10 px. A wider arc would push the side topics away.
        var room = stageW() / 0.77 / 2 - 78;
        radius = Math.min(radius, Math.max(150, room));
        arr.forEach(function (oid, i) {
          var ang = n === 1 ? (which === "above" ? -Math.PI / 2 : Math.PI / 2) : start + i * step;
          var ax = Math.cos(ang), ay = Math.sin(ang);
          placeNode(oid, hx + ax * radius, hy + ay * radius);
          // Names sit away from the open topic, so a side label does not run off a phone.
          orientLabel(nodeEls[oid], which === "above" ? "above" : "below");
        });
      }
      function placeBand(arr, which) {
        if (!arr.length) return;
        // As many columns as fit beside each other at the smallest zoom, two on a phone.
        var colW = 172, hubGap = 124;
        var most = Math.max(2, Math.min(5, Math.floor(stageW() / MIND_K / colW)));
        var cols = arr.length <= most ? arr.length : Math.min(4, most);
        var rows = [];
        for (var i = 0; i < arr.length; i += cols) rows.push(arr.slice(i, i + cols));
        var y = which === "above" ? hy - hubGap : hy + hubGap;
        rows.forEach(function (row, ri) {
          if (ri > 0) {
            var prev = 0;
            rows[ri - 1].forEach(function (oid) { prev = Math.max(prev, labelReach(oid)); });
            y += (which === "above" ? -1 : 1) * (prev + R + 28);
          }
          var n = row.length, stagger = ri % 2 ? 46 : 0;
          row.forEach(function (oid, k) {
            placeNode(oid, hx + (k - (n - 1) / 2) * colW + stagger, y);
            orientLabel(nodeEls[oid], which === "above" ? "above" : "below");
          });
        });
      }
      if (narrow()) {
        placeArc(above, "above");
        placeArc(below, "below");
      } else {
        placeBand(above, "above");
        placeBand(below, "below");
      }
      placeNode(id, hx, hy);
      // Keep the selected name off the arrows. Beside it when both sides are full.
      orientLabel(nodeEls[id], above.length && below.length ? "right" : below.length ? "above" : "below");
      mindIds = [id].concat(above, below);
      svgEl.classList.add("is-mind");
    }

    function restoreHome() {
      nodes.forEach(function (n) {
        placeNode(n.id, home[n.id].x, home[n.id].y);
        orientLabel(nodeEls[n.id], "below");
      });
      mindIds = null;
      svgEl.classList.remove("is-mind");
    }

    function mindBox() {
      if (!mindIds || !mindIds.length) return null;
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      mindIds.forEach(function (id) {
        var p = pos[id];
        x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
        x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
      });
      // Room for names above the top row, below the bottom row, and beside the hub.
      return { x0: x0 - 160, y0: y0 - 78, x1: x1 + 170, y1: y1 + 78 };
    }

    function fitMind() {
      var b = mindBox();
      if (!b) return;
      var w = svgEl.clientWidth || 800, hgt = svgEl.clientHeight || 600, margin = 28;
      view.k = Math.min((w - margin * 2) / (b.x1 - b.x0), (hgt - margin * 2) / (b.y1 - b.y0));
      // A phone fan may need a little less than the usual mind-map zoom. Names
      // are 13 units, so this floor still keeps them at 10 px.
      var floor = stageW() < 640 ? 0.77 : MIND_K;
      view.k = Math.max(floor, Math.min(1.35, view.k));
      // Start from the open topic; apply() centres the drawing if all of it fits.
      view.x = w / 2 - view.k * pos[selected].x;
      view.y = hgt / 2 - view.k * pos[selected].y;
      apply();
    }

    /* --------------------------------------------- highlight & filter */
    function themeOk(n) {
      if (!filters.theme) return true;
      return sid === "all" ? n.subject === filters.theme : n.cluster === filters.theme;
    }

    // The topics on this map that pass the search and the theme, best match first.
    var found = nodes;
    function matches(n) { return found.indexOf(n) !== -1; }

    // A search or a theme button starts from the whole map: an open topic would
    // hide what was found. The cursor stays in the search box.
    function refilter() {
      if (selected) deselect({ fromTrail: true });
      applyFilters();
      if (viewMode !== "map") return;
      if (filters.q || filters.theme) fit();
      else openView();
    }

    function applyFilters() {
      var shown = 0;
      found = (filters.q ? D.searchNodes({ q: filters.q }) : nodes).filter(function (n) { return inMap[n.id] && themeOk(n); });
      nodes.forEach(function (n) {
        var ok = matches(n);
        nodeEls[n.id].classList.toggle("filtered", !ok);
        if (ok) shown++;
      });
      groupEls.forEach(function (el) {
        var on = !filters.theme || (sid === "all"
          ? el.getAttribute("data-subject") === filters.theme
          : el.getAttribute("data-cluster") === filters.theme);
        el.classList.toggle("filtered", !on);
      });
      countEl.textContent = (filters.q || filters.theme)
        ? shown + " of " + nodes.length + " topics"
        : U.plural(nodes.length, "topic");
      paintEdges();
      if (viewMode === "list") paintList();
    }

    // Edges stay hidden until a topic is selected, then only that topic's links show.
    // Links that leave in almost the same direction take neighbouring lanes so
    // they do not draw on top of each other. Everything else stays straight.
    function paintEdges() {
      var visible = [];
      edgeEls.forEach(function (p) {
        var show = !!selected && (p.__e.from === selected || p.__e.to === selected);
        p.classList.toggle("shown", show);
        p.classList.toggle("hot", show);
        if (show && p.__e.type !== "similarity") p.setAttribute("marker-end", "url(#arrow-hot-" + sid + ")");
        else p.removeAttribute("marker-end");
        if (show) visible.push(p);
        else p.setAttribute("d", edgeD(p.__e, p.__e.from, 0));
      });
      if (!selected || !visible.length) return;
      // Above and below already separate the two directions, so each link is one solid arrow.
      if (svgEl.classList.contains("is-mind")) {
        visible.forEach(function (p) {
          var e = p.__e;
          var other = e.from === selected ? e.to : e.from;
          var incoming = e.to === selected;
          var want = mindDir[other];
          if ((incoming && want !== "in") || (!incoming && want !== "out")) {
            p.classList.remove("shown", "hot");
            p.removeAttribute("marker-end");
            return;
          }
          p.setAttribute("d", edgeD(e, selected, 0));
        });
        return;
      }
      var ranked = visible.map(function (p) {
        var other = p.__e.from === selected ? p.__e.to : p.__e.from;
        var a = pos[selected], b = pos[other];
        return { p: p, other: other, ang: Math.atan2(b.y - a.y, b.x - a.x) };
      }).sort(function (a, b) { return a.ang - b.ang; });
      // Push apart only the links that leave at nearly the same angle.
      // A link with daylight around it stays straight.
      var lane = ranked.map(function () { return 0; });
      for (var pass = 0; pass < 8; pass++) {
        for (var i = 0; i < ranked.length; i++) {
          for (var j = i + 1; j < ranked.length; j++) {
            var gap = ranked[j].ang - ranked[i].ang;
            if (gap > 0.45) break;
            var need = 1.25 * (1 - gap / 0.45);
            if (lane[j] - lane[i] < need) {
              var push = (need - (lane[j] - lane[i])) / 2;
              lane[i] -= push;
              lane[j] += push;
            }
          }
        }
      }
      ranked.forEach(function (r, i) {
        r.p.setAttribute("d", edgeD(r.p.__e, selected, lane[i]));
      });
    }

    // When a topic is selected, everything else falls away so only that topic
    // and its neighbours remain. Hover alone does not trigger this.
    function paintFocus() {
      var near = {};
      if (selected) {
        near[selected] = true;
        D.links(selected).forEach(function (l) { near[l.other] = true; });
      }
      nodes.forEach(function (n) {
        var el = nodeEls[n.id];
        // Coerce to real booleans. toggle(token, undefined) flips the class,
        // and `&&` returns undefined when a topic is not a neighbour.
        el.classList.toggle("away", !!(selected && !near[n.id]));
        el.classList.toggle("near", !!(selected && near[n.id] && n.id !== selected));
        el.classList.toggle("is-selected", n.id === selected);
        el.classList.remove("dim");
      });
      gClusters.classList.toggle("away", !!selected);
      stageEl.classList.toggle("is-focused", !!selected);
      paintEdges();
    }

    // Topics opened from this map, so Back and Forward can retrace them.
    var trail = [], trailAt = 0, trailOpen = false;
    function paintNav() {
      backBtn.disabled = !trailOpen;
      fwdBtn.disabled = trailOpen ? trailAt >= trail.length - 1 : !trail.length;
    }
    // Up to 900 px the details stand below the drawing (style.css), out of sight.
    function stacked() { return window.innerWidth <= 900; }
    function select(id, o) {
      o = o || {};
      if (!inMap[id]) {
        location.hash = "#/map/" + D.node(id).subject + "?node=" + id;
        return;
      }
      if (!o.fromTrail) {
        if (!trailOpen) { trail = [id]; trailAt = 0; }
        else {
          trail = trail.slice(0, trailAt + 1);
          if (trail[trailAt] !== id) { trail.push(id); trailAt++; }
        }
      }
      trailOpen = true;
      clearFlow();
      if (!savedView) savedView = { x: view.x, y: view.y, k: view.k, frame: frameSize() };
      selected = id;
      side.innerHTML = "";
      side.append(closeBtn, panel(D.node(id), function (other) { select(other, { focusPanel: true }); }));
      side.hidden = false;
      body.classList.add("has-panel");
      // After the panel: how many columns fit depends on the room it leaves.
      layoutMind(id);
      paintFocus();
      frame = frameSize();
      if (o.center !== false) fitMind();
      if (o.focusPanel) side.querySelector(".np-title").focus({ preventScroll: stacked() });
      if (o.reveal !== false && stacked()) side.scrollIntoView({ block: "start" });
      history.replaceState(history.state, "", "#/map/" + sid + "?node=" + id);
      paintNav();
    }

    function deselect(o) {
      o = o || {};
      var was = selected;
      selected = null;
      trailOpen = false;
      clearFlow();
      restoreHome();
      paintFocus();
      side.hidden = true;
      body.classList.remove("has-panel");
      history.replaceState(history.state, "", "#/map/" + sid);
      if (savedView) {
        var before = savedView;
        savedView = null;
        frame = frameSize();
        // Turned meanwhile: the old view belongs to another frame, so start again at this topic.
        if (before.frame !== frame) openView(was);
        else { view.x = before.x; view.y = before.y; view.k = before.k; apply(); }
      }
      paintNav();
      if (!o.fromTrail && was && nodeEls[was]) {
        nodeEls[was].focus({ preventScroll: true });
        if (stacked()) stageEl.scrollIntoView({ block: "nearest" });
      }
    }
    function goBack() {
      if (!trailOpen) return;
      if (trailAt > 0) { trailAt--; select(trail[trailAt], { fromTrail: true }); }
      else deselect({ fromTrail: true });
    }
    function goForward() {
      if (trailAt >= trail.length - 1 && trailOpen) return;
      if (!trail.length) return;
      if (!trailOpen) trailOpen = true;
      else trailAt++;
      select(trail[trailAt], { fromTrail: true });
    }
    backBtn.addEventListener("click", goBack);
    fwdBtn.addEventListener("click", goForward);
    closeBtn.addEventListener("click", deselect);

    /* --------------------------------------------------- pan & zoom */
    function bounds() {
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, any = false;
      function take(n) {
        any = true;
        var p = pos[n.id];
        x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
      }
      nodes.forEach(function (n) {
        if (!nodeEls[n.id].classList.contains("filtered")) take(n);
      });
      if (!any) nodes.forEach(take);
      return { x0: x0 - 120, y0: y0 - 96, x1: x1 + 120, y1: y1 + 80 };
    }

    // Topic labels are 13 units tall, so below k = 0.8 they would show at
    // under 10.4 px: too small to read. They are hidden then ("far"), and a
    // topic that is hovered, focused or selected (and its neighbours) shows
    // its label at a readable size instead; style.css reads --k for that.
    // Changing --k restyles every label, so mid-zoom it is set at most every
    // 150 ms, and once more when the zoom stops.
    var kSet = "", kAt = 0, kTimer = null;
    function setK() {
      kTimer = null;
      kAt = Date.now();
      var k = view.k.toFixed(3);
      if (k !== kSet) { kSet = k; svgEl.style.setProperty("--k", k); }
    }
    // Keep a selected topic's mind map on screen. Pan only when it is too
    // big to fit, and then only as far as its own edges.
    function clampMind() {
      var b = mindBox();
      if (!b) return;
      var w = svgEl.clientWidth || 800, hgt = svgEl.clientHeight || 600;
      var bw = (b.x1 - b.x0) * view.k, bh = (b.y1 - b.y0) * view.k;
      if (bw <= w) view.x = w / 2 - view.k * (b.x0 + b.x1) / 2;
      else view.x = Math.max(w - b.x1 * view.k, Math.min(-b.x0 * view.k, view.x));
      if (bh <= hgt) view.y = hgt / 2 - view.k * (b.y0 + b.y1) / 2;
      else view.y = Math.max(hgt - b.y1 * view.k, Math.min(-b.y0 * view.k, view.y));
    }

    // With no topic open, at least one topic stays in the frame, so a wheel turn or a
    // drag cannot end in an empty box. Zoomed in, the columns are far apart: then the
    // topic may lie outside by as much as moving past a short column needs.
    function clampMap() {
      var w = svgEl.clientWidth || 800, hgt = svgEl.clientHeight || 600;
      var mx = Math.min(80, w / 4, (w - 500 * view.k) / 2), my = Math.min(80, hgt / 4, (hgt - 250 * view.k) / 2);
      var best = null;
      (found.length ? found : nodes).forEach(function (n) {
        var sx = view.x + pos[n.id].x * view.k, sy = view.y + pos[n.id].y * view.k;
        var dx = Math.max(mx, Math.min(w - mx, sx)) - sx, dy = Math.max(my, Math.min(hgt - my, sy)) - sy;
        var d = Math.abs(dx) + Math.abs(dy);
        if (!best || d < best.d) best = { d: d, dx: dx, dy: dy };
      });
      if (best) { view.x += best.dx; view.y += best.dy; }
    }

    // After a search or a theme button, zooming and moving could end between two
    // of the topics it found, with nothing in the frame. Then the nearest one
    // comes in; after a move (by dx, dy) the nearest in that direction first.
    function showFound(dx, dy) {
      if ((!filters.q && !filters.theme) || !found.length || selected) return;
      var w = svgEl.clientWidth || 800, hgt = svgEl.clientHeight || 600;
      var mx = Math.min(80, w / 4), my = Math.min(80, hgt / 4), best = null;
      // Its name stands below the circle, grows with the zoom and has to be readable too.
      var low = Math.min(hgt / 2, Math.max(48, (R + 28) * view.k));
      found.forEach(function (n) {
        var x = view.x + pos[n.id].x * view.k, y = view.y + pos[n.id].y * view.k;
        var cx = x - w / 2, cy = y - hgt / 2;
        var d = x >= 24 && y >= 24 && x <= w - 24 && y <= hgt - low ? 0 : Math.abs(cx) + Math.abs(cy) + (cx * dx + cy * dy > 0 ? 1e6 : 0);
        if (!best || d < best.d) best = { d: d, x: x, y: y };
      });
      if (!best.d) return;
      view.x += Math.max(mx, Math.min(w - mx, best.x)) - best.x;
      view.y += Math.max(my, Math.min(hgt - Math.max(my, low), best.y)) - best.y;
      apply();
    }

    function apply() {
      if (selected && mindIds) clampMind();
      else clampMap();
      vp.setAttribute("transform", "translate(" + view.x.toFixed(1) + "," + view.y.toFixed(1) + ") scale(" + view.k.toFixed(4) + ")");
      if (!kTimer) {
        if (Date.now() - kAt > 150) setK();
        else kTimer = setTimeout(setK, 150);
      }
      svgEl.classList.toggle("far", view.k < 0.8);
    }

    // The zoom that shows the whole map, or all found topics. One found topic
    // alone would fill the screen, so it stops where an open topic does.
    function wholeK() {
      var b = bounds(), w = svgEl.clientWidth || 800, hgt = svgEl.clientHeight || 600;
      return Math.min(1.35, w / (b.x1 - b.x0), hgt / (b.y1 - b.y0));
    }

    function fit() {
      frame = frameSize();
      if (selected && mindIds) { fitMind(); return; }
      var b = bounds(), w = svgEl.clientWidth || 800, hgt = svgEl.clientHeight || 600;
      view.k = wholeK();
      view.x = w / 2 - view.k * (b.x0 + b.x1) / 2;
      view.y = hgt / 2 - view.k * (b.y0 + b.y1) / 2;
      apply();
    }

    // The first look, and the look after the window changed: never so small that
    // the names are gone. If the whole map does not fit at that zoom, it starts at
    // the topic given, else at the next one to learn, else at the top left.
    function openView(id) {
      if ((selected && mindIds) || wholeK() >= MIND_K) { fit(); return; }
      frame = frameSize();
      var b = bounds(), w = svgEl.clientWidth || 800, hgt = svgEl.clientHeight || 600;
      var inUse = filters.q || filters.theme ? found : nodes;
      var next = inUse.filter(function (n) { return nexts[n.id]; })[0] || (filters.q ? found[0] : null);
      var p = id || next ? pos[id || next.id] : { x: -Infinity, y: -Infinity };
      function place(size, at, from, to) {
        var len = (to - from) * MIND_K;
        if (len <= size) return size / 2 - MIND_K * (from + to) / 2;
        return Math.max(size - to * MIND_K, Math.min(-from * MIND_K, size / 2 - at * MIND_K));
      }
      view.k = MIND_K;
      view.x = place(w, p.x, b.x0, b.x1);
      // Above the first row there is room for the buttons, so they do not hide the name of a theme.
      view.y = place(hgt, p.y, b.y0 - 48 / MIND_K, b.y1);
      apply();
    }

    function zoomAt(f, cx, cy) {
      // The lower limit never lies above the present zoom, or "minus" would zoom in.
      var low = Math.min(0.25, view.k);
      var b = selected && mindIds ? mindBox() : null;
      if (b) {
        var w = svgEl.clientWidth || 800, hgt = svgEl.clientHeight || 600;
        low = Math.min(view.k, w / (b.x1 - b.x0), hgt / (b.y1 - b.y0));
      } else low = Math.min(low, wholeK());
      var k = Math.max(low, Math.min(3, view.k * f));
      f = k / view.k;
      view.x = cx - (cx - view.x) * f;
      view.y = cy - (cy - view.y) * f;
      view.k = k;
      apply();
      showFound(0, 0);
    }

    function centerOn(id) {
      var p = pos[id], w = svgEl.clientWidth, hgt = svgEl.clientHeight;
      var sx = view.x + p.x * view.k, sy = view.y + p.y * view.k;
      var margin = 80;
      if (sx < margin || sx > w - margin || sy < margin || sy > hgt - margin) {
        view.x = w / 2 - p.x * view.k;
        view.y = hgt / 2 - p.y * view.k;
        apply();
      }
    }

    zoomIn.addEventListener("click", function () { zoomAt(1.25, svgEl.clientWidth / 2, svgEl.clientHeight / 2); });
    zoomOut.addEventListener("click", function () { zoomAt(0.8, svgEl.clientWidth / 2, svgEl.clientHeight / 2); });
    zoomFit.addEventListener("click", fit);

    svgEl.addEventListener("wheel", function (e) {
      e.preventDefault();
      var r = svgEl.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
      else {
        // A wheel has no end: 200 ms without another turn counts as one.
        if (!wheelFrom) wheelFrom = { x: view.x, y: view.y };
        view.x -= e.deltaX; view.y -= e.deltaY; apply();
        clearTimeout(wheelTimer);
        wheelTimer = setTimeout(function () {
          var from = wheelFrom;
          wheelFrom = null;
          if (!drag) showFound(view.x - from.x, view.y - from.y);
        }, 200);
      }
    }, { passive: false });
    var wheelFrom = null, wheelTimer = null;
    cleanup.push(function () { clearTimeout(wheelTimer); });

    var pointers = {}, drag = null, moved = false;
    // A click on a topic wobbles. Anything shorter than this stays a click.
    var DRAG_SLOP = 8, NODE_SLOP = 16;
    svgEl.addEventListener("pointerdown", function (e) {
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      moved = false;
      svgEl.classList.remove("is-panning");
      var ids = Object.keys(pointers);
      var onNode = !!(e.target.closest && e.target.closest(".mnode"));
      if (ids.length === 1) {
        drag = {
          x: e.clientX, y: e.clientY, vx: view.x, vy: view.y,
          slop: onNode ? NODE_SLOP : DRAG_SLOP
        };
      }
      if (ids.length === 2) {
        var a = pointers[ids[0]], b = pointers[ids[1]];
        drag = { pinch: Math.hypot(a.x - b.x, a.y - b.y), k: view.k };
      }
    });
    svgEl.addEventListener("pointermove", function (e) {
      // The mouse button was let go outside the map, where nobody heard it.
      if (e.pointerType === "mouse" && e.buttons === 0) { up(e); return; }
      if (!pointers[e.pointerId] || !drag) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pointers);
      if (ids.length === 2 && drag.pinch) {
        var a = pointers[ids[0]], b = pointers[ids[1]], r = svgEl.getBoundingClientRect();
        var d = Math.hypot(a.x - b.x, a.y - b.y);
        zoomAt((drag.k * d / drag.pinch) / view.k, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        moved = true;
        svgEl.classList.add("is-panning");
      } else if (ids.length === 1 && !drag.pinch) {
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        var dist = Math.hypot(dx, dy);
        var slop = drag.slop || DRAG_SLOP;
        if (dist <= slop) return;
        if (!moved) {
          try { svgEl.setPointerCapture(e.pointerId); } catch (err) { /* not a real pointer */ }
          moved = true;
          svgEl.classList.add("is-panning");
          // A click may already have recentered the topic. Drag from here,
          // not from where the pointer first went down, so that recenter stays.
          drag.vx = view.x;
          drag.vy = view.y;
          drag.x = e.clientX;
          drag.y = e.clientY;
          return;
        }
        view.x = drag.vx + (e.clientX - drag.x);
        view.y = drag.vy + (e.clientY - drag.y);
        apply();
      }
    });
    function up(e) {
      delete pointers[e.pointerId];
      if (!Object.keys(pointers).length) {
        var from = moved && drag && !drag.pinch ? drag : null;
        drag = null;
        if (from) showFound(view.x - from.vx, view.y - from.vy);
        svgEl.classList.remove("is-panning");
      }
    }
    svgEl.addEventListener("pointerup", up);
    svgEl.addEventListener("pointercancel", up);

    svgEl.addEventListener("click", function (e) {
      if (moved) return;
      var g = e.target.closest(".mnode");
      if (g) select(g.dataset.id);
      else if (selected) deselect();
    });

    /* ----------------------------------------------------- keyboard */
    function nearestInDirection(id, dir) {
      var p = pos[id], best = null, bestScore = Infinity;
      nodes.forEach(function (n) {
        if (n.id === id || nodeEls[n.id].classList.contains(selected ? "away" : "filtered")) return;
        var q = pos[n.id], dx = q.x - p.x, dy = q.y - p.y;
        var along = dir === "ArrowRight" ? dx : dir === "ArrowLeft" ? -dx : dir === "ArrowDown" ? dy : -dy;
        var across = dir === "ArrowRight" || dir === "ArrowLeft" ? Math.abs(dy) : Math.abs(dx);
        if (along <= 5) return;
        var s = along + across * 2;
        if (s < bestScore) { bestScore = s; best = n.id; }
      });
      return best;
    }

    gNodes.addEventListener("keydown", function (e) {
      var g = e.target.closest(".mnode");
      if (!g) return;
      var id = g.dataset.id;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(id, { focusPanel: true }); }
      else if (/^Arrow/.test(e.key)) {
        e.preventDefault();
        var next = nearestInDirection(id, e.key);
        if (next) { nodeEls[next].focus({ preventScroll: true }); centerOn(next); }
      } else if (e.key === "Escape" && selected) deselect();
      else if (e.key === "+" || e.key === "=") zoomAt(1.25, svgEl.clientWidth / 2, svgEl.clientHeight / 2);
      else if (e.key === "-") zoomAt(0.8, svgEl.clientWidth / 2, svgEl.clientHeight / 2);
    });
    // Centre a topic when the keyboard moves focus to it. A mouse or finger
    // press focuses it too (a finger only after it lifts); centring then
    // would move it out from under the click, which selects and centres it.
    // Hidden topics stay where they are, so tabbing does not jump off a mind map.
    gNodes.addEventListener("focusin", function (e) {
      var g = e.target.closest(".mnode");
      if (!g || !keyboardFocus(g) || g.classList.contains("away")) return;
      centerOn(g.dataset.id);
    });
    function keyboardFocus(el) {
      try { return el.matches(":focus-visible"); } catch (err) { return true; }
    }
    side.addEventListener("keydown", function (e) { if (e.key === "Escape") deselect(); });

    /* ------------------------------------------------------- toolbar */
    search.addEventListener("input", function () { filters.q = search.value.trim(); refilter(); });
    search.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      var first = D.usableQuery(filters.q) ? found[0] : null;
      if (!first) return;
      if (viewMode === "list") location.hash = "#/topic/" + first.id;
      else select(first.id, { focusPanel: stacked() });
    });

    function paintList() {
      listHost.innerHTML = "";
      listHost.appendChild(listView(sid, matches));
    }

    function setMode(m, remember) {
      viewMode = m;
      if (remember) savedMode(m);
      body.hidden = m === "list";
      listHost.hidden = m !== "list";
      viewBtn.textContent = m === "list" ? "Show as map" : "Show as list";
      viewBtn.setAttribute("aria-label", m === "list" ? "Switch to map view" : "Switch to list view");
      if (m === "list") paintList();
      else requestAnimationFrame(function () { openView(); });
    }
    viewBtn.addEventListener("click", function () { setMode(viewMode === "list" ? "map" : "list", true); });

    /* ------------------------------------------------------- start */
    applyFilters();
    setMode(viewMode, false);

    var ro = window.ResizeObserver ? new ResizeObserver(function () {
      if (viewMode !== "map" || frameSize() === frame) return;
      var turned = parseInt(frame, 10) !== svgEl.clientWidth;
      if (selected) { layoutMind(selected); paintEdges(); }
      openView();
      if (selected && turned && stacked()) side.scrollIntoView({ block: "start" });
    }) : null;
    if (ro) ro.observe(svgEl);

    if (opts.focus && inMap[opts.focus]) {
      requestAnimationFrame(function () {
        if (viewMode === "list" && !opts.justDone) {
          // Back from a topic to the list it was opened from: stay in the list, at that topic.
          var row = listHost.querySelector('a[href="#/topic/' + opts.focus + '"]');
          if (row) row.scrollIntoView({ block: "center" });
          return;
        }
        if (viewMode === "list") setMode("map", false);
        openView(opts.focus);       // the view to come back to when the topic closes
        select(opts.focus, { reveal: false });
        if (opts.justDone) celebrate(opts.focus);
      });
    }

    function clearFlow() {
      edgeEls.forEach(function (p) { p.classList.remove("flow"); });
      nodes.forEach(function (n) { nodeEls[n.id].classList.remove("celebrate"); });
    }

    // After a lesson: the finished topic and its onward connections pulse, so
    // the student sees where that idea leads before choosing what is next.
    function celebrate(id) {
      nodeEls[id].classList.add("celebrate");
      edgeEls.forEach(function (p) {
        if (p.__e.type === "next") return;
        if (p.__e.from === id || (p.__e.type === "similarity" && p.__e.to === id)) p.classList.add("flow");
      });
      D.links(id).forEach(function (l) {
        if (l.type !== "next" && nodeEls[l.other] && nexts[l.other]) nodeEls[l.other].classList.add("celebrate");
      });
    }

    cleanup.push(function () { if (ro) ro.disconnect(); clearTimeout(kTimer); });
    return { destroy: function () { cleanup.forEach(function (f) { f(); }); } };
  }

  function legend(sid) {
    function flowSample(outward, type) {
      var s = svg("svg", { width: 16, height: 28, "aria-hidden": "true" });
      s.appendChild(svg("path", {
        d: outward ? "M8,11 L8,22" : "M8,6 L8,17",
        class: "edge shown" + (type ? " e-" + type : "")
      }));
      if (type === "similarity") return s;
      s.appendChild(svg("path", {
        d: outward ? "M4,18 L8,25 L12,18 z" : "M4,13 L8,20 L12,13 z",
        class: "arrow-n"
      }));
      s.appendChild(svg("circle", { cx: 8, cy: outward ? 6 : 23, r: 3.2, fill: "currentColor" }));
      return s;
    }
    function sideSample(sides) {
      var s = svg("svg", { width: 18, height: 18, viewBox: "-10 -10 20 20", "aria-hidden": "true" });
      s.appendChild(svg("path", { d: U.shapePath(sides, 8), fill: "currentColor" }));
      return s;
    }
    var colors = D.subjects.map(function (s) {
      return h("li", h("span.subj-" + s.id, U.glyph(s.id, 12)), " " + s.short);
    });
    return h("details.map-legend", { open: sid === "all" ? true : null },
      h("summary", "How to read the map"),
      h("div.legend-grid",
        h("div", h("h3", "Connections"), h("ul",
          h("li", flowSample(false), " Builds on, uses ideas from: above, arrow in"),
          h("li", flowSample(true), " Leads to, applied in: below, arrow out"),
          h("li", flowSample(true, "similarity"), " Similar to: no arrow"),
          h("li", flowSample(true, "next"), " Before it, next in the syllabus: broken line"),
          h("li", "Select a topic to see its connections"))),
        h("div", h("h3", "Difficulty"), h("ul",
          h("li", h("span.diff-sample", sideSample(0)), " Circle: foundation"),
          h("li", h("span.diff-sample", sideSample(3)), " Triangle: standard"),
          h("li", h("span.diff-sample", sideSample(4)), " Square: demanding"),
          h("li", h("span.diff-sample", sideSample(5)), " Pentagon: hardest"))),
        h("div", h("h3", "Subjects"), h("ul", colors)),
        h("div", h("h3", "Your progress"), h("ul",
          S.STAGES.slice(1).map(function (st, i) {
            return h("li.legend-stage",
              U.stageMeter({ index: i + 1, key: st.key, label: st.label, blurb: st.blurb }, { compact: true }),
              h("span", h("strong", st.label + ": "), st.blurb));
          }),
          h("li", h("span.done-sample"), " Green: you finished the lesson"),
          h("li", h("span.dot-sample"), " Dot: lesson not written yet"),
          h("li", h("span.badge.badge-next", "NEXT"), " Connected to a finished lesson")))
      )
    );
  }

  function furtherReading(node, limit) {
    if (!Slime.resources) return null;
    var list = Slime.resources.list(node, limit);
    if (!list) return null;
    return h("div.np-reading",
      h("h3", "Further reading"),
      h("p.muted.small", "Free explanations and simulations. These are not past papers."),
      list);
  }

  Slime.map = { render: render, panel: panel };
})();
