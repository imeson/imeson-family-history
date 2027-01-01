/* Contemporaries lifespan chart + occupation filters on /insights/. */
(function () {
  'use strict';

  const dataEl = document.getElementById('contemporaries-data');
  const chart = document.getElementById('alive-chart');
  if (!dataEl || !chart) return;

  const DATA = JSON.parse(dataEl.textContent);
  const yearInput = document.getElementById('alive-year');
  const yearOut = document.getElementById('alive-year-out');
  const personSel = document.getElementById('alive-person');
  const summary = document.getElementById('alive-summary');
  const sideTabs = document.querySelectorAll('#contemporaries .insight-side-tab-local');

  let side = 'combined';
  let focusYear = DATA.yearMax;
  let focusPerson = '';

  function onSide(pe) {
    if (side === 'combined') return true;
    return pe.side === side || pe.side === 'both';
  }

  function ageInYear(pe, y) {
    if (pe.birth == null) return null;
    if (pe.death != null && y > pe.death) return null;
    if (y < pe.birth) return null;
    return y - pe.birth;
  }

  function aliveInYear(pe, y) {
    const b = pe.birthChart;
    const d = pe.deathChart;
    if (b == null || d == null) return false;
    return b <= y && y <= d;
  }

  function render() {
    const y0 = DATA.yearMin;
    const y1 = DATA.yearMax;
    const span = Math.max(1, y1 - y0);
    let rows = DATA.people.filter(onSide);

    if (focusPerson) {
      const focus = DATA.people.find((p) => p.id === focusPerson);
      if (focus && focus.birth != null) {
        // Show everyone overlapping the focus person's lifespan.
        const fb = focus.birthChart;
        const fd = focus.deathChart;
        rows = rows.filter((p) => p.id === focus.id || (
          p.birthChart != null && p.deathChart != null
          && p.birthChart <= fd && p.deathChart >= fb
        ));
        focusYear = focus.birth != null ? focus.birth : focusYear;
        if (yearInput) yearInput.value = String(focusYear);
      }
    }

    const alive = rows.filter((p) => aliveInYear(p, focusYear));
    if (yearOut) yearOut.textContent = String(focusYear);
    if (summary) {
      summary.textContent = alive.length
        + ' direct ancestor' + (alive.length === 1 ? '' : 's')
        + ' alive in ' + focusYear
        + (focusPerson ? ' (overlapping the selected life)' : '')
        + '.';
    }

    const yTicks = [];
    const step = span > 300 ? 50 : 25;
    for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) yTicks.push(y);

    let html = '<div class="alive-axis" aria-hidden="true">';
    for (const y of yTicks) {
      const left = ((y - y0) / span) * 100;
      html += '<span class="alive-tick" style="left:' + left.toFixed(2) + '%">' + y + '</span>';
    }
    html += '<span class="alive-now" style="left:' + (((focusYear - y0) / span) * 100).toFixed(2) + '%"></span>';
    html += '</div>';

    const bySide = new Map();
    for (const pe of rows) {
      const key = pe.side === 'both' ? 'both' : pe.side;
      if (!bySide.has(key)) bySide.set(key, []);
      bySide.get(key).push(pe);
    }
    const order = [...DATA.sides.map((s) => s.key), 'both'].filter((k) => bySide.has(k));

    for (const key of order) {
      const label = key === 'both'
        ? 'Both sides'
        : ((DATA.sides.find((s) => s.key === key) || {}).name || key) + '\'s side';
      const color = key === 'both'
        ? '#5a6a7a'
        : ((DATA.sides.find((s) => s.key === key) || {}).color || '#5a6a7a');
      html += '<div class="alive-group"><h3 class="alive-group-title">' + esc(label) + '</h3>';
      for (const pe of bySide.get(key)) {
        const left = ((pe.birthChart - y0) / span) * 100;
        const width = ((pe.deathChart - pe.birthChart) / span) * 100;
        const hot = aliveInYear(pe, focusYear);
        const age = ageInYear(pe, focusYear);
        const life = (pe.birth != null ? pe.birth : '?') + '\u2013' + (pe.death != null ? pe.death : '?');
        html += '<div class="alive-row' + (hot ? ' is-alive' : '') + '">'
          + '<a class="alive-name" href="/people/' + esc(pe.id) + '/">' + esc(pe.name) + '</a>'
          + '<span class="alive-years muted">' + esc(life)
          + (hot && age != null ? ' · age ' + age : '') + '</span>'
          + '<div class="alive-track"><span class="alive-bar" style="left:' + left.toFixed(2)
          + '%;width:' + Math.max(0.4, width).toFixed(2) + '%;background:' + color + '"></span></div>'
          + '</div>';
      }
      html += '</div>';
    }

    chart.innerHTML = html;
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  if (yearInput) {
    yearInput.min = String(DATA.yearMin);
    yearInput.max = String(DATA.yearMax);
    yearInput.value = String(focusYear);
    yearInput.addEventListener('input', () => {
      focusYear = +yearInput.value;
      focusPerson = '';
      if (personSel) personSel.value = '';
      render();
    });
  }
  if (personSel) {
    personSel.addEventListener('change', () => {
      focusPerson = personSel.value || '';
      render();
    });
  }
  sideTabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      side = btn.dataset.side || 'combined';
      sideTabs.forEach((b) => b.setAttribute('aria-selected', b === btn ? 'true' : 'false'));
      render();
    });
  });

  render();
})();

(function occupations() {
  const root = document.getElementById('occupations');
  if (!root) return;

  let view = 'combined';

  function showView() {
    root.querySelectorAll('[data-occ-view-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.occViewPanel !== view;
    });
    root.querySelectorAll('[data-occ-view]').forEach((btn) => {
      btn.setAttribute('aria-selected', btn.dataset.occView === view ? 'true' : 'false');
    });
  }

  root.querySelectorAll('[data-occ-scope]').forEach((scope) => {
    scope.querySelectorAll('[data-occ-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const role = btn.dataset.occRole;
        scope.querySelectorAll('[data-occ-role]').forEach((b) => {
          b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
        });
        scope.querySelectorAll('[data-occ-panel]').forEach((panel) => {
          panel.hidden = panel.dataset.occPanel !== role;
        });
      });
    });
  });

  root.querySelectorAll('[data-occ-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      view = btn.dataset.occView || 'combined';
      showView();
    });
  });

  showView();
})();
