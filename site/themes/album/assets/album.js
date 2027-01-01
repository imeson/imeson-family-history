// Menu button on small screens, print helpers, and the search box.
(function () {
  var btn = document.querySelector('.menu-btn'), nav = document.getElementById('site-nav');
  var searchBtn = document.querySelector('.search-btn');
  var searchBox = document.getElementById('site-search') || document.querySelector('.searchbox');
  var searchClose = document.querySelector('.search-close');
  var searchInput = searchBox && searchBox.querySelector('input');
  var mobileHeader = window.matchMedia('(max-width: 768px), (max-height: 500px) and (orientation: landscape) and (pointer: coarse)');
  document.documentElement.classList.add('js');

  function setMenu(open) {
    if (!btn || !nav) return;
    nav.classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
  }
  function setSearch(open) {
    if (!searchBox || !searchBtn) return;
    if (!mobileHeader.matches) open = false;
    searchBox.classList.toggle('open', open);
    searchBtn.setAttribute('aria-expanded', String(open));
    var list = searchBox.querySelector('[role="listbox"]');
    if (open) {
      setMenu(false);
      if (searchInput) {
        searchInput.focus();
        if (typeof searchInput.select === 'function' && searchInput.value) searchInput.select();
      }
    } else {
      if (list) list.hidden = true;
      if (searchInput) {
        searchInput.setAttribute('aria-expanded', 'false');
        searchInput.removeAttribute('aria-activedescendant');
      }
    }
  }

  if (btn) btn.addEventListener('click', function () {
    var open = !nav.classList.contains('open');
    if (open) setSearch(false);
    setMenu(open);
  });
  if (searchBtn) searchBtn.addEventListener('click', function () {
    setSearch(!searchBox.classList.contains('open'));
  });
  if (searchClose) searchClose.addEventListener('click', function () {
    setSearch(false);
    if (searchBtn) searchBtn.focus();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (mobileHeader.matches && searchBox && searchBox.classList.contains('open')) {
      setSearch(false);
      if (searchBtn) searchBtn.focus();
    } else if (nav && nav.classList.contains('open')) {
      setMenu(false);
      if (btn) btn.focus();
    }
  });
  function onHeaderModeChange() {
    if (!mobileHeader.matches) {
      if (searchBox) searchBox.classList.remove('open');
      if (searchBtn) searchBtn.setAttribute('aria-expanded', 'false');
      setMenu(false);
    }
  }
  if (mobileHeader.addEventListener) mobileHeader.addEventListener('change', onHeaderModeChange);
  else if (mobileHeader.addListener) mobileHeader.addListener(onHeaderModeChange);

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
