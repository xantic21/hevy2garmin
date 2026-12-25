// xantform · text probe for web surfaces (rules T-1, T-4 to T-7, A-3 and L-5 of ../UI_STANDARD.md).
// Canonical copy: xantic21/henning-hub, docs/brand/xantform/ui/text-probe.js. A product copies this file unchanged into its
// browser suite. No network, no dependency, no change to the page except scrolling in covered().
//
//   await page.evaluate(source)                      load it (works with a strict CSP, unlike a script tag)
//   await page.evaluate(() => xfText.check())        [{rule, text, where, detail}], empty when the page conforms
//   await page.evaluate(() => xfText.sizes())        {path: {size, text}}; take it at 100 % and at 150 or 200 %
//   await page.evaluate(([a, b, f]) => xfText.growth(a, b, f), [at100, at200, 2])
//   await page.evaluate(() => xfText.covered())      text that a fixed bar hides even at the end of the page
//   xfText.fixtures                                  pages with one deliberate error each; every suite runs them once:
//                                                    the named rule must be reported, "ok" pages must report nothing
//
// Text that a person or another service wrote may break inside a very long word. Its element carries data-outside-text.
// Not seen, so look at the picture:
// - boxes drawn by ::before or ::after, by a neighbor in the same grid cell, by filter: drop-shadow() or by border-image, table
//   rows, and SVG text on an SVG shape
// - text placed with position absolute, relative or sticky over a box further out
// - text of ::before, ::after and textareas, and closed dialogs or details (open them first).
// Reported although it can look right, so build it the other way: a label inside the fill of a progress bar (put it beside the
// fill), a row whose background ends inside a scrolling strip (width: max-content), a badge moved over the edge by a transform
// or a negative margin (use position), and a heading wider than its section that has only a divider line.
(() => {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'OPTION', 'OPTGROUP', 'TEXTAREA', 'TITLE', 'DESC', 'METADATA', 'DEFS']);
  const INLINE = /^(inline|contents|ruby)/;
  const LONE = /^[·•|/,;.:!?…)\]»”’“–—-]+$/;
  const css = (e) => getComputedStyle(e);
  const shown = (e) => e.checkVisibility({opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: false});
  const parent = (e) => e.parentElement || (e.getRootNode() instanceof ShadowRoot ? e.getRootNode().host : null);
  const path = (e) => {
    const out = [];
    for (let n = e; n && n !== document.documentElement; n = parent(n)) {
      if (n.id) { out.unshift(`#${n.id}`); break; }
      out.unshift(`${n.localName}:${n.parentNode ? [...n.parentNode.children].indexOf(n) + 1 : 1}`);
    }
    return out.join('>');
  };
  // Only for screen readers: a box of at most 2 px, or clipped away.
  const readerOnly = (e) => {
    for (let n = e; n && n !== document.body; n = parent(n)) {
      const s = css(n), r = n.getBoundingClientRect();
      if (s.position === 'absolute' && s.overflow !== 'visible' && r.width <= 2 && r.height <= 2) return true;
      if (/inset\((50|100)%/.test(s.clipPath) || /rect\((0|1)px,? (0|1)px,? (0|1)px,? (0|1)px\)/.test(s.clip)) return true;
    }
    return false;
  };

  // A flow is a run of inline text without a block border or a forced line break: words may span several elements.
  function flows() {
    const all = [];
    let cur = [];
    const flush = () => { if (cur.some((c) => c.ch.trim())) all.push(cur); cur = []; };
    const walk = (node) => {
      for (const c of node.childNodes) {
        if (c.nodeType === 3) {
          const p = c.parentElement || c.getRootNode().host;
          [...c.data].reduce((i, ch) => { cur.push({ch, node: c, i, el: p}); return i + ch.length; }, 0);
        } else if (c.nodeType === 1 && !SKIP.has(c.tagName.toUpperCase())) {
          if (c.tagName === 'BR') { flush(); continue; }
          if (c.tagName === 'WBR') { cur.push({ch: '', wbr: true, el: c.parentElement}); continue; }
          if (!shown(c) && css(c).display !== 'contents') continue;
          const inline = INLINE.test(css(c).display) && !/^inline-/.test(css(c).display) && css(c).position !== 'absolute' && css(c).position !== 'fixed';
          if (!inline) flush();
          walk(c.shadowRoot || c);
          if (!inline) flush();
        }
      }
    };
    walk(document.body);
    flush();
    return all;
  }

  function words() {
    const out = [];
    flows().forEach((flow, id) => {
      let w = [];
      const done = () => {
        const chars = w.filter((c) => c.node);
        if (chars.length && shown(chars[0].el) && !readerOnly(chars[0].el)) {
          const text = chars.map((c) => c.ch).join('');
          out.push({id, chars, text, el: chars[0].el, wbr: w.slice(1, -1).some((c) => c.wbr), r: box(chars)});
        }
        w = [];
      };
      for (const c of flow) (c.node && /\s/.test(c.ch)) ? done() : w.push(c);
      done();
    });
    return out.filter((w) => w.r && w.r.width > 0);
  }
  const rects = (chars) => {
    const out = [];
    for (let i = 0; i < chars.length;) {
      let j = i;
      while (j + 1 < chars.length && chars[j + 1].node === chars[i].node) j++;
      const range = document.createRange();
      range.setStart(chars[i].node, chars[i].i);
      range.setEnd(chars[j].node, chars[j].i + chars[j].ch.length);
      out.push(...[...range.getClientRects()].filter((r) => r.width > 0.1));
      i = j + 1;
    }
    return out;
  };
  const box = (chars) => {
    const rs = rects(chars);
    if (!rs.length) return null;
    const left = Math.min(...rs.map((r) => r.left)), right = Math.max(...rs.map((r) => r.right));
    const top = Math.min(...rs.map((r) => r.top)), bottom = Math.max(...rs.map((r) => r.bottom));
    return {left, right, top, bottom, width: right - left, height: bottom - top};
  };
  // Two rectangles of one word on two lines: the second starts lower and does not continue to the right of the first.
  const broken = (chars) => rects(chars).some((r, i, a) => i && r.top >= a[i - 1].top + 0.5 * Math.min(r.height, a[i - 1].height) && r.left < a[i - 1].right - 1);

  // Two words lie on top of each other when a line of one does: the box around a word on two lines also holds what stands beside it.
  const meet = (a, b) => rects(a.chars).some((p) => rects(b.chars).some((q) => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2
    && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 0.3 * Math.min(p.height, q.height)));

  // Boxes that hide what lies outside them, seen from an element, with the axis they hide.
  function clips(el) {
    const out = [];
    let need = false;
    let x = true, y = true;
    for (let n = el; n && n !== document.documentElement; n = parent(n)) {
      const s = css(n);
      const holds = !need || s.position !== 'static' || s.transform !== 'none';
      if (holds && n !== document.body) {
        const r = n.getBoundingClientRect();
        if (/hidden|clip/.test(s.overflowX) && x) out.push({n, axis: 'x', a: r.left, b: r.right});
        if (/hidden|clip/.test(s.overflowY) && y) out.push({n, axis: 'y', a: r.top, b: r.bottom});
        if (/auto|scroll/.test(s.overflowX)) x = false;
        if (/auto|scroll/.test(s.overflowY)) y = false;
      }
      if (s.position === 'fixed') return {out, x, fixed: true};
      if (holds) need = s.position === 'absolute';
    }
    return {out, x, fixed: false};
  }
  // The drawn boxes around a text (a button, a card, a chip): blocks with a border, a background, a shadow or an outline of
  // their own. An opaque background in the color of what lies under it is not visible. A table row is no box, because a cell
  // over several rows is higher than its first row. Text that is placed freely or moved from its place, drawn in SVG or held by
  // a scrolling area has no box either.
  const paint = (c) => !!c && c !== 'transparent' && !/^rgba\(.*, 0\)$|\/ 0%?\)$/.test(c);
  const under = (el) => {
    for (let n = parent(el); n; n = parent(n)) { const s = css(n); if (s.backgroundImage !== 'none') return ''; if (paint(s.backgroundColor)) return s.backgroundColor; }
    return 'rgb(255, 255, 255)';
  };
  const line = (s, k) => parseFloat(s[`${k}Width`]) > 0 && s[`${k}Style`] !== 'none' && paint(s[`${k}Color`]);
  const visible = (n, s) => s.backgroundImage !== 'none' || (paint(s.backgroundColor) && (/^rgba\(|\//.test(s.backgroundColor) || s.backgroundColor !== under(n)))
    || ['borderTop', 'borderRight', 'borderBottom', 'borderLeft', 'outline'].some((k) => line(s, k))
    || (s.boxShadow !== 'none' && s.boxShadow.split(/,(?![^(]*\))/).some((x) => paint(x.match(/(rgba?|color|oklch|oklab|lab|lch)\([^)]*\)/)?.[0])));
  const drawn = (el) => {
    const out = [];
    for (let n = el; n && n !== document.body && n !== document.documentElement; n = parent(n)) {
      const s = css(n);
      if (n instanceof SVGElement || /auto|scroll/.test(s.overflowX + s.overflowY)) break;
      if (!/^(contents|table-row)$/.test(s.display) && (!INLINE.test(s.display) || /^inline-/.test(s.display)) && visible(n, s)) out.push(n);
      if (/absolute|fixed|sticky/.test(s.position) || (s.position === 'relative' && ['top', 'right', 'bottom', 'left'].some((k) => parseFloat(s[k])))) break;
    }
    return out;
  };
  const scale = (el) => {
    if (el.ownerSVGElement) { const m = el.getScreenCTM(); return m ? Math.hypot(m.c, m.d) : 1; }
    let k = 1;
    for (let n = el; n; n = parent(n)) {
      const s = css(n);
      if (s.transform !== 'none') { const m = new DOMMatrix(s.transform); k *= Math.hypot(m.c, m.d) || 1; }
      if (s.scale !== 'none') { const v = s.scale.split(' '); k *= parseFloat(v[1] ?? v[0]) || 1; }
      if (parseFloat(s.zoom) > 0) k *= parseFloat(s.zoom);
    }
    return k;
  };
  const effective = (el) => parseFloat(css(el).fontSize) * scale(el);
  // How far up and down the letters themselves reach, without the room that the font keeps above and below them.
  const pen = document.createElement('canvas').getContext('2d');
  const ink = (el, text, rs) => {
    const s = css(el);
    pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const m = pen.measureText(s.textTransform === 'uppercase' ? text.toUpperCase() : text), up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent;
    const room = (r, k) => r.height * k / (up + down);
    return {top: Math.min(...rs.map((r) => r.top + room(r, up - m.actualBoundingBoxAscent))), bottom: Math.max(...rs.map((r) => r.bottom - room(r, down - m.actualBoundingBoxDescent)))};
  };

  function check({smallest = 12} = {}) {
    const found = [];
    const seen = new Set();
    const add = (rule, w, detail) => {
      const key = `${rule}|${path(w.el)}|${w.text}`;
      if (!seen.has(key)) { seen.add(key); found.push({rule, text: w.text, where: path(w.el), detail}); }
    };
    const list = words();
    const inside = new Map();
    for (const w of list) {
      const own = !w.el.closest('[data-outside-text]');
      const s = css(w.el);
      if (own) {
        if (/\u00ad|\u200b/.test(w.text) || w.wbr) add('break-mark', w, 'soft hyphen, zero-width space or <wbr> inside a word');
        if (s.hyphens === 'auto' || s.webkitHyphens === 'auto') add('hyphens-auto', w, 'hyphens: auto');
        // A line may end after a hyphen or a slash that belongs to the spelling; each part itself stays whole.
        let part = [];
        for (const c of [...w.chars, null]) {
          if (c) part.push(c);
          if (!c || /[-\u2010\u2013\u2014/]/.test(c.ch)) { if (part.length > 1 && broken(part)) { add('split', w, part.map((p) => p.ch).join('')); } part = []; }
        }
      }
      const c = clips(w.el);
      const hidden = [];
      for (const k of c.out) {
        const [a, b, h] = k.axis === 'x' ? [w.r.left, w.r.right, 1] : [w.r.top, w.r.bottom, 0.25 * w.r.height];
        if (a < k.a - h || b > k.b + h) hidden.push(b <= k.a || a >= k.b ? 'all' : 'part');
      }
      if (c.x && (w.r.right > innerWidth + 1 || w.r.left < -1)) hidden.push(w.r.left >= innerWidth || w.r.right <= 0 ? 'all' : 'part');
      w.hidden = hidden.includes('all') ? 'all' : hidden.length ? 'part' : '';
      if (!w.hidden) inside.set(w.id, true);
      // A word can span several elements, each with its own place.
      for (const el of w.hidden ? [] : new Set(w.chars.map((k) => k.el))) {
        const chars = w.chars.filter((k) => k.el === el), rs = rects(chars), boxes = rs.length ? drawn(el) : [];
        if (!boxes.length) continue;
        const left = Math.min(...rs.map((r) => r.left)), right = Math.max(...rs.map((r) => r.right)), {top, bottom} = ink(el, chars.map((k) => k.ch).join(''), rs);
        const over = boxes.map((n) => { const b = n.getBoundingClientRect(); return {n, x: Math.max(b.left - left, right - b.right), y: Math.max(b.top - top, bottom - b.bottom)}; })
          .find(({x, y}) => x > 1 || y > 1);
        if (over) add('edge', w, `${Math.ceil(over.x > 1 ? over.x : over.y)} px over the ${over.x > 1 ? 'side' : 'top or bottom'} of ${path(over.n)}`);
      }
      const size = effective(w.el);
      if (size < smallest - 0.05) add('small', w, `${size.toFixed(1)} px`);
      if (w.el.closest('h1,h2,h3,h4,h5,h6,[role=heading]')) {
        const lh = parseFloat(s.lineHeight) / parseFloat(s.fontSize);
        if (lh < 1.195) add('leading', w, `line height ${lh.toFixed(2)}`);
      }
    }
    // In a flex or grid row, a bold label and the text after it are separate boxes: a separator between them can open a line too.
    // A dash there is a value or a minus sign and does not count.
    const row = (e) => { for (let n = e; n; n = parent(n)) if (/flex|grid/.test(css(n).display)) return n; return null; };
    const apart = (p, w) => /^[·•|/,;:]+$/.test(w.text) && !!row(w.el)?.contains(p.el);
    // A dot, dash, slash or closing mark stays with the word before it and never opens a line. Only the last line of that word
    // counts, and a line that the author ended in preformatted text is no wrap.
    list.forEach((w, i) => {
      const p = list[i - 1];
      if (!p || !(p.id === w.id || apart(p, w)) || w.hidden || !LONE.test(w.text) || w.el.closest('[data-outside-text]')) return;
      const from = p.chars.at(-1), to = w.chars[0], last = rects(p.chars).at(-1);
      if (from.node === to.node && /^(pre|break-spaces)/.test(css(w.el).whiteSpace) && from.node.data.slice(from.i, to.i).includes('\n')) return;
      if (w.r.top >= last.top + 0.5 * last.height && w.r.left < last.right) add('lone-mark', w, `after "${p.text}"`);
    });
    // Text outside its box counts when it is partly visible, or when other words of the same line of text are visible.
    for (const w of list) if (w.hidden === 'part' || (w.hidden === 'all' && inside.has(w.id))) add('cut', w, w.hidden === 'part' ? 'partly hidden' : 'hidden after visible words');
    for (const e of document.querySelectorAll('body *')) {
      if (!shown(e)) continue;
      const s = css(e);
      // Only form fields carry their text in value; for <li>, <progress> and <meter> it is a number.
      const picked = e.tagName === 'SELECT' ? (e.selectedOptions[0]?.label ?? '') : '';
      const w = {el: e, text: (picked || (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) ? e.value : e.textContent)).trim().slice(0, 60)};
      if (!w.text && !e.placeholder) continue;
      if (s.appearance === 'base-select' && !/nowrap|pre$/.test(s.whiteSpace)) {
        // A closed selection that may wrap shows its value on several lines: it has to fit its box as a whole.
        if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1) add('cut', w, `needs ${e.scrollWidth} x ${e.scrollHeight} px, has ${e.clientWidth} x ${e.clientHeight}`);
      } else if (e.tagName === 'SELECT' || (e.tagName === 'INPUT' && !/^(checkbox|radio|range|color|file|hidden|image|date|time|month|week|datetime-local)$/.test(e.type))) {
        const g = document.createElement('canvas').getContext('2d');
        g.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        const text = e.tagName === 'SELECT' ? picked : (e.type === 'password' ? '' : e.value || e.placeholder);
        const room = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
        if (text && g.measureText(text).width > room + 1) add('cut', {el: e, text}, `needs ${Math.ceil(g.measureText(text).width)} px, has ${Math.floor(room)}`);
      } else if (s.textOverflow === 'ellipsis' && /hidden|clip/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1) add('cut', w, 'ellipsis');
      else if (s.webkitLineClamp !== 'none' && e.scrollHeight > e.clientHeight + 2) add('cut', w, 'line clamp');
    }
    if (document.scrollingElement.scrollWidth > innerWidth + 1) add('sideways', {el: document.body, text: ''}, `${document.scrollingElement.scrollWidth} px in ${innerWidth} px`);
    // Two texts on top of each other. Fixed bars are the matter of covered().
    const flat = list.filter((w) => !w.hidden && !floating(w.el)).sort((a, b) => a.r.top - b.r.top);
    flat.forEach((a, i) => {
      for (let j = i + 1; j < flat.length && flat[j].r.top < a.r.bottom; j++) {
        const b = flat[j];
        if (a.id !== b.id && Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 2 && meet(a, b)) add('overlap', a, `with "${b.text}"`);
      }
    });
    for (const b of bars()) if (b.share > 0.25 + 0.005) add('bar', {el: b.el, text: ''}, `fixed bar takes ${(100 * b.share).toFixed(0)} % of the height`);
    return found;
  }
  const floating = (el) => { for (let n = el; n; n = parent(n)) if (/fixed|sticky/.test(css(n).position)) return n; return null; };
  // Fixed or sticky bars at the lower or upper edge that are at least half as wide as the window. An open dialog is not a bar,
  // and neither is the backdrop that holds it.
  const DIALOG = 'dialog,[role=dialog],[role=alertdialog],[aria-modal=true]';
  const bars = () => [...document.querySelectorAll('body *')].filter((e) => shown(e) && /fixed|sticky/.test(css(e).position) && !e.closest(DIALOG) && ![...e.querySelectorAll(DIALOG)].some(shown))
    .map((el) => ({el, r: el.getBoundingClientRect()})).filter(({r}) => r.width >= innerWidth / 2 && r.height > 0 && r.top < innerHeight && r.bottom > 0 && (r.top <= 1 || r.bottom >= innerHeight - 24))
    .map(({el, r}) => ({el, r, share: (Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / innerHeight}));

  function covered() {
    const found = [];
    const before = scrollY;
    for (const [y, lower] of [[document.scrollingElement.scrollHeight, true], [0, false]]) {
      scrollTo({top: y, behavior: 'instant'});
      const at = bars().filter((b) => (lower ? b.r.bottom >= innerHeight - 24 && b.r.top > 1 : b.r.top <= 1));
      if (at.length) for (const w of words()) if (!floating(w.el)) for (const b of at) {
        const h = Math.min(w.r.bottom, b.r.bottom) - Math.max(w.r.top, b.r.top);
        if (h > 0.25 * w.r.height && w.r.right > b.r.left && w.r.left < b.r.right && w.r.top < innerHeight && w.r.bottom > 0) found.push({rule: 'covered', text: w.text, where: path(w.el), detail: `under ${path(b.el)}`});
      }
    }
    scrollTo({top: before, behavior: 'instant'});
    return found;
  }
  function sizes() {
    const out = {};
    for (const w of words()) out[path(w.el)] ??= {size: +effective(w.el).toFixed(2), text: w.text.slice(0, 40)};
    return out;
  }
  // Every text that both pictures show must have grown by the full factor (2 % tolerance for rounding).
  const growth = (small, large, factor) => Object.keys(small).filter((k) => large[k] && large[k].size < small[k].size * factor * 0.98)
    .map((k) => ({rule: 'growth', text: small[k].text, where: k, detail: `${small[k].size} -> ${large[k].size} px, expected ${(small[k].size * factor).toFixed(1)}`}));

  const page = (body, style = '') => `<!doctype html><html lang="de"><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font:1rem/1.5 sans-serif}h1{font-size:1.5rem;line-height:1.25;margin:0}button,select{font:inherit}${style}</style><body>${body}`;
  const fixtures = [
    {name: 'whole words wrap', rule: 'ok', html: page('<h1>Plan der Woche</h1><p style="width:120px">Alle Kurse und Tests stehen im Plan der Woche. Garmin-Daten und Schlaf-Werte auch.</p><button>Daten sichern</button>')},
    {name: 'lists, gauges and bound marks', rule: 'ok', html: page('<ul><li>Alle Kurse</li></ul><ol start="3"><li value="7">Alle Tests</li></ol><progress value="3" max="9">3</progress><meter value="0.4">4</meter><p style="width:110px">Heute frei\u00a0· Morgen Lauf\u00a0– dann Pause</p>')},
    {name: 'mark behind a word on two lines, marks in preformatted and outside text', rule: 'ok', html: page('<p style="width:110px">Latte-Art-Training · Mahlgrad</p><pre>Rezept\n- Mahlgrad\n– Menge</pre><p data-outside-text style="width:72px">Heute frei · Morgen Lauf</p>')},
    {name: 'values and markers in flex and grid rows', rule: 'ok', html: page('<div style="display:grid;width:150px"><span>Puls</span><span>–</span></div><div style="display:flex"><span>·</span><span>Kurs</span></div><div style="display:flex;width:300px"><strong>Vorschau</strong>\u00a0· Beispiele</div>')},
    {name: 'closed selection on several lines, word on two lines beside a badge', rule: 'ok', html: page('<select style="appearance:base-select;white-space:normal;width:150px"><option>Automatische Auswahl der Einheit</option></select><p style="width:150px"><span style="display:inline-block">Modus</span> Nur-Lesen-Betrieb</p>')},
    {name: 'closed selection too narrow for its longest word', rule: 'cut', html: page('<select style="appearance:base-select;white-space:normal;width:80px"><option>Automatische Auswahl der Einheit</option></select>')},
    {name: 'mark alone after a word on two lines', rule: 'lone-mark', html: page('<p style="width:min-content">Ist-Zubereitung · Lauf</p>')},
    {name: 'mark alone at the start of a line', rule: 'lone-mark', html: page('<p style="width:min-content">Heute\u00a0frei · Morgen Lauf</p>')},
    {name: 'separator between two boxes of a flex row', rule: 'lone-mark', html: page('<div style="display:flex;flex-wrap:wrap;width:150px"><strong>Vorschau</strong>\u00a0· Beispiele ohne echte Daten</div>')},
    {name: 'long word broken by the browser', rule: 'split', html: page('<p style="width:90px;overflow-wrap:anywhere">Datensicherungseinstellungen</p>')},
    {name: 'word broken across two elements', rule: 'split', html: page('<p style="width:90px;word-break:break-all">Wochen<b>uebersicht</b></p>')},
    {name: 'soft hyphen', rule: 'break-mark', html: page('<p>Kurs\u00adbibliothek</p>')},
    {name: 'wbr inside a word', rule: 'break-mark', html: page('<p>Kurs<wbr>bibliothek</p>')},
    {name: 'automatic hyphenation', rule: 'hyphens-auto', html: page('<p style="hyphens:auto">Plan</p>')},
    {name: 'ellipsis', rule: 'cut', html: page('<p style="width:90px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Gespeicherter Stand von heute</p>')},
    {name: 'line clamp', rule: 'cut', html: page('<p style="width:90px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;overflow:hidden">Stand von heute Morgen</p>')},
    {name: 'label larger than its box', rule: 'cut', html: page('<nav style="width:60px;overflow:hidden"><a>Diagnostik</a></nav>')},
    {name: 'selected value larger than the field', rule: 'cut', html: page('<select style="width:70px"><option>Automatische Auswahl</option></select>')},
    {name: 'selected label without a value larger than the field', rule: 'cut', html: page('<select style="width:70px"><option value="">Automatische Auswahl</option></select>')},
    {name: 'page wider than the window', rule: 'sideways', html: page('<p style="white-space:nowrap;width:2000px">Eine Zeile</p>')},
    {name: 'one line of a word on two lines under another text', rule: 'overlap', html: page('<p style="width:100px;margin:0">Heute Nur-Lesen-Betrieb</p><p style="margin:-20px 0 0">Morgen Lauf</p>')},
    {name: 'text over the edge of its button', rule: 'edge', html: page('<button style="width:60px;padding:0;margin:0 100px">Datensicherung</button>')},
    {name: 'text over the edge of its card', rule: 'edge', html: page('<div style="width:90px;border:1px solid #888"><p>Datensicherungseinstellungen</p></div>')},
    {name: 'long text in a scrolling card, badge on the corner of a card', rule: 'ok', html: page('<div style="width:90px;overflow:auto;border:1px solid #888"><p>Datensicherungseinstellungen</p></div><div style="position:relative;width:90px;height:60px;background:#eee"><b style="position:absolute;left:70px">Neu dabei</b></div>')},
    {name: 'text over the side of a black button', rule: 'edge', html: page('<button style="width:60px;padding:0;margin:0 100px;border:0;background:#000;color:#fff">Datensicherung</button>')},
    {name: 'two lines in a button of fixed height', rule: 'edge', html: page('<button style="width:200px;height:44px;margin:60px;padding:0;background:#ddd;font-size:2rem;line-height:1.2">Daten jetzt sichern</button>')},
    {name: 'only the tails of the letters hang over a card', rule: 'edge', html: page('<div style="width:300px;height:50px;padding-top:16px;margin:40px 20px;background:#ddd;font-size:2rem;line-height:38px">Tagesplanung</div>')},
    {name: 'letters over the upper edge of a card', rule: 'edge', html: page('<div style="width:300px;margin:60px 20px;background:#ddd"><p style="margin:0;transform:translateY(-12px)">Tagesplanung</p></div>')},
    {name: 'sign that fills its round badge, tight capitals', rule: 'ok', html: page('<b style="display:inline-block;width:32px;height:32px;line-height:32px;margin:20px;text-align:center;border-radius:50%;background:#ddd;font-size:2rem">!</b><p style="line-height:.8;background:#eee;text-transform:uppercase">Tagesplan</p>')},
    {name: 'text over a button that has only an outline', rule: 'edge', html: page('<button style="width:60px;padding:0;margin:0 100px;border:0;background:none;outline:1px solid #888">Datensicherung</button>')},
    {name: 'text over a clear card on a clear area of the same color', rule: 'edge', html: page('<section style="background:rgba(0,0,0,.08);padding:20px"><div style="width:90px;background:rgba(0,0,0,.08)">Datensicherungseinstellungen</div></section>')},
    {name: 'cell over two rows of a striped table, box with a clear shadow', rule: 'ok', html: page('<table><tr style="background:#eee"><td rowspan="2">Montag</td><td>Lauf</td></tr><tr><td>Kraft</td></tr></table><p style="width:60px;box-shadow:0 0 4px rgba(0,0,0,0)">Datensicherung</p>')},
    {name: 'chip that is wider than its card', rule: 'edge', html: page('<div style="width:90px;box-shadow:0 0 0 1px #888"><span style="display:inline-block;background:#fc0">Datensicherungseinstellungen</span></div>')},
    {name: 'tight line, moved badge, frame in the color of the page, label drawn in SVG', rule: 'ok', html: page('<button style="line-height:1;padding:0;border:0;background:#000;color:#fff">Daten sichern</button><p style="width:80px;background:#eee">Post<b style="position:relative;left:50px">12</b></p><main style="background:#fff;width:200px;margin:0 60px"><h2 style="margin:0 -40px">Plan der Woche und mehr</h2></main><div style="width:90px;border:1px solid #888"><svg width="300" height="40" style="overflow:visible"><foreignObject width="300" height="40"><p style="margin:0">Datensicherungseinstellungen</p></foreignObject></svg></div>')},
    {name: 'text over the left side of a card with a gradient', rule: 'edge', html: page('<p style="margin:0 90px;width:120px;background:linear-gradient(#eee,#ddd);text-indent:-40px">Heute frei</p>')},
    {name: 'slides outside the picture, text in SVG', rule: 'ok', html: page('<div style="overflow:hidden;width:200px"><div style="display:flex;background:#eee"><p style="flex:0 0 200px;margin:0">Kurs eins</p><p style="flex:0 0 200px;margin:0">Kurs zwei</p></div></div><div style="width:90px;height:42px;border:1px solid #888"><svg width="300" height="40" style="overflow:visible"><text x="0" y="20">Datensicherungseinstellungen</text></svg></div>')},
    {name: 'texts on top of each other', rule: 'overlap', html: page('<p style="margin:0">Heute frei</p><p style="margin:-20px 0 0">Morgen Lauf</p>')},
    {name: 'text shrunk by a transform', rule: 'small', html: page('<nav style="transform:scale(.7)"><a>Start</a></nav>')},
    {name: 'tight heading', rule: 'leading', html: page('<h1 style="line-height:1.1">Plan der Woche</h1>')},
    {name: 'open dialog in its backdrop', rule: 'ok', html: page('<p>Inhalt</p><div style="position:fixed;inset:0;background:#0008"><div role="dialog" aria-modal="true" style="margin:120px 20px;background:#fff">Sicherung</div></div>')},
    {name: 'high bar that keeps a closed dialog', rule: 'bar', html: page('<p>Inhalt</p><nav style="position:fixed;inset:auto 0 0;height:40vh;background:#fff">Start<div role="dialog" hidden>Sicherung</div></nav>')},
    {name: 'bar that takes the window', rule: 'bar', html: page('<p>Inhalt</p><nav style="position:fixed;inset:auto 0 0;height:40vh;background:#fff">Start</nav>')},
    {name: 'content under a bar', rule: 'covered', html: page('<main style="height:1500px;position:relative"><p style="position:absolute;bottom:0;margin:0">Letzter Eintrag</p></main><nav style="position:fixed;inset:auto 0 0;height:56px;background:#fff">Start</nav>')},
    {name: 'title capped before it has grown', rule: 'growth', html: page('<h1>Plan</h1>', 'h1{font-size:min(1.5rem,30px)}')},
    {name: 'text in fixed pixels', rule: 'growth', html: page('<p style="font-size:16px">Plan</p>')},
  ];
  globalThis.xfText = {check, sizes, growth, covered, fixtures};
})();
