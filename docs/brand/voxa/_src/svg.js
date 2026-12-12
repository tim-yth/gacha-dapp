'use strict';
// SVG document helpers shared by all directions.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function doc(w, h, body, title) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">\n` +
    `<title>${esc(title)}</title>\n${body}\n</svg>\n`;
}
const path = (d, fill, extra = '') => `  <path${extra ? ' ' + extra : ''} fill="${fill}" d="${d}"/>`;
const bg = (w, h, fill) => `  <rect id="bg" width="${w}" height="${h}" fill="${fill}"/>`;
module.exports = { doc, path, bg, esc };
