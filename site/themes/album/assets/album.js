// Menu button on small screens, large-text toggle, print helpers, and the search box.
(function () {
  var btn = document.querySelector('.menu-btn'), nav = document.getElementById('site-nav');
  document.documentElement.classList.add('js');
  if (btn) btn.addEventListener('click', function () { btn.setAttribute('aria-expanded', String(nav.classList.toggle('open'))); });

  var textBtn = document.getElementById('text-size-btn');
  function syncTextSize() {
    var on = document.documentElement.classList.contains('large-text');
    if (textBtn) {
      textBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      textBtn.title = on ? 'Default text size' : 'Larger text';
      textBtn.setAttribute('aria-label', on ? 'Default text size' : 'Larger text');
    }
  }
  syncTextSize();
  if (textBtn) {
    textBtn.addEventListener('click', function () {
      var on = document.documentElement.classList.toggle('large-text');
      try { localStorage.setItem('fh-large-text', on ? '1' : '0'); } catch (e) {}
      syncTextSize();
    });
  }

  document.addEventListener('click', function (e) {
    var printBtn = e.target.closest('[data-print]');
    if (!printBtn) return;
    e.preventDefault();
    window.print();
  });

  var openedForPrint = [];
  window.addEventListener('beforeprint', function () {
    openedForPrint = [];
    document.querySelectorAll('details.ev, details.story-research, details.print-open').forEach(function (d) {
      if (!d.open) {
        d.open = true;
        openedForPrint.push(d);
      }
    });
  });
  window.addEventListener('afterprint', function () {
    openedForPrint.forEach(function (d) { d.open = false; });
    openedForPrint = [];
  });

  var q = document.getElementById('site-q'), list = document.getElementById('site-results');
  if (!q) return;
  var rows = null, loading = null, hits = [], sel = -1;
  var fold = function (s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
  function load() {
    return loading = loading || fetch('/data/search.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) { rows = d.map(function (p) { return { id: p[0], name: p[1], life: p[2], place: p[3], n: fold(p[1]), all: fold(p.slice(1).join(' ')) }; }); })
      .catch(function () { loading = null; });
  }
  function close() { list.hidden = true; q.setAttribute('aria-expanded', 'false'); q.removeAttribute('aria-activedescendant'); sel = -1; }
  function mark(i) {
    sel = i;
    [].forEach.call(list.children, function (li, j) { li.setAttribute('aria-selected', String(j === i)); if (j === i) li.scrollIntoView({ block: 'nearest' }); });
    if (i >= 0) q.setAttribute('aria-activedescendant', 'site-hit-' + i); else q.removeAttribute('aria-activedescendant');
  }
  function draw() {
    var words = fold(q.value).split(/[\s,]+/).filter(Boolean);
    if (!words.length || !rows) return close();
    var found = rows.filter(function (r) { return words.every(function (w) { return r.all.indexOf(w) >= 0; }); });
    // Names first, then people matched by place, year or another spelling.
    var rank = function (r) { return r.n.indexOf(words.join(' ')) === 0 ? 0 : words.every(function (w) { return r.n.indexOf(w) >= 0; }) ? 1 : 2; };
    found.sort(function (a, b) { return rank(a) - rank(b) || a.name.localeCompare(b.name); });
    hits = found.slice(0, 12); list.textContent = '';
    hits.forEach(function (r, i) {
      var li = document.createElement('li'), a = document.createElement('a'), s = document.createElement('span');
      li.id = 'site-hit-' + i; li.setAttribute('role', 'option'); a.href = '/people/' + r.id + '/'; a.tabIndex = -1; a.textContent = r.name;
      s.textContent = [r.life, r.place.split(' | ')[0]].filter(Boolean).join(', '); a.append(s); li.append(a); list.append(li);
    });
    if (found.length !== hits.length || !found.length) {
      var more = document.createElement('li'); more.className = 'none';
      more.textContent = found.length ? 'and ' + (found.length - hits.length) + ' more; add a word to narrow it' : 'No one found';
      list.append(more);
    }
    list.hidden = false; q.setAttribute('aria-expanded', 'true'); mark(-1);
  }
  q.addEventListener('focus', load);
  q.addEventListener('input', function () { load().then(draw); });
  q.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') return close();
    if (list.hidden || !hits.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); mark((sel + 1) % hits.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); mark((sel + hits.length - (sel < 0 ? 0 : 1)) % hits.length); }
    else if (e.key === 'Enter') { e.preventDefault(); location.href = '/people/' + hits[Math.max(sel, 0)].id + '/'; }
  });
  document.addEventListener('click', function (e) { if (!e.target.closest('.searchbox')) close(); });
})();
