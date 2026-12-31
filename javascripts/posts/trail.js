/* Shared scroll-linked trail panel, used by the San Joaquin River Trail and
   Granada posts. JS and CSS are cached for hours: when this file or trail.css
   changes, bump the `?v=` on both in each post's front matter.

   Markup contract (see the post):

     <div class="trail" markdown="1">
     <div class="trail__panel" data-track="assets/san-joaquin-river-trail.json"></div>

     Paragraph text…
     { data-km="3.0" }
     </div>

   Each `data-km` is where the runner is when that paragraph *starts*. As the
   reader scrolls, the position is interpolated between consecutive anchors, so
   the dot moves through a paragraph and arrives at the next anchor as the next
   paragraph reaches the reading line. Before the first anchor and after the
   last, the panel sits in fog.

   Track JSON comes from `bin/gpx-track.mjs`: pts = [lon, lat, ele_m, dist_m,
   elapsed_s]. `data-track` is site-root-relative.

   A track with no elevation (nulls) gets a wide
   map and no hill profile; one with no times gets no clock. */
(function () {
  var SVG = "http://www.w3.org/2000/svg";
  // javascripts/posts/<this>.js -> site root
  var ROOT = new URL("../../", document.currentScript.src);

  function el(tag, attrs, parent) {
    var node = document.createElementNS(SVG, tag);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }

  function build(root, panel, track) {
    var pts = track.pts;
    var total = pts[pts.length - 1][3];
    var hasEle = pts[0][2] !== null;
    var hasTime = track.t0 !== null;

    // --- map: local equirectangular projection, north up -------------------
    var lon0 = Infinity, lon1 = -Infinity, lat0 = Infinity, lat1 = -Infinity;
    var e0 = Infinity, e1 = -Infinity;
    pts.forEach(function (p) {
      lon0 = Math.min(lon0, p[0]); lon1 = Math.max(lon1, p[0]);
      lat0 = Math.min(lat0, p[1]); lat1 = Math.max(lat1, p[1]);
      e0 = Math.min(e0, p[2]); e1 = Math.max(e1, p[2]);
    });
    var kx = Math.cos(((lat0 + lat1) / 2) * Math.PI / 180);
    var w = (lon1 - lon0) * kx, h = lat1 - lat0, span = Math.max(w, h), pad = 8;
    // Square beside a profile; cropped to the route's own shape without one.
    var top = hasEle ? 0 : (span - h) / 2 / span * (100 - 2 * pad);
    var viewBox = "0 " + top.toFixed(2) + " 100 " + (100 - 2 * top).toFixed(2);
    function mx(lon) { return pad + ((lon - lon0) * kx + (span - w) / 2) / span * (100 - 2 * pad); }
    function my(lat) { return pad + ((lat1 - lat) + (span - h) / 2) / span * (100 - 2 * pad); }
    function px(d) { return d / total * 100; }
    function py(e) { return 92 - (e - e0) / (e1 - e0) * 80; }

    function mapPath(n) {
      var s = "";
      for (var i = 0; i < n; i++) s += (i ? "L" : "M") + mx(pts[i][0]).toFixed(2) + " " + my(pts[i][1]).toFixed(2);
      return s;
    }
    function profilePath(n, tail) {
      var s = "M0 100";
      for (var i = 0; i < n; i++) s += "L" + px(pts[i][3]).toFixed(2) + " " + py(pts[i][2]).toFixed(2);
      if (tail) s += "L" + tail[0].toFixed(2) + " " + tail[1].toFixed(2) + "L" + tail[0].toFixed(2) + " 100";
      else s += "L100 100";
      return s + "Z";
    }

    panel.textContent = "";
    panel.classList.toggle("trail__panel--flat", !hasEle);
    var map = el("svg", { viewBox: viewBox, class: "trail__map", "aria-hidden": "true" }, panel);
    el("path", { d: mapPath(pts.length), class: "trail__route" }, map);
    var mapDone = el("path", { d: "", class: "trail__route trail__route--done" }, map);
    var mapDot = el("circle", { r: 3.2, class: "trail__dot" }, map);

    var side = document.createElement("div");
    side.className = "trail__side";
    panel.appendChild(side);

    var profDone, profDot;
    if (hasEle) {
      var wrap = document.createElement("div");
      wrap.className = "trail__profile";
      side.appendChild(wrap);
      var prof = el("svg", { viewBox: "0 0 100 100", preserveAspectRatio: "none", "aria-hidden": "true" }, wrap);
      el("path", { d: profilePath(pts.length), class: "trail__hill" }, prof);
      profDone = el("path", { d: "", class: "trail__hill trail__hill--done" }, prof);
      profDot = document.createElement("span");
      profDot.className = "trail__pin";
      wrap.appendChild(profDot);
    }

    var read = document.createElement("div");
    read.className = "trail__readout";
    side.appendChild(read);

    var clock = new Intl.DateTimeFormat("en-US", {
      hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles",
    });

    function at(dist) {
      var lo = 0, hi = pts.length - 1;
      while (hi - lo > 1) {
        var mid = (lo + hi) >> 1;
        if (pts[mid][3] <= dist) lo = mid; else hi = mid;
      }
      var a = pts[lo], b = pts[hi];
      var f = b[3] > a[3] ? Math.min(1, Math.max(0, (dist - a[3]) / (b[3] - a[3]))) : 0;
      return { i: lo, p: a.map(function (v, k) { return v + (b[k] - v) * f; }) };
    }

    var anchors = Array.prototype.slice.call(root.querySelectorAll("[data-km]"));
    var last = -1, lastFog = null;

    function update() {
      if (!panel.isConnected) return;
      var pr = panel.getBoundingClientRect();
      // Reading line: a third of the way down the space below the panel.
      var line = pr.bottom + (window.innerHeight - pr.bottom) * 0.33;
      var km = 0, fog = false;
      if (anchors.length) {
        var tops = anchors.map(function (a) { return a.getBoundingClientRect().top; });
        var kms = anchors.map(function (a) { return parseFloat(a.dataset.km); });
        var n = anchors.length - 1;
        if (line <= tops[0]) {
          km = kms[0]; fog = true;
        } else if (line >= tops[n]) {
          km = kms[n];
          var r = anchors[n].getBoundingClientRect();
          fog = line >= r.top + r.height / 2;
        } else {
          for (var i = 0; i < n; i++) {
            if (line < tops[i + 1]) {
              km = kms[i] + (kms[i + 1] - kms[i]) * (line - tops[i]) / (tops[i + 1] - tops[i]);
              break;
            }
          }
        }
      }
      if (fog !== lastFog) { panel.classList.toggle("is-fogged", fog); lastFog = fog; }
      var dist = Math.min(total, Math.max(0, km * 1000));
      if (Math.abs(dist - last) < 1) return;
      last = dist;

      var cur = at(dist), p = cur.p;
      var x = mx(p[0]), y = my(p[1]);
      mapDot.setAttribute("cx", x.toFixed(2));
      mapDot.setAttribute("cy", y.toFixed(2));
      mapDone.setAttribute("d", mapPath(cur.i + 1) + "L" + x.toFixed(2) + " " + y.toFixed(2));
      if (hasEle) {
        profDone.setAttribute("d", profilePath(cur.i + 1, [px(p[3]), py(p[2])]));
        profDot.style.left = px(p[3]) + "%";
        profDot.style.top = py(p[2]) + "%";
      }
      read.textContent =
        (dist / 1000).toFixed(1) + " km" +
        (hasEle ? " · " + Math.round(p[2]) + " m" : "") +
        (hasTime ? " · " + clock.format(new Date((track.t0 + p[4]) * 1000)) : "");
    }

    var queued = false;
    function schedule() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; update(); });
    }
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    update();
  }

  function wire() {
    document.querySelectorAll(".trail").forEach(function (root) {
      var panel = root.querySelector(".trail__panel[data-track]");
      if (!panel || panel.dataset.trailWired) return;
      panel.dataset.trailWired = "1";
      fetch(new URL(panel.dataset.track, ROOT))
        .then(function (r) { return r.json(); })
        .then(function (track) { build(root, panel, track); })
        .catch(function () { panel.remove(); }); // the essay stands without it
    });
  }
  wire();
  // Re-bind on Material instant navigation, subscribing only once.
  if (typeof document$ !== "undefined" && !window.__trailWired) {
    window.__trailWired = true;
    document$.subscribe(wire);
  }
})();
