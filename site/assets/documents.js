/* Interactive document viewer: hover/tap boxes, search, deep-link #line-<id>. */
(function () {
  'use strict';
  var dataEl = document.getElementById('doc-data');
  var wrap = document.getElementById('doc-scan-wrap');
  var boxesEl = document.getElementById('doc-boxes');
  var panelBody = document.getElementById('doc-panel-body');
  var panelHint = document.querySelector('.doc-panel-hint');
  var search = document.getElementById('doc-search');
  var status = document.getElementById('doc-search-status');
  var copyBtn = document.getElementById('doc-copy-line');
  if (!dataEl || !wrap || !boxesEl) return;

  var LINES = JSON.parse(dataEl.textContent);
  var byId = {};
  LINES.forEach(function (l) { byId[l.id] = l; });
  var selected = null;
  var verifyLabel = function (v) { return v === 'verified' ? 'Visually Verified' : 'AI Draft'; };

  function fold(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  function buildBoxes() {
    boxesEl.textContent = '';
    LINES.forEach(function (line) {
      var b = line.box;
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'doc-box';
      el.id = 'doc-box-' + line.id;
      el.dataset.line = line.id;
      el.setAttribute('aria-label', line.original);
      el.style.left = (b.x * 100) + '%';
      el.style.top = (b.y * 100) + '%';
      el.style.width = (b.w * 100) + '%';
      el.style.height = (b.h * 100) + '%';
      el.addEventListener('mouseenter', function () { if (window.matchMedia('(hover:hover)').matches) selectLine(line.id, false); });
      el.addEventListener('focus', function () { selectLine(line.id, false); });
      el.addEventListener('click', function (e) { e.preventDefault(); selectLine(line.id, true); });
      boxesEl.appendChild(el);
    });
  }

  function showPanel(line) {
    if (!panelBody) return;
    if (panelHint) panelHint.hidden = !!line;
    if (!line) {
      panelBody.hidden = true;
      panelBody.textContent = '';
      return;
    }
    panelBody.hidden = false;
    panelBody.innerHTML = '';
    var badge = document.createElement('span');
    badge.className = 'doc-verify doc-verify-' + line.verification;
    badge.textContent = verifyLabel(line.verification);
    var orig = document.createElement('p');
    orig.className = 'doc-panel-original';
    orig.textContent = line.original;
    var trans = document.createElement('p');
    trans.className = 'doc-panel-translation';
    trans.textContent = line.translation;
    panelBody.append(badge, orig, trans);
  }

  function selectLine(id, scrollList) {
    selected = id;
    var line = byId[id];
    [].forEach.call(boxesEl.querySelectorAll('.doc-box'), function (el) {
      el.classList.toggle('is-selected', el.dataset.line === id);
      el.classList.toggle('is-match', false);
    });
    [].forEach.call(document.querySelectorAll('.doc-line-list li'), function (li) {
      li.classList.toggle('is-selected', li.dataset.line === id);
    });
    showPanel(line || null);
    if (copyBtn) copyBtn.disabled = !line;
    if (scrollList) {
      var li = document.getElementById('line-' + id);
      if (li) li.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      var box = document.getElementById('doc-box-' + id);
      if (box) box.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
    if (line && location.hash !== '#line-' + id) {
      history.replaceState(null, '', '#line-' + id);
    }
  }

  function applySearch() {
    var q = fold(search && search.value);
    var words = q.split(/[\s,]+/).filter(Boolean);
    var n = 0;
    LINES.forEach(function (line) {
      var hay = fold(line.original + ' ' + line.translation);
      var hit = words.length && words.every(function (w) { return hay.indexOf(w) >= 0; });
      var box = document.getElementById('doc-box-' + line.id);
      var li = document.getElementById('line-' + line.id);
      if (box) box.classList.toggle('is-match', !!hit);
      if (li) li.classList.toggle('is-match', !!hit);
      if (li) li.hidden = words.length ? !hit : false;
      if (hit) n++;
    });
    if (status) {
      status.textContent = words.length ? (n ? n + ' matching line' + (n === 1 ? '' : 's') : 'No matches') : '';
    }
  }

  function fromHash() {
    var m = location.hash.match(/^#line-([a-z0-9-]+)$/i);
    if (m && byId[m[1]]) selectLine(m[1], true);
  }

  buildBoxes();
  if (search) search.addEventListener('input', applySearch);
  document.querySelectorAll('.doc-line-jump').forEach(function (btn) {
    btn.addEventListener('click', function () { selectLine(btn.dataset.line, true); });
  });
  if (copyBtn) {
    copyBtn.addEventListener('click', function () {
      if (!selected) return;
      var url = location.origin + location.pathname + '#line-' + selected;
      function done() {
        copyBtn.textContent = 'Link copied';
        setTimeout(function () { copyBtn.textContent = 'Copy link to this line'; }, 1500);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done).catch(function () {
          prompt('Copy this link:', url); done();
        });
      } else {
        prompt('Copy this link:', url); done();
      }
    });
  }
  window.addEventListener('hashchange', fromHash);
  fromHash();
})();
