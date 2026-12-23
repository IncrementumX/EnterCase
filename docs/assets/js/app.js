/* Behaviour shared by the site and the library. A classic script with no imports and no requests,
   so it runs from a downloaded file. Without it every option, step and figure is still on the page. */
(function () {
  'use strict';
  var all = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  // option switch: .seg[data-switch=name] shows one of the [data-name=value] blocks
  all('[data-switch]').forEach(function (seg) {
    var name = seg.getAttribute('data-switch');
    var pick = function (value) {
      all('button', seg).forEach(function (b) { b.setAttribute('aria-pressed', String(b.value === value)); });
      all('[data-' + name + ']').forEach(function (el) { el.hidden = el.getAttribute('data-' + name) !== value; });
    };
    seg.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { pick(b.value); b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } });
    pick((seg.querySelector('[aria-pressed="true"]') || seg.querySelector('button')).value);
  });

  // the narrow drawing takes its explanations from the wide one before it, box by box
  all('.flow[data-readout] + .tall').forEach(function (tall) {
    var wide = tall.previousElementSibling, name = function (n) { return n.querySelector('.nm').textContent; }, says = {};
    all('[data-k]', wide).forEach(function (n) { says[name(n)] = n.getAttribute('data-k'); });
    all('g', tall).forEach(function (n) { if (says[name(n)]) { n.setAttribute('data-k', says[name(n)]); n.setAttribute('tabindex', '0'); } });
    tall.setAttribute('data-readout', wide.getAttribute('data-readout')); tall.setAttribute('role', 'group');
  });

  // diagram: pointing at a step, or focusing it, explains it underneath
  all('.flow[data-readout]').forEach(function (flow) {
    var out = document.getElementById(flow.getAttribute('data-readout'));
    var idle = out.innerHTML; out.hidden = false;
    all('[data-k]', flow).forEach(function (n) {
      var show = function () { out.textContent = n.getAttribute('data-k'); };
      var rest = function () { if (document.activeElement !== n) out.innerHTML = idle; };
      n.addEventListener('mouseenter', show); n.addEventListener('focus', show);
      n.addEventListener('mouseleave', rest); n.addEventListener('blur', function () { out.innerHTML = idle; });
    });
  });

  // a PDF takes a new tab with a mouse and opens in place on a phone, where Back returns to the page
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) all('a[href$=".pdf"]').forEach(function (a) { a.target = '_blank'; });

  // copy a command; a browser that refuses the clipboard gets the text selected instead
  all('.cmd button').forEach(function (b) {
    b.addEventListener('click', function () {
      var code = b.parentNode.querySelector('code');
      var said = function (t) { b.textContent = t; setTimeout(function () { b.textContent = 'Copy'; }, 1600); };
      var select = function () { getSelection().selectAllChildren(code); said('Selected'); };
      if (navigator.clipboard) navigator.clipboard.writeText(code.textContent).then(function () { said('Copied'); }, select); else select();
    });
  });

  // a button that moves the reader to the next option of a switch
  all('[data-pick]').forEach(function (b) {
    var to = b.getAttribute('data-pick').split(':');
    b.addEventListener('click', function () { document.querySelector('[data-switch="' + to[0] + '"] [value="' + to[1] + '"]').click(); });
  });

  // tabs: the address names a tab, a part of it or an appendix, and only that tab is on screen
  var tabs = all('[data-tab]');
  if (tabs.length) {
    var here = null, open = null;
    var mark = function () {                                  // the index follows the reading
      if (!here) return;
      var part = function (a) { return document.getElementById(a.getAttribute('href').slice(1)); };
      var links = all('.index a', here), seen = links.filter(function (a) { return part(a).offsetParent; }), on = null;
      seen.forEach(function (a) { if (part(a).getBoundingClientRect().top < 140) on = a; });
      if (on && innerHeight + scrollY >= document.documentElement.scrollHeight - 4) on = seen[seen.length - 1];
      links.forEach(function (a) { a.setAttribute('aria-current', String(a === on || part(a) === open)); });
    };
    var route = function (e) {
      var at = decodeURIComponent(location.hash.slice(1));       // a part that left the site opens the tab it was in
      var target = document.getElementById(at) || document.getElementById(at.split('/')[0]) || tabs[0];
      here = target.closest('[data-tab]');
      if (!here) return;
      tabs.forEach(function (t) { t.hidden = t !== here; });
      var pages = all('[data-page]', here), page = target.closest('[data-page]') || pages[0];
      pages.forEach(function (p) { p.hidden = p !== page; });
      open = page;
      all('.index .sub', here).forEach(function (li) { li.hidden = !page || li.getAttribute('data-of') !== page.id; });
      var fold = target.closest('details'); if (fold) fold.open = true;
      all('.bar, .plan-toggle').forEach(function (b) { b.hidden = here === tabs[0]; });
      tabs[0].classList.remove('leaving');
      all('.bar .tabs a').forEach(function (a) { if (a.hash === '#' + here.id) { a.setAttribute('aria-current', 'page'); a.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } else a.removeAttribute('aria-current'); });
      document.title = (here.getAttribute('data-tab') ? here.getAttribute('data-tab') + ' | ' : '') + 'Enter AI Deployment Case';
      var place = e && history.state && history.state.y;         // Back returns the reader to the link that was followed
      if (place != null) scrollTo(0, place); else if (target === here || target === page) scrollTo(0, 0); else target.scrollIntoView();
      mark();
    };
    document.addEventListener('click', function (e) { var a = e.target.closest('a[href^="#"]'); if (a && a.hash !== location.hash) try { history.replaceState({ y: scrollY }, ''); } catch (x) {} });
    addEventListener('hashchange', route); addEventListener('scroll', mark, { passive: true }); route();
  }

  // the front page lifts away before the first tab comes in
  all('.front .btn').forEach(function (b) {
    b.addEventListener('click', function (e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      e.preventDefault(); b.closest('.front').classList.add('leaving');
      setTimeout(function () { location.hash = b.hash; }, 300);
    });
  });

  // front page: a wave of points under the text, an orange crest and one grey echo, swaying slowly.
  // Colours are solid, mixed with the canvas grey: with transparent ones Chrome paints stray dark points
  all('.front canvas').forEach(function (canvas) {
    var g = canvas.getContext('2d'), css = getComputedStyle(document.documentElement), TAU = Math.PI * 2, PITCH = 16;
    var still = matchMedia('(prefers-reduced-motion: reduce)').matches, W = 0, H = 0, raf = 0, start = 0, last = 0;
    var rgb = function (name) { var n = parseInt(css.getPropertyValue(name).trim().slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; };
    var paper = rgb('--fill'), orange = rgb('--orange'), ink = rgb('--ink');
    var mix = function (c, a) { return 'rgb(' + c.map(function (v, i) { return Math.round(paper[i] + (v - paper[i]) * a); }).join() + ')'; };
    var band = function (x, middle, half, colour) {           // the points of one column that fall in one band, largest in its middle
      g.fillStyle = colour;
      for (var y = H - (Math.floor((H - middle + half) / PITCH) + 0.5) * PITCH; y < middle + half; y += PITCH) {
        var d = Math.abs(y - middle) / half;
        if (d < 1) { g.beginPath(); g.arc(x, y, 0.6 + 1.5 * (1 - d * d), 0, TAU); g.fill(); }
      }
    };
    var paint = function (seconds) {
      var sway = 0.34 + 0.07 * Math.sin(TAU * seconds / 48);
      g.clearRect(0, 0, W, H);
      for (var x = W - PITCH / 2; x > 0; x -= PITCH) {
        var u = x / W, k = Math.min(1, Math.max(0, (u - 0.1) / 0.7)), a = k * k * (3 - 2 * k), half = PITCH * (1.1 + 1.1 * u);
        var crest = H * (0.93 - 0.5 * Math.pow(u, 2.6) - 0.05 * u + 0.055 * Math.sin(TAU * (u * 0.95 + sway)) * (0.4 + u)) + half;
        if (a > 0.02) { band(x, crest, half, mix(orange, 0.7 * a)); band(x, crest + PITCH * (3.5 + 5 * u), half, mix(ink, 0.2 * a)); }
      }
    };
    var tick = function (now) {
      raf = requestAnimationFrame(tick);
      if (now - last > 32) { last = now; paint((now - start) / 1000); }
    };
    new ResizeObserver(function () {                          // also tells when the front page is hidden or comes back
      var r = window.devicePixelRatio || 1;
      cancelAnimationFrame(raf); W = canvas.clientWidth; H = canvas.clientHeight;
      if (!W) { start = 0; return; }
      canvas.width = Math.round(W * r); canvas.height = Math.round(H * r); g.setTransform(r, 0, 0, r, 0, 0);
      start = start || performance.now(); paint((performance.now() - start) / 1000 * !still);
      if (!still) raf = requestAnimationFrame(tick);
    }).observe(canvas);
  });

})();

