// Small HTML helpers shared by the page builder and the themes.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const linkify = t => esc(t).replace(/(https?:\/\/[^\s<)]+)/g, '<a href="$1" rel="noopener">$1</a>');

export const CONFTXT = { C: 'Confirmed', P: 'Probable', U: 'Unproven' };
export const CONFMEANS = {
  C: 'Two or more independent sources agree, or an official record plus an obituary.',
  P: 'One compiled tree, or a strong circumstantial match.',
  U: 'Family-provided only, or a weak or conflicting source.',
};
export const badge = c => c ? '<span class="conf conf-' + esc(c) + '" title="' + esc(CONFTXT[c]) + '">' + esc(c) + '</span>' : '';
