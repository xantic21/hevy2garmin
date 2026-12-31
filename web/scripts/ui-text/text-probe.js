// xantform · text and control probe for web surfaces (rules T-1 to T-7, A-3, A-4, L-1, L-5, L-7 and L-12 of ../UI_STANDARD.md).
// Canonical copy: xantic21/henning-hub, docs/brand/xantform/ui/text-probe.js. A product copies this file unchanged into its
// browser suite. No network, no dependency, no change to the page except scrolling in covered().
//
//   await page.evaluate(source)                      load it (works with a strict CSP, unlike a script tag)
//   await page.evaluate(() => xfText.check())        [{rule, text, where, detail}], empty when the page conforms
//   await page.evaluate(() => xfText.sizes())        {path: {size, text}}; take it at 100 % and at 150 or 200 %
//   await page.evaluate(([a, b, f]) => xfText.growth(a, b, f), [at100, at200, 2])
//   await page.evaluate(() => xfText.covered())      text that a fixed bar hides even at the end of the page
//   await page.evaluate(() => xfText.font())         the shared font: its file is loaded and is the shared one, every own text and
//                                                    control uses it, every own character is in it (T-3), and only the weights
//                                                    400, 500 and 600 are drawn, a title in 600 (T-2); call it after
//                                                    document.fonts.ready, not in a run with another font on purpose
//   xfText.fixtures                                  pages with one deliberate error each; every suite runs them once:
//                                                    the named rule must be reported, "ok" pages must report nothing
//   xfText.fontFixtures(url)                         the same for font(); url is the font file of the product as a data: address; count
//                                                    is the exact number of findings, where one is named
//
// Text that a person or another service wrote may break inside a very long word. Its element carries data-outside-text.
// Controls are compared in groups: a tablist, a radiogroup, a group or fieldset of options, the drawn tiles of a navigation, a bar
// at the bottom, and the steps around aria-current=step. Lists and wrappers in between do not matter. Only a
// role=group or a fieldset with data-free-wrap (a list of filter chips) may end with a row that is not full.
// Not seen, so look at the picture:
// - boxes drawn by ::before or ::after, by a neighbor in the same grid cell, by filter: drop-shadow() or by border-image, table
//   rows, and SVG text on an SVG shape
// - text placed with position absolute, relative or sticky over a box further out
// - text of ::before, ::after and textareas, and closed dialogs or details (open them first). font() reads ::before, ::after, list
//   marks, placeholders, options and buttons made of an input; what stands in a field counts as a text from outside
// - for font(): text in a canvas or in a picture, italic text, whether a text that is no title has the weight of its role (400 for
//   sentences, 500 for labels, 600 for buttons), a title beside a larger text in the same heading (only the largest one counts), a file that comes too late for font-display: optional, own marks inside data-outside-text, the symbols of an own @counter-style, and ::before, ::after and controls
//   in shadow DOM or on an element with display: contents
// - controls in tables and in shadow DOM, a choice without one of the roles above, the distance to a control in another
//   container, fields that stand 48 px or more apart, and a button beside the label instead of the field
// - the width of options that do not share one track (single buttons may have their own width)
// - where the text stands in an option with a symbol, whether an option can be told from its neighbor by eye, and a status step that
//   looks like a button
// - the color and the place of an arrow drawn over a select, whether it is an open arrow, and whether all pages of a product use the
//   same one (only the selects of one page are compared)
// - whether the same control (switch, main button, navigation) looks the same on every page of a product
// - a numbered mark in the middle of a text (it can be a separator there), a step without text, and a step that a script makes
//   pressable without a role, onclick or tabindex
// - a value and its unit in two boxes, and units and counted words that the lists UNIT and COUNTED do not hold
// - ranges on two lines that have no unit ("RPE 6 – 7"), that follow a numbered label ("Tag 3 – 5 Tage"), falling numbers, ranges with
//   signs or different decimals, "3– 5 km", "26./27. Dezember", and English ranges of days or of times with AM and PM
// - steps outside a list that stand below each other in boxes of their own or are of different kinds, buttons beside a current step
//   that is only text (use a list), and a group that wraps only through a min-width of its options
// - a wrap that fills its rows although one row fits: 2 and 2, 1 and 1, five or more options, steps, and a group in a grid parent (a
//   list of options in one column is allowed)
// - options without a surface of their own when the group itself is a card, a button in a nav beside a field outside it, a distance
//   of only 4 px in a grid of seven columns that is no calendar, and the marks "›" and "➜" at the start of a line.
// Reported although it can look right, so build it the other way: a numbered label that the list NUMBERED does not hold, before a
// dash and a higher number with a unit (use a comma or a middle dot), two times, years or values with one unit around a dash that
// are no range, a list of German months with numbers ("April 12, Mai 9"), a label inside the fill of a progress bar (put it beside
// the fill), a row whose background ends inside a scrolling strip (width: max-content), a badge moved over the edge by a transform
// or a negative margin (use position), a heading wider than its section that has only a divider line, and two small buttons above
// each other beside one high field (put them on its two sides).
(() => {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'OPTION', 'OPTGROUP', 'TEXTAREA', 'TITLE', 'DESC', 'METADATA', 'DEFS']);
  const INLINE = /^(inline|contents|ruby)/;
  const LONE = /^[·•|/,;.:!?…)\]»”’“–—→←↔-]+$/;
  const NUMBER = /^[(≥≤<>~≈±+−-]*\d[\d.,:–−-]*$/, UNIT = /^(%|‰|°C?|km|m|cm|mm|min|h|s|ms|k?W|kg|g|mg|µg|ml|l|bpm|rpm|kcal|kJ|€|[kKMG]B|px|dp|W\/kg|km\/h|min\/km|\/km|Uhr|[AP]M)[.,;:!?)]*$/, RANGE = /^[(≥≤~≈]*\d[\d.,:\u2010–-]*\d(%|°)?[).,;:!?]*$/;
  // The day and its month, in German ("26. Dezember", "26.–28. Dez.") and in English ("26 December", "December 26, 2026").
  const DAY = /^\d{1,2}\.$/, DAYS = /^(\d{1,2}\.[–-]\u2060?)?\d{1,2}\.$/, MONTH = /^(Jan(uar)?|Feb(ruar)?|März?|Apr(il)?|Mai|Juni?|Juli?|Aug(ust)?|Sept?(ember)?|Okt(ober)?|Nov(ember)?|Dez(ember)?)\.?[.,;:!?)]*$/;
  const ENGLISH = /^(Jan(uary)?|Feb(ruary)?|Mar(ch)?|Apr(il)?|May|June?|July?|Aug(ust)?|Sept?(ember)?|Oct(ober)?|Nov(ember)?|Dec(ember)?)\.?[.,;:!?)]*$/;
  // What a range counts besides the units, and labels whose number starts no range ("Woche 16 – 42 km").
  const COUNTED = /^((Sekunde|Minute|Stunde|Woche)n?|(Tag|Monat|Jahr)(e|en)?|(second|minute|hour|day|week|month|year)s?)[.,;:!?)]*$/, NUMBERED = /^(Woche|KW|Tag|Phase|Platz|Seite|Schritt|Nr\.|Runde|Teil|Kapitel|Spiel|Zone|Stufe|Satz|RPE|Week|Day|Place|Page|Step|No\.|Round|Part|Chapter|Game|Level|Set|Lauf|Etappe|Einheit|Intervall|Kurs|Block|Run|Stage|Session|Lap)$/i;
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
    // A dash there is a value or a minus sign and does not count. A closing mark after a name in its own box counts as well.
    const apart = (p, w) => (/^[·•|/,;:→]+$/.test(w.text) && !!row(w.el)?.contains(p.el)) || (/^[.,;:!?…)\]»”’]+$/.test(w.text) && w.el.contains(p.el) && w.el !== p.el);
    // A dot, dash, slash or closing mark stays with the word before it and never opens a line. Only the last line of that word
    // counts, and a line that the author ended in preformatted text is no wrap.
    list.forEach((w, i) => {
      const p = list[i - 1];
      if (!p || !(p.id === w.id || apart(p, w)) || w.hidden || !LONE.test(w.text) || w.el.closest('[data-outside-text]')) return;
      // An arrow that points back is bound to the word after it.
      if (w.text === '←' && /[\u00a0\u2060]/.test(w.chars[0].node.data[w.chars[0].i + 1] ?? '')) return;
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
    controls(list, add);
    for (const b of bars()) if (b.share > 0.25 + 0.005) add('bar', {el: b.el, text: ''}, `fixed bar takes ${(100 * b.share).toFixed(0)} % of the height`);
    return found;
  }
  // Controls that belong together look the same and stand in even rows.
  const CONTROL = 'button,a[href],summary,select,input:not([type=hidden]),[role=tab],[role=radio],[role=button],[role=switch]';
  const FIELD = 'select,input:not([type=hidden],[type=checkbox],[type=radio],[type=range],[type=color],[type=file],[type=image],[type=button],[type=submit],[type=reset])';
  const PUSH = 'button,[role=button],input[type=button],input[type=submit],input[type=reset]';
  const PRESS = 'button,a[href],[role=button],[role=link],[onclick],[tabindex]:not([tabindex="-1"]),summary';
  const label = (e) => (e.tagName === 'SELECT' ? e.selectedOptions[0]?.label ?? '' : e.getAttribute('aria-label') || e.textContent || e.value || e.placeholder || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const common = (a, b) => { let n = parent(a); while (n && !n.contains(b)) n = parent(n); return n; };
  const rowsOf = (items) => {
    const rows = [];
    for (const i of [...items].sort((a, b) => a.r.top - b.r.top)) {
      const row = rows.find((q) => Math.min(q.bottom, i.r.bottom) - Math.max(q.top, i.r.top) > 0.5 * Math.min(q.bottom - q.top, i.r.height));
      if (row) { row.items.push(i); row.bottom = Math.max(row.bottom, i.r.bottom); } else rows.push({top: i.r.top, bottom: i.r.bottom, items: [i]});
    }
    for (const q of rows) q.items.sort((a, b) => a.r.left - b.r.left);
    return rows;
  };
  // The look of the arrow of a select: drawn by the browser, by ::picker-icon, by a background, by an SVG or by a pseudo-element
  // beside it. Its color is not compared, because a field may stand on another surface.
  const arrow = (e) => {
    const plain = (x) => x.replace(/%23[0-9a-f]{3,8}|rgba?\([^)]*\)|#[0-9a-f]{3,8}/gi, '');
    const pseudo = (n, k) => {
      const a = getComputedStyle(n, k), image = plain(a.backgroundImage + a.maskImage).replaceAll('none', ''), text = a.content.replace(/^"|"$/g, '');
      const edges = ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'].map((b) => (parseFloat(a[`${b}Width`]) > 0 && a[`${b}Style`] !== 'none' ? parseFloat(a[`${b}Width`]) : 0)).join(' ');
      if (/^(none|normal)$/.test(a.content) || !(image || a.clipPath !== 'none' || (text ? !/[\p{L}\p{N}*:]/u.test(text) : edges !== '0 0 0 0'))) return '';
      return `${text} ${image} ${a.width} ${a.height} ${text ? a.fontSize : `${edges} ${a.clipPath}`} ${a.transform}`;
    };
    const s = css(e);
    if (s.appearance === 'base-select' && s.opacity !== '0') return `picker ${pseudo(e, '::picker-icon') || getComputedStyle(e, '::picker-icon').content}`;
    if (s.appearance !== 'none' && s.opacity !== '0') return 'browser';
    if (s.opacity !== '0' && s.backgroundImage !== 'none') return `background ${plain(s.backgroundImage)} ${s.backgroundSize} ${s.backgroundPosition}`;
    // First what stands over the right half of the field, from the right, then its parent, and what follows close beside it. A symbol
    // at the left, a button in the field and what stands above or below are no arrows.
    const box = e.getBoundingClientRect(), kin = [...e.parentElement.querySelectorAll('*')].filter((x) => !e.contains(x));
    const rank = (n) => { const r = n.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2; return y < box.top || y > box.bottom || (r.width < 48 && x < (box.left + box.right) / 2) || x > box.right + 48 || n.closest(PUSH)?.matches(':not([aria-hidden=true])') ? 9 : r.width < 48 && x < box.right ? 1 - x / 1e5 : 2; };
    for (const n of [e.parentElement, ...kin].map((n) => [n === e.parentElement ? 1 : rank(n), n]).filter((x) => x[0] < 9).sort((a, b) => a[0] - b[0]).map((x) => x[1])) {
      const r = n.getBoundingClientRect(), size = `${Math.round(r.width)} ${Math.round(r.height)}`, back = css(n);
      if (n.tagName.toLowerCase() === 'svg') return `svg ${size} ${back.transform} ${[...n.querySelectorAll('*')].map((x) => `${x.getAttribute('d') || x.getAttribute('points') || x.getAttribute('href') || ''} ${css(x).strokeWidth}`).join(' ')}`;
      if (n.tagName === 'IMG') return `img ${size} ${plain(n.currentSrc || n.src)}`;
      const a = pseudo(n, '::after') || pseudo(n, '::before');
      if (a) return `own ${a}`;
      if (n === e.parentElement && /url\(/.test(back.backgroundImage) && /no-repeat/.test(back.backgroundRepeat)) return `background ${plain(back.backgroundImage)} ${back.backgroundSize}`;
      if (n !== e.parentElement && /^[^\p{L}\p{N}\s*:]$/u.test(n.textContent.trim())) return `sign ${n.textContent.trim()} ${css(n).fontSize}`;
    }
    return 'none';
  };
  // The groups of a page: {options, el, kind}. A choice is a tablist, a radiogroup, a group or fieldset of options, or the tiles of
  // a navigation; steps are the neighbors of the element with aria-current=step. Lists and wrappers in between do not matter.
  function groups(sized) {
    const out = [];
    const drawnItem = (el) => visible(el, css(el));
    for (const el of document.querySelectorAll('[role=tablist],[role=radiogroup],[role=group],fieldset,nav')) {
      const options = [...new Set([...el.querySelectorAll(CONTROL)].filter((c) => !c.closest('table') && !(c.closest('[role=tablist],[role=radiogroup],[role=group],fieldset,nav') !== el))
        .map((c) => (c.matches('[type=radio],[type=checkbox]') && c.closest('label')) || c))].filter((c) => sized(c) && !/absolute|fixed/.test(css(c).position) && css(c).display !== 'inline');
      if (options.length < 2) continue;
      const pick = (c) => c.matches('[aria-pressed],[aria-checked],[role=tab],[role=radio]') || (c.matches('label') && c.querySelector('[type=radio],[type=checkbox]'));
      const bar = floating(el)?.getBoundingClientRect();
      const nav = el.tagName === 'NAV' && !el.matches('[role=tablist]');
      if (nav ? options.every(drawnItem) || (bar && bar.top > 1 && bar.bottom >= innerHeight - 24) : el.matches('[role=tablist],[role=radiogroup]') || options.every(pick)) out.push({el, options, kind: nav ? 'nav' : 'choice'});
    }
    const marked = new Set();
    for (const m of document.querySelectorAll('[aria-current=step]')) {
      let c = m.closest('li') ?? m;
      // Up to the box that holds this step alone, its number included. Its neighbors are of the same kind, or stand
      // beside it as a link or beside a drawn step. A text of the progress ("Schritt 2 von 3") without others of its kind is no
      // step, and neither is a button for the way outside a list.
      const name = (n) => n.textContent.replace(/[^\p{L}]/gu, '') || n.textContent.trim();
      while (c.parentElement !== document.body && name(c.parentElement) === name(c)) c = c.parentElement;
      const el = c.parentElement, progress = (n) => /\d\s*(von|of|\/)\s*\d|^\s*(Schritt|Step)\s*\d/i.test(n.textContent), at = c.getBoundingClientRect();
      if (progress(m) && ![...el.children].some((n) => n !== c && progress(n))) continue;
      const beside = (n) => { const r = n.getBoundingClientRect(); return Math.min(r.bottom, at.bottom) - Math.max(r.top, at.top) > 0.5 * Math.min(r.height, at.height); };
      const way = (n) => /^[^\p{L}\p{N}]*(Zurück|Weiter|Fertig|Abbrechen|Schließen|Back|Previous|Next|Done|Cancel|Close)[^\p{L}\p{N}]*$/iu.test(n.textContent);
      const list = c.tagName === 'LI', near = (n) => beside(n) && /[\p{L}\p{N}]/u.test(n.textContent) && (n.matches('a[href]') || visible(c, css(c)));
      const options = [...el.children].filter((n) => (n.tagName === c.tagName && (list || c === m || beside(n)) || near(n)) && (list || !way(n)) && sized(n) && name(n) && css(n).display !== 'inline');
      if (!marked.has(el) && options.length > 1) { marked.add(el); out.push({el, options, kind: 'steps'}); }
    }
    return out;
  }
  function controls(list, add) {
    const seen = (e) => shown(e) || (e.tagName === 'SELECT' && css(e).opacity === '0' && e.checkVisibility({visibilityProperty: true}));
    const sized = (e) => { const r = e.getBoundingClientRect(); return seen(e) && r.width > 2 && r.height > 2 && !readerOnly(e); };
    const say = (rule, e, detail) => add(rule, {el: e, text: label(e)}, detail);
    const place = (el) => ({el, r: el.getBoundingClientRect()});
    const room = (p) => { const s = css(p); return p.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); };
    // L-1 and A-4: rows keep 8 px. Only 4 px where every target is 48 px high and the options share one drawn track, are the
    // days of a calendar (seven columns) or the short values of a scale. Rows of a list may touch: full width, 48 px high, square.
    const needs = (k) => k.r.height < 47.5 || visible(k.el, css(k.el)), brief = (x) => /^.{1,3}$/u.test(x.el.textContent.trim());
    const distance = (rows, space, track, days) => { for (const q of rows) for (let i = 1; i < q.items.length; i++) {
      const [a, b] = q.items.slice(i - 1, i + 1), gap = b.r.left - a.r.right, tight = Math.min(a.r.height, b.r.height) >= 47.5;
      if (needs(a) && needs(b) && gap < (tight && track ? -0.5 : tight && (days || (brief(a) && brief(b))) ? 3.5 : 7.5)) { say('gap', b.el, `${gap.toFixed(1)} px beside "${label(a.el)}"`); break; }
    } rows.slice(1).forEach((q, i) => {
      const both = [...rows[i].items, ...q.items], gap = Math.min(...q.items.flatMap((b) => rows[i].items.filter((a) => Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 2).map((a) => b.r.top - a.r.bottom))), high = both.every((x) => x.r.height >= 47.5);
      if (!q.items.some(needs) || !rows[i].items.some(needs)) return;
      if (Math.abs(gap) < 1 && high && both.length === 2 && both.every((x) => x.r.width >= 0.9 * space && !parseFloat(css(x.el).borderTopLeftRadius))) return;
      if (gap < (high && (track || days || both.every(brief)) ? 3.5 : 7.5)) say('gap', q.items[0].el, `${gap.toFixed(1)} px below the row above`);
    }); };
    // The line that the browser draws around a fieldset is no track.
    const plainSet = (n) => n.tagName === 'FIELDSET' && css(n).borderTopStyle === 'groove' && css(n).backgroundColor === 'rgba(0, 0, 0, 0)';
    // Seven columns, or eight with a narrow one for the week.
    const week = (p) => { const k = css(p).gridTemplateColumns.split(' ').map(parseFloat); return /grid/.test(css(p).display) && (k.length === 7 || (k.length === 8 && k[0] < 0.75 * k[1])); };
    // The width that an option needs for its text or symbol and its inner margin.
    const least = (i) => { const s = css(i.el), b = [...list.filter((w) => i.el.contains(w.el)).map((w) => w.r), ...[...i.el.querySelectorAll('svg,img,input')].filter(sized).map((n) => n.getBoundingClientRect())]; return Math.max(parseFloat(s.minWidth) || 0, (b.length ? Math.max(...b.map((r) => r.right)) - Math.min(...b.map((r) => r.left)) : 0) + ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((a, k) => a + parseFloat(s[k]), 0)); };
    const handled = new Set();
    for (const {el, options, kind} of groups(sized)) {
      let p = options[0]; do p = parent(p); while (!options.every((o) => p.contains(o)));
      const items = options.map(place), rows = rowsOf(items), space = room(p);
      const boxes = []; for (let n = p; n; n = parent(n)) { if (visible(n, css(n)) && !plainSet(n)) boxes.push(n); if (n === el) break; }
      const track = kind === 'choice' && boxes.length > 0, short = items.every(brief), days = week(p);
      items.forEach((i) => handled.add(i.el));
      // L-12: a group in several rows ends with a full row. Only a list of filter chips may end as it likes.
      const last = rows.at(-1).items, used = last.at(-1).r.right - last[0].r.left, free = el.matches('[role=group][data-free-wrap],fieldset[data-free-wrap]');
      if (rows.length > 1 && last.length < Math.max(...rows.map((q) => q.items.length)) && used < 0.9 * space && !free && !short && !days) say('rest', last[0].el, `${last.length === 1 ? 'alone' : `${last.length} options`} in row ${rows.length}, ${Math.round(used)} of ${Math.round(space)} px`);
      // Up to four options do not wrap into an uneven group while the box around it has room for one row.
      else if (kind === 'choice' && rows.length > 1 && last.length < rows[0].items.length && items.length < 5 && !free && !/grid/.test(css(parent(el)).display)) {
        const first = rows[0].items, one = items.reduce((a, i) => a + least(i), 0) + (items.length - 1) * (first[1].r.left - first[0].r.right) + el.getBoundingClientRect().width - space;
        // What stands beside the group (its label) needs its own place.
        const g = el.getBoundingClientRect(), near = [...parent(el).children].map((n) => [n, n.getBoundingClientRect()]).filter(([n, r]) => n !== el && sized(n) && Math.min(r.bottom, g.bottom) - Math.max(r.top, g.top) > 2).reduce((a, [n, r]) => a + (parseFloat(css(n).flexGrow) > 0 ? Math.min(r.width, least({el: n})) : r.width) + (parseFloat(css(parent(el)).columnGap) || 0), 0);
        if (one + near <= room(parent(el))) say('rest', last[0].el, `in row ${rows.length}, although one row needs ${Math.round(one)} of ${Math.round(room(parent(el)) - near)} px`);
      }
      // Steps are no targets, so they keep no distance of their own.
      if (kind !== 'steps') distance(rows, space, track, days);
      // L-12: an option that is not chosen can still be seen as an option.
      if (kind === 'choice' && !track) for (const i of items) if (!visible(i.el, css(i.el)) && ![...i.el.querySelectorAll('input,*')].some((n) => sized(n) && (n.matches('input') ? css(n).opacity !== '0' && (css(n).appearance !== 'none' || visible(n, css(n))) : visible(n, css(n))))) { say('bare', i.el, 'an option without a border or surface of its own'); break; }
      // L-12: a status step shows where a person is; what can be pressed is a tab or a button and not a step.
      // A button further down in the step (its content) does not count, only one that holds the number or the first word of the step.
      const pressed = kind === 'steps' && items.find((i) => {
        const ws = list.filter((w) => i.el.contains(w.el));
        return [ws[0], ws.find((w) => /\p{L}/u.test(w.text))].map((w) => w?.el.closest(PRESS)).some((n) => n && i.el.contains(n));
      });
      if (pressed) say('step', pressed.el, 'a status step that can be pressed');
      for (const q of rows) {
        if (q.items.length < 2) continue;
        const heights = q.items.map((i) => i.r.height), widths = q.items.map((i) => i.r.width), high = Math.max(...heights), wide = Math.max(...widths);
        const odd = q.items.find((i) => high - i.r.height > 2.5 || Math.abs(i.r.top - q.items[0].r.top) > 2.5);
        if (odd) { say('uneven', odd.el, `${Math.round(odd.r.height)} px high beside ${Math.round(high)} px, starts ${Math.round(Math.abs(odd.r.top - q.items[0].r.top))} px apart`); continue; }
        // Up to four options on one track have the same width when there is room for it.
        const free = space - (q.items.at(-1).r.right - q.items[0].r.left - widths.reduce((a, b) => a + b, 0));
        if (track && rows.length === 1 && q.items.length < 5 && !short && wide - Math.min(...widths) > 2.5 && Math.max(...q.items.map(least)) * widths.length <= free) say('uneven', q.items[widths.indexOf(Math.min(...widths))].el, `${Math.round(Math.min(...widths))} px wide beside ${Math.round(wide)} px`);
        // The text of options in equal boxes stands in the middle of its box. An option with a symbol is left out.
        const off = q.items.map((i) => {
          const ws = list.filter((w) => i.el.contains(w.el));
          if (!ws.length || [i.el, ...i.el.querySelectorAll('*')].some((n) => n.matches('svg,img,input,[aria-hidden="true"]') || ['::before', '::after'].some((k) => !['none', 'normal'].includes(getComputedStyle(n, k).content)))) return 0;
          return (Math.min(...ws.map((w) => w.r.top)) + Math.max(...ws.map((w) => w.r.bottom)) - i.r.top - i.r.bottom) / 2;
        });
        const worst = off.findIndex((v) => Math.abs(v) > 3.5);
        if (worst >= 0) say('uneven', q.items[worst].el, `text ${Math.round(Math.abs(off[worst]))} px off the middle`);
      }
    }
    // Other rows of controls inside one parent.
    const inner = new Map(), all = [...document.querySelectorAll(CONTROL)].filter((e) => !e.closest('table'));
    for (const e of all) for (let n = e.parentElement; n; n = n.parentElement) inner.set(n, (inner.get(n) ?? 0) + 1);
    const target = (c) => (c.matches(CONTROL) ? c : inner.get(c) === 1 && c.matches('label,li,span,div') ? (c.matches('label') ? c : c.querySelector(CONTROL)) : null);
    for (const [p, n] of inner) {
      if (n < 2 || p.children.length < 2 || p === document.documentElement || !p.checkVisibility()) continue;
      const items = [...p.children].map(target).filter((e) => e && sized(e) && !handled.has(e) && !/absolute|fixed/.test(css(e).position) && css(e).display !== 'inline').map(place);
      if (items.length > 1) distance(rowsOf(items), room(p), false, week(p));
    }
    // L-7: fields beside each other are equally high and start at the same line; a button beside a field stands level with it.
    // What stands in two cards, or one of them in a navigation, is not compared.
    const fields = all.filter((e) => e.matches(`${FIELD},${PUSH}`) && sized(e)).map((el) => ({...place(el), field: el.matches(FIELD)}));
    fields.forEach((a, i) => { for (const b of fields.slice(i + 1)) {
      if (!a.field && !b.field) continue;
      const together = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 0.25 * Math.min(a.r.height, b.r.height);
      const beside = a.r.right <= b.r.left + 1 || b.r.right <= a.r.left + 1;
      if (!together || !beside || b.r.left - a.r.right >= 48 || a.r.left - b.r.right >= 48) continue;
      const n = common(a.el, b.el), card = (e) => { for (let k = parent(e); k && k !== n; k = parent(k)) if (visible(k, css(k)) && k.tagName !== 'LABEL') return true; return false; };
      if (!n || (card(a.el) && card(b.el)) || a.el.closest('nav') !== b.el.closest('nav')) continue;
      const shift = Math.abs((a.r.top + a.r.bottom - b.r.top - b.r.bottom) / 2);
      if (!a.field || !b.field) { if (shift > 3.5 && Math.abs(a.r.bottom - b.r.bottom) > 2.5) say('uneven', b.field ? b.el : a.el, `stands ${Math.round(shift)} px off the button "${label(a.field ? b.el : a.el)}" beside it`); } else if (Math.abs(a.r.height - b.r.height) > 2.5 || Math.abs(a.r.top - b.r.top) > 2.5) say('uneven', b.el, `${Math.round(b.r.height)} px high beside ${Math.round(a.r.height)} px, starts ${Math.round(Math.abs(a.r.top - b.r.top))} px apart`);
    } });
    // L-7: every select on a page has an arrow, and it is the same one.
    const looks = new Map();
    for (const e of document.querySelectorAll('select')) if (sized(e) && !e.multiple && e.size < 2) { const k = arrow(e); if (k === 'none') say('arrow', e, 'no arrow'); else looks.set(k, [...looks.get(k) ?? [], e]); }
    const [most, ...others] = [...looks].sort((a, b) => b[1].length - a[1].length);
    for (const [k, es] of others) for (const e of es) say('arrow', e, `${k.slice(0, 60)} beside ${most[0].slice(0, 60)}`);
    // T-7: a number with its mark stays with the word that it counts, a number with its unit, and both ends of a range together.
    const flowsOf = new Map();
    for (const w of list) if (!w.hidden) flowsOf.set(w.id, [...flowsOf.get(w.id) ?? [], w]);
    for (const ws of flowsOf.values()) {
      const lead = ws.findIndex((w) => !/^\d+[.):]?$/.test(w.text) && !LONE.test(w.text)), own = (w) => !w.el.closest('[data-outside-text]'), below = (w, p) => w.r.top >= p.r.top + 0.5 * p.r.height;
      if (lead > 0 && lead < 3 && /^\d/.test(ws[0].text) && (lead > 1 || /\D$/.test(ws[0].text)) && own(ws[0]) && below(ws[lead], ws[lead - 1])) add('apart', ws[0], `"${ws.slice(0, lead).map((w) => w.text).join(' ')}" alone above "${ws[lead].text}"`);
      ws.forEach((w, i) => {
        const p = ws[i - 1];
        if (!own(w)) return;
        const q = ws[i - 2], next = ws[i + 1], is = (re, x) => !!x && re.test(x.text), bare = (x) => x.text.replace(/[.,;:!?)]+$/, ''), form = (x) => bare(x).replace(/\d+/g, '0');
        const dated = is(DAYS, p) && is(MONTH, w), english = (is(/^\d{1,2}(st|nd|rd|th)?$/, p) && is(ENGLISH, w) && !is(NUMBERED, q)) || (is(ENGLISH, p) && is(/^\d{1,2}(st|nd|rd|th)?[.,;:!?)]*$/, w) && (/\D$/.test(w.text) || !(is(/^\p{L}/u, next) || is(UNIT, next))));
        if (p && ((is(NUMBER, p) && is(UNIT, w)) || dated || english) && below(w, p)) add('apart', w, `on the line below "${p.text}"`);
        if (q && is(DAY, q) && is(DAY, p) && is(/^\d{4}\D*$/, w) && (below(w, p) || below(p, q))) add('apart', w, 'a date on two lines');
        // A range with spaces: two times or dates of the same form, two days with one month, two values with the same unit, or two
        // rising numbers with one unit or one counted word after them.
        const own2 = is(UNIT, q) || is(MONTH, q), from = own2 ? ws[i - 3] : q;
        if (is(/^[–—-]$/, p) && is(NUMBER, from) && is(/^\d/, w) && below(w, p) && (own2 ? (is(MONTH, q) ? is(MONTH, next) : is(UNIT, next) && bare(q) === bare(next) && (/:/.test(w.text) || parseFloat(bare(w).replace(',', '.')) > parseFloat(from.text.replace(/^\D+/, '').replace(',', '.'))))
          : (form(from) === form(w) && /\d[.:]\d/.test(form(w))) || (is(DAY, from) && is(DAY, w) && is(MONTH, next))
            || (!is(NUMBERED, ws[i - 3]) && ((is(/^Uhr/, next) && /:/.test(from.text + w.text)) || (form(from) === form(w) && (is(UNIT, next) || is(COUNTED, next)) && parseFloat(bare(w).replace(',', '.')) > parseFloat(from.text.replace(/^\D+/, '').replace(',', '.'))))))) add('apart', w, `the range "${from.text} – ${w.text}" on two lines`);
        const digit = (n) => /\d/.test(w.chars[n]?.ch ?? '');
        w.chars.forEach((c, k) => { if (/[-\u2010\u2013]/.test(c.ch) && RANGE.test(w.text) && (digit(k - 1) || (w.chars[k - 1]?.ch === '.' && digit(k - 2))) && digit(k + 1) && broken([w.chars[k - 1], w.chars[k + 1]])) add('apart', w, 'a range or date on two lines'); });
      });
    }
  }
  const row = (e) => { for (let n = e; n; n = parent(n)) if (/flex|grid/.test(css(n).display)) return n; return null; };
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

  // The shared font (T-3). An installed font of the same name does not count: the page must have loaded the file itself. SHARED holds the
  // characters of the file (fonts/fonts.json; a central test compares the two). A character that a font of the system draws is allowed only
  // in a text from outside. A joiner is never drawn and needs none; U+FE0F asks for the emoji font.
  const SHARED = [[32,126],[160,328],[330,383],[536,539],[710,733],[768,780],[913,929],[931,969],[8208,8231],[8239,8250],[8304,8305],[8308,8334],[8364],[8467],[8470],[8482],[8592,8601],[8617,8618],[8624,8625],[8627,8629],[8634,8635],[8706],[8709,8710],[8719],[8721,8722],[8730],[8734],[8747],[8776],[8800],[8804,8805],[9650,9651],[9654,9655],[9658,9661],[9664,9665],[9668,9671],[9674,9675],[9679],[9733],[9888],[10003]];
  const has = (ch) => { const c = ch.codePointAt(0); return (/\p{Default_Ignorable_Code_Point}/u.test(ch) && c !== 0xfe0f) || SHARED.some(([a, b = a]) => c >= a && c <= b); };
  // The width of a text in em per weight, without kerning, as the shared file has it (fonts/fonts.json; a central test compares the two).
  const SAMPLE = {"text": "Die Woche 0123456789 Qgy", "em": {"400": 13.602, "600": 13.947, "700": 14.119}};
  const plain = (name) => name.trim().replace(/^(['"])(.*)\1$/, '$2').toLowerCase();
  // The text that a pseudo element draws: its strings and counters up to the slash, behind which stands the name for screen readers.
  // Pictures are no text; a counter stands for its first value.
  const painted = (content) => {
    let out = '';
    for (const [all, text] of content.replace(/\b(?:url|type)\((?:"(?:[^"\\]|\\.)*"|[^)"]*)\)/g, '').matchAll(/"((?:[^"\\]|\\.)*)"|\bcounters?\((?:"[^"]*"|[^)"])*\)|\//g)) {
      if (all === '/') break;
      out += text !== undefined ? text.replace(/\\(.)/g, '$1') : /\bdisclosure-closed\b/.test(all) ? '▸' : /\bdisclosure-open\b/.test(all) ? '▾' : /, *none\)$/.test(all) ? '' : '1';
    }
    return out;
  };
  // Font rules of the page that take an installed font, also inside @media, @layer, @supports and imported sheets.
  const installed = (rules, family) => [...rules].flatMap((x) => {
    if (x instanceof CSSFontFaceRule) return plain(x.style.getPropertyValue('font-family')) === family && /\blocal\(/.test(x.style.getPropertyValue('src')) ? [x] : [];
    try { return installed((x.styleSheet || x).cssRules || [], family); } catch { return []; }
  });
  // The three weights of T-2. A person who asks the system for bolder text gets it: measure without that setting.
  const WEIGHTS = ['400', '500', '600'], HEADING = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
  function font({family = 'Inter'} = {}) {
    const found = [], seen = new Set(), own = plain(family);
    const add = (rule, text, el, detail) => { const k = `${rule}|${path(el)}|${detail}`; if (!seen.has(k)) { seen.add(k); found.push({rule, text, where: path(el), detail}); } };
    const first = (s) => s.fontFamily.split(',')[0];
    // What a person types into an empty field gets its weight, too; a button without a text draws no letter.
    const uses = (s, text, el, what = '', letters = true) => {
      if (plain(first(s)) !== own) add('font', text, el, `${what}drawn in ${first(s).trim()}`);
      if (!letters) return;
      if (!WEIGHTS.includes(s.fontWeight)) add('weight', text, el, `${what}drawn in the weight ${s.fontWeight}`);
      if (/["']wght["']/.test(s.fontVariationSettings)) add('weight', text, el, `${what}the weight comes from font-variation-settings`);
    };
    const marks = (text, el) => { if (!el.closest('[data-outside-text]')) for (const ch of text) if (!/\s/.test(ch) && !has(ch)) add('glyph', text, el, `${family} has no U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`); };
    if ([...document.styleSheets, ...document.adoptedStyleSheets].some((s) => { try { return installed(s.cssRules, own).length; } catch { return false; } })) add('font', '', document.body, `the rule of ${family} takes an installed font with local()`);
    if (![...document.fonts].some((f) => plain(f.family) === own && f.status === 'loaded')) add('font', '', document.body, `no font file named ${family} is loaded`);
    else {
      const c = document.createElement('canvas').getContext('2d');
      for (const [weight, em] of Object.entries(SAMPLE.em)) {
        c.font = `${weight} 1000px "${family}"`;
        c.fontKerning = 'none';
        const w = c.measureText(SAMPLE.text).width / 1000;
        if (Math.abs(w / em - 1) > 0.003) add('font', '', document.body, `${family} ${weight} is not the shared file: ${w.toFixed(3)} em instead of ${em}`);
      }
    }
    const titles = new Map();
    for (const w of words()) {
      uses(css(w.el), w.text, w.el);
      marks(w.text, w.el);
      const h = w.el.closest(HEADING), size = parseFloat(css(w.el).fontSize);
      if (h && !(titles.get(h)?.size > size)) titles.set(h, {size, texts: [...(titles.get(h)?.size === size ? titles.get(h).texts : []), {text: w.text, weight: css(w.el).fontWeight}]});
    }
    // The largest text of a heading is its title; a badge or an addition in the same heading may be lighter.
    for (const [h, {texts}] of titles) for (const {text, weight} of texts) if (weight !== '600') add('weight', text, h, `title drawn in the weight ${weight}`);
    for (const e of document.querySelectorAll('*')) {
      if (!e.checkVisibility || !shown(e) || readerOnly(e)) continue;
      for (const pseudo of ['::before', '::after', '::marker']) {
        const s = getComputedStyle(e, pseudo), text = pseudo === '::marker' && css(e).display !== 'list-item' ? '' : painted(pseudo === '::marker' && s.content === 'normal' ? css(e).listStyleType : s.content);
        if (!text.trim() || s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') continue;
        uses(s, text, e, `${pseudo} `);
        marks(text, e);
      }
    }
    // The browser gives form controls a font of its own unless the page passes its font on.
    for (const e of document.querySelectorAll('button,input,select,textarea')) {
      if (!shown(e) || readerOnly(e) || /^(checkbox|radio|range|color|image)$/.test(e.type)) continue;
      const text = e.value || e.textContent.trim();
      uses(css(e), text, e, 'control ', text !== '' || !/^(button|submit|reset)$/.test(e.type));
      if (/^(button|submit|reset)$/.test(e.type) && e.localName === 'input') marks(e.value, e);
      if (e.localName === 'select') for (const o of e.querySelectorAll('option,optgroup')) marks(o.label, o);
      if (e.placeholder && !e.value) { uses(getComputedStyle(e, '::placeholder'), e.placeholder, e, 'placeholder '); marks(e.placeholder, e); }
    }
    return found;
  }

  const page = (body, style = '') => `<!doctype html><html lang="de"><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font:1rem/1.5 sans-serif}h1{font-size:1.5rem;line-height:1.25;margin:0}button,select{font:inherit}${style}</style><body>${body}`;
  const G = 'display:grid;grid-auto-flow:row;grid-template-columns:repeat(auto-fit,minmax(0,1fr));gap:8px;width:320px';
  const B = (text, style = '', more = '') => `<button ${more} style="min-height:48px;${style}">${text}</button>`;
  const T = ['Rezept', 'Brew Coach', 'Dial-in', 'Quellen'], P = 'padding:0 16px', W = 'display:flex;flex-wrap:wrap;gap:8px;width:312px';
  const C = 'display:flex;align-items:center;min-height:48px', A = `${C};padding:0 16px;border:1px solid #888`, F = 'width:200px;height:48px', N = `<select style="${F};appearance:none;background:none"><option>Woche 16</option></select>`;
  // Three of these stand in a row of 312 px with every font.
  const R = 'width:98px;padding:0', Q = `${C};box-sizing:border-box;width:98px;border:1px solid #888`;
  // A field with a symbol at the left and an arrow at the right.
  const S = '<svg class="s" viewBox="0 0 24 24" width="24" height="24"><path d="M4 4h16v16H4z"/></svg>', IN = '.w{position:relative;width:200px;margin:8px}.w .s{position:absolute;left:12px;top:12px}.w .v{position:absolute;right:12px;top:20px}';
  const I = (d, more = '') => `<div class="w">${N}${S}<svg class="v" ${more} viewBox="0 0 12 8" width="12" height="8"><path d="${d}"/></svg></div>`;
  // An entry with `each` holds several pages of the same kind.
  const each = (list) => list.flatMap(({each: many, ...f}) => (many ? f.html.map((html, i) => ({...f, name: `${f.name} (${i + 1})`, html})) : [f]));
  const fixtures = each([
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
    {name: 'even tabs, two rows of two, a full last row', rule: 'ok', html: page(`<div role="tablist" style="${G}">${B('Rezept')}${B('Bezug')}</div><div role="tablist" style="${G};grid-template-columns:1fr 1fr">${B('Rezept')}${B('Brew Coach')}${B('Dial-in')}${B('Quellen')}</div><nav style="${G};grid-template-columns:1fr 1fr">${B('Start')}${B('Bohnen')}${B('Mehr', 'grid-column:1/-1')}</nav>`)},
    {name: 'a group that wraps beside a label with much free space', rule: 'rest', html: page(`<div style="display:flex;gap:16px;align-items:center;width:320px"><span style="flex:1">Look</span><div role="radiogroup" style="display:flex;flex-wrap:wrap;gap:8px;width:170px">${['Tag', 'Woche', 'Monat'].map((x) => B(x, 'flex:1 1 40%;padding:0 4px', 'role="radio"')).join('')}</div></div>`)},
    {name: 'a group beside its label that has no room for one row, three symbols with a least width, a calendar with the number of the week', rule: 'ok', each: true, html: [
      page(`<div style="display:flex;gap:16px;align-items:center;width:312px"><span style="flex:none;width:120px">Zeitraum</span><div role="radiogroup" style="flex:1;display:flex;flex-wrap:wrap;gap:8px">${['Tag', 'Woche', 'Monat'].map((x) => B(x, 'flex:1 1 40%;padding:0 12px', 'role="radio"')).join('')}</div></div>`),
      page(`<div style="width:140px"><div role="radiogroup" style="display:flex;flex-wrap:wrap;gap:8px">${[1, 2, 3].map((x) => B('<svg width="24" height="24"></svg>', 'flex:1 1 48px;min-width:48px;padding:0', `role="radio" aria-label="Bild ${x}"`)).join('')}</div></div>`),
      page(`<div style="display:grid;grid-template-columns:20px repeat(7,1fr);gap:4px;width:312px">${[1, 2].flatMap((k) => [`<span>${k}</span>`, ...[1, 2, 3, 4, 5, 6, 7].map((d) => `<button style="height:56px;padding:0;font-size:12px">${d}<br>24 h</button>`.replace(' h', '\u00a0h'))]).join('')}</div>`)]},
    {name: 'one tab left over', rule: 'rest', html: page(`<div role="tablist" style="display:flex;flex-wrap:wrap;gap:8px;width:312px">${['Rezept', 'Brew Coach', 'Dial-in', 'Quellen'].map((x) => B(x, R)).join('')}</div>`)},
    {name: 'filter chips may end with one', rule: 'ok', html: page(`<div role="group" data-free-wrap style="display:flex;flex-wrap:wrap;gap:8px;width:260px">${['Morgenroutine', 'Kaffee', 'Laufvorbereitung'].map((x) => B(x, 'padding:0 16px', 'aria-pressed="false"')).join('')}</div>`)},
    {name: 'a calendar with a few days per week, 4 px apart', rule: 'ok', html: page(`<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;width:316px">${[1, 2, 3, 8, 9, 10].map((d) => `<a href="#d${d}" style="box-sizing:border-box;height:48px;border:1px solid #888;border-radius:8px;grid-column:${(d - 1) % 7 + 1}">${d}</a>`).join('')}</div>`)},
    {name: 'a calendar with a few days per week, 1 px apart', rule: 'gap', html: page(`<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:1px 4px;width:316px">${[1, 2, 3, 8, 9, 10].map((d) => `<a href="#d${d}" style="box-sizing:border-box;height:48px;border:1px solid #888;border-radius:8px;grid-column:${(d - 1) % 7 + 1}">${d}</a>`).join('')}</div>`)},
    {name: 'rows of buttons without a distance', rule: 'gap', html: page(`<div style="display:flex;flex-wrap:wrap;column-gap:8px;width:260px">${['Morgenroutine', 'Kaffee', 'Abendroutine', 'Spieltag'].map((x) => B(x, 'padding:0 16px')).join('')}</div>`)},
    {name: 'fields of different height side by side', rule: 'uneven', html: page('<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;width:320px"><label>Woche<select style="width:100%;height:48px"><option>Woche 16</option></select></label><label>Phase<select style="width:100%;height:72px"><option>Regular</option></select></label></div>')},
    {name: 'step with its text at the top', rule: 'uneven', html: page('<ol style="display:flex;gap:8px;padding:0;list-style:none;width:312px"><li style="flex:1;padding:12px 4px;text-align:center;background:#eee" aria-current="step">Rezept</li><li style="flex:1;padding:12px 4px;text-align:center;background:#eee">Dritte<br>Verkostung</li></ol>')},
    {name: 'field lower than the buttons beside it', rule: 'uneven', html: page(`<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;width:312px"><label style="display:grid">Darstellung<select style="height:48px;width:90px"><option>System</option></select></label>${B('Betrieb')}${B('Hinweise')}</div>`)},
    {name: 'field and button on one line', rule: 'ok', html: page(`<div style="display:flex;align-items:flex-end;gap:8px;width:312px"><label style="display:grid">Darstellung<select style="height:48px;width:90px"><option>System</option></select></label>${B('Betrieb')}</div>`)},
    {name: 'full stop alone after a name in its own box', rule: 'lone-mark', html: page('<p style="width:200px">Aus dem Eingang <span style="display:block">xantic21/henning-hub</span>. Das Produkt steht im Titel.</p>')},
    {name: 'two kinds of arrows', rule: 'arrow', html: page('<select style="height:48px"><option>Woche 16</option></select><select style="height:48px;margin-left:8px;appearance:none;background:url(\'data:image/svg+xml,<svg/>\') no-repeat right"><option>Phase</option></select>')},
    {name: 'number alone above its word', rule: 'apart', html: page('<p style="width:90px;text-align:center">3 · Verkostung</p>')},
    {name: 'options with a drawn symbol above the word', rule: 'ok', html: page('<nav style="display:flex;gap:8px"><button style="flex:1;height:60px;border:0"><span aria-hidden="true" style="display:block;width:24px;height:24px;margin:auto;background:#345"></span>Start</button><button style="flex:1;height:60px;border:0"><span aria-hidden="true" style="display:block;width:24px;height:24px;margin:auto;background:#345"></span>Bohnen</button></nav>')},
    {name: 'rows of a list that share one line, and the days of a month', rule: 'ok', html: page(`<div style="border:1px solid #777"><a href="#a" style="display:block;padding:14px;background:#eee;border-bottom:1px solid #777">Lauf am Montag</a><a href="#b" style="display:block;padding:14px;background:#eee">Lauf am Dienstag</a></div><div style="display:grid;grid-template-columns:repeat(7,40px);gap:4px">${Array.from({length: 14}, (_, i) => `<a href="#${i}" style="display:block;height:48px;background:#ddd">${i + 1}</a>`).join('')}</div>`)},
    {name: 'a switch that wraps although there is room beside it', rule: 'rest', html: page(`<div style="display:flex;flex-wrap:wrap;gap:8px;width:312px"><div role="radiogroup" style="display:inline-flex;flex-wrap:wrap;gap:2px;width:170px;background:#ddd;border-radius:24px">${['System', 'Hell', 'Dunkel'].map((x) => `<button type="button" role="radio" style="${A};flex:1 1 64px;min-width:max-content;padding:0 8px;border:0;background:none">${x}</button>`).join('')}</div>${B('Neu')}</div>`)},
    {name: 'a switch that wraps because one row does not fit', rule: 'ok', html: page(`<div style="width:232px"><div role="radiogroup" style="display:flex;flex-wrap:wrap;gap:4px;background:#ddd;border-radius:24px">${['Systemfarben', 'Hell', 'Dunkler Modus'].map((x) => `<button type="button" role="radio" style="${A};flex:1 0 auto;padding:0 8px;border:0;background:none">${x}</button>`).join('')}</div></div><div style="width:250px;margin-top:16px"><div role="radiogroup" style="display:flex;flex-wrap:wrap;gap:4px;padding:0 16px;background:#ddd;border-radius:24px">${[1, 2, 3].map((x) => `<button type="button" role="radio" aria-label="${x}" style="${A};flex:1 0 auto;padding:0 8px;border:0;background:none"><svg width="60" height="24" style="margin:auto"><path d="M2 12h56" stroke="#000"/></svg></button>`).join('')}</div></div>`)},
    {name: 'one option left over in a radiogroup, in a list of a navigation, in a fieldset and in steps', rule: 'rest', each: true, html: [
      page(`<div role="radiogroup" style="${W}">${T.map((x) => B(x, R)).join('')}</div>`),
      page(`<nav style="position:fixed;inset:auto 0 0;background:#fff"><div style="${W}">${T.map((x) => `<a href="#a" style="${C};width:96px">${x}</a>`).join('')}</div></nav>`),
      page(`<nav><ul style="${W};padding:0;list-style:none">${T.map((x) => `<li><a href="#a" style="${Q}">${x}</a></li>`).join('')}</ul></nav>`),
      page(`<fieldset style="border:0;padding:0;margin:0"><legend>Ansicht</legend><div style="${W}">${['System', 'Hell', 'Dunkel', 'Kontrast'].map((x) => `<label style="${Q}"><input type="radio" name="a">${x}</label>`).join('')}</div></fieldset>`),
      page(`<div role="tablist" data-free-wrap><div style="${W}">${T.map((x) => B(x, R, 'role="tab"')).join('')}</div></div>`),
      page(`<ol style="${W};padding:0;list-style:none">${T.map((x, i) => `<li><span ${i ? '' : 'aria-current="step"'} style="${Q}">${x}</span><span></span></li>`).join('')}</ol>`),
      page(`<div role="tablist" style="${W}">${[...T, 'Verkostung'].map((x) => B(x, R, 'role="tab"')).join('')}</div>`)]},
    {name: 'links of a page foot, a path of links, a scale from 1 to 10, one option over the full row', rule: 'ok', html: page(`<nav style="${W}">${T.map((x) => `<a href="#a" style="${C}">${x}</a>`).join('')}</nav><nav style="${W};width:150px"><a href="#a" style="${C}">Start</a><span>/</span><a href="#a" style="${C}">Training</a><span>/</span><a href="#a" style="${C}">Woche</a></nav><div role="radiogroup" style="${W};gap:4px;width:300px;margin:16px 0">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((x) => B(x, 'width:46px;padding:0', 'role="radio"')).join('')}</div><div style="width:300px"><div role="radiogroup" style="${W};width:300px">${['Tagesansicht', 'Wochenansicht'].map((x) => B(x, 'flex:1;padding:0 16px', 'role="radio"')).join('')}${B('Monatsansicht', 'width:100%;padding:0 16px', 'role="radio"')}</div></div>`)},
    {name: 'button rows 4 px apart, stacked buttons without a distance, buttons over each other, low rows, low days of a calendar, low chips, low options on a track', rule: 'gap', each: true, html: [
      page(`<div style="${W};row-gap:4px">${T.map((x) => B(x, P)).join('')}</div>`),
      page(`<div style="display:grid;width:300px">${B('Daten löschen', 'border-radius:16px')}${B('Abbrechen', 'border-radius:16px')}</div>`),
      page(`<div style="${W}">${T.map((x, i) => B(x, `${P};${i > 2 ? 'margin-top:-20px' : ''}`)).join('')}</div>`),
      page('<div style="display:grid;width:300px"><label><input type="checkbox">Montag</label><label><input type="checkbox">Dienstag</label></div>'),
      page(`<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;width:316px">${[...Array(14).keys()].map((d) => `<button style="height:40px;padding:0;border:1px solid #888;font-size:12px">${d + 10} km</button>`).join('')}</div>`),
      page(`<div role="group" data-free-wrap style="${W};gap:4px">${['Alle', ...T, 'Verkostung'].map((x) => `<button aria-pressed="false" style="height:40px;padding:0 10px;border:1px solid #888">${x}</button>`).join('')}</div>`),
      page(`<div role="tablist" style="display:grid;grid-template-columns:1fr 1fr;gap:4px 8px;width:312px;background:#ddd">${T.map((x) => `<button role="tab" style="height:40px;border:0;background:#fff">${x}</button>`).join('')}</div>`)]},
    {name: 'options on one track in rows 4 px apart, five options with their own widths, text links below each other, days with a value', rule: 'ok', html: page(`<div role="tablist" style="display:flex;width:312px;margin-bottom:8px;background:#ddd;font-size:12px">${['Tag', 'Woche', 'Monat', 'Jahr', 'Alles'].map((x) => B(x, 'border:0;background:#fff;padding:0 8px', 'role="tab"')).join('')}</div><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:4px;width:316px">${[...Array(14).keys()].map((d) => `<button style="height:48px;padding:0;border:1px solid #888;font-size:12px">${d + 10} km</button>`).join('')}</div><div role="tablist" style="${G};grid-template-columns:1fr 1fr;gap:4px;padding:4px;background:#ddd">${T.map((x) => B(x, 'border:0;background:#fff', 'role="tab"')).join('')}</div><div role="radiogroup" style="display:flex;gap:4px;width:300px;margin:8px 0;padding:4px;background:#ddd">${B('Tag', 'flex:1', 'role="radio"')}${B('Woche und Monat zusammen', 'flex:none;border:0;background:none', 'role="radio"')}</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;width:300px">${B('Lauf', 'height:48px')}${B('Kraft', 'height:48px;margin-top:40px')}</div><div style="display:grid;width:300px"><a href="#a" style="display:block;padding:12px 0">Lauf am Montag</a><a href="#b" style="display:block;padding:12px 0">Lauf am Dienstag</a></div><div style="display:grid;gap:4px;width:300px"><a href="#a" style="display:block;width:200px;padding:12px 0">Kurse</a><a href="#b" style="display:block;width:200px;padding:12px 0">Tests</a></div>`)},
    {name: 'tabs of different height, options on one track of different width, one text at the top of its option', rule: 'uneven', each: true, html: [
      page(`<div role="tablist" style="display:flex;align-items:flex-start;gap:8px;width:312px">${B('Rezept', 'flex:1', 'role="tab"')}${B('Bezug', 'flex:1;min-height:60px', 'role="tab"')}</div>`),
      page(`<div role="radiogroup" style="display:flex;width:312px;padding:4px;background:#ddd">${B('Espresso', 'flex:2', 'role="radio"')}${B('Filter', 'flex:1', 'role="radio"')}</div>`),
      page(`<div role="tablist" style="display:flex;gap:8px;width:312px">${['Rezept', 'Bezug'].map((x, i) => `<a role="tab" href="#a" style="flex:1;height:64px;border:1px solid #888;text-align:center;padding-top:${i ? 0 : 20}px">${x}</a>`).join('')}</div>`)]},
    {name: 'buttons 4 px apart side by side, low links that touch, short values 1 px apart, options without a track, options that overlap', rule: 'gap', each: true, html: [
      page(`<div style="display:flex;gap:4px">${T.slice(0, 2).map((x) => B(x, P)).join('')}</div>`),
      page('<div style="display:flex"><a href="#a" style="padding:8px">Quellen</a><a href="#b" style="padding:8px">Hilfe</a></div>'),
      page(`<div style="display:flex;gap:1px">${['1', '2', '3'].map((x) => B(x, P)).join('')}</div>`),
      page(`<div role="tablist" style="display:flex;gap:4px">${T.slice(0, 2).map((x) => B(x, P, 'role="tab"')).join('')}</div>`),
      page(`<div role="tablist" style="display:flex;background:#ddd">${T.slice(0, 2).map((x, i) => B(x, `border:0;background:#fff;width:120px;margin-left:${-6 * i}px`, 'role="tab"')).join('')}</div>`)]},
    {name: 'options that touch on one track, text links 48 px high side by side, short values 4 px apart', rule: 'ok', html: page(`<div role="tablist" style="display:flex;background:#ddd">${T.slice(0, 2).map((x) => B(x, 'border:0;background:#fff;width:120px', 'role="tab"')).join('')}</div><div style="display:flex;margin:8px 0"><a href="#a" style="padding:14px 8px">Quellen</a><a href="#b" style="padding:14px 8px">Hilfe</a></div><div style="display:flex;gap:4px">${['1', '2', '3'].map((x) => B(x, P)).join('')}</div>`)},
    {name: 'status steps that can be pressed: the step itself, a button inside it', rule: 'step', each: true, html: [
      page(`<div style="${W}">${B('Rezept', P, 'aria-current="step"')}${B('Bezug', P)}</div>`),
      page(`<ol style="${W};padding:0;list-style:none"><li aria-current="step">${B('Rezept', P)}</li><li>${B('Bezug', P)}</li></ol>`)]},
    {name: 'steps that can be pressed as a link, a link button, a list entry with a key stop, a heading with a button, a link beside its marked number', rule: 'step', each: true, html: [
      page(`<ol style="${W};padding:0;list-style:none">${['Rezept', 'Bezug'].map((x, i) => `<li${i ? '' : ' aria-current="step"'}><a href="#a" style="${A}">${x}</a></li>`).join('')}</ol>`),
      page(`<ol style="${W};padding:0;list-style:none">${['Rezept', 'Bezug'].map((x, i) => `<li${i ? '' : ' aria-current="step"'}><span role="button" style="${A}">${x}</span></li>`).join('')}</ol>`),
      page(`<ol style="${W};padding:0;list-style:none">${['Rezept', 'Bezug'].map((x, i) => `<li tabindex="0" style="${A}"${i ? '' : ' aria-current="step"'}>${x}</li>`).join('')}</ol>`),
      page(`<ol style="padding:0;list-style:none">${['Rezept', 'Bezug'].map((x, i) => `<li${i ? '' : ' aria-current="step"'}><h2>${i + 1} ${B(x, P)}</h2><p>Beschreibung</p></li>`).join('')}</ol>`),
      page(`<ol style="${W};padding:0;list-style:none">${['Rezept', 'Bezug'].map((x, i) => `<li><span${i ? '' : ' aria-current="step"'}>${i + 1}</span> <a href="#a">${x}</a></li>`).join('')}</ol>`)]},
    {name: 'a button in the content of a step, a step between two buttons, a step above a form, a plain list of steps, bars 4 px apart, a number beside its step', rule: 'ok', each: true, html: [
      page(`<ol style="padding:0;list-style:none"><li aria-current="step"><h2>Rezept</h2><p>Wähle die Bohne.</p>${B('Weiter', P)}</li><li><h2>Bezug</h2></li></ol>`),
      page(`<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;width:312px">${B('Zurück')}<span aria-current="step">Schritt 2</span>${B('Weiter')}</div>`),
      page(`<section><p aria-current="step">Schritt 2 von 3</p><label style="display:grid">Name<input style="height:48px"></label><div style="margin-top:16px">${B('Weiter', P)}</div></section>`),
      page('<ol><li>Rezept</li><li aria-current="step">Bezug</li><li>Verkostung</li></ol>'),
      page(`<ol style="display:flex;gap:4px;width:312px;padding:0;list-style:none">${['Rezept', 'Bezug', 'Pause'].map((x, i) => `<li style="flex:1;border-top:4px solid #345"${i ? '' : ' aria-current="step"'}>${x}</li>`).join('')}</ol>`),
      page(`<div style="display:flex;gap:8px;width:312px">${['Rezept', 'Bezug'].map((x, i) => `<div style="flex:1;display:flex;align-items:center;gap:4px"><span style="width:32px;height:32px;background:#ddd">${i + 1}</span><span${i ? '' : ' aria-current="step"'}>${x}</span></div>`).join('')}</div>`)]},
    {name: 'steps whose neighbors are of another kind: links, buttons, a number that is a button, a summary', rule: 'step', each: true, html: [
      page(`<div style="${W}"><a href="#a" style="${A}">Rezept</a><span aria-current="step" style="${A}">Bezug</span><a href="#b" style="${A}">Notiz</a></div>`),
      page(`<div style="${W}">${B('Rezept', P)}<div aria-current="step" style="${A}">Bezug</div></div>`),
      page(`<div style="${W};align-items:center"><a href="#a">Rezept</a><span aria-current="step">Bezug</span></div>`),
      page(`<ol style="${W};padding:0;list-style:none">${['Rezept', 'Bezug'].map((x, i) => `<li style="${C};gap:8px"${i ? '' : ' aria-current="step"'}>${B(i + 1, 'width:48px;padding:0', `aria-label="Zu ${x}"`)}<span>${x}</span></li>`).join('')}</ol>`),
      page(`<ol style="padding:0;list-style:none">${['Rezept', 'Bezug'].map((x, i) => `<li${i ? '' : ' aria-current="step"'}><details><summary style="min-height:48px">${x}</summary><p>Text</p></details></li>`).join('')}</ol>`)]},
    {name: 'the last step of a list is a button', rule: 'step', html: page(`<ol style="${W};padding:0;list-style:none"><li aria-current="step" style="${A}">Rezept</li><li>${B('Fertig', P)}</li></ol>`)},
    {name: 'a step of another kind that is higher than its neighbors', rule: 'uneven', html: page(`<div style="display:flex;align-items:flex-start;gap:8px;width:312px"><span style="padding:12px;background:#eee">Rezept</span><strong aria-current="step" style="padding:24px 12px;background:#ddd">Bezug</strong><span style="padding:12px;background:#eee">Notiz</span></div>`)},
    {name: 'a text of the progress in the head of a form, between two buttons in boxes, a step between back and next', rule: 'ok', each: true, html: [
      page(`<div style="padding:8px 0"><p aria-current="step" style="margin:0">Schritt 2 von 3</p></div><div style="padding:8px 0"><label style="display:grid">Name<input style="height:48px"></label></div><div style="padding:8px 0">${B('Weiter', P)}</div>`).replace('<body>', '<body><main>'),
      page(`<div style="display:flex;justify-content:space-between;align-items:center"><div>${B('Zurück')}</div><div aria-current="step">Schritt 2 von 3</div><div>${B('Weiter')}</div></div>`),
      page(`<div style="display:flex;justify-content:space-between;align-items:center">${B('Zurück')}<strong aria-current="step">Bezug</strong>${B('Weiter')}</div>`),
      page(`<div><div aria-current="step">Schritt 2 von 3</div><div style="margin:16px 0">${B('Bohne wählen', P)}</div></div>`),
      page(`<section><h2 aria-current="step">Rezept</h2><div>${B('Bohne wählen', P)}</div></section>`),
      page(`<div style="display:flex;justify-content:space-between;align-items:center">${B('Abbrechen')}<h2 aria-current="step">Rezept</h2>${B('Speichern')}</div>`),
      page(`<div style="display:flex;justify-content:space-between;align-items:center">${B('Zurück')}<strong aria-current="step" style="padding:12px;background:#eee">Bezug</strong>${B('Weiter')}</div>`),
      page(`<section><h2 aria-current="step" style="padding:12px;background:#eee">Rezept</h2><div>${B('Bohne wählen', P)}</div></section>`),
      page(`<div style="${W}">${['Rezept', '›', 'Bezug'].map((x, i) => (i === 1 ? '<span>›</span>' : `<div style="padding:12px;background:#eee"${i ? '' : ' aria-current="step"'}>${x}</div>`)).join('')}</div>`),
      page(`<div style="display:grid;gap:8px"><div style="${W}"><span aria-current="step">Bezug</span>${B('Starten')}</div><div>Notiz</div></div>`),
      page(`<main><div><h1 aria-current="step">Bezug</h1></div><div><label style="display:grid">Name<input style="height:48px"></label></div><div style="margin-top:16px">${B('Speichern')}</div></main>`)]},
    {name: 'options that are only text', rule: 'bare', html: page(`<div role="tablist" style="${W}">${B('Rezept', P, 'role="tab"')}${B('Bezug', 'border:0;background:none', 'role="tab"')}</div>`)},
    {name: 'text options in a fieldset with the line of the browser, their radio buttons hidden', rule: 'bare', html: page(`<fieldset><legend>Ansicht</legend><div style="display:grid;gap:8px">${['System', 'Hell'].map((x) => `<label style="${C}"><input type="radio" name="a" style="position:absolute;opacity:0">${x}</label>`).join('')}</div></fieldset>`)},
    {name: 'drawn radio buttons, text options that share the drawn line of their fieldset', rule: 'ok', html: page(`<fieldset style="display:flex;width:312px;margin:8px 0;padding:0;border:1px solid #777;border-radius:16px">${['System', 'Hell'].map((x) => `<label style="${C};flex:1;justify-content:center"><input type="radio" name="b" style="position:absolute;opacity:0">${x}</label>`).join('')}</fieldset>` + `<div role="radiogroup" style="${W}">${['Tag', 'Woche'].map((x) => `<label style="${C}"><input type="radio" name="a" style="appearance:none;width:24px;height:24px;border:2px solid #345;border-radius:50%">${x}</label>`).join('')}</div>`)},
    {name: 'one symbol left over in a radiogroup, one tab left over on twelve columns', rule: 'rest', each: true, html: [
      page(`<div role="radiogroup" style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;width:312px">${T.map((x) => `<button role="radio" aria-label="${x}" style="height:48px"><svg width="22" height="22"></svg></button>`).join('')}</div>`),
      page(`<div role="tablist" style="display:grid;grid-template-columns:repeat(12,1fr);gap:8px;width:312px">${T.map((x) => B(x, 'grid-column:span 4;padding:0', 'role="tab"')).join('')}</div>`)]},
    {name: 'symbols, fields, and buttons on twelve columns 4 px apart, high text options 4 px apart that have no track', rule: 'gap', each: true, html: [
      page(`<div style="display:flex;gap:4px">${['Ändern', 'Teilen'].map((x) => `<button aria-label="${x}" style="width:48px;height:48px"><svg width="22" height="22"></svg></button>`).join('')}</div>`),
      page('<div style="display:flex;gap:4px"><input style="width:120px;height:48px"><input style="width:120px;height:48px"></div>'),
      page(`<div style="display:grid;grid-template-columns:repeat(12,1fr);gap:4px;width:312px">${T.map((x) => B(x, 'grid-column:span 6;padding:0')).join('')}</div>`),
      page(`<div role="tablist" style="display:flex;background:#ddd;width:312px">${T.slice(0, 2).map((x) => `<button role="tab" style="width:120px;height:40px;border:0;background:#fff">${x}</button>`).join('')}</div>`)]},
    {name: 'controls in a table, fields 60 px apart, buttons of a navigation beside a field of the page', rule: 'ok', each: true, html: [
      page(`<table><tr><td>${B('Rezept')}${B('Bezug')}</td></tr></table>`),
      page('<div style="display:flex;gap:60px"><input style="width:100px;height:48px"><input style="width:100px;height:72px"></div>'),
      page(`<div style="display:flex;gap:16px"><nav style="display:grid;gap:8px;align-content:start">${B('Kurse')}${B('Tests')}</nav><main><h1>Kurse</h1><input style="width:160px;height:48px"></main></div>`)]},
    {name: 'radio buttons of the browser, options with a symbol, two cards beside each other, a field beside a link', rule: 'ok', html: page(`<div role="radiogroup" style="${W}"><label style="${C}"><input type="radio">Tag</label><label style="${C}"><input type="radio">Woche</label></div><div role="tablist" style="${W};margin:8px 0">${B('<svg width="24" height="24" style="display:block"></svg>Start', P, 'role="tab"')}${B('<svg width="24" height="24" style="display:block"></svg>Bezug', P, 'role="tab"')}</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;width:316px">${['Name', 'Name der Trainingseinheit'].map((x) => `<section style="padding:12px;background:#eee">${x}<br><input style="width:100%;height:48px"></section>`).join('')}</div><div style="display:flex;align-items:center;gap:8px;width:312px"><label style="display:grid">Woche<select style="height:48px"><option>16</option></select></label><a href="#a">Hilfe</a></div><div style="display:flex;align-items:flex-end;gap:8px;margin-top:8px"><input style="width:180px;height:64px"><button style="height:48px">Suchen</button></div><div style="position:relative;margin-top:8px"><input style="width:180px;height:48px"><button aria-label="Leeren" style="position:absolute;left:150px;top:0;height:24px">×</button></div>`)},
    {name: 'button beside a field in the same parent, fields that start at different lines, sending button and link button beside a field with a label, fields without a grid', rule: 'uneven', each: true, html: [
      page('<div style="display:flex;align-items:flex-start;gap:8px"><input style="width:180px;height:64px"><button style="height:40px">Suchen</button></div>'),
      page('<div style="display:flex;gap:8px"><label>Name<input style="display:block;width:150px;height:48px"></label><label>Name der<br>Einheit<input style="display:block;width:150px;height:48px"></label></div>'),
      page('<div style="display:flex;align-items:center;gap:8px"><label style="display:grid">Name<input style="width:180px;height:48px"></label><input type="submit" value="Suchen" style="height:48px"></div>'),
      page('<div style="display:flex;align-items:center;gap:8px"><label style="display:grid">Name<input style="width:180px;height:48px"></label><a role="button" href="#a" style="padding:12px;background:#ddd">Suchen</a></div>'),
      page('<div><label style="display:inline-block;width:150px;vertical-align:top">Woche<input style="width:100%;height:48px"></label> <label style="display:inline-block;width:150px;vertical-align:top">Phase<input style="width:100%;height:72px"></label></div>')]},
    {name: 'one arrow drawn by the browser beside one drawn over a clear select, two SVG arrows, two pseudo-elements, two picker icons, no arrow', rule: 'arrow', each: true, html: [
      page(`<select style="${F}"><option>Woche 16</option></select><div class="v">Phase<select style="opacity:0;position:absolute;inset:0"><option>Phase</option></select></div>`, '.v{position:relative;width:200px;height:48px}.v::after{content:"▾"}'),
      page(['M1 1l5 5 5-5', 'M0 0h12L6 8z'].map((d) => `<div style="margin:8px">${N}<svg viewBox="0 0 12 8" width="12" height="8"><path d="${d}"/></svg></div>`).join('')),
      page(`<div class="a">${N}</div><div class="a b">${N}</div>`, '.a{margin:8px}.a::after{content:"";display:inline-block;width:10px;height:10px;border:solid #345;border-width:0 2px 2px 0;transform:rotate(45deg)}.b::after{border-width:0 4px 4px 0}'),
      page('<select><option>Woche 16</option></select><select class="b"><option>Phase</option></select>', 'select{appearance:base-select;height:48px;margin-right:8px}.b::picker-icon{content:"▼"}'),
      page(`<div>${N}</div>`),
      page([[1, 12], [4, 12]].map(([w, h]) => `<div style="margin:8px">${N}<svg viewBox="0 0 12 8" width="${h}" height="8" fill="none" stroke="#345" stroke-width="${w}"><path d="M1 1l5 5 5-5"/></svg></div>`).join('')),
      page([12, 24].map((w) => `<div style="margin:8px">${N}<svg viewBox="0 0 12 8" width="${w}" height="8"><path d="M1 1l5 5 5-5"/></svg></div>`).join('')),
      page(`<div style="display:grid;grid-template-columns:120px 12px;gap:8px">${['M1 1l5 5 5-5', 'M0 0h12L6 8z'].map((d) => `${N.replace('200px', '100px')}<svg viewBox="0 0 12 8" width="12" height="8"><path d="${d}"/></svg>`).join('')}</div>`),
      page(`<div class="a">${N}</div><div class="a b">${N}</div>`, `.a{margin:8px;background:url('data:image/svg+xml,<svg/>') no-repeat right}.b{background-image:url('data:image/svg+xml,<svg id="b"/>')}`)]},
    {name: 'the same symbol at the left and two arrows, a symbol at the left and no arrow, a button after the field and no arrow, one arrow upside down', rule: 'arrow', each: true, html: [
      page(['M1 1l5 5 5-5', 'M0 0h12L6 8z'].map((d) => I(d)).join(''), IN),
      page(`<div class="w">${N}${S}</div>`, IN),
      page(`<form>${N}<button aria-label="Suchen" style="height:48px;width:48px;margin-left:8px;padding:0">${S.replace('class="s" ', '')}</button></form>`),
      page(I('M1 1l5 5 5-5') + I('M1 1l5 5 5-5', 'style="transform:rotate(180deg)"'), IN)]},
    {name: 'the same arrow beside different symbols at the left, a clear button in one field, a help symbol above it, a state symbol beside the arrow', rule: 'ok', each: true, html: [
      page(I('M1 1l5 5 5-5') + I('M1 1l5 5 5-5').replace('<select', '<div style="display:flex;justify-content:space-between;height:24px">Phase<svg width="16" height="16"><path d="M8 1v14"/></svg></div><select').replace('class="v"', 'class="v" style="top:44px"'), IN),
      page(I('M1 1l5 5 5-5') + I('M1 1l5 5 5-5').replace('<svg class="v"', '<svg width="16" height="16" style="position:absolute;right:36px;top:16px"><path d="M8 1v14"/></svg><svg class="v"'), IN),
      page(I('M1 1l5 5 5-5') + I('M1 1l5 5 5-5').replace('M4 4h16v16H4z', 'M12 2l9 20H3z'), IN),
      page(I('M1 1l5 5 5-5') + I('M1 1l5 5 5-5').replace('</select>', `</select><button aria-label="Leeren" style="position:absolute;right:32px;top:0;width:48px;height:48px;padding:0;border:0;background:none">${S.replace('class="s" ', '')}</button>`), IN)]},
    {name: 'an arrow drawn at the right by the text of the value at the left, an arrow in a button that only shows it', rule: 'ok', each: true, html: [
      page(`<div class="w" style="background:#eee"><span class="t">Woche</span>${N.replace('style="', 'style="opacity:0;position:absolute;inset:0;')}</div>`.repeat(2), `${IN}.w{height:48px}.t{display:inline-block;width:120px;padding:12px}.t::after{content:"";position:absolute;right:16px;top:18px;width:8px;height:8px;border:solid #345;border-width:0 2px 2px 0;transform:rotate(45deg)}`),
      page(`<div class="w">${N}<button tabindex="-1" aria-hidden="true" style="position:absolute;right:0;top:0;width:44px;height:48px;padding:0;border:0;background:none"><svg viewBox="0 0 12 8" width="12" height="8"><path d="M1 1l5 5 5-5"/></svg></button></div>`.repeat(2), IN)]},
    {name: 'arrows drawn by the box around the field, by a picture, over the field beside a help symbol', rule: 'ok', each: true, html: [
      page(`<div class="a">${N}</div><div class="a">${N}</div>`, `.a{margin:8px;background:url('data:image/svg+xml,<svg/>') no-repeat right}`),
      page(`<div style="margin:8px">${N}<img alt="" src="data:image/svg+xml,<svg/>" style="width:12px;height:8px"></div>`.repeat(2)),
      page(['<svg width="16" height="16"><path d="M8 1v14"/></svg>', ''].map((x) => `<label class="w">Woche ${x}${N}${x}<svg class="v" viewBox="0 0 12 8" width="12" height="8"><path d="M1 1l5 5 5-5"/></svg></label>`).join(''), '.w{position:relative;display:block;width:200px;margin:8px}.w select{display:block}.w .v{position:absolute;right:12px;top:44px}')]},
    {name: 'the same SVG arrow under a label with a star, the same picture in two colors', rule: 'ok', each: true, html: [
      page(['r', ''].map((c) => `<label class="${c}" style="display:block;margin:8px">Woche ${N}<svg viewBox="0 0 12 8" width="12" height="8"><path d="M1 1l5 5 5-5"/></svg></label>`).join(''), '.r::after{content:"*"}'),
      page(['234', 'fff'].map((c) => `<select style="${F};display:block;margin:8px;appearance:none;background:url('data:image/svg+xml,<svg fill=%22%23${c}%22/>') no-repeat right"><option>Phase</option></select>`).join(''))]},
    {name: 'the same arrow on two surfaces, one label with a star', rule: 'ok', html: page(`<label class="a r">Woche<br>${N}</label><label class="a">Phase<br>${N}</label><div style="background:#234;color:#fff"><label class="a">Jahr<br>${N}</label></div>`, '.a::after{content:"";display:inline-block;width:10px;height:10px;border:solid;border-width:0 2px 2px 0;transform:rotate(45deg)}.r::before{content:"*"}')},
    {name: 'words after a plain number, an arrow bound to the word after it', rule: 'ok', html: page('<p style="width:min-content">12 Trainingseinheiten</p><p style="width:min-content">Älter als heute ←\u00a0Zurück</p>')},
    {name: 'number alone above its unit', rule: 'apart', html: page('<p style="width:24px">43 %</p>')},
    {name: 'links in running text, and fields in a group', rule: 'ok', html: page('<p style="width:200px;line-height:1.5">Quelle: <a href="#a">Carolina Panthers season</a>, <a href="#b">Houston Texans season</a></p><fieldset style="width:300px;display:grid;grid-template-columns:1fr 1fr;gap:8px"><label style="display:grid">Heim<input style="height:48px;width:100%;box-sizing:border-box"></label><label style="display:grid">Gast<input style="height:48px;width:100%;box-sizing:border-box"></label></fieldset>')},
    {name: 'number that stays with its word', rule: 'ok', html: page('<p style="width:110px">3\u00a0·\u00a0Pause danach weiter</p><p>16 Uhr</p>')},
    {name: 'number away from its unit in a sentence', rule: 'apart', html: page('<p style="width:min-content">Noch 1000 min bis dahin</p>')},
    {name: 'range on two lines', rule: 'apart', html: page('<p style="width:min-content">ab 120–135 an</p>')},
    {name: 'time away from „Uhr“, day away from its month', rule: 'apart', each: true, html: [page('<p style="width:min-content">um 16:00 Uhr</p>'), page('<p style="width:min-content">Samstag,\u00a026. Dezember</p>'), page('<p style="width:min-content">am\u00a03. Okt.</p>')]},
    {name: 'end of a sentence with a number, a list number', rule: 'ok', html: page('<p style="width:min-content">Punkte: 26. Danach Pause. Platz 3. Uhren</p>')},
    {name: 'a day in a range away from its month, days, values, times and weeks in a range, a date with spaces, English dates and times', rule: 'apart', each: true, html: [
      page('<p style="width:min-content">26.–\u206028. Dezember</p>'), page('<p style="width:min-content">26.\u00a0– 28.\u00a0Dezember</p>'), page('<p style="width:min-content">60\u00a0%\u00a0– 70\u00a0%</p>'),
      page('<p style="width:min-content">09:30\u00a0Uhr\u00a0– 10:30\u00a0Uhr</p>'), page('<p style="width:min-content">Von\u00a09\u00a0– 10:30\u00a0Uhr</p>'), page('<p style="width:min-content">9:30\u00a0Uhr\u00a0– 9:45\u00a0Uhr</p>'), page('<p style="width:min-content">Dauer 8\u00a0– 12\u00a0Wochen</p>'), page('<p style="width:min-content">09:30\u00a0— 10:30</p>'),
      page('<p style="width:min-content">26.\u00a012. 2026</p>'), page('<p style="width:min-content">26.\u00a0Dez.\u00a0– 3.\u00a0Jan.</p>'), page('<p style="width:min-content">04.01.–10.01.</p>'),
      page('<p style="width:min-content">26 December</p>'), page('<p style="width:min-content">December 26, 2026</p>'), page('<p style="width:min-content">4:30 PM</p>')]},
    {name: 'an ordinal before a word that starts like a month, a dash after a numbered label, two values with other units, a month before a counted number', rule: 'ok', each: true, html: [
      page('<p style="width:min-content">Mein 5. Marathon, bei der 3. Marke</p>'), page('<p style="width:min-content">Woche\u00a016\u00a0– 42\u00a0km locker</p>'), page('<p style="width:min-content">5\u00a0km\u00a0– 10\u00a0min Pause</p>'),
      page('<p style="width:min-content">26\u00a0– 3\u00a0km weniger</p>'), page('<p style="width:min-content">In May 12 workouts</p>'),
      page('<p style="width:min-content">KW\u00a016 April\u00a02026, Phase\u00a02 August bis Oktober</p>'), page('<p style="width:min-content">Mittel im\u00a0April 12\u00a0°C</p>'), page('<p style="width:min-content">32\u00a0km\u00a0– 10\u00a0km im Renntempo</p>'),
      page('<p style="width:min-content">Taper week\u00a03\u00a0— 12\u00a0km easy</p>'), page('<p style="width:min-content">Etappe\u00a02\u00a0– 14\u00a0km</p>')]},
    {name: 'date on two lines', rule: 'apart', html: page('<p style="width:min-content">Stand 2026-12-26</p>')},
    {name: 'number, range and unit that stay together', rule: 'ok', html: page('<p style="width:min-content">RPE 2–\u20603 dann 10\u00a0min bei L-7 und Woche 16 m-förmig</p><p data-outside-text style="width:min-content">Lauf 10 km 2–3</p>')},
    {name: 'arrow at the start of a line in a flex row', rule: 'lone-mark', html: page('<div style="display:flex;flex-wrap:wrap;width:150px"><strong>Bohnen öffnen</strong><span>→ Setup prüfen</span></div>')},
    {name: 'arrow at the start of a line', rule: 'lone-mark', html: page('<p style="width:min-content">Bohnen\u00a0öffnen → Setup</p>')},
    {name: 'arrow at the start of a line, bound to the word after it', rule: 'lone-mark', html: page('<p style="width:130px">Bohnen öffnen →\u00a0Setup prüfen</p>')},
    {name: 'range of times with spaces, range with one unit', rule: 'apart', each: true, html: [page('<p style="width:62px">09:30\u00a0– 10:30</p>'), page('<p style="width:min-content">3\u00a0– 5\u00a0min</p>')]},
    {name: 'date before a number after a dash, range with spaces that stays together', rule: 'ok', html: page('<p style="width:min-content">26.12.2026\u00a0– 3\u00a0offene</p><p style="width:min-content">Woche\u00a016\u00a0– 12 Läufe</p><p style="width:min-content">Von 09:30\u00a0–\u2060\u00a010:30 Pause</p>')},
    {name: 'texts on top of each other', rule: 'overlap', html: page('<p style="margin:0">Heute frei</p><p style="margin:-20px 0 0">Morgen Lauf</p>')},
    {name: 'text shrunk by a transform', rule: 'small', html: page('<nav style="transform:scale(.7)"><a>Start</a></nav>')},
    {name: 'tight heading', rule: 'leading', html: page('<h1 style="line-height:1.1">Plan der Woche</h1>')},
    {name: 'open dialog in its backdrop', rule: 'ok', html: page('<p>Inhalt</p><div style="position:fixed;inset:0;background:#0008"><div role="dialog" aria-modal="true" style="margin:120px 20px;background:#fff">Sicherung</div></div>')},
    {name: 'high bar that keeps a closed dialog', rule: 'bar', html: page('<p>Inhalt</p><nav style="position:fixed;inset:auto 0 0;height:40vh;background:#fff">Start<div role="dialog" hidden>Sicherung</div></nav>')},
    {name: 'bar that takes the window', rule: 'bar', html: page('<p>Inhalt</p><nav style="position:fixed;inset:auto 0 0;height:40vh;background:#fff">Start</nav>')},
    {name: 'content under a bar', rule: 'covered', html: page('<main style="height:1500px;position:relative"><p style="position:absolute;bottom:0;margin:0">Letzter Eintrag</p></main><nav style="position:fixed;inset:auto 0 0;height:56px;background:#fff">Start</nav>')},
    {name: 'title capped before it has grown', rule: 'growth', html: page('<h1>Plan</h1>', 'h1{font-size:min(1.5rem,30px)}')},
    {name: 'text in fixed pixels', rule: 'growth', html: page('<p style="font-size:16px">Plan</p>')},
  ]);
  const fontFixtures = (url) => {
    const inter = (body, style = '', src = url, family = 'Inter') => page(body, `@font-face{font-family:Inter;src:url("${src}")}body,button,input,select,textarea{font-family:${family},sans-serif}h1,h2{font-weight:600}${style}`);
    const local = (src) => inter(all).replace('src:url(', `src:${src},url(`);
    const all = '<h1>Plan der Woche</h1><p>Öl, Maß, 3\u00a0–\u00a05\u00a0km ≥ 2 → Größe</p><button>Sichern</button><input value="Bohne"><select><option>Phase</option></select>';
    const standIn = '@font-face{font-family:"Inter fallback Arial";src:local("Arial"),local("Liberation Sans");size-adjust:106.23%}body,button,input,select,textarea{font-family:Inter,"Inter fallback Arial",sans-serif}';
    return each([
      {name: 'every text in the shared font', rule: 'ok', html: inter(all)},
      {name: 'the shared style sheet, whose stand-ins are installed fonts', rule: 'ok', html: inter(all, standIn)},
      {name: 'what nobody sees in another font: hidden parts in front of a text, closed elements, a text for screen readers', rule: 'ok', html: inter(`${all}<p class="h">Lauf</p><p class="o">Rad</p><details><summary>Mehr</summary><p class="g">Alt</p></details><span class="r">Nur vorgelesen</span>`,
        '.h::before{content:"▸";font-family:Georgia;display:none}.o::before{content:"▸";font-family:Georgia;visibility:hidden}.g::before{content:"▸";font-family:Georgia}.r::before{content:"▸";font-family:Georgia}.r{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}')},
      {name: 'a list mark on an element that is no list item, a picture and a number in front of a text', rule: 'ok', html: inter(`${all}<p class="m">Lauf</p><p class="i">Rad</p><p class="c">Eins</p>`,
        '.m{list-style-type:"▸ "}.i::before{content:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%278%27 height=%278%27/%3E");font-family:Georgia}.c::before{counter-increment:c;content:counter(c) ". "}')},
      {name: 'outside text with a character that the file lacks, also typed into fields', rule: 'ok', html: inter('<p data-outside-text>日本 🏁 Lauf</p><input value="日本"><textarea>🏁</textarea><select><option data-outside-text>日本</option></select>')},
      {name: 'controls without a text, and hidden ones, in the font of the browser', rule: 'ok', html: inter(`${all}<div class="b"><input type="checkbox"><input type="radio"><input type="range"><input type="color"><input type="hidden" value="x"><button hidden>Alt</button></div>`, '.b *{font:menu}')},
      {name: 'marks of the file and drawn boxes in front of a text, bullets, a name only for screen readers', rule: 'ok', html: inter('<p class="m">Heute</p><p class="q">Morgen</p><p class="n">Alt</p><ul><li>Lauf</li></ul><ol><li>Rad</li></ol>', '.m::before{content:"→ "}.q::before{content:"";width:8px;height:8px;display:inline-block}.n::before{content:"• " / "✕"}')},
      {name: 'family name in small letters', rule: 'ok', html: inter(all, '', url, 'inter')},
      {name: 'system font', rule: 'font', html: inter(all, '', url, 'system-ui')},
      {name: 'font file missing, or loaded under another name', rule: 'font', each: true, html: [inter(all, '', 'data:font/woff2;base64,AAAA'), inter(all).replace('font-family:Inter;', 'font-family:Other;').replace('<h1>', '<h1 style="font-family:Inter,Other">')]},
      {name: 'installed font instead of the file, before it, and under a media query', rule: 'font', each: true, html: [inter(all).replace(/src:url\([^)]*\)/, 'src:local("Inter Regular"),local("DejaVu Sans"),local("Arial")'), local('local("Inter Regular")'), inter(all, '@media all{@font-face{font-family:Inter;src:local("Inter")}}')]},
      {name: 'another file under the same name, one that is only 1 % wider, a file without its bold weights, a file without digits', rule: 'font', each: true, html: [inter(all).replace('font-family:Inter;', 'font-family:Inter;size-adjust:104%;'), inter(all).replace('font-family:Inter;', 'font-family:Inter;size-adjust:101%;'), inter(all).replace('font-family:Inter;', 'font-family:Inter;font-weight:400;'), inter(all).replace('font-family:Inter;', 'font-family:Inter;unicode-range:U+41-7A;')]},
      {name: 'text in front of, behind and beside another text, placeholder, options and fields in another font', rule: 'font', each: true, html: [
        inter(all, 'p::before{content:"Heute ";font-family:Georgia}'), inter(all, 'p::after{content:" Heute";font-family:Georgia}'), inter(`${all}<ul><li>Lauf</li></ul>`, 'li{list-style-type:"– "}li::marker{font-family:Georgia}'),
        inter(all, 'p::before{counter-increment:c;content:counter(c);font-family:Georgia}'),
        inter(`${all}<input placeholder="Suchen">`, '::placeholder{font-family:Georgia}'), inter(`${all}<select style="font:menu"><option>Phase</option></select>`), inter(`${all}<textarea style="font:menu">Notiz</textarea>`)]},
      {name: 'own mark in front of, behind and beside a text, in a placeholder, an option and a button that the file lacks', rule: 'glyph', each: true, html: [
        inter(all, 'p::before{content:"\\25B8 "}'), inter(all, 'p::after{content:" " attr(data-mark)}').replace('<p>', '<p data-mark="▾">'), inter(`${all}<ul><li>Lauf</li></ul>`, 'li{list-style-type:"▸ "}'),
        inter(all, 'p::before{content:"▸";content:counter(list-item,disclosure-closed) / ""}'), inter(all, 'p::before{content:"\\22 \\2715"}'), inter(`${all}<select><optgroup label="✕ Phase"><option>Eins</option></optgroup></select>`),
        inter(`${all}<input placeholder="✕ Suchen">`), inter(`${all}<select><option>✕ Phase</option></select>`), inter(`${all}<input type="button" value="✕ Weg">`)]},
      {name: 'the three weights, a badge in a heading, a marked title of another element, a smaller text before the title, a button that is only a symbol', rule: 'ok', html: inter(`${all}<h2>Heute <small class="l">Neu</small></h2><h2><small class="l">Neu</small> Morgen</h2><button style="font-weight:700" aria-label="Schließen"><svg width="8" height="8"></svg></button><p><strong class="l">Rad</strong> am Abend</p><div role="heading" aria-level="3" class="t">Morgen</div>`, '.l{font-weight:500}small{font-size:.8rem}.t{font-weight:600}')},
      {name: 'a weight outside the three: the default of the browser for strong, lighter, in between, in a control, in an empty field, in front of a text, through the axis', rule: 'weight', each: true, html: [
        inter(all, 'p{font-weight:300}'), inter(`${all}<input class="e">`, '.e{font-weight:700}'),
        inter(`${all}<p><strong>Rad</strong></p>`), inter(all, 'p{font-weight:550}'), inter(all, 'input{font-weight:700}'), inter(all, 'p::before{content:"Heute ";font-weight:700}'), inter(all, 'p{font-variation-settings:"wght" 680}')]},
      {name: 'a title in the weight of a text, on every level, also with a lighter badge, in one half and by its role', rule: 'weight', each: true, html: [
        ...[3, 4, 5, 6].map((n) => inter(`${all}<h${n}>Heute</h${n}>`, `h${n}{font-weight:500}`)),
        inter(`${all}<h2><span class="l">Heute</span> <span>frei</span></h2>`, '.l{font-weight:400}'), inter(`${all}<h2><span>Heute</span> <span class="l">frei</span></h2>`, '.l{font-weight:400}'),
        inter(all, 'h1{font-weight:500}'), inter(`${all}<h2><span class="l">Heute</span> <small class="t">Neu</small></h2>`, '.l{font-weight:400}.t{font-weight:600;font-size:.8rem}'), inter(`${all}<div role="heading" aria-level="2">Heute</div>`)]},
      {name: 'one heading in another font', rule: 'font', html: inter(`${all}<h2>Heute</h2>`, 'h2{font-family:Georgia}')},
      {name: 'identifier in another font', rule: 'font', html: inter(`${all}<code>86ac173c</code>`)},
      {name: 'text from outside in another font', rule: 'font', html: inter(`${all}<p data-outside-text style="font-family:Arial">Lauf</p>`)},
      {name: 'field with the font of the browser', rule: 'font', html: inter(`${all}<input value="Mahlgrad" style="font:menu">`)},
      {name: 'own marks that the file lacks', rule: 'glyph', count: 3, html: inter(`${all}<p>Heute ✕▸※</p>`)},
      {name: 'own mark as an emoji', rule: 'glyph', html: inter(`${all}<p>Achtung ⚠\ufe0f</p>`)},
      {name: 'range with a word joiner', rule: 'ok', html: inter('<p>3–\u20605 km</p>')},
    ]);
  };
  globalThis.xfText = {check, sizes, growth, covered, font, fixtures, fontFixtures};
})();