/* Architecture: the drawing of the two workflows. The two switches are the option switch of the site; this part adds the layer and the
   step that are open, the lines of Tech Layers and the keys. What is open is on the root (data-layer, data-step) and in memory, never in
   the address, which belongs to the tabs. Without it the page has both workflows, whole, in Tech Layers. */
(function () {
  'use strict';
  var all = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var calm = matchMedia('(prefers-reduced-motion: reduce)');
  var shown = function (n) { return n.getClientRects().length > 0; };
  var set = function (n, at) { for (var k in at) n.setAttribute(k, typeof at[k] === 'number' ? Math.round(at[k] * 10) / 10 : at[k]); };

  // the lines. A route is written on its path: from and to as "step.side@place", a fraction of the side up to 1, pixels above it, counted
  // from the far end when negative, or a letter for the middle of a step above; data-by are the turns on the way
  var box = function (stk, id) {
    var n = stk.querySelector('[data-id="' + id + '"]'), base = stk.getBoundingClientRect(), z = base.width / stk.offsetWidth || 1;
    var r = n.getBoundingClientRect(), whole = n.closest('.wf-letter') ? n.closest('.wf-letter').getBoundingClientRect() : r, field = n.classList.contains('wf-fd');
    return { l: ((field ? r : whole).left - base.left) / z, r: ((field ? r : whole).right - base.left) / z, t: (whole.top - base.top) / z, b: (whole.bottom - base.top) / z };
  };
  var squeeze = function (stk) { return +getComputedStyle(stk).getPropertyValue('--squeeze') || 1; };   // on the phone the columns are closer, and the sideways distances with them
  var end = function (stk, s) {
    var m = s.match(/^(\w+)\.([lrtb])(?:@(-?[\d.]+|[ABS]))?$/), q = box(stk, m[1]), side = m[2], o = m[3] || '.5', w = q.r - q.l, h = q.b - q.t;
    var along = function (n) { var v = +o; return v < 0 ? n + v : v > 1 ? Math.min(v, n - 8) : n * v; };
    if (/[ABS]/.test(o)) { var c = box(stk, o === 'A' ? 'returns' : 'rule'); return { side: side, x: o === 'S' ? c.l - 11 * squeeze(stk) : (c.l + c.r) / 2, y: q.t }; }
    return { side: side, x: side === 'l' ? q.l : side === 'r' ? q.r : q.l + along(w), y: side === 't' ? q.t : side === 'b' ? q.b : q.t + along(h) };
  };
  var route = function (stk, n) {
    var a = end(stk, n.getAttribute('data-from')), b = end(stk, n.getAttribute('data-to')), by = n.getAttribute('data-by'), p = [[a.x, a.y]], flat = function (e) { return e.side === 'l' || e.side === 'r'; };
    if (by) {
      by.split(' ').forEach(function (s) { var m = s.match(/^([xy]):(\w+)\.([lrtb])([+-][\d.]+)?$/), v = box(stk, m[2])[m[3]] + (m[4] ? +m[4] * (m[1] === 'x' ? squeeze(stk) : 1) : 0), last = p[p.length - 1]; p.push(m[1] === 'x' ? [v, last[1]] : [last[0], v]); });
      p.push(flat(b) ? [p[p.length - 1][0], b.y] : [b.x, p[p.length - 1][1]]);
    } else if (flat(a)) { if (Math.abs(a.y - b.y) > 1.5) { var x = (a.x + b.x) / 2; p.push([x, a.y], [x, b.y]); } else b.y = a.y; }
    else if (Math.abs(a.x - b.x) > 1.5) { var y = (a.y + b.y) / 2; p.push([a.x, y], [b.x, y]); } else b.x = a.x;
    p.push([b.x, b.y]);
    return p.filter(function (q, i) { return !i || Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) > .6; });
  };
  var trace = function (p, radius, closed) {                 // a path with its corners rounded
    var n = p.length, at = function (v) { return v.map(function (k) { return Math.round(k * 10) / 10; }); };
    var bend = function (i) {
      var a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n], u = Math.hypot(b[0] - a[0], b[1] - a[1]), w = Math.hypot(c[0] - b[0], c[1] - b[1]), k = Math.min(radius, u / 2, w / 2);
      return 'L' + at([b[0] - (b[0] - a[0]) / u * k, b[1] - (b[1] - a[1]) / u * k]) + 'Q' + at(b) + ' ' + at([b[0] + (c[0] - b[0]) / w * k, b[1] + (c[1] - b[1]) / w * k]);
    };
    if (closed) return 'M' + p.map(function (_, i) { return bend(i); }).join('').slice(1) + 'Z';
    return 'M' + at(p[0]) + p.slice(1, -1).map(function (_, i) { return bend(i + 1); }).join('') + 'L' + at(p[n - 1]);
  };
  var tag = function (g, x, y, left) {
    var words = g.querySelector('text'), w = words.getComputedTextLength() + 20; if (left) x += w / 2;
    set(g.querySelector('rect'), { width: w, x: x - w / 2, y: y - 11 }); set(words, { x: x, y: y + 4 });
  };
  var draw = function (stk) {
    if (!shown(stk) || getComputedStyle(stk).getPropertyValue('--lines').trim() !== '1') return;
    var at = function (id) { return box(stk, id); }, first = at('b1'), old = !stk.querySelector('[data-id="writer"]'), frame, dots = all('.wf-o', stk);
    if (old) { var x = at('t1').l - 8, y = first.t - 16, R = at('r3').r + 8, B = at('b4').b + 14; frame = [[x, y], [R, y], [R, B], [x, B]]; }
    else { var k = squeeze(stk), X = at('verify').l - 11 * k, X1 = at('writer').l - 8 * k, R1 = at('reviewer').r + 8 * k, T = at('b3').t - 12, M = at('b3').b + 12, B1 = at('b4').b + 14; frame = [[X1, M], [X, M], [X, T], [R1, T], [R1, B1], [X1, B1]]; }
    set(stk.querySelector('.wf-fr'), { d: trace(frame, old ? 12 : 10, true) }); tag(stk.querySelector('.wf-frl'), frame[0][0] + 16, frame[0][1], true);
    var ways = all('.wf-e', stk).map(function (n, i) { var p = route(stk, n); set(n, { d: trace(p, 10) }); set(dots[i], { cx: p[0][0], cy: p[0][1] }); return p; });
    all('.wf-lb', stk).forEach(function (g) { var w = g.getAttribute('data-at').split(' ').map(Number), a = ways[w[0]][w[1]], b = ways[w[0]][w[1] + 1]; tag(g, a[0] + (b[0] - a[0]) * w[2], a[1] + (b[1] - a[1]) * w[2]); });
  };
  // a step in focus lights its links and the steps at their other end
  var light = function (stk, id) {
    var near = {}; near[id] = true;
    all('.wf-eg [data-e], .wf-pt [data-e]', stk).forEach(function (n) {
      var hit = false; n.getAttribute('data-e').split(' ').forEach(function (e) { var p = e.split('>'); if (p[0] === id || p[1] === id) { hit = near[p[0]] = near[p[1]] = true; } });
      n.classList.toggle('on', hit); if (n.hasAttribute('marker-end')) n.setAttribute('marker-end', 'url(#wf-m' + (hit || n.classList.contains('wrong') ? 2 : 1) + ')');
    });
    all('.wf-card', stk).forEach(function (n) { n.classList.toggle('lit', !!near[n.getAttribute('data-n')]); }); stk.classList.toggle('hot', !!id);
  };

  all('.wf').forEach(function (root) {
    var details = {}, open = {}, fold = {}, was = '', say = root.querySelector('.wf-say'), top = document.querySelector('.site .bar');
    all('.wf-flow', root).forEach(function (n) { var k = n.getAttribute('data-workflow'); details[k] = n.querySelector('.wf-insp'); open[k] = n.getAttribute('data-open'); fold[k] = k === 'proposed'; });   // on the phone the five proposed layers start closed, all in sight; the original starts on the layer where its summaries enter the wrong fields
    var pressed = function (name) { return root.querySelector('[data-switch="' + name + '"] [aria-pressed="true"]').value; };
    var flow = function () { return root.querySelector('.wf-flow.' + pressed('workflow')); }, view = function () { return flow().querySelector('[data-view="' + pressed('view') + '"]'); };
    var layer = function () { return root.getAttribute('data-layer'); }, step = function () { return root.getAttribute('data-step') || ''; };
    var put = function (l, s) { root.setAttribute('data-layer', l); if (s) root.setAttribute('data-step', s); else root.removeAttribute('data-step'); };
    var narrow = function () { return getComputedStyle(flow().querySelector('.wf-fig')).getPropertyValue('--narrow').trim() === '1'; };
    var phone = function () { return getComputedStyle(flow().querySelector('.wf-fig')).getPropertyValue('--phone').trim() === '1'; };
    var folded = function () { return phone() && fold[pressed('workflow')] && !step(); };
    var card = function (id) { return all('.wf-card[data-n="' + id + '"]', view()).filter(shown)[0]; };
    var layerOf = function (id) { return flow().querySelector('[data-view="layers"] .wf-card[data-n="' + id + '"]').closest('[data-l]').getAttribute('data-l'); };
    var order = function () { return all('[data-view="layers"] .wf-card', flow()).map(function (n) { return n.getAttribute('data-n'); }); };

    var paint = function () {                                // writes on the page what is open
      var f = flow(), v = view(), l = layer(), s = step(), whole = pressed('view') === 'layers', small = narrow(), shut = folded(), box = details[pressed('workflow')], under = f.querySelector('.wf-under');
      if (top && top.offsetHeight) root.style.setProperty('--wf-top', top.offsetHeight + 'px');
      all('.wf-panel, .wf-rest', f).forEach(function (n) { n.hidden = n.getAttribute('data-l') !== l || (!!s && !small && n.classList.contains('wf-rest')); });
      all('.wf-block', f).forEach(function (n) { var on = n.getAttribute('data-l') === l && !shut; n.classList.toggle('on', on); n.setAttribute('aria-expanded', String(on)); });
      root.toggleAttribute('data-fold', fold[pressed('workflow')] && !s);   // at any width, and the style reads it only on the phone: written later, with the tab on screen, it would move the page under a link to a section below
      all('.wf-card', f).forEach(function (n) { n.setAttribute('aria-expanded', String(n.getAttribute('data-n') === s)); });
      all('.wf-det', box).forEach(function (n) { n.hidden = n.getAttribute('data-det') !== s; });
      Object.keys(details).forEach(function (k) { details[k].hidden = details[k] !== box || !s; });
      var home = small ? root : whole ? f.querySelector('.wf-stk') : f.querySelector('.wf-right'); if (box.parentNode !== home) home.appendChild(box);
      all('.wf-rn', under).forEach(function (n) { box.querySelector('[data-det="' + n.getAttribute('data-of') + '"]').appendChild(n); });
      var nodes = s && !whole && !small && box.querySelector('.wf-det:not([hidden]) .wf-rn'); if (nodes) under.appendChild(nodes);   // the Rivet nodes of a step have more room under the steps
      box.style.top = '';
      if (whole) {
        var stk = f.querySelector('.wf-stk'); draw(stk); light(stk, s);
        if (s && !small) { var z = stk.getBoundingClientRect().width / stk.offsetWidth, y = (card(s).closest('.wf-band, .wf-unused').getBoundingClientRect().top - stk.getBoundingClientRect().top) / z; box.style.top = Math.max(0, Math.min(y, stk.offsetHeight - box.offsetHeight)) + 'px'; }   // over the notes on the stops, beside its step
      }
      was = pressed('workflow');
    };
    var show = function (l, s) {                              // opens a layer or a step and says it to a screen reader
      put(l, s); paint(); var f = flow();
      say.textContent = f.querySelector('h4').textContent + ', ' + (s ? details[was].querySelector('[data-det="' + s + '"] h5').textContent : pressed('view') === 'layers' ? 'Tech Layers' : folded() ? 'Overview' : f.querySelector('.wf-block.on b').textContent);
    };
    var fade = function (n, from) { if (n && n.animate && !calm.matches) n.animate([{ opacity: from }, { opacity: 1 }], { duration: from ? 150 : 220, easing: 'ease' }); };
    var bar = function () { return top ? top.offsetHeight : 0; };
    var rise = function (n, under) { var y = n.getBoundingClientRect().top - bar() - under; if (y < -1) scrollTo(0, scrollY + y); };   // what has just opened starts at its top, under the bars that stay on screen
    var openHere = function (l) {                            // on the phone: the row that was touched stays under the finger, and a second touch closes it
      var n = flow().querySelector('.wf-block[data-l="' + l + '"]'), y = n.getBoundingClientRect().top;
      fold[pressed('workflow')] = l === layer() && !folded(); show(l); scrollBy(0, n.getBoundingClientRect().top - y); if (!folded()) fade(view().querySelector('.wf-open'), 0);
    };
    var openLayer = function (l) { if (phone()) { openHere(l); return; } if (l === layer() && !step()) return; show(l); var n = view().querySelector('.wf-open'), line = view().querySelector('.wf-line'); rise(n, getComputedStyle(line).position === 'sticky' ? line.offsetHeight : 0); fade(n, 0); };
    var lift = function (id) {                                // on the phone the sheet covers the foot of the window: its step moves up, to stay in sight
      var n = card(id); if (!n) return; var r = n.getBoundingClientRect(), a = bar(), z = details[pressed('workflow')].getBoundingClientRect().top;
      if (r.top < a || r.bottom > z - 8) scrollBy({ top: r.top - a - Math.max(12, Math.min(44, (z - a - r.height) / 2)), behavior: calm.matches ? 'auto' : 'smooth' });
    };
    var openStep = function (id) { var moved = layerOf(id) !== layer(); show(layerOf(id), id); if (moved && pressed('view') === 'overview') fade(view().querySelector('.wf-open'), 0); else fade(details[pressed('workflow')], .3); if (phone()) lift(id); };
    var closeStep = function () { var id = step(); show(layer()); if (card(id)) card(id).focus({ preventScroll: true }); };
    var go = function (id) {                                  // follows a link: opens the step, puts the focus on it and keeps it under the two bars
      openStep(id); var n = card(id); if (!n) return; n.focus({ preventScroll: true }); if (narrow()) return;
      var y = n.getBoundingClientRect().top, edge = bar() + 80; if (y < edge || y > innerHeight * .7) scrollTo({ top: scrollY + y - edge, behavior: calm.matches ? 'auto' : 'smooth' });
    };

    root.addEventListener('click', function (e) {
      var b = e.target.closest('button'), id = b && b.getAttribute('data-n'); if (!b) return;
      if (b.closest('[data-switch]')) {                       // the site has just shown the other block; each workflow keeps the layer it had open
        var other = was !== pressed('workflow'); if (other) open[was] = layer();
        show(other ? open[pressed('workflow')] : layer(), other ? '' : step()); rise(root, 0); fade(view(), 0);
      } else if (b.classList.contains('wf-block')) openLayer(b.getAttribute('data-l'));
      else if (id) { if (id === step()) closeStep(); else openStep(id); }
      else if (b.hasAttribute('data-go')) go(b.getAttribute('data-go'));
      else if (b.classList.contains('wf-x')) closeStep();
    });
    // keys: arrows go from layer to layer on the line of five and from step to step on the cards, Escape closes the step
    root.addEventListener('keydown', function (e) {
      var d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], t = e.target;
      if (e.key === 'Escape' && step()) { e.preventDefault(); closeStep(); return; }
      if (!d || e.altKey || e.ctrlKey || e.metaKey) return;
      if (t.classList.contains('wf-block')) { var n = t.parentNode.children[+t.getAttribute('data-l') - 1 + d]; if (n) { e.preventDefault(); n.focus(); openLayer(n.getAttribute('data-l')); } return; }
      if (!t.closest('.wf-card, .wf-insp')) return;
      var ids = order(), next = ids[ids.indexOf(step() || t.getAttribute('data-n')) + d]; if (!next) return;
      e.preventDefault(); if (step()) { go(next); return; }
      if (pressed('view') === 'overview' && layerOf(next) !== layer()) openLayer(layerOf(next));
      card(next).focus();
    });
    // pointing at a step, or reaching it by key, shows its links before it is opened
    all('.wf-stk .wf-card', root).forEach(function (n) {
      var stk = n.closest('.wf-stk'), on = function () { if (!step()) light(stk, n.getAttribute('data-n')); }, off = function () { if (!step()) light(stk, ''); };
      if (matchMedia('(hover: hover)').matches) { n.addEventListener('mouseenter', on); n.addEventListener('mouseleave', off); }
      n.addEventListener('focus', function () { if (n.matches(':focus-visible')) on(); }); n.addEventListener('blur', off);
    });

    root.setAttribute('data-ready', ''); paint();
    var width = 0, wait = 0, again = function () { cancelAnimationFrame(wait); wait = requestAnimationFrame(paint); };
    new ResizeObserver(function (r) { var w = Math.round(r[0].contentRect.width); if (w && w !== width) { width = w; again(); } }).observe(root.querySelector('.wf-in'));   // a new width moves the lines; so does the tab when it comes on screen
    addEventListener('beforeprint', function () { root.setAttribute('data-print', pressed('view')); paint(); root.style.setProperty('--pz', Math.min(.68, 1000 / (view().offsetHeight + 130)).toFixed(3)); });
    addEventListener('afterprint', function () { root.removeAttribute('data-print'); paint(); });
  });
})();
