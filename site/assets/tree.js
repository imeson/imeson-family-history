(function () {
  'use strict';
  var D = JSON.parse(document.getElementById('treedata').textContent);
  var W = D.W, H = D.H, ROWH = D.ROWH;
  var vp = document.getElementById('viewport'), world = document.getElementById('world');
  var branchColor = {}; D.branches.forEach(function (b) { branchColor[b.key] = b.color; });
  var params = new URLSearchParams(location.search);
  var mode = localStorage.getItem('fh-mode') || 'compact';
  var regionEls = [], T = { x: 0, y: 0, k: 1 }, bounds = null, cards = {}, highlighted = null, highlightedK = null;
  var MINK = 0.005, MAXK = 2.5;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function apply() {
    var ek = T.k;
    world.style.transform = 'translate(' + T.x + 'px,' + T.y + 'px) scale(' + ek + ')';
    world.style.setProperty('--inv', (1 / ek).toFixed(3));
    world.classList.toggle('tinyrows', ek * (D.layouts[mode].rowh || ROWH) < 15);
    if (ek < 0.45) for (var i = 0; i < regionEls.length; i++) { var re = regionEls[i]; re.classList.toggle('tight', re._w * ek < re._need); }
    world.classList.toggle('far', ek < 0.45);
    world.classList.toggle('veryfar', ek < 0.18);
  }
  function render() {
    var L = D.layouts[mode]; cards = {};
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    L.nodes.forEach(function (n) { minX = Math.min(minX, n.x - W / 2); maxX = Math.max(maxX, n.x + W / 2); minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y + H + (D.people[n.id].tr ? 44 : 0)); });
    var labelX = minX - 260;
    bounds = { x0: labelX, x1: maxX, y0: minY, y1: maxY };
    var pos = {}; L.nodes.forEach(function (n) { pos[n.k] = n; });
    var svg = '<svg class="edges" style="left:' + labelX + 'px;top:' + (minY - 40) + 'px" width="' + (maxX - labelX + 40) + '" height="' + (maxY - minY + 80) + '" viewBox="' + labelX + ' ' + (minY - 40) + ' ' + (maxX - labelX + 40) + ' ' + (maxY - minY + 80) + '">';
    var gens = {}; L.nodes.forEach(function (n) { gens[n.g] = n.y; });
    Object.keys(gens).forEach(function (g) { var y = gens[g]; svg += '<line class="rowline" x1="' + labelX + '" x2="' + maxX + '" y1="' + (y + H / 2) + '" y2="' + (y + H / 2) + '"/>'; });
    var drawnChild = {};
    L.links.forEach(function (l) { if (l.kind === 'sibgroup') drawnChild[l.tk] = 1; });
    L.links.forEach(function (l) {
      if (l.kind === 'couple') {
        var a = pos[l.ak], b = pos[l.bk]; if (!a || !b) return;
        var x1 = Math.min(a.x, b.x) + W / 2, x2 = Math.max(a.x, b.x) - W / 2, y = a.y + H / 2;
        svg += '<path class="couple" d="M' + x1 + ' ' + y + 'H' + x2 + '"/>';
      } else if (l.kind === 'parent' || l.kind === 'sibgroup') {
        if (l.kind === 'parent' && drawnChild[l.tk]) return;
        var ps = (l.fk || []).map(function (k) { return pos[k]; }).filter(Boolean); if (!ps.length) return;
        var mx = ps.reduce(function (s, p) { return s + p.x; }, 0) / ps.length;
        var py = ps.length === 2 ? ps[0].y + H / 2 : ps[0].y + H;
        var members = (l.kind === 'sibgroup' ? l.mk : [l.tk]).map(function (k) { return pos[k]; }).filter(Boolean);
        var cy = members[0].y, bus = cy - 28;
        if (l.curve) { var c = members[0], h = (cy - py) * 0.55; svg += '<path class="pc fan" d="M' + mx + ' ' + py + 'C' + mx + ' ' + (py + h) + ' ' + c.x + ' ' + (cy - h) + ' ' + c.x + ' ' + cy + '"/>'; return; }
        var xs = members.map(function (m) { return m.x; }).concat([mx]);
        svg += '<path class="pc" d="M' + mx + ' ' + py + 'V' + bus + 'M' + Math.min.apply(null, xs) + ' ' + bus + 'H' + Math.max.apply(null, xs) + '"/>';
        members.forEach(function (m) { svg += '<path class="pc' + (m.kind === 'sibling' ? ' sib' : '') + '" d="M' + m.x + ' ' + bus + 'V' + cy + '"/>'; });
      }
    });
    svg += '</svg>';
    var html = svg;
    Object.keys(gens).forEach(function (g) {
      var gi = +g, lab = gi === 0 ? 'You' : gi === 1 ? 'Parents' : gi === 2 ? 'Grandparents' : gi === 3 ? 'Great-grandparents' : (gi - 2) + ordinal(gi - 2) + ' great-grandparents';
      html += '<div class="genlabel" style="left:' + labelX + 'px;top:' + gens[g] + 'px"><b>Generation ' + (gi + 1) + '</b><span>' + lab + '</span><i>' + (gi + 1) + '</i></div>';
    });
    var bl = {}; D.branches.forEach(function (b) { bl[b.key] = b; });
    (L.regions || []).forEach(function (r) { var b = bl[r.key]; html += '<div class="region" style="left:' + r.x0 + 'px;top:' + r.y0 + 'px;width:' + (r.x1 - r.x0) + 'px;--bc:' + b.color + '" data-w="' + (r.x1 - r.x0) + '"><span>' + esc(b.label) + '</span></div>'; });
    L.nodes.forEach(function (n) {
      var p = D.people[n.id]; var col = p.b ? branchColor[p.b] : '#5b6573';
      var flag = '';
      if (p.f) {
        flag = '<img class="origin-flag" src="/flags/' + esc(p.f) + '.svg" width="18" height="12" alt="' + esc(p.ft || 'Historical origin') + '" title="' + esc(p.ft || 'Historical origin') + '" loading="lazy" decoding="async">';
      }
      var photo = (showPhotos && p.ph) ? '<img class="card-photo" src="/' + esc(p.ph) + '" alt="" loading="lazy" decoding="async">' : '';
      html += '<a class="card k-' + n.kind + (n.half ? ' half' : '') + (p.v ? ' living' : '') + (p.f ? ' has-flag' : '') + (showPhotos && p.ph ? ' has-photo' : '') + '" data-id="' + esc(n.id) + '" data-k="' + n.k + '" href="/people/' + esc(n.id) + '/" style="left:' + (n.x - W / 2) + 'px;top:' + n.y + 'px;--bc:' + col + '">'
        + photo
        + flag
        + '<span class="conf conf-' + esc(p.c) + '" title="' + ({ C: 'Confirmed', P: 'Probable', U: 'Unproven' }[p.c]) + '">' + esc(p.c) + '</span>'
        + '<span class="nm">' + esc(p.n) + '</span><span class="ls">' + esc(p.l || (p.v ? 'Living' : '')) + (n.kind === 'sibling' ? ' <i>' + (n.half ? 'half-' : '') + 'sibling</i>' : '') + '</span></a>';
      if (p.tr) html += '<a class="treelink" href="' + esc(p.tr) + '" style="left:' + (n.x - W / 2) + 'px;top:' + (n.y + H + 8) + 'px">' + esc(p.tl || 'Open tree') + ' &rarr;</a>';
    });
    world.innerHTML = html;
    Array.prototype.forEach.call(world.querySelectorAll('.card'), function (el) { cards[el.dataset.k] = el; });
    if (highlightedK != null && cards[highlightedK]) cards[highlightedK].classList.add('hl');
    else if (highlighted) {
      var hn = L.nodes.filter(function (m) { return m.id === highlighted; })[0];
      if (hn && cards[hn.k]) { highlightedK = hn.k; cards[hn.k].classList.add('hl'); }
    }
    var fs = labelPx();
    regionEls = Array.prototype.slice.call(world.querySelectorAll('.region')).map(function (el) { el._w = +el.dataset.w; el._need = el.textContent.length * fs * 0.62 + fs * 1.4; return el; });
    world.style.setProperty('--lf', fs + 'px');
  }
  function labelPx() { return window.innerWidth < 600 ? 11 : 14; }
  function ordinal(n) { return (n % 10 === 1 && n !== 11) ? 'st' : (n % 10 === 2 && n !== 12) ? 'nd' : (n % 10 === 3 && n !== 13) ? 'rd' : 'th'; }
  // Text-size controls were removed; keep a fixed scale so fit/center math stays consistent.
  function textScale() { return 1; }
  // Leave clear space for the fixed zoom stack (right) and legend (bottom-left).
  function viewPad() { return { l: 24, r: 78, t: 24, b: 230 }; }
  function fit(animate) {
    var r = vp.getBoundingClientRect(), pad = viewPad(), ts = textScale();
    var availW = Math.max(80, r.width - pad.l - pad.r), availH = Math.max(80, r.height - pad.t - pad.b);
    var k = Math.min(availW / ((bounds.x1 - bounds.x0) * ts), availH / ((bounds.y1 - bounds.y0 + 40) * ts));
    k = Math.max(MINK, Math.min(1 / ts, k));
    var ek = k * ts;
    go({ k: k, x: pad.l + (availW - (bounds.x1 - bounds.x0) * ek) / 2 - bounds.x0 * ek, y: pad.t + (availH - (bounds.y1 - bounds.y0) * ek) / 2 - bounds.y0 * ek }, animate);
  }
  function center(id, k, animate) {
    var n = D.layouts[mode].nodes.filter(function (m) { return m.id === id; })[0]; if (!n) return false;
    var r = vp.getBoundingClientRect(), pad = viewPad(), ts = textScale();
    k = k || Math.max(T.k, 0.9 / ts);
    var ek = k * ts;
    var cx = pad.l + (r.width - pad.l - pad.r) / 2, cy = pad.t + (r.height - pad.t - pad.b) / 2;
    go({ k: k, x: cx - n.x * ek, y: cy - (n.y + H / 2) * ek }, animate);
    if (highlightedK != null && cards[highlightedK]) cards[highlightedK].classList.remove('hl');
    highlighted = id; highlightedK = n.k; if (cards[n.k]) cards[n.k].classList.add('hl');
    return true;
  }
  var anim = null;
  function go(t, animate) {
    if (anim) cancelAnimationFrame(anim);
    if (!animate) { T = t; apply(); return; }
    var s = { x: T.x, y: T.y, k: T.k }, t0 = performance.now();
    (function step(now) { var u = Math.min(1, (now - t0) / 350), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      T = { x: s.x + (t.x - s.x) * e, y: s.y + (t.y - s.y) * e, k: s.k + (t.k - s.k) * e }; apply(); if (u < 1) anim = requestAnimationFrame(step); })(t0);
  }
  function zoomAt(f, cx, cy) {
    var k = Math.max(MINK, Math.min(MAXK, T.k * f)); f = k / T.k;
    T = { k: k, x: cx - (cx - T.x) * f, y: cy - (cy - T.y) * f }; apply();
  }
  // wheel / trackpad
  vp.addEventListener('wheel', function (e) {
    e.preventDefault(); var r = vp.getBoundingClientRect();
    if (e.ctrlKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX) && !e.shiftKey && (e.deltaMode === 1 || Math.abs(e.deltaY) > 40 || e.ctrlKey)) {
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022) * (e.deltaMode === 1 ? 16 : 1)), e.clientX - r.left, e.clientY - r.top);
    } else { T.x -= e.deltaX; T.y -= e.deltaY; apply(); }
  }, { passive: false });
  // pointers: drag + pinch
  var pts = new Map(), moved = 0, last = null, pinch = null;
  vp.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 1) moved = 0;
    if (pts.size === 2) { var a = Array.from(pts.values()); pinch = { d: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y), k: T.k }; }
    last = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener('pointermove', function (e) {
    if (!pts.has(e.pointerId)) return;
    var prev = pts.get(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    var r = vp.getBoundingClientRect();
    if (pts.size >= 2 && pinch) {
      var a = Array.from(pts.values()); var d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
      var mx = (a[0].x + a[1].x) / 2 - r.left, my = (a[0].y + a[1].y) / 2 - r.top;
      var pmx = mx - (e.clientX - prev.x) / 2, pmy = my - (e.clientY - prev.y) / 2;
      T.x += mx - pmx; T.y += my - pmy;
      zoomAt((pinch.k * d / pinch.d) / T.k, mx, my); moved += 10; return;
    }
    var dx = e.clientX - prev.x, dy = e.clientY - prev.y; moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 4) { vp.classList.add('dragging'); T.x += dx; T.y += dy; apply(); }
  });
  function up(e) { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) setTimeout(function () { vp.classList.remove('dragging'); }, 0); }
  window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  world.addEventListener('click', function (e) { if (moved > 6) { e.preventDefault(); moved = 0; } }, true);
  world.addEventListener('dragstart', function (e) { e.preventDefault(); });
  // buttons and keys
  function cz(f) { var r = vp.getBoundingClientRect(); var t0 = { x: T.x, y: T.y, k: T.k }; zoomAt(f, r.width / 2, r.height / 2); var t = T; T = t0; go(t, true); }
  document.getElementById('zin').onclick = function () { cz(1.5); };
  document.getElementById('zout').onclick = function () { cz(1 / 1.5); };
  document.getElementById('zfit').onclick = function () { fit(true); };
  function home(animate) {
    // frame the start person, parents and grandparents
    var ns = D.layouts[mode].nodes.filter(function (m) { return m.g <= 2 && m.kind !== 'sibling' || m.kind === 'spouse' || m.kind === 'root'; });
    var x0 = Math.min.apply(null, ns.map(function (m) { return m.x - W / 2; })), x1 = Math.max.apply(null, ns.map(function (m) { return m.x + W / 2; }));
    var y0 = Math.min.apply(null, ns.map(function (m) { return m.y; })), y1 = Math.max.apply(null, ns.map(function (m) { return m.y + H; }));
    var r = vp.getBoundingClientRect(), pad = viewPad(), ts = textScale();
    var availW = Math.max(80, r.width - pad.l - pad.r), availH = Math.max(80, r.height - pad.t - pad.b);
    var k = Math.max((r.width < 600 ? 0.3 : 0.2) / ts, Math.min(0.9 / ts, availW / ((x1 - x0) * ts), availH / ((y1 - y0) * ts)));
    var ek = k * ts;
    go({ k: k, x: pad.l + availW / 2 - (x0 + x1) / 2 * ek, y: pad.t + availH / 2 - (y0 + y1) / 2 * ek }, animate);
  }
  document.getElementById('zroot').onclick = function () { home(true); };
  vp.addEventListener('keydown', function (e) {
    if (e.key === '+' || e.key === '=') cz(1.3); else if (e.key === '-') cz(1 / 1.3); else if (e.key === '0') fit(true);
    else if (e.key.indexOf('Arrow') === 0) { var s = 60; if (e.key === 'ArrowLeft') T.x += s; if (e.key === 'ArrowRight') T.x -= s; if (e.key === 'ArrowUp') T.y += s; if (e.key === 'ArrowDown') T.y -= s; apply(); } else return;
    e.preventDefault();
  });
  // legend
  var legend = document.getElementById('legend');
  var legendSummary = legend ? legend.querySelector('summary') : null;
  var legendClose = legend ? legend.querySelector('.legend-close') : null;
  function setLegendOpen(open) {
    if (!legend) return;
    legend.open = !!open;
  }
  function syncLegendExpanded() {
    if (!legend || !legendSummary) return;
    legendSummary.setAttribute('aria-expanded', legend.open ? 'true' : 'false');
  }
  function closeLegend(returnFocus) {
    if (!legend || !legend.open) return;
    setLegendOpen(false);
    syncLegendExpanded();
    if (returnFocus && legendSummary) legendSummary.focus();
  }
  if (legend && legendSummary) {
    syncLegendExpanded();
    legend.addEventListener('toggle', syncLegendExpanded);
    // Close button in the panel corner.
    if (legendClose) {
      legendClose.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        closeLegend(true);
      });
    }
    // Tap/click the open panel body (not interactive controls) to dismiss.
    legend.addEventListener('click', function (e) {
      if (!legend.open) return;
      if (e.target.closest('summary, a, button, input, label, select, textarea')) return;
      closeLegend(true);
    });
    // Outside click/tap closes the legend. Summary toggle-again is native.
    document.addEventListener('pointerdown', function (e) {
      if (!legend.open) return;
      if (legend.contains(e.target)) return;
      closeLegend(false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && legend.open) {
        e.preventDefault();
        closeLegend(true);
      }
    });
  }
  var sibs = document.getElementById('sibs'); sibs.checked = mode === 'full';
  sibs.onchange = function () { mode = sibs.checked ? 'full' : 'compact'; localStorage.setItem('fh-mode', mode); render(); if (highlighted && D.layouts[mode].nodes.some(function (n) { return n.id === highlighted; })) center(highlighted, T.k, false); else fit(false); };
  // Photos on cards: default OFF. Only turn on when localStorage explicitly stores '1'.
  var showPhotos = localStorage.getItem('fh-photos') === '1';
  var photos = document.getElementById('photos');
  if (photos) {
    photos.checked = showPhotos;
    photos.onchange = function () {
      showPhotos = !!photos.checked;
      localStorage.setItem('fh-photos', showPhotos ? '1' : '0');
      render();
      if (highlighted && D.layouts[mode].nodes.some(function (n) { return n.id === highlighted; })) center(highlighted, T.k, false);
    };
  }
  document.getElementById('branchlist').innerHTML = D.branches.map(function (b) { return '<a class="bl" href="/people/' + esc(b.person) + '/" style="--bc:' + b.color + '"><i></i>' + esc(b.label) + '<small>' + esc(b.origin || '') + '</small></a>'; }).join('');
  // search
  var q = document.getElementById('q'), res = document.getElementById('results'), items = [], sel = -1;
  var all = Object.keys(D.people).map(function (id) { var p = D.people[id]; return { id: id, n: p.n, s: (p.n + ' ' + (p.a || '') + ' ' + (p.l || '')).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), l: p.l, t: p.t }; });
  function search() {
    var s = q.value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); sel = -1;
    if (!s) { res.hidden = true; return; }
    var words = s.split(/\s+/);
    items = all.filter(function (p) { return words.every(function (w) { return p.s.indexOf(w) >= 0; }); }).slice(0, 15);
    res.innerHTML = items.length ? items.map(function (p, i) { return '<li role="option" data-i="' + i + '"><b>' + esc(p.n) + '</b> <span>' + esc(p.l || '') + (p.t ? '' : ' &middot; page only') + '</span></li>'; }).join('') : '<li class="none">No match</li>';
    res.hidden = false;
  }
  function choose(i) {
    var p = items[i]; if (!p) return; res.hidden = true; q.blur();
    if (p.t && D.layouts[mode].nodes.some(function (n) { return n.id === p.id; })) { center(p.id, 1, true); toast('<a href="/people/' + esc(p.id) + '/">Open ' + esc(p.n) + '&rsquo;s page &rarr;</a>'); }
    else if (p.t && mode === 'compact') { sibs.checked = true; sibs.onchange(); center(p.id, 1, true); }
    else location.href = '/people/' + p.id + '/';
  }
  q.addEventListener('input', search);
  q.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); } else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); }
    else if (e.key === 'Enter') { choose(sel < 0 ? 0 : sel); return; } else if (e.key === 'Escape') { res.hidden = true; return; } else return;
    e.preventDefault(); Array.prototype.forEach.call(res.children, function (li, i) { li.classList.toggle('sel', i === sel); });
  });
  res.addEventListener('mousedown', function (e) { var li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); choose(+li.dataset.i); } });
  document.addEventListener('click', function (e) { if (!e.target.closest('.searchbox')) res.hidden = true; });
  var tt, toastEl = document.getElementById('toast');
  function hideToast() {
    if (!toastEl || toastEl.hidden) return;
    toastEl.hidden = true;
    clearTimeout(tt);
  }
  function toast(h) {
    toastEl.innerHTML = h;
    toastEl.hidden = false;
    toastEl.setAttribute('role', 'button');
    toastEl.setAttribute('tabindex', '0');
    toastEl.setAttribute('aria-label', 'Dismiss tip');
    clearTimeout(tt);
    tt = setTimeout(hideToast, 6000);
  }
  // Tap/click/keyboard dismiss — pointerdown so mobile taps are not lost to pan handlers.
  toastEl.addEventListener('pointerdown', function (e) {
    if (e.target.closest('a')) return;
    e.preventDefault();
    e.stopPropagation();
    hideToast();
  });
  toastEl.addEventListener('click', function (e) {
    if (e.target.closest('a')) return;
    e.preventDefault();
    e.stopPropagation();
    hideToast();
  });
  toastEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      hideToast();
    } else if (e.key === 'Escape') {
      hideToast();
    }
  });
  // start — always fit/center after layout so the first paint is not stuck at origin
  function initialView() {
    var focus = params.get('focus');
    if (focus && !D.layouts[mode].nodes.some(function (n) { return n.id === focus; }) && D.layouts.full.nodes.some(function (n) { return n.id === focus; })) {
      mode = 'full'; sibs.checked = true; render();
    }
    if (focus && center(focus, 1, false)) return;
    // Fit whole tree to the viewport (same as the Fit control). Retry once after layout
    // in case the flex viewport still reports a zero/partial size on the first tick.
    fit(false);
    requestAnimationFrame(function () {
      if (!highlighted) fit(false);
      requestAnimationFrame(function () { if (!highlighted) fit(false); });
    });
  }
  render();
  initialView();
  try {
    if (!params.get('focus') && !sessionStorage.getItem('fh-hint')) {
      sessionStorage.setItem('fh-hint', '1');
      toast(matchMedia('(pointer: coarse)').matches ? 'Pinch or tap + to zoom, drag to move, tap a person to open their page.' : 'Scroll or use + / &minus; to zoom, drag to move, click a person to open their page.');
    }
  } catch (e) {}
  window.addEventListener('pageshow', function () { if (!highlighted && !params.get('focus')) fit(false); });
  window.addEventListener('resize', function () { if (!highlighted) fit(false); });
  window.__tree = { fit: fit, center: center, T: function () { return T; } };
})();
