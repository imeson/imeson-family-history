(function () {
  'use strict';
  var KEY = 'fh-text-size';
  var STEPS = [1, 1.25, 1.5];
  var LABELS = { '1': 'Default', '1.25': 'Large', '1.5': 'Larger' };

  function current() {
    var raw = getComputedStyle(document.documentElement).getPropertyValue('--text-scale').trim();
    var n = parseFloat(raw);
    return STEPS.indexOf(n) >= 0 ? n : 1;
  }

  function apply(scale, announce) {
    scale = STEPS.reduce(function (best, s) {
      return Math.abs(s - scale) < Math.abs(best - scale) ? s : best;
    }, STEPS[0]);
    document.documentElement.style.setProperty('--text-scale', String(scale));
    document.documentElement.setAttribute('data-text-size', String(scale));
    try { localStorage.setItem(KEY, String(scale)); } catch (e) {}
    var status = document.getElementById('text-size-status');
    if (status) status.textContent = LABELS[String(scale)] || (Math.round(scale * 100) + '%');
    var smaller = document.getElementById('text-smaller');
    var larger = document.getElementById('text-larger');
    if (smaller) smaller.disabled = scale <= STEPS[0];
    if (larger) larger.disabled = scale >= STEPS[STEPS.length - 1];
    if (announce) {
      var live = document.getElementById('text-size-live');
      if (live) live.textContent = 'Text size ' + (LABELS[String(scale)] || scale);
    }
    try { window.dispatchEvent(new CustomEvent('fh-text-size', { detail: { scale: scale } })); } catch (e) {}
  }

  function step(dir) {
    var i = STEPS.indexOf(current());
    if (i < 0) i = 0;
    apply(STEPS[Math.max(0, Math.min(STEPS.length - 1, i + dir))], true);
  }

  function boot() {
    var saved = null;
    try { saved = localStorage.getItem(KEY); } catch (e) {}
    apply(saved ? parseFloat(saved) : current(), false);
    var smaller = document.getElementById('text-smaller');
    var larger = document.getElementById('text-larger');
    if (smaller) smaller.addEventListener('click', function () { step(-1); });
    if (larger) larger.addEventListener('click', function () { step(1); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
