/* Lifelines horizon chart on /insights/. */
(function () {
  'use strict';

  const dataEl = document.getElementById('lifelines-data');
  const root = document.getElementById('lifelines-chart');
  if (!dataEl || !root) return;

  const DATA = JSON.parse(dataEl.textContent);
  const tip = document.getElementById('lifelines-tip');
  const sideTabs = document.querySelectorAll('#lifelines .insight-side-tab-local');
  let side = 'combined';
  let hover = null;

  function onSide(pe) {
    if (side === 'combined') return true;
    return pe.side === side || pe.side === 'both';
  }

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function lifespan(pe) {
    return (pe.birth != null ? pe.birth : '?') + '\u2013' + (pe.death != null ? pe.death : '?');
  }

  function confLabel(c) {
    return c === 'C' ? 'Confirmed' : c === 'P' ? 'Probable' : 'Unverified';
  }

  function render() {
    const rows = DATA.people.filter(onSide);
    const y0 = DATA.yearMin;
    const y1 = DATA.yearMax;
    const span = Math.max(1, y1 - y0);
    const w = Math.max(root.clientWidth || 640, 320);
    const rowH = rows.length > 120 ? 3 : rows.length > 60 ? 4 : 6;
    const padTop = 8;
    const padBottom = 28;
    const h = padTop + rows.length * rowH + padBottom;

    const x = (year) => ((year - y0) / span) * (w - 2) + 1;
    const y = (i) => padTop + (i + 0.5) * rowH;

    const step = span > 400 ? 100 : span > 200 ? 50 : 25;
    const ticks = [];
    for (let year = Math.ceil(y0 / step) * step; year <= y1; year += step) ticks.push(year);

    let svg = '<svg class="lifelines-svg" width="' + w + '" height="' + h
      + '" role="img" aria-label="' + rows.length + ' ancestor lifespans from ' + y0 + ' to ' + y1 + '">';
    svg += '<g class="lifelines-axis">';
    for (const t of ticks) {
      const px = x(t);
      svg += '<line x1="' + px + '" x2="' + px + '" y1="0" y2="' + (h - padBottom + 4) + '"/>';
      svg += '<text x="' + px + '" y="' + (h - 8) + '" text-anchor="middle">' + t + '</text>';
    }
    svg += '<line class="lifelines-base" x1="0" x2="' + w + '" y1="' + (h - padBottom + 0.5)
      + '" y2="' + (h - padBottom + 0.5) + '"/>';
    svg += '</g>';

    svg += '<g class="lifelines-rows">';
    rows.forEach((pe, i) => {
      const x1 = x(pe.from);
      const x2 = Math.max(x(pe.to), x1 + 2);
      const cy = y(i);
      const dash = pe.known === 'both' ? '' : ' stroke-dasharray="3 2"';
      svg += '<a href="/people/' + esc(pe.id) + '/" class="lifeline-hit" data-i="' + i + '">'
        + '<line class="lifeline lifeline-' + pe.conf + '" x1="' + x1.toFixed(1) + '" x2="' + x2.toFixed(1)
        + '" y1="' + cy + '" y2="' + cy + '"' + dash + '/>'
        + '<rect class="lifeline-pad" x="' + (x1 - 2).toFixed(1) + '" y="' + (cy - rowH / 2).toFixed(1)
        + '" width="' + (x2 - x1 + 4).toFixed(1) + '" height="' + rowH + '" fill="transparent"/>'
        + '</a>';
    });
    svg += '</g></svg>';

    root.innerHTML = svg;
    root.dataset.count = String(rows.length);

    const summary = document.getElementById('lifelines-summary');
    if (summary) {
      summary.textContent = rows.length + ' dated ancestor'
        + (rows.length === 1 ? '' : 's')
        + ' from ' + y0 + ' to ' + y1 + '.';
    }

    root.querySelectorAll('.lifeline-hit').forEach((a) => {
      a.addEventListener('pointerenter', (ev) => {
        const i = +a.dataset.i;
        hover = rows[i];
        showTip(ev, hover);
        a.classList.add('is-hot');
      });
      a.addEventListener('pointermove', (ev) => {
        if (hover) placeTip(ev);
      });
      a.addEventListener('pointerleave', () => {
        hover = null;
        hideTip();
        a.classList.remove('is-hot');
      });
    });
  }

  function showTip(ev, pe) {
    if (!tip || !pe) return;
    tip.hidden = false;
    tip.innerHTML = '<strong>' + esc(pe.name) + '</strong>'
      + '<span class="lifelines-tip-meta">' + esc(lifespan(pe))
      + ' · ' + esc(confLabel(pe.conf)) + ' (' + esc(pe.conf) + ')</span>';
    placeTip(ev);
  }

  function placeTip(ev) {
    if (!tip || tip.hidden) return;
    const box = root.getBoundingClientRect();
    const left = Math.min(box.width - 12, Math.max(8, ev.clientX - box.left + 12));
    const top = Math.max(8, ev.clientY - box.top - 48);
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }

  function hideTip() {
    if (tip) tip.hidden = true;
  }

  sideTabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      side = btn.dataset.side || 'combined';
      sideTabs.forEach((b) => b.setAttribute('aria-selected', b === btn ? 'true' : 'false'));
      render();
    });
  });

  window.addEventListener('resize', () => {
    clearTimeout(render._t);
    render._t = setTimeout(render, 120);
  });

  render();
})();
