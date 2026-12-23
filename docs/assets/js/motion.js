/* Motion of the site: how one page gives way to another, and the small movements inside the pages.
   Nothing here is needed to read the site. Without this file every page is whole, and only the cover and the drawing move.

   Each movement is one block with a code, and can be taken out alone. A block brings its own styles, all under mo- and its code, and gives the page back
   as it was when it ends. P: from page to page. B: the bar. L: reading. F: the drawing of Architecture. C: the letters and the recorded run. D: surfaces.

   Load it last: the blocks listen after app.js, which changes the page first. C2 and C7 cut the pictures of the letters at places read from them:
   a new letter-1, letter-2 or advisor-sheet-1 needs its places read again.

   The gate below leaves the page still when the reader asks for less motion, when the browser lacks something that the blocks use, and with
   ?motion=off in the address. If a block ever fails, the page loads again at the same address, still, and stays so while this tab is open. */
(function () {
  'use strict';
  var KEY = 'motion', me = document.currentScript && document.currentScript.src, saved = function () { try { return sessionStorage.getItem(KEY); } catch (e) { return null; } };
  var able = window.CSS && CSS.supports && ['selector(:has(a))', '(overflow: clip)', '(translate: none)', '(clip-path: inset(0))'].every(function (q) { return CSS.supports(q); }) &&
    document.body.animate && document.body.getAnimations && 'inert' in document.body && window.IntersectionObserver && window.ResizeObserver;
  if (!able || matchMedia('(prefers-reduced-motion: reduce)').matches || /[?&]motion=off\b/.test(location.search) || saved() === 'off') return;
  addEventListener('error', function (e) {
    if (!(e.error && me && e.filename === me) && !(location.protocol === 'file:' && e.message === 'Script error.')) return;      // opened from the disk, the browser does not say which file failed
    try { sessionStorage.setItem(KEY, 'off'); } catch (x) { return; }                                 // with nowhere to write it down, loading again would fail again
    setTimeout(function () { location.reload(); }, 60);             // after the click that failed has changed the address
  });
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', function (e) { if (e.matches) location.reload(); });      // asked for during the visit: the page loads again, still
  var addStyle = function (text) { var n = document.createElement('style'); n.textContent = text; document.head.appendChild(n); };
  var swiped = false; addEventListener('popstate', function (e) { swiped = !!e.hasUAVisualTransition; });      // the browser has already slid the page in under the finger: P2, P4 and P6 add nothing to it
  var settled = function () { dispatchEvent(new Event('scroll')); };       // at the end of P4 and P6: app.js marks the part being read again, now that the page is still

  /* P2, in its place: on Open, the title of the cover shrinks into the brand at the top left, which has the same words, and the orange button
     thins into the orange line under the open tab. Going back to the cover, from any page, both return.
     The page changes at the click. What app.js has just hidden stays drawn for the time of the flight, fixed and out of reach, and only then goes;
     the title is the real one, the only new node is the orange mark. If the reader turns back halfway, everything turns from where it is. */
  (function () {
    var root = document.documentElement, front = document.querySelector('#cover'), bar = document.querySelector('.bar'), button = front && front.querySelector('.btn'), home = button && button.hash;
    if (!home || !bar) return;

    addStyle(`
      .mo-p2-keep[hidden] { position: fixed; top: 0; left: 0; pointer-events: none; }
      #cover.mo-p2-fly { z-index: 20; background: none; } #cover.mo-p2-keep[hidden] { display: flex !important; width: 100vw; height: 100svh; }
      .bar.mo-p2-keep[hidden] { display: flex !important; } article.mo-p2-keep[hidden]:not(#cover) { display: block !important; }
      #cover .mo-p2-mark { position: absolute; z-index: -1; animation: none; border-radius: var(--r); background: var(--orange); transform-origin: 0 50%; }
      #cover.mo-p2-own :is(.display, .by, .btn) { animation: none; } .mo-p2-fly :is(.display, .brand) { transform-origin: 0 50%; }
      .bar.mo-p2-fly .tabs a[aria-current="page"] { border-bottom-color: transparent; } .bar.mo-p2-fly[hidden] .brand { visibility: hidden; }`);

    var title = front.querySelector('.display'), by = front.querySelector('.by'), brand = bar.querySelector('.brand'), mark = document.createElement('i');
    mark.className = 'mo-p2-mark'; mark.setAttribute('aria-hidden', 'true');
    var shown = function () { return document.querySelector('[data-tab]:not([hidden])'); }, onTab = function () { return bar.querySelector('.tabs [aria-current="page"]'); };
    var runs = [], kept = [], page = shown(), tab = onTab(), wide = root.clientWidth, y = scrollY;

    var box = function (n) { var r = n.getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width, h: r.height }; };   // y is the middle
    var play = function (n, frames, time, wait, ease) { runs.push(n.animate(frames, { duration: time, delay: wait || 0, easing: ease || 'ease-out', fill: 'both' })); };
    var stop = function () {
      runs.forEach(function (a) { a.cancel(); }); runs = []; mark.remove(); front.classList.remove('mo-p2-fly'); bar.classList.remove('mo-p2-fly');
      kept.forEach(function (n) { n.classList.remove('mo-p2-keep'); n.style.top = n.style.width = n.style.clipPath = ''; n.inert = false; }); kept = [];
    };
    var keep = function (n, width, top) { kept.push(n); n.classList.add('mo-p2-keep'); n.inert = true; if (width) n.style.width = width + 'px'; if (top) n.style.top = top + 'px'; };

    var go = function (old, now) {
      var cover = now === front, live = runs.length > 0, was = live && { title: box(title), mark: box(mark) }, canvas = front.querySelector('canvas'), seen = new Map();
      if (live) [canvas, by, button, bar, old].forEach(function (n) { seen.set(n, +getComputedStyle(n).opacity); });
      stop();
      if (cover) { keep(bar, wide); keep(old, wide, bar.offsetHeight - y); old.style.clipPath = 'inset(' + y + 'px 0 0)'; } else keep(front);
      front.classList.add('mo-p2-own', 'mo-p2-fly'); bar.classList.add('mo-p2-fly');

      var name = box(title), small = box(brand), open = box(button), at = (cover ? tab : onTab()).getBoundingClientRect(), line = { x: at.left, y: at.bottom - 1, w: at.width, h: 2 };
      var one = name.w / name.h > 7;                             // a title in two lines, on a phone, does not fit the brand: there it only fades
      var ease = live ? 'cubic-bezier(.2, .6, .2, 1)' : 'cubic-bezier(.4, 0, .1, 1)', time = live ? 360 : 440;      // already moving: no second start
      var fly = function (n, own, from, to, flat) {
        var put = function (b) { return { transform: 'translate(' + (b.x - own.x) + 'px,' + (b.y - own.y) + 'px) scale(' + b.w / own.w + ',' + (flat ? b.h / own.h : b.w / own.w) + ')' }; };
        play(n, [put(from), put(to)], time, 0, ease);
      };
      var fade = function (n, to, time, wait) { play(n, [{ opacity: seen.has(n) ? seen.get(n) : 1 - to }, { opacity: to }], time, wait); };

      var host = front.getBoundingClientRect(); mark.style.cssText = 'left:' + (open.x - host.left) + 'px;top:' + (open.y - open.h / 2 - host.top) + 'px;width:' + open.w + 'px;height:' + open.h + 'px';
      front.appendChild(mark);
      fly(mark, open, was ? was.mark : cover ? line : open, cover ? open : line, true); runs[0].onfinish = stop;
      play(button, [{ background: 'transparent', borderColor: 'transparent' }, { background: 'transparent', borderColor: 'transparent' }], time);
      if (cover) {
        if (one) fly(title, name, was ? was.title : small, name); else fade(title, 1, 200, 60);
        fade(bar, 0, 130); fade(old, 0, 130); fade(button, 1, 140, live ? 180 : 300); if (live) fade(canvas, 1, 140);
        fade(by, 1, 140, live ? 170 : 280);                       // the name under the title waits until the button has passed over its place
      } else {
        if (one) { fly(title, name, was ? was.title : name, small); fly(brand, small, was ? was.title : name, small); fade(title, 0, 1, 325); fade(brand, 1, 1, 325); } else fade(title, 0, 130);
        fade(canvas, 0, 130); fade(by, 0, 130); fade(button, 0, 90);
        if (live) seen.set(now, seen.get(old)); fade(bar, 1, 90, live ? 0 : one ? 290 : 110); fade(now, 1, 90, live ? 0 : one ? 290 : 110);      // the page comes in when the title and the mark have passed over it
      }
    };

    var first = null;                                           // the second click of a double click on Open would fall on the row of Index that is now under it: it is left out
    document.addEventListener('click', function (e) {
      if (first && e.detail && e.timeStamp - first.timeStamp < 500 && Math.abs(e.clientX - first.clientX) + Math.abs(e.clientY - first.clientY) < 30) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);
    front.addEventListener('click', function (e) {               // the page changes at the click. app.js would wait 300 ms, so the click is stopped here, before its own listener on the button
      if (!button.contains(e.target) || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault(); e.stopPropagation(); first = e.detail ? e : null; try { history.replaceState({ y: scrollY }, ''); } catch (x) {}      // what app.js does at every link
      location.hash = home;
    }, true);
    addEventListener('scroll', function () { y = scrollY; }, { passive: true }); addEventListener('beforeprint', stop);
    addEventListener('resize', function () { if (page !== front) wide = root.clientWidth; });
    addEventListener('hashchange', function () {                 // app.js has already changed the page
      var old = page, now = shown();
      if (old !== now && swiped) stop(); else if (old !== now && (old === front || now === front || runs.length)) go(old, now);
      page = now; tab = onTab() || tab; if (now !== front) wide = root.clientWidth; y = scrollY;
    });
  })();

  /* P6, it opens and it closes: a click on a row of the Index, or of the list of Appendices, and the list parts at that row: what is above goes up a little,
     what is below goes down, and the page is found in the opening. On the way back the row comes in first and the list closes on it.
     The sheet does not move. The page changes at the click, as without this file. What was left stays drawn for the time of the opening, fixed and out of reach. */
  (function () {
    var root = document.documentElement, bar = document.querySelector('.bar');
    if (!bar) return;

    addStyle(`
      .mo-p6-old[hidden] { display: block !important; position: fixed; z-index: 1; pointer-events: none; }
      .mo-p6-old .paper { border-color: transparent; background: none; } .mo-p6-old .index { visibility: hidden; }
      .mo-p6-top { position: relative; z-index: 2; } .mo-p6-line { background: var(--page); }`);       // what goes has no paper of its own: the sheet that is seen is already the new one

    // the page that an address opens, read as app.js reads it. At an address that it cannot read, app.js leaves the page as it is
    var pageOf = function (hash) {
      var at, n, tab; try { at = decodeURIComponent(hash.slice(1)); n = document.getElementById(at) || document.getElementById(at.split('/')[0]) || document.querySelector('[data-tab]'); tab = n.closest('[data-tab]'); } catch (x) {}
      if (!tab) { tab = document.querySelector('[data-tab]:not([hidden])'); return tab.querySelector('[data-page]:not([hidden])') || tab; }
      return n.closest('[data-page]') || tab.querySelector('[data-page]') || tab;
    };
    var row = function (list, page) {                            // the row of a list that opens a page: a page inside Appendices, or a tab
      return page.id && list.querySelector('.toc a[href="#' + page.id + '"]') || list.querySelector('.toc a[href="#' + page.closest('[data-tab]').id + '"]');
    };
    var parts = function (page) {                                // its own parts, not a mark that another block draws on it
      return Array.from((page.matches('[data-page]') ? page : page.querySelector('.paper')).children).filter(function (n) { return !n.matches('[aria-hidden="true"]'); });
    };
    var seen = function (n) { var r = n.getBoundingClientRect(); return r.height && r.bottom > bar.offsetHeight && r.top < innerHeight; };

    var runs = [], sized = [], old = null, here = pageOf(location.hash), y = scrollY, byTab = false, was = null;
    var stop = function () {
      runs.forEach(function (a) { a.cancel(); }); runs = []; sized.forEach(function (n) { n.style.transformOrigin = ''; }); sized = [];
      document.querySelectorAll('.mo-p6-top, .mo-p6-line').forEach(function (n) { n.classList.remove('mo-p6-top', 'mo-p6-line'); });
      if (old) { old.classList.remove('mo-p6-old'); old.style.cssText = ''; old.inert = false; old = null; }
    };
    var end = function () { stop(); settled(); };
    var play = function (n, frames, time, wait, ease) { var a = n.animate(frames, { duration: time, delay: wait, easing: ease, fill: 'both' }); runs.push(a); return a; };

    // the two halves of a list, on both sides of a row, 24 px apart from it when it is open. The rule and the rows move with .toc, so what is below makes up for it
    var part = function (list, line, open) {
      var toc = line.closest('.toc'), li = line.closest('li'), below = false;
      var move = function (n, far, fades) {
        if (!seen(n)) return; var away = { transform: 'translateY(' + far + 'px)' }, rest = { transform: 'none' };
        play(n, open ? [rest, away] : [away, rest], open ? 190 : 400, 0, open ? 'cubic-bezier(.2, .5, .3, 1)' : 'cubic-bezier(.35, .3, .2, 1)');
        if (fades) play(n, open ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1 }], open ? 100 : 110, open ? 15 : 70, 'linear');
      };
      parts(list).forEach(function (n) { if (n === toc) below = true; else move(n, below ? 24 : -24, true); });
      move(toc, -24, false); below = false;
      play(li.parentNode, open ? [{}, { borderTopColor: 'transparent' }] : [{ borderTopColor: 'transparent' }, {}], open ? 90 : 110, open ? 25 : 70, 'linear');       // the rule goes and comes with the rows
      Array.from(li.parentNode.children).forEach(function (n) { if (n === li) { below = true; move(n, 24, false); } else if (n.matches('li')) move(n, below ? 48 : 0, true); });
    };

    addEventListener('popstate', function () {                   // it comes before hashchange, so before app.js changes the page: is this a change between a list and one of its rows
      stop(); var next = pageOf(location.hash), down = row(here, next), up = row(next, here); was = null;      // what still moves stops here, so that app.js finds the page in its place
      if (next !== here && !swiped && !(down && byTab) && (down || up)) {
        var box = here.getBoundingClientRect(); was = { page: here, left: box.left, top: box.top + scrollY - y, width: box.width, line: down };
      }
      byTab = false;
    });

    var after = function (e) {                                   // app.js has changed the page
      var now = pageOf(location.hash); if (now === here) { y = scrollY; return; }
      stop(); here = now; y = scrollY; if (!was) return; e.moTaken = true;         // P4 leaves this change to it
      old = was.page; old.classList.add('mo-p6-old'); old.inert = true;
      old.style.cssText = 'left:' + was.left + 'px;top:' + was.top + 'px;width:' + was.width + 'px';
      var list = was.line ? old : now, line = was.line || row(now, old), at = line.getBoundingClientRect(), middle = at.top + at.height / 2;
      part(list, line, !!was.line);
      if (was.line) {
        play(line.closest('li'), [{ opacity: 1 }, { opacity: 0 }], 50, 80, 'linear');                  // the row that was followed goes last, and with it the plate that D5 draws under it
        line.closest('ol').querySelectorAll(':scope > [aria-hidden="true"]').forEach(function (n) {
          play(n, [{ opacity: 1 }, { opacity: 0 }], 50, 80, 'linear'); play(n, [{ transform: 'none', composite: 'add' }, { transform: 'translateY(24px)', composite: 'add' }], 190, 0, 'cubic-bezier(.2, .5, .3, 1)');
        });
        parts(now).filter(seen).forEach(function (n) {           // the page comes from just behind the opening
          n.style.transformOrigin = '50% ' + (middle - n.getBoundingClientRect().top) + 'px'; sized.push(n);
          play(n, [{ opacity: 0 }, { opacity: 1 }], 110, 130, 'ease-out');              // when the list has gone: two pages are never read at once
          play(n, [{ transform: 'scale(.985)' }, { transform: 'none' }], 300, 110, 'cubic-bezier(.2, .7, .2, 1)').onfinish = end;
        });
      } else {                                                   // the row comes in over the page that goes, on its own strip of the sheet
        line.closest('.toc').classList.add('mo-p6-top'); line.closest('li').classList.add('mo-p6-line'); play(old, [{ opacity: 1 }, { opacity: 0 }], 80, 0, 'linear'); runs[0].onfinish = end;
        play(line.closest('li'), [{ opacity: 0 }, { opacity: 1 }], 80, 50, 'linear');
      }
      if (now.matches('[data-tab]') && now.querySelector('.index')) play(now.querySelector('.index'), [{ opacity: 0 }, { opacity: 1 }], 140, 40, 'ease-out');
    };

    document.addEventListener('DOMContentLoaded', function () { addEventListener('hashchange', after); });

    document.addEventListener('click', function (e) { byTab = !!e.target.closest('.bar .tabs a'); }, true);
    addEventListener('scroll', function () { y = scrollY; }, { passive: true }); addEventListener('beforeprint', stop);
  })();

  /* P4, sheet over sheet: the tabs are a pile of sheets in their order. A tab to the right lays its sheet on the open one, from the side and from
     just above the desk, and the soft shadow under it goes as it lands. A tab to the left lifts the top sheet away: the earlier page lies under it, still.
     Only the sheet on top ever moves. The page changes at the click, as without this file; the page that left stays drawn under or over it, fixed and out of reach. */
  (function () {
    var root = document.documentElement, bar = document.querySelector('.bar');
    if (!bar) return;

    addStyle(`
      article.mo-p4-old[hidden] { display: block !important; position: fixed; left: 0; pointer-events: none; } article.mo-p4-old .index { visibility: hidden; }
      article.mo-p4-new { position: relative; overflow-x: clip; } article.mo-p4-top { z-index: 2; }
      .mo-p4-top .paper::before { content: ""; position: absolute; inset: 0; z-index: 99; border-radius: inherit; background: inherit; pointer-events: none; }
      .mo-p4-top .paper::after { content: ""; position: absolute; inset: -1px; z-index: -1; border-radius: inherit; pointer-events: none;
        box-shadow: 0 10px 52px rgba(23, 23, 23, .26), 0 2px 12px rgba(23, 23, 23, .1); }`);

    var shown = function () { return document.querySelector('[data-tab]:not([hidden])'); };
    var place = function (a) { return Array.from(bar.querySelectorAll('.tabs a')).findIndex(function (l) { return l.hash === '#' + a.id; }); };   // -1: the cover
    var sheetOf = function (a) { var p = a.querySelector('.paper'); return p && !/, 0\)$/.test(getComputedStyle(p).backgroundColor); };      // Code Library lies on the desk, without a sheet
    var runs = [], old = null, page = shown(), y = scrollY, wide = root.clientWidth;

    var stop = function () {
      runs.forEach(function (a) { a.cancel(); }); runs = [];
      [page, old].forEach(function (n) { if (n && n.querySelector('.paper')) { n.classList.remove('mo-p4-old', 'mo-p4-new', 'mo-p4-top'); n.querySelector('.paper').style.transformOrigin = ''; } });   // the cover has no sheet
      if (old) { old.style.cssText = ''; old.inert = false; old = null; }
    };
    var end = function () { stop(); settled(); };
    var play = function (n, frames, time, wait, ease, part) { var a = n.animate(frames, { duration: time, delay: wait, easing: ease, fill: 'both', pseudoElement: part || null }); runs.push(a); return a; };

    var go = function (left, forward) {
      old = left; old.classList.add('mo-p4-old'); old.inert = true; page.classList.add('mo-p4-new');
      old.style.top = bar.offsetHeight - y + 'px'; old.style.width = wide + 'px';                     // where it was
      var top = forward ? page : old, sheet = top.querySelector('.paper'), up = 'translate(24px, -6px) scale(1.012)';
      top.classList.add('mo-p4-top'); sheet.style.transformOrigin = '50% ' + (innerHeight / 2 - sheet.getBoundingClientRect().top) + 'px';
      if (forward) {
        play(sheet, [{ transform: up }, { transform: 'none' }], 400, 0, 'cubic-bezier(.22, .61, .3, 1)').onfinish = end;
        play(sheet, [{ opacity: 0 }, { opacity: 1 }], 50, 0, 'linear');                              // blank, it covers the words of the page below
        play(sheet, [{ opacity: 1 }, { opacity: 0 }], 110, 40, 'ease-out', '::before');               // and its own words come up on it: two pages are never read at once
        play(sheet, [{ opacity: 1 }, { opacity: 0 }], 400, 0, 'ease-in-out', '::after');
        if (page.querySelector('.index')) play(page.querySelector('.index'), [{ opacity: 0 }, { opacity: 1 }], 160, 0, 'ease-out');
        play(old, [{ opacity: 1 }, { opacity: 0 }], 120, 140, 'linear');                              // what a shorter sheet does not cover goes too
      } else {
        play(sheet, [{ transform: 'none' }, { transform: up }], 180, 0, 'cubic-bezier(.3, .3, .5, 1)').onfinish = end;
        play(sheet, [{ opacity: 0 }, { opacity: 1 }], 60, 0, 'ease-out', '::before');                 // its words go first
        play(sheet, [{ opacity: 1 }, { opacity: 0 }], 110, 60, 'linear');                             // then the blank sheet, and the page below is clean
        play(sheet, [{ opacity: 0 }, { opacity: 1 }], 70, 0, 'ease-out', '::after');
      }
    };

    addEventListener('scroll', function () { y = scrollY; }, { passive: true }); addEventListener('beforeprint', function () { stop(); });
    addEventListener('resize', function () { wide = root.clientWidth; }); addEventListener('popstate', function () { stop(); });      // before app.js measures the next page
    var change = function (e) {                                  // app.js has already changed the page
      var now = shown(), was = page, from = place(was), to = place(now);
      if (now !== was) {
        stop(); page = now;
        if (from >= 0 && to >= 0 && !swiped && !e.moTaken) {      // moTaken: P6 leads this change
          if (sheetOf(was) && sheetOf(now)) go(was, to > from); else play(now.querySelector('.frame'), [{ opacity: 0 }, { opacity: 1 }], 160, 0, 'ease-out').onfinish = stop;
        }
      }
      y = scrollY; wide = root.clientWidth;
    };
    var last = function () { addEventListener('hashchange', change); };                          // the last to listen: whoever measures the new page finds it at rest
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', last); else last();
  })();

  /* B1, the thread: the orange line under the open tab slides to the next one instead of jumping there.
     At rest the bar is exactly the site's own; the moving line exists only while it moves. */
  (function () {
    var tabs = document.querySelector('.bar .tabs');
    if (!tabs) return;
    addStyle('.bar .tabs { position: relative; } .mo-b1 a[aria-current="page"] { border-bottom-color: transparent !important; } .mo-b1 > i { position: absolute; left: 0; width: 100px; height: 2px; transform-origin: 0 0; background: var(--orange); pointer-events: none; }');
    var place = function () {
      var a = tabs.querySelector('[aria-current="page"]');
      return a && a.offsetWidth ? { x: a.offsetLeft, w: a.offsetWidth, y: a.offsetTop + a.offsetHeight - 2 } : null;
    };
    var at = function (p) { return 'translateX(' + p.x + 'px) scaleX(' + p.w / 100 + ')'; };
    var was = place(), line = null, run = null;
    addEventListener('hashchange', function () {                // app.js has already moved aria-current
      var to = place(), from = was; was = to;
      if (!from || !to || from.x === to.x) return;
      var start = at(from);
      if (run) { start = getComputedStyle(line).transform; run.cancel(); } else { line = document.createElement('i'); line.setAttribute('aria-hidden', 'true'); tabs.appendChild(line); tabs.classList.add('mo-b1'); }
      line.style.top = to.y + 'px';
      run = line.animate([{ transform: start }, { transform: at(to) }], { duration: 360, easing: 'cubic-bezier(.3, 0, .1, 1)', fill: 'both' });
      run.onfinish = function () { line.remove(); tabs.classList.remove('mo-b1'); run = line = null; };
    });
    addEventListener('resize', function () { if (run) run.finish(); was = place(); });   // the tabs may have moved
  })();

  /* L2, the page in miniature: with the pointer on the side index, the whole page appears under it as a small sheet drawn from the real one:
     black heads, rows, charts, pictures. The part on the screen is lifted and at full strength, the rest is pale. Pointing at a name shows where
     that part is and how long; pointing at the sheet lights the name. A click, or dragging the lifted part, goes there.
     Nothing shows until the pointer comes, and it leaves with it. It needs a mouse: on a phone it rests. */
  (function () {
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    addStyle('.mo-l2 { position: absolute; left: 0; top: 100%; width: 100%; padding-top: 24px; opacity: 0; transform: translateY(-6px); pointer-events: none; transition: opacity .08s ease-out, transform .08s; }' +
      '.mo-l2.on { opacity: 1; transform: none; pointer-events: auto; transition: opacity .2s ease-out, transform .28s cubic-bezier(.2, .6, .2, 1); }' +
      '.mo-l2 > div { position: relative; margin-left: 10px; cursor: pointer; user-select: none; -webkit-user-select: none; }' +
      '.mo-l2 canvas, .mo-l2 i { position: absolute; left: 0; top: 0; } .mo-l2 canvas { width: 100%; height: 100%; } .mo-l2 canvas:first-child { opacity: .34; }' +
      '.mo-l2 .lift { left: -5px; right: -5px; border-radius: 3px; background: var(--page); box-shadow: 0 0 0 1px rgba(0, 0, 0, .05), 0 1px 2px rgba(0, 0, 0, .08), 0 5px 14px rgba(0, 0, 0, .1); }' +
      '.mo-l2 .part { left: -10px; width: 2px; height: 100px; transform-origin: 0 0; background: var(--ink); opacity: 0; transition: opacity .12s, transform .2s cubic-bezier(.2, .6, .2, 1); } .mo-l2 .part.on { opacity: 1; }' +
      '.index a.mo-l2-at { color: var(--ink); }');
    var css = getComputedStyle(document.documentElement), make = function (tag, name, to) { var n = document.createElement(tag); if (name) n.className = name; to.appendChild(n); return n; };
    var bar = document.querySelector('.site .bar');

    [].forEach.call(document.querySelectorAll('.frame .index'), function (nav) {
      var paper = nav.parentNode.querySelector('.paper'), room = make('div', 'mo-l2', nav), sheet = make('div', '', room); room.setAttribute('aria-hidden', 'true');
      var pale = make('canvas', '', sheet), lift = make('i', 'lift', sheet), full = make('canvas', '', sheet), part = make('i', 'part', sheet);
      var s = 0, h = 0, top = 0, now = null, raf = 0, last = 0, wait = 0, grip = null, stale = true, parts = [];

      var draw = function () {                                  // every box with a colour and every line of text, at their real places
        var o = paper.getBoundingClientRect(), w, r = window.devicePixelRatio || 1, g = pale.getContext('2d');
        s = Math.min(.075, (innerHeight - nav.getBoundingClientRect().bottom - 48) / o.height); h = o.height * s; w = Math.max(46, o.width * s); top = o.top + scrollY;
        if (h < 130 || o.height < innerHeight * 1.4) return false;                             // no room, or nothing to look for
        sheet.style.width = w + 'px'; sheet.style.height = h + 'px'; pale.width = full.width = Math.round(w * r); pale.height = full.height = Math.round(h * r);
        var kx = pale.width / o.width, ky = pale.height / o.height;
        var box = function (b, colour, alpha, tall) { g.fillStyle = colour; g.globalAlpha = alpha; g.fillRect((b.left - o.left) * kx, (b.top - o.top + b.height * (1 - tall) / 2) * ky, Math.max(1, b.width * kx), Math.max(tall < 1 ? .7 * r : 1, b.height * tall * ky)); };
        [].forEach.call(paper.querySelectorAll('*'), function (n) {
          var b = n.getBoundingClientRect(); if (!b.width || !b.height) return;
          var c = getComputedStyle(n), fill = n.matches('.cells i') ? c.getPropertyValue('--c').trim() || 'var(--orange)' : c.backgroundColor;
          if (/^var/.test(fill)) fill = css.getPropertyValue(fill.slice(4, -1)).trim();
          if (n.tagName === 'IMG') { if (!n.naturalWidth) return; g.globalAlpha = 1; g.drawImage(n, (b.left - o.left) * kx, (b.top - o.top) * ky, b.width * kx, b.height * ky); }
          else if (!/, 0\)$|^rgb\(255, 255, 255\)$/.test(fill)) box(b, fill, 1, 1);
          else if (n.matches('tbody tr')) { g.fillStyle = css.getPropertyValue('--strong'); g.globalAlpha = .8; g.fillRect((b.left - o.left) * kx, (b.bottom - o.top) * ky, b.width * kx, .5 * r); }
        });
        var walk = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT), range = document.createRange(), t;
        while ((t = walk.nextNode())) {
          if (!t.data.trim()) continue; range.selectNodeContents(t);
          var rows = range.getClientRects(); if (!rows.length) continue;
          var c = getComputedStyle(t.parentNode); if (c.color === 'rgb(255, 255, 255)' || c.visibility === 'hidden') continue;   // the words on a black head: the head reads better whole
          var strong = parseFloat(c.fontSize) > 17 && +c.fontWeight > 500;
          [].forEach.call(rows, function (b) { box(b, c.color, strong ? .95 : .42, strong ? .5 : .3); });
        }
        full.getContext('2d').drawImage(pale, 0, 0);
        var links = [].filter.call(nav.querySelectorAll('a'), function (a) { return document.getElementById(a.hash.slice(1)).offsetParent; });
        parts = links.map(function (a) { return { a: a, y: (document.getElementById(a.hash.slice(1)).getBoundingClientRect().top - o.top) * s }; });
        parts.forEach(function (p, i) { p.end = parts[i + 1] ? parts[i + 1].y : h; });
        stale = false; return true;
      };
      var step = function (time) {                              // the lifted part follows the page
        var y0 = Math.max(0, (scrollY + bar.offsetHeight - top) * s), y1 = Math.min(h, (scrollY + innerHeight - top) * s), ms = Math.min(50, time - last || 16); last = time; raf = 0;
        if (!now) now = [y0, y1];
        [y0, y1].forEach(function (y, k) { now[k] += (y - now[k]) * (grip === null ? 1 - Math.exp(-ms / 70) : 1); if (Math.abs(y - now[k]) < .1) now[k] = y; });
        lift.style.transform = 'translateY(' + now[0] + 'px)'; lift.style.height = Math.max(6, now[1] - now[0]) + 'px';
        full.style.clipPath = 'inset(' + now[0] + 'px 0 ' + (h - now[1]) + 'px 0)';
        if (now[0] !== y0 || now[1] !== y1) raf = requestAnimationFrame(step);
      };
      var wake = function () { if (!raf && room.classList.contains('on')) { last = performance.now(); raf = requestAnimationFrame(step); } };
      var point = function (p) {                                // one part: its place on the sheet and its name in the index
        parts.forEach(function (q) { q.a.classList.toggle('mo-l2-at', q === p); }); part.classList.toggle('on', !!p);
        if (p) part.style.transform = 'translateY(' + p.y + 'px) scaleY(' + Math.max(2, p.end - p.y - 1) / 100 + ')';
      };
      var show = function () { if (!stale || draw()) { now = null; room.classList.add('on'); step(performance.now()); } };
      var hide = function () { clearTimeout(wait); if (grip !== null) return; room.classList.remove('on'); point(null); };
      var go = function (e) { scrollTo(0, top + (e.clientY - sheet.getBoundingClientRect().top - grip) / s - bar.offsetHeight); };

      nav.addEventListener('pointerenter', function (e) { if (e.pointerType !== 'mouse') return; clearTimeout(wait); wait = setTimeout(show, 90); });
      nav.addEventListener('pointerleave', hide);
      nav.addEventListener('pointermove', function (e) {
        if (!room.classList.contains('on')) return;
        if (grip !== null) { if (e.buttons) { point(null); go(e); } return; }
        var a = e.target.closest('a'), y = e.clientY - sheet.getBoundingClientRect().top;
        point(parts.filter(function (p) { return a ? p.a === a : y >= 0 && y >= p.y && y < p.end; })[0]);
      });
      sheet.addEventListener('pointerdown', function (e) {
        if (e.button) return; e.preventDefault(); var y = e.clientY - sheet.getBoundingClientRect().top, held = y >= now[0] && y <= now[1];
        grip = held ? y - now[0] : (now[1] - now[0]) / 2; try { sheet.setPointerCapture(e.pointerId); } catch (x) {} if (!held) { go(e); grip = null; wake(); grip = (now[1] - now[0]) / 2; }
      });
      ['pointerup', 'pointercancel'].forEach(function (k) { sheet.addEventListener(k, function (e) { grip = null; if (!nav.contains(document.elementFromPoint(e.clientX, e.clientY))) hide(); wake(); }); });
      addEventListener('scroll', wake, { passive: true });
      addEventListener('hashchange', function () { stale = true; if (room.classList.contains('on')) { if (nav.offsetParent && draw()) wake(); else hide(); } });
      new ResizeObserver(function () { stale = true; if (room.classList.contains('on') && !draw()) hide(); }).observe(paper);
    });
  })();

  /* L8, the index on a phone: the site hides its side index there, and a page of 14,000 px has no map. Here, when the reader goes back up a
     little, a thin row comes out from behind the bar with the name of the part being read, its place among the others and an orange
     line that grows with it. It goes away as soon as the reader goes on or touches the page. A touch on it opens the same list as on the computer, and a
     name jumps there. The list is copied from the index of the page, so it is always right.
     Only up to 640 px: from there on the heads of the tables and the switches of the drawing stay under the bar, in the place of the row. */
  (function () {
    var narrow = matchMedia('(max-width: 640px)'), bar = document.querySelector('.site .bar');
    if (!bar) return;
    addStyle('.mo-l8 { position: fixed; left: 0; right: 0; top: 0; z-index: 9; font-size: 14px; line-height: 20px; visibility: hidden; transform: translateY(-101%); transition: transform .16s cubic-bezier(.4, 0, 1, 1), visibility 0s .16s; }' +
      '.mo-l8.on { visibility: visible; transform: none; transition: transform .3s cubic-bezier(.2, .6, .2, 1); } @media (min-width: 641px), print { .mo-l8 { display: none; } }' +
      '.site:has([data-tab]:not([hidden]) .wf > .wf-insp:not([hidden])) .mo-l8 { display: none; }' +                              // under the details of a step, which come up from the foot of the screen
      '.mo-l8 button { position: relative; z-index: 1; display: flex; align-items: center; gap: 12px; width: 100%; height: 44px; padding: 0 16px; border: 0; border-bottom: 1px solid var(--line); background: var(--page); color: var(--ink); font: inherit; text-align: left; cursor: pointer; -webkit-tap-highlight-color: transparent; }' +
      '.mo-l8 button::after { content: ""; position: absolute; left: 0; bottom: -1px; width: 100%; height: 2px; background: var(--orange); transform-origin: 0 0; transform: scaleX(calc(var(--at, 0) + var(--one, 1))); transition: transform .3s cubic-bezier(.2, .6, .2, 1); }' +
      '.mo-l8 b { position: relative; flex: 1; height: 20px; overflow: hidden; } .mo-l8 b span { position: absolute; inset: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-weight: 600; } .mo-l8 small { font-size: 12px; color: var(--muted); }' +
      '.mo-l8 svg { width: 12px; height: 12px; transform: rotate(90deg); transition: transform .2s; } .mo-l8.open svg { transform: rotate(-90deg); }' +
      '.mo-l8 ol { position: absolute; left: 0; right: 0; top: 44px; max-height: 68vh; max-height: min(68vh, calc(100svh - 160px)); overflow: auto; overscroll-behavior: contain; margin: 0; padding: 8px 0; list-style: none; border-bottom: 1px solid var(--line); background: var(--page); box-shadow: 0 18px 32px rgba(0, 0, 0, .1); visibility: hidden; clip-path: inset(0 0 100% 0); transition: clip-path .14s, visibility 0s .14s; }' +
      '.mo-l8.open ol { visibility: visible; clip-path: inset(0 0 -60px 0); transition: clip-path .3s cubic-bezier(.2, .6, .2, 1); }' +
      '.mo-l8 li a { display: block; padding: 12px 16px 12px 14px; border-left: 2px solid transparent; color: var(--muted); text-decoration: none; } .mo-l8 li b { all: unset; } .mo-l8 .sub a { padding-left: 30px; } .mo-l8 a[aria-current="true"] { border-left-color: var(--orange); color: var(--ink); font-weight: 600; }');
    var nav = document.createElement('nav'); nav.className = 'mo-l8'; nav.setAttribute('aria-label', 'Parts of this page');
    nav.innerHTML = '<button type="button" aria-expanded="false"><b></b><small></small><svg class="ico" aria-hidden="true"><use href="#i-right"/></svg></button><ol></ol>'; bar.after(nav);
    var button = nav.firstChild, name = button.children[0], count = button.children[1], list = nav.lastChild;
    var pairs = [], current = null, last = scrollY, run = 0, quiet = 0;      // each link of the index with its copy; the part being read; how far in one direction; until when it is the page that moves, not the reader

    var open = function (yes) { nav.classList.toggle('open', yes); button.setAttribute('aria-expanded', String(yes)); };
    var show = function (yes) { if (yes) nav.style.top = bar.offsetHeight + 'px'; else open(false); nav.classList.toggle('on', yes); };
    var build = function () {
      var index = [].filter.call(document.querySelectorAll('[data-tab]'), function (t) { return !t.hidden; })[0].querySelector('.index'); list.textContent = ''; current = null;
      pairs = index ? [].filter.call(index.querySelectorAll('li'), function (li) { return !li.hidden; }).map(function (li) { var copy = list.appendChild(li.cloneNode(true)); return [li.querySelector('a'), copy.querySelector('a')]; }) : [];
    };
    var sync = function () {                                    // app.js marks the part being read in the index, even when it is hidden
      var on = pairs.filter(function (p) { var is = p[0].getAttribute('aria-current') === 'true'; p[1].setAttribute('aria-current', String(is)); return is; }).pop() || null; if (on === current) return;
      var sub = pairs.filter(function (p) { return p[0].parentNode.matches('.sub'); }), all = sub.length ? sub : pairs, at = all.indexOf(on), down = !current || pairs.indexOf(on) > pairs.indexOf(current), had = name.lastChild; current = on;
      if (!on) return;
      var span = document.createElement('span'); span.textContent = on[0].textContent; count.textContent = at < 0 ? '' : at + 1 + ' of ' + all.length;
      button.style.setProperty('--one', 1 / all.length); button.style.setProperty('--at', Math.max(0, at) / all.length); name.appendChild(span);
      if (!had || !nav.classList.contains('on') || !span.animate) { if (had) had.remove(); return; }
      span.animate([{ transform: 'translateY(' + (down ? 20 : -20) + 'px)' }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2, .6, .2, 1)' });
      had.animate([{ transform: 'none' }, { transform: 'translateY(' + (down ? -20 : 20) + 'px)' }], { duration: 240, easing: 'cubic-bezier(.2, .6, .2, 1)' }).onfinish = function () { had.remove(); };
    };
    addEventListener('scroll', function () {
      var y = scrollY, d = y - last; if (!narrow.matches || y < 0 || y > document.documentElement.scrollHeight - innerHeight) return;   // the bounce at the ends of an iPhone page
      last = y; run = performance.now() < quiet ? 0 : run * d > 0 ? run + d : d; sync();
      if (!current || pairs.length < 2 || run > 12) show(false); else if (run < -28) show(true);
    }, { passive: true });
    addEventListener('hashchange', function () { build(); sync(); last = scrollY; run = 0; show(false); });   // after app.js: the title of the part must be free
    addEventListener('resize', function () { if (nav.classList.contains('on')) nav.style.top = bar.offsetHeight + 'px'; });                  // the phone turned: the bar has another height
    button.addEventListener('click', function () { open(!nav.classList.contains('open')); });
    var leave = function () { show(false); quiet = performance.now() + 300; };   // the jump itself, even up, does not call the row back over what it shows
    list.addEventListener('click', leave);
    ['click', 'focusin'].forEach(function (t) { document.addEventListener(t, function (e) { if (!nav.contains(e.target)) leave(); }, true); });      // what the reader touches, or reaches by key, stays in sight
    document.addEventListener('pointerdown', function (e) { if (!nav.contains(e.target)) open(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && nav.classList.contains('open')) { open(false); button.focus(); } });
    build(); sync();
  })();

  /* L3, the line under the title: after a click on a link in the text or in the index, the orange line of a link is drawn under the title of the place it
     opens, from left to right, rests a moment and draws back. With Back it is drawn under the link that was followed, and stays as its own line.
     The page cuts to its place at once, as without this file. The line is one node, inside the paper and behind its words,
     and it exists only while it moves. */
  (function () {
    addStyle('.mo-l3-paper { position: relative; isolation: isolate; } .mo-l3-home { text-decoration-color: transparent !important; }' +
      '.mo-l3 { position: absolute; z-index: -1; height: 2px; background: var(--orange); pointer-events: none; }');

    var sent = false, trail = {};                               // a link was followed; the links of the text by the place where the reader was
    var line = null, paper = null, home = null, runs = [];
    var key = function (y) { return location.hash + ' ' + Math.round(y); };
    var on = function (n) { return n && n.getClientRects().length > 0; };
    var under = function (n, gap) {                             // where a line under the last row of the words of n would be, on the screen
      var r = document.createRange(), q = null, rows = 0; r.selectNodeContents(n);
      [].forEach.call(r.getClientRects(), function (b) {
        if (b.width < 2) return;
        if (!q || b.bottom > q.y + 4) { q = { x: b.left, r: b.right, y: b.bottom }; rows++; } else if (b.bottom > q.y - 4) { q.x = Math.min(q.x, b.left); q.r = Math.max(q.r, b.right); }
      });
      return q && { x: q.x, w: q.r - q.x, y: q.y + gap, rows: rows };
    };
    var title = function (hash) {                               // the title of a part, or of a page when the link opens a whole page
      var to = null; try { to = document.getElementById(decodeURIComponent(hash.slice(1))); } catch (x) {}      // an address that cannot be read
      return to && to.id !== 'cover' ? to.querySelector(to.matches('[data-tab], [data-page]') ? 'h1' : 'h2, h3, h4, summary') || to : null;
    };
    var stop = function () {
      runs.forEach(function (r) { r.onfinish = null; r.cancel(); }); runs = [];
      if (line) { line.remove(); paper.classList.remove('mo-l3-paper'); } if (home) home.classList.remove('mo-l3-home');
      line = paper = home = null;
    };
    var draw = function (end, gap, back) {
      stop(); var to = under(end, gap); if (!to || back && to.rows > 1) return;      // a link in two rows keeps its own two lines
      paper = end.closest('.paper'); paper.classList.add('mo-l3-paper');
      line = document.createElement('i'); line.className = 'mo-l3'; line.setAttribute('aria-hidden', 'true'); paper.appendChild(line);
      var o = paper.getBoundingClientRect(), none = 'inset(0 100% 0 0)', all = 'inset(0)';
      line.style.cssText = 'left:' + (to.x - o.left - paper.clientLeft) + 'px;top:' + (to.y - o.top - paper.clientTop) + 'px;width:' + to.w + 'px';
      if (back) { home = end; home.classList.add('mo-l3-home'); }                   // the link gets its own line back when this one is whole
      runs = [line.animate([{ clipPath: none }, { clipPath: all }], { duration: 340, delay: 60, fill: 'both', easing: 'cubic-bezier(.3, 0, .1, 1)' })];
      runs[0].onfinish = back ? stop : function () {
        var away = line.animate([{ clipPath: all }, { clipPath: none }], { duration: 240, delay: 700, fill: 'both', easing: 'cubic-bezier(.4, 0, .9, .5)' });
        runs.push(away); away.onfinish = stop;
      };
    };

    document.addEventListener('click', function (e) {           // app.js has already kept the place of the reader
      var a = e.target.closest && e.target.closest('.paper a[href^="#"], .index a[href^="#"]');
      sent = false; stop();
      if (!a || a.closest('.toc, .next, .crumb') || a.hash === location.hash || !title(a.hash)) return;
      sent = true; if (a.closest('.paper')) trail[key(scrollY)] = a;
    });
    addEventListener('hashchange', function () {                // after app.js: the new place is already on the screen
      var y = history.state && history.state.y, link = y != null && trail[key(y)], end = title(location.hash);
      if (link) { if (on(link)) draw(link, 0, true); } else if (sent && on(end)) draw(end, 4);
      sent = false;
    });
    addEventListener('beforeprint', stop);
  })();

  /* L7, 10.4 seconds: when the four big numbers of the final run are on the screen, a thin orange line starts on the rule under them and takes exactly
     10.4 seconds to cross it, the real time of the two model calls. It has two stretches, one for each call: the writer's ends at 3.6 seconds, a small
     gap, and the reviewer's goes on to the end. Then it fades. Pointing at the 10.4, or touching it, plays it again.
     The seconds are read from the page, the digits never move, and the line exists only while it is being drawn.
     It is the longest movement here: how long it takes is what it says. */
  (function () {
    addStyle('.mo-l7-in { position: relative; } .mo-l7 { position: absolute; bottom: -1px; height: 2px; background: var(--orange); transform-origin: 0 0; pointer-events: none; }');
    var note = document.querySelector('[id="architecture/numbers"] .note'), time = note && /writer took (\d+\.\d+) seconds and the reviewer (\d+\.\d+)/.exec(note.textContent); if (!time) return;
    var calls = [+time[1], +time[2]], whole = Math.round((calls[0] + calls[1]) * 10) / 10, GAP = 6;       // 3.6 and 6.8 seconds, 10.4 in all, as the page says

    [].forEach.call(document.querySelectorAll('.figures'), function (rule) {
      var number = [].filter.call(rule.children, function (d) { return parseFloat(d.lastElementChild.textContent) === whole; })[0], lines = [], wait = 0, told = false; if (!number) return;
      var stop = function () { clearTimeout(wait); lines.forEach(function (l) { l.remove(); }); lines = []; rule.classList.remove('mo-l7-in'); };
      addEventListener('beforeprint', stop); var wide = innerWidth; addEventListener('resize', function () { if (wide !== (wide = innerWidth)) stop(); });   // only a new width: an iPhone also says this when its bar hides
      var play = function () {
        stop(); rule.classList.add('mo-l7-in');
        var room = rule.clientWidth - GAP, x = 0, from = 0;
        calls.forEach(function (s, k) {
          var l = document.createElement('i'), w = room * s / whole; l.className = 'mo-l7'; l.setAttribute('aria-hidden', 'true');
          l.style.left = x + 'px'; l.style.width = w + 'px'; rule.appendChild(l); lines.push(l);
          var run = l.animate([{ transform: 'scaleX(0)' }, { transform: 'none' }], { duration: s * 1000, delay: from * 1000, fill: 'both' });   // one speed from end to end
          if (k) run.onfinish = function () { lines.forEach(function (n, i) { var out = n.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, delay: 1100, fill: 'both' }); if (i) out.onfinish = stop; }); };
          x += w + GAP; from += s;
        });
      };
      new IntersectionObserver(function (list) {                // it starts when the numbers are whole on the screen, once, and stops when they leave it
        var e = list[list.length - 1]; if (!e.isIntersecting) return stop();
        if (e.intersectionRatio > .98 && !told) { told = true; wait = setTimeout(play, 450); }
      }, { threshold: [0, .99], rootMargin: '-64px 0px -40px 0px' }).observe(rule);
      number.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse' && !lines.length) { clearTimeout(wait); wait = setTimeout(play, 200); } });
      number.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && !lines.length) clearTimeout(wait); });
      number.addEventListener('click', function () { if (!lines.length) play(); });
    });
  })();

  /* F1, stays, leaves, arrives: the change from one workflow to the other shows what the two have in common.
     First goes what leaves: the three calls that summarize or, on the way back, the stops. Then what stays slides to its new place: the three
     files, the call that writes, the bracket of what runs inside Rivet. What is new comes last, one by one, in the order of the run.
     It takes the place of the fade of the drawing and leaves nothing on the page when it ends. */
  (function () {
    var root = document.querySelector('.wf');
    if (!root) return;
    var KEEP = { r1: 'statement', r2: 'profile', r3: 'report', lc: 'writer' };      // the same thing in the two workflows
    var SOFT = 'cubic-bezier(.3, .1, .1, 1)', MOVE = 400, NEW = 400, STEP = 45, CLEAR = { opacity: 0 }, FULL = { opacity: 1 }, HOME = { transform: 'none' };
    var all = function (sel, n) { return [].slice.call(n.querySelectorAll(sel)); };
    addStyle('.mo-f1 { position: absolute; inset: 0; z-index: 3; pointer-events: none; } .mo-f1 .wf-fig { position: absolute; inset: 0; } .mo-f1 .wf-fig > * { position: absolute; margin: 0; }' +
      '.mo-f1 .wf-block { border-color: transparent; background: none; box-shadow: none; } .mo-f1 .wf-block:not(.on) .wf-no { visibility: hidden; }' +
      '.mo-f1-frame { border: 1px solid var(--strong); border-radius: var(--r-stage); transform-origin: 0 0; } .mo-f1-frame.on { border-color: var(--ink); box-shadow: 0 0 0 1px var(--ink); }' +
      '.mo-f1-line { border-top: 1.5px solid var(--ink); transform-origin: 100% 0; } .mo-f1-corner { border: 0 solid var(--ink); border-width: 1.5px 0 0 1.5px; border-radius: 8px 0 0 0; } .mo-f1-corner.r { border-width: 1.5px 1.5px 0 0; border-radius: 0 8px 0 0; }' +
      '.mo-f1-name { padding: 0 8px; border: 1.5px solid var(--ink); border-radius: 11px; background: var(--page); font-size: 12px; line-height: 19px; font-weight: 600; white-space: nowrap; }' +
      '.mo-f1-plate { position: absolute; z-index: -1; border-radius: var(--r-stage); background: var(--fill); box-shadow: inset 0 0 0 1px #ECECEC; transform-origin: 0 0; }');

    var runs = [], ghosts = [], layer = null, before = null;
    var stop = function () { var r = runs, g = ghosts; runs = []; ghosts = []; layer = null; r.forEach(function (a) { a.cancel(); }); g.forEach(function (n) { n.remove(); }); };
    var go = function (n, from, to, ms, delay, pseudo) {
      var o = { duration: ms, delay: delay || 0, easing: SOFT, fill: 'both' }; if (pseudo) o.pseudoElement = pseudo;
      runs.push(n.animate([from, to], o));
    };
    var place = function (n) { var r = n.getBoundingClientRect(), o = root.getBoundingClientRect(); return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }; };
    var put = function (n, r, free) { n.style.left = r.x + 'px'; n.style.top = r.y + 'px'; if (!free) { n.style.width = r.w + 'px'; n.style.height = r.h + 'px'; } layer.appendChild(n); return n; };
    var make = function (name, r, free) { var n = document.createElement('div'); n.className = name; return put(n, r, free); };
    var off = function (a, b, scale) { return { transform: 'translate(' + (a.x - b.x) + 'px,' + (a.y - b.y) + 'px)' + (scale ? ' scale(' + a.w / b.w + ',' + a.h / b.h + ')' : '') }; };   // from the place b, seen at a
    var leave = function (n, pseudo) { go(n, FULL, CLEAR, 120, 0, pseudo); };
    var arrive = function (n, late) { go(n, CLEAR, FULL, 200, late || 70); };
    var land = function (n, i) { go(n, { opacity: 0, transform: 'translateY(-6px) scale(1.3)' }, { opacity: 1, transform: 'none' }, 240, NEW + i * STEP); };

    var flow = function () { return all('.wf-flow', root).filter(function (n) { return !n.hidden; })[0]; };
    var twin = function (id) { for (var k in KEEP) { if (k === id) return KEEP[k]; if (KEEP[k] === id) return k; } };
    var card = function (f, id) { return f.querySelector('.wf-stk [data-n="' + id + '"]'); };
    var mark = function (f, id) {                               // the small mark of a step, in its block of the Overview
      var l = card(f, id).closest('[data-l]').getAttribute('data-l'), ids = all('.wf-stk [data-l="' + l + '"] .wf-card', f);
      return all('.wf-block[data-l="' + l + '"] .wf-gl i', f)[ids.indexOf(card(f, id))];
    };
    var look = function () {                                    // where everything is now
      var f = flow(), whole = !f.querySelector('[data-view="layers"]').hidden, s = { f: f, whole: whole, kept: {} };
      if (getComputedStyle(f.querySelector('.wf-fig')).getPropertyValue('--narrow').trim() === '1') return null;          // the narrow layout keeps the site's own fade
      for (var k in KEEP) { var id = card(f, k) ? k : KEEP[k]; s.kept[id] = place(whole ? card(f, id[0] === 'r' && id.length < 3 ? 't' + id[1] : id) : mark(f, id)); }
      if (whole) { s.bands = all('.wf-band', f).map(place); return s; }
      s.blocks = all('.wf-block', f).map(place); s.on = all('.wf-block', f).findIndex(function (n) { return n.classList.contains('on'); });
      s.rivet = place(f.querySelector('.wf-brk')); s.name = place(f.querySelector('.wf-brk span')); s.panel = place(f.querySelector('.wf-open'));
      ['left', 'right'].forEach(function (k) { s[k] = place(f.querySelector('.wf-open .wf-' + k)); });
      return s;
    };

    var line = function (a, b) {                                // Overview: the line of five. The five frames stay
      var A = a.f, B = b.f, old = put(A.querySelector('.wf-strip').cloneNode(true), { x: 0, y: a.blocks[0].y, w: a.panel.w, h: a.blocks[0].h }), kept = {};
      all('.wf-block > :not(.wf-gl)', old).forEach(function (n) { leave(n); });
      all('.wf-block', old).forEach(function (n) { leave(n, '::before'); leave(n, '::after'); });
      Object.keys(a.kept).forEach(function (id) {
        var to = twin(id), m = kept[to] = mark(B, to); all('.wf-gl i', old)[all('.wf-gl i', A).indexOf(mark(A, id))].style.visibility = 'hidden'; go(m, off(a.kept[id], b.kept[to]), HOME, MOVE);
      });
      all('.wf-gl i', old).forEach(function (n) { if (n.classList.contains('k-model')) go(n, { opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(8px)' }, 190); else leave(n); });
      all('.wf-block', B).forEach(function (n, k) {
        var bare = { borderColor: 'transparent', boxShadow: 'none' }, rise = { transform: 'translateY(' + (a.blocks[k].h - b.blocks[k].h) / 2 + 'px)' };
        go(n, bare, bare, MOVE); go(make('mo-f1-frame', b.blocks[k]), off(a.blocks[k], b.blocks[k], true), HOME, MOVE);
        if (k) { go(n, rise, HOME, MOVE, 0, '::before'); go(n, rise, HOME, MOVE, 0, '::after'); }
        all(':scope > b, :scope > small, .wf-cn em', n).forEach(function (t) { arrive(t); });
      });
      leave(make('mo-f1-frame on', a.blocks[a.on])); arrive(make('mo-f1-frame on', b.blocks[b.on]), 160); go(B.querySelector('.wf-block.on .wf-no'), { background: '#fff', color: '#171717', boxShadow: 'inset 0 0 0 1px #CECECE' }, { boxShadow: 'inset 0 0 0 1px #171717' }, 200, 160);
      // the bracket of Rivet: its right end is the same in the two drawings and the left one goes
      var r = b.rivet, end = r.x + r.w - 8, x = Math.min(a.rivet.x, r.x) + 8, w = end - x;
      go(B.querySelector('.wf-brk'), CLEAR, CLEAR, MOVE); make('mo-f1-corner r', { x: end, y: r.y, w: 8, h: r.h });
      go(make('mo-f1-line', { x: x, y: r.y, w: w, h: 0 }), { transform: 'scaleX(' + (end - a.rivet.x - 7.5) / w + ')' }, { transform: 'scaleX(' + (end - r.x - 7.5) / w + ')' }, MOVE);
      go(make('mo-f1-corner', { x: r.x, y: r.y, w: 8, h: r.h }), off({ x: a.rivet.x, y: r.y }, r), HOME, MOVE);
      var name = make('mo-f1-name', b.name, true); name.textContent = B.querySelector('.wf-brk span').textContent; go(name, off(a.name, b.name), HOME, MOVE);
      // the panel under the line: its light goes from the old block to the new one and it takes its new height
      var open = B.querySelector('.wf-open'), beam = function (q) { return { clipPath: 'polygon(' + q.x + 'px 0, ' + (q.x + q.w) + 'px 0, 100% 70%, 100% 100%, 0 100%, 0 70%)' }; }, cut = function (h) { return 'inset(-40px 0 ' + Math.max(0, h) + 'px 0 round 12px)'; };
      go(open, beam(a.blocks[a.on]), beam(b.blocks[b.on]), MOVE, 0, '::before');
      go(open, { transform: off(a.panel, b.panel).transform, clipPath: cut(b.panel.h - a.panel.h) }, { transform: 'none', clipPath: cut(0) }, MOVE);
      ['left', 'right'].forEach(function (k) { var n = put(A.querySelector('.wf-open .wf-' + k).cloneNode(true), a[k]); n.style.setProperty('--gap', '24px'); leave(n); arrive(open.querySelector('.wf-' + k)); });
      var arc = B.querySelector('.wf-arc'), late = []; if (arc) arrive(arc, NEW);
      all('.wf-block', B).forEach(function (n) { all('.wf-gl i, .wf-cn .wf-oct', n).forEach(function (m) { if (Object.keys(kept).some(function (k) { return kept[k] === m; })) return; if (m.matches('.k-model, .wf-oct')) late.push(m); else arrive(m, 200); }); });
      late.forEach(land);
    };

    var sheet = function (a, b) {                               // Tech Layers: the plates of the layers, the three files and the call that writes
      var stk = b.f.querySelector('.wf-stk'), base = place(stk), old = put(a.f.querySelector('.wf-stk').cloneNode(true), base); old.style.height = ''; leave(old);
      all('.wf-band', stk).forEach(function (n, k) {
        arrive(n.querySelector('.wf-lab')); if (!a.bands[k] || n.classList.contains('ext')) return;
        var bare = { backgroundColor: 'transparent', boxShadow: 'none' }, p = document.createElement('i'), q = b.bands[k]; go(n, bare, bare, MOVE);
        p.className = 'mo-f1-plate'; p.style.cssText = 'left:0;top:' + (q.y - base.y) + 'px;width:' + q.w + 'px;height:' + q.h + 'px'; stk.insertBefore(p, stk.firstChild); ghosts.push(p); go(p, off(a.bands[k], q, true), HOME, MOVE);
      });
      all('.wf-gp, .wf-letter, .wf-card', stk).forEach(function (n) {
        var id = (n.getAttribute('data-n') || '').replace(/^t(?=\d)/, 'r'), t = twin(id); if (n.classList.contains('flat')) return;          // a file and the node with its name are one thing
        if (t) go(n, { opacity: 0, transform: off(a.kept[t], b.kept[id]).transform }, { opacity: 1, transform: 'none' }, MOVE); else arrive(n, n.classList.contains('wf-gp') ? 70 : 200);
      });
      all('.wf-eg, .wf-pt', stk).forEach(function (n) { arrive(n, 260); });
      all('.wf-top h5', b.f).forEach(function (n) { arrive(n, NEW); });
      all('.wf-rail', stk).forEach(function (n) {               // the stops, down the line that ends in no letter
        var y = place(n).y, c = getComputedStyle(n, '::before'), at = function (v) { return NEW + (y - base.y + v) / 2.6; }, top = parseFloat(c.top) || 0;
        runs.push(n.animate([{ transform: 'scaleY(0)', transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], { duration: (parseFloat(c.height) || 0) / 2.6 + 1, delay: at(top), fill: 'both', pseudoElement: '::before' }));
        all('.wf-stop, .wf-out, .wf-free', n).forEach(function (t) { go(t, { opacity: 0, transform: 'translateX(-6px)' }, FULL, 240, at(t.offsetTop)); });
      });
    };

    root.addEventListener('click', function (e) {
      var b = e.target.closest('[data-switch="workflow"] button'); if (e.target.closest('button')) stop();
      before = b && b.getAttribute('aria-pressed') !== 'true' ? look() : null;
    }, true);
    root.addEventListener('click', function () {                // app.js has already shown the other workflow
      var a = before, b = a && look(), g; before = null; if (!b) return;
      b.f.querySelector('[data-view]:not([hidden])').getAnimations().forEach(function (x) { x.cancel(); });               // the site's own fade
      g = document.createElement('div'); g.className = 'mo-f1 ' + a.f.getAttribute('data-workflow'); g.setAttribute('aria-hidden', 'true'); g.inert = true; g.innerHTML = '<div class="wf-fig"></div>';
      root.querySelector('.wf-in').appendChild(g); ghosts.push(g); layer = g.firstChild;
      leave(put(a.f.querySelector('.wf-sum').cloneNode(true), place(b.f.querySelector('.wf-sum')))); arrive(b.f.querySelector('.wf-sum')); arrive(b.f.querySelector('.wf-key'));
      if (b.whole) sheet(a, b); else line(a, b);
      var mine = runs; Promise.all(mine.map(function (r) { return r.finished; })).then(stop, function () { if (mine === runs) stop(); });
    });
    addEventListener('beforeprint', stop); addEventListener('resize', stop);
  })();

  /* F3, the wrong field: what is wrong with the original workflow, shown by the drawing itself. When its request comes on screen, the three
     summaries are over the fields they belong to; then each one leaves for the field it really enters, and only then the page says what the
     field receives. In Overview the three small buttons move; in Tech Layers, the ends of the three black lines.
     The page's own drawing is always the true one underneath: a click, a key or the pointer on a step ends it. */
  (function () {
    var root = document.querySelector('.wf'), flow = root && root.querySelector('.wf-flow.original');
    if (!flow) return;
    var RIGHT = { c1: 0, c2: 1, c3: 2 }, ORDER = ['c1', 'c2', 'c3'];                // the portfolio, the profile and the macro report, and the field of each
    var HOLD = 620, STEP = 300, GO = 520, GLIDE = 'cubic-bezier(.5, 0, .15, 1)', SVG = 'http://www.w3.org/2000/svg';
    var all = function (sel, n) { return [].slice.call(n.querySelectorAll(sel)); };
    addStyle('.mo-f3-wire { fill: none; stroke: #8C8C8C; stroke-width: 1.5; } .mo-f3-wire.off { stroke: var(--ink); stroke-width: 2.25; transition: stroke .2s ease, stroke-width .2s ease; }');
    var small = flow.querySelector('.wf-panel[data-l="3"] .wf-letter'), stk = flow.querySelector('.wf-stk'), large = stk.querySelector('.wf-letter');
    var runs = [], wires = [], raf = 0, eye = null, was = null;

    var stop = function () {
      var r = runs; runs = []; r.forEach(function (a) { a.cancel(); }); wires.forEach(function (w) { w.n.remove(); }); wires = [];
      cancelAnimationFrame(raf); raf = 0; if (eye) eye.disconnect(); eye = null;
    };
    var go = function (n, frames, o) { o.fill = o.fill || 'both'; var a = n.animate(frames, o); runs.push(a); return a; };
    var hide = function (n) { go(n, [{ opacity: 0 }, { opacity: 0 }], { duration: 1 }).pause(); };                               // out of sight until stop()
    var tell = function (letter, start) {                       // the words under a field come when its summary has landed
      all('.wf-fd', letter).forEach(function (f, i) {
        var id = (f.querySelector('.wf-pill') || { getAttribute: function () { return ['c3', 'c1', 'c2'][i]; } }).getAttribute('data-go');
        go(f.querySelector('.wf-got'), [{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: start + ORDER.indexOf(id) * STEP + GO * .8, easing: 'ease' });
      });
    };

    var buttons = function () {                                 // Overview
      var at = all('.wf-pill', small).map(function (n) { return n.getBoundingClientRect(); });
      if (at[1].left - at[0].left < 40) return;                 // one under the other on a narrow screen: nothing to swap
      all('.wf-pill', small).forEach(function (n, i) {
        var id = n.getAttribute('data-go'), late = HOLD + ORDER.indexOf(id) * STEP, x = at[RIGHT[id]].left - at[i].left, plain = { borderColor: 'var(--strong)', boxShadow: '0 0 0 rgba(0, 0, 0, 0)' };
        go(n, [{ translate: x + 'px 0' }, { translate: '0 0' }], { duration: GO, delay: late, easing: GLIDE });
        go(n, [plain, { borderColor: 'var(--strong)', boxShadow: '0 7px 16px rgba(0, 0, 0, .16)', offset: .4 }, { borderColor: 'var(--ink)', boxShadow: '0 0 0 rgba(0, 0, 0, 0)' }], { duration: GO, delay: late, fill: 'backwards' });
        go(n, [{ transform: 'none', zIndex: 3, easing: 'ease-out' }, { transform: 'translateY(-7px)', zIndex: 3, offset: .45, easing: 'ease-in-out' }, { transform: 'none', zIndex: 3 }], { duration: GO, delay: late, fill: 'none' });
      });
      tell(small, HOLD); var mine = runs; Promise.all(mine.map(function (a) { return a.finished; })).then(stop, function () { if (mine === runs) stop(); });
    };

    var path = function (w, x) {                                // a line from the foot of a call to the field at x, with its two corners
      var d = x - w.x, r = Math.min(10, Math.abs(d) / 2), s = d < 0 ? -r : r;
      return 'M' + w.x + ',' + w.y + 'L' + w.x + ',' + (w.m - r) + 'Q' + w.x + ',' + w.m + ' ' + (w.x + s) + ',' + w.m + 'L' + (x - s) + ',' + w.m + 'Q' + x + ',' + w.m + ' ' + x + ',' + (w.m + r) + 'L' + x + ',' + w.b;
    };
    var ease = function (t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
    var lines = function () {                                   // Tech Layers: the lines wait in the right fields until they are on screen
      var real = all('.wf-eg .wf-e.wrong', stk), ends;
      if (real.length !== 3 || !real[0].getClientRects().length) return;
      wires = real.map(function (n) {
        var v = n.getAttribute('d').match(/-?[\d.]+/g).map(Number), w = { x: v[0], y: v[1], m: v[5], end: v[v.length - 2], b: v[v.length - 1], n: document.createElementNS(SVG, 'path') };
        w.n.setAttribute('class', 'mo-f3-wire'); w.n.setAttribute('marker-end', 'url(#wf-m1)'); n.parentNode.appendChild(w.n); hide(n); return w;
      });
      ends = wires.map(function (w) { return w.end; }).sort(function (a, b) { return a - b; });
      wires.forEach(function (w, i) { w.from = ends[i]; w.n.setAttribute('d', path(w, w.from)); });
      all('.wf-got', large).forEach(hide);
      eye = new IntersectionObserver(function (e) {              // the plate of the layer, because F7 may move the card while the drawing opens
        if (e[0].intersectionRatio < .59) return; eye.disconnect(); tell(large, HOLD); var start = 0;
        var tick = function (now) {
          start = start || now; var left = 0;
          wires.forEach(function (w, i) {
            var t = Math.min(1, Math.max(0, (now - start - HOLD - i * STEP) / (GO + 120))); if (t < 1) left++;
            if (t > .25 && !w.off) { w.off = true; w.n.classList.add('off'); w.n.setAttribute('marker-end', 'url(#wf-m2)'); }
            w.n.setAttribute('d', path(w, Math.round((w.from + (w.end - w.from) * ease(t)) * 10) / 10));
          });
          raf = left || now - start < HOLD + 2 * STEP + GO + 460 ? requestAnimationFrame(tick) : 0; if (!raf) stop();
        };
        raf = requestAnimationFrame(tick);
      }, { threshold: .6 }); eye.observe(large.closest('.wf-band'));
    };

    var seen = function () { return small.getClientRects().length ? 'small' : large.getClientRects().length ? 'large' : ''; };
    var before = function (e) { was = seen(); if (e.type === 'click' || e.key.length > 1) stop(); };
    var after = function () { var now = seen(); if (now === was) return; if (now === 'small') buttons(); else if (now === 'large') lines(); };
    ['click', 'keydown'].forEach(function (t) { root.addEventListener(t, before, true); root.addEventListener(t, after); });               // app.js has already shown what was asked
    ['pointerover', 'focusin'].forEach(function (t) { stk.addEventListener(t, function (e) { if (wires.length && e.pointerType !== 'touch' && e.target.closest('.wf-card')) stop(); }); });      // not the finger that is only moving the page
    addEventListener('beforeprint', stop); var wide = innerWidth; addEventListener('resize', function () { if (wide !== (wide = innerWidth)) stop(); });   // only a new width: an iPhone also says this when its bar hides
  })();

  /* F7, from the mark to the card: what opens comes out of what was already there. Opening a layer, each small mark of its block goes down and
     opens into its card. Opening a step, the outline of the card goes to the right and becomes the border of the details; closing, it goes back.
     From Overview to Tech Layers, each block opens into its layer with its marks inside, and the other way they close, faster.
     It takes the place of the fades of the drawing and leaves nothing on the page when it ends. */
  (function () {
    var root = document.querySelector('.wf'); if (!root) return;
    var SOFT = 'cubic-bezier(.25, .1, .1, 1)', OPEN = 300, STEP = 14, DETAIL = 270, VIEW = 400, BACK = 250, SVG = 'http://www.w3.org/2000/svg';
    var all = function (sel, n) { return [].slice.call((n || root).querySelectorAll(sel)); };
    addStyle('.mo-f7 { position: absolute; left: 0; top: 0; z-index: 3; width: 100%; height: 100%; overflow: visible; pointer-events: none; } .mo-f7.low { z-index: 0; }');

    var runs = [], sheets = [], was = null;
    var stop = function () { var r = runs, s = sheets; runs = []; sheets = []; r.forEach(function (a) { a.cancel(); }); s.forEach(function (n) { n.remove(); }); };
    var go = function (n, frames, ms, delay, pseudo) { var o = { duration: ms, delay: delay || 0, easing: SOFT, fill: 'both' }; if (pseudo) o.pseudoElement = pseudo; runs.push(n.animate(frames, o)); };
    var show = function (n, ms, delay, pseudo) { go(n, [{ opacity: 0 }, {}], ms, delay, pseudo); };                    // up to the opacity the page gives it
    var place = function (n) { var r = n.getBoundingClientRect(), o = root.getBoundingClientRect(); return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }; };
    var see = function (n) {                                    // where an element is, and how to draw its empty shape
      var s = getComputedStyle(n), q = place(n), on = n.matches('.on'), w = on ? 2 : parseFloat(s.borderTopWidth), k = on ? 0 : w / 2;
      return { n: n, at: q, shape: { x: q.x + k + 'px', y: q.y + k + 'px', width: q.w - 2 * k + 'px', height: q.h - 2 * k + 'px', rx: (parseFloat(s.borderTopLeftRadius) || 0) - k + 'px', fill: s.backgroundColor, stroke: s.borderTopColor, strokeWidth: w + 'px' } };
    };
    var sheet = function (host) {                               // where the empty cards are drawn: under the texts of the host, or over everything
      var s = document.createElementNS(SVG, 'svg'), h = host || root.querySelector('.wf-in'), r; s.setAttribute('class', host ? 'mo-f7 low' : 'mo-f7'); s.setAttribute('aria-hidden', 'true');
      h.insertBefore(s, host ? h.firstChild : null); r = place(s); s.style.left = -r.x + 'px'; s.style.top = -r.y + 'px'; sheets.push(s); return s;
    };
    var plate = function (svg, a, b, ms, delay, last) {         // an empty card that goes from a to b
      var n = document.createElementNS(SVG, 'rect'); svg.appendChild(n); go(n, [Object.assign({ opacity: 1 }, a.shape), Object.assign({ opacity: last === undefined ? 1 : last }, b.shape)], ms, delay);
    };
    var BARE = { backgroundColor: 'transparent', borderColor: 'transparent', boxShadow: 'none' };
    // The browser would move the texts on the graphics card, a little ahead of the empty cards, which the page draws. Animating the outline offset, which nobody sees, keeps the two together
    var ride = function (n, a, b, ms, delay, more) { go(n, [Object.assign({ transform: 'translate(' + (a.x - b.x) + 'px,' + (a.y - b.y) + 'px)', outlineOffset: '1px' }, more && more[0]), Object.assign({ transform: 'none', outlineOffset: '0px' }, more && more[1])], ms, delay); };
    var grow = function (svg, a, b, ms, delay) {                // the empty card moves; the real one goes along inside it, without its skin, and its text comes in on the way
      var hole = 'inset(0 ' + Math.max(0, 100 - a.at.w / b.at.w * 100) + '% ' + Math.max(0, 100 - a.at.h / b.at.h * 100) + '% 0)';
      plate(svg, a, b, ms, delay); ride(b.n, a.at, b.at, ms, delay, [Object.assign({ clipPath: hole }, BARE), Object.assign({ clipPath: 'inset(0 0% 0% 0)' }, BARE)]); [].forEach.call(b.n.children, function (c) { show(c, ms * .5, delay + ms * .5); });
    };

    var shown = function (n) { return n.getClientRects().length > 0; };
    var box = function (n) { return n.closest('.wf-letter') || n; };
    var ids = function (f, l) { return all('.wf-stk [data-l="' + l + '"] .wf-card', f).map(function (n) { return n.getAttribute('data-n'); }); };
    var look = function () {                                    // what is open and where it is: the blocks and their marks, or the layers and their cards
      var f = all('.wf-flow').filter(shown)[0], view = f.querySelector('[data-view]:not([hidden])'), whole = view.getAttribute('data-view') === 'layers', open = view.querySelector('.wf-open');
      if (getComputedStyle(f.querySelector('.wf-fig')).getPropertyValue('--narrow').trim() === '1') return null;          // the narrow layout keeps the site's own fades
      var s = { f: f, view: view, whole: whole, l: root.getAttribute('data-layer'), step: root.getAttribute('data-step') || '', panel: open && place(open), layer: {}, card: {} }, insp = all('.wf-insp', view).filter(shown)[0]; s.insp = insp && see(insp);
      all(whole ? '.wf-band:not(.ext)' : '.wf-block', view).forEach(function (n) { var q = s.layer[n.getAttribute('data-l')] = see(n); q.no = n.querySelector('.wf-no'); q.num = place(q.no); });
      all(whole ? '.wf-stk .wf-card' : '.wf-gl i', view).forEach(function (n) { var l = n.closest('[data-l]').getAttribute('data-l'); s.card[whole ? n.getAttribute('data-n') : ids(f, l)[[].indexOf.call(n.parentNode.children, n)]] = see(box(n)); });
      return s;
    };

    var layer = function (b) {                                  // the marks of the block open into the cards of the panel
      var open = b.view.querySelector('.wf-open'), svg = sheet(open), done = [], part = function (sel) { return all('.wf-panel:not([hidden]) ' + sel, open); };
      open.getAnimations().forEach(function (x) { x.cancel(); });                                   // the site's own fade
      go(open, [{ clipPath: 'inset(-160px 0 ' + Math.max(0, b.panel.h - was.panel.h) + 'px 0 round 12px)' }, { clipPath: 'inset(-160px 0 0 0 round 12px)' }], OPEN);
      part('.wf-card').forEach(function (n) { var m = b.card[n.getAttribute('data-n')], k = box(n); if (m && done.indexOf(k) < 0) grow(svg, m, see(k), OPEN, (done.push(k) - 1) * STEP); });
      part(':is(.wf-tray, .wf-arrow, .wf-down, .wf-olab)').concat(all('.wf-right', open)).forEach(function (n) { show(n, 180, 140); });
      part(':is(.wf-stack, .wf-tray)').forEach(function (n) { show(n, 180, 140, '::before'); show(n, 180, 140, '::after'); });
      part('.wf-outside').forEach(function (n) { go(n, [{ borderColor: 'transparent' }, {}], 200, 140); });
    };

    var detail = function (b) {                                 // the outline of the step goes to the details, or comes back from them
      var card = all('.wf-card[data-n="' + (b.step || was.step) + '"]', b.view).filter(shown)[0], line = function (q) { return { shape: Object.assign({}, q.shape, { fill: 'rgba(0, 0, 0, 0)', stroke: '#171717', strokeWidth: '1px' }) }; }, svg = sheet(); if (!card) return;
      var insp = all('.wf-insp', b.view).filter(shown)[0], from = line(see(box(card)));
      if (!b.step) { plate(svg, line(was.insp), from, 190, 0, 0); all('.wf-rest', b.view).filter(shown).forEach(function (n) { show(n, 170, 60); }); return; }
      insp.getAnimations().forEach(function (x) { x.cancel(); }); plate(svg, from, line(b.insp), DETAIL); show(insp, 120, DETAIL * .8); all('.wf-under > *', b.view).forEach(function (n) { show(n, 180, 110); });
    };

    var views = function (a, b) {                               // each block opens into its layer, with its marks inside; the other way only the layers close
      var ms = b.whole ? VIEW : BACK, end = ms - (b.whole ? 120 : 70), edge = innerHeight - root.getBoundingClientRect().top + 60, svg = sheet(b.whole ? b.view.querySelector('.wf-stk') : b.view); b.view.getAnimations().forEach(function (x) { x.cancel(); });
      Object.keys(b.layer).forEach(function (l) {
        var p = a.layer[l], q = b.layer[l]; if (Math.min(p.at.y, q.at.y) > edge) return;
        plate(svg, p, q, ms); go(q.n, [BARE, BARE], ms); ride(q.no, p.num, q.num, ms);
        all('.wf-lab > :not(.wf-no), :scope > :not(.wf-no, .wf-lab, .wf-steps)', q.n).forEach(function (n) { ride(n, p.num, q.num, ms); show(n, ms * .4, ms * (b.whole ? .5 : .4)); });          // the name waits until the cards have left its place
        if (!b.whole && l > 1) { show(q.n, 120, end, '::before'); show(q.n, 120, end, '::after'); }
      });
      if (b.whole) Object.keys(b.card).forEach(function (id) { var p = a.card[id], q = b.card[id]; if (p && Math.min(p.at.y, q.at.y) < edge) grow(svg, p, q, ms, 0); });
      all('.wf-eg, .wf-pt, .wf-rail, .wf-top h5, .wf-marks, .wf-open', b.view).concat(all('.wf-key', b.f)).forEach(function (n) { show(n, 200, end); }); all('.wf-gp', b.view).forEach(function (n) { go(n, [BARE, {}], 160, ms - 160); });
    };

    var before = function (e) { was = null; if (e.type === 'keydown' ? e.key.length < 2 : !e.target.closest('button')) return; stop(); was = look(); };
    var after = function () {
      var a = was, b = a && look(); was = null; if (!b || a.f !== b.f) return; was = a;            // from one workflow to the other: not this block
      if (a.whole !== b.whole) views(a, b); else { if (a.l !== b.l && !b.whole) layer(b); if (a.step !== b.step) detail(b); }
      if (!runs.length) return; var mine = runs; Promise.all(mine.map(function (r) { return r.finished; })).then(stop, function () { if (mine === runs) stop(); });
    };
    ['click', 'keydown'].forEach(function (t) { root.addEventListener(t, before, true); root.addEventListener(t, after); });
    addEventListener('beforeprint', stop); addEventListener('resize', stop);
  })();

  /* F5, if it stops here: pointing at one of the stops shows the run that ends there. What ran stays as it is, the check that stopped it is
     filled in, and what would never happen turns pale from top to bottom while the black line goes down to No Letter Goes Out.
     In Overview, the stops of the open layer do the same to the steps, the small marks and the layers that come after.
     It adds nothing to the page: with the pointer away the drawing is the page's own. On a touch screen a tap does it, and a tap elsewhere in the drawing ends it. */
  (function () {
    var root = document.querySelector('.wf'), flow = root && root.querySelector('.wf-flow.proposed'), stk = flow && flow.querySelector('.wf-stk');
    if (!stk) return;
    var LAST = { 11: 'report', 21: 'macro', 31: 'facts', 32: 'verify', 43: 'check', 54: 'repeat', 55: 'pdf' };     // layer and stop: the last step that runs, as in the table Where the Workflow Stops
    var SPEED = 2.2;                                            // px per ms, the pace of the line and of the pale that follows it
    var all = function (sel, n) { return [].slice.call((n || flow).querySelectorAll(sel)); };
    addStyle('.proposed :is(.wf-e, .wf-o, .wf-lb, .wf-fr, .wf-frl, .wf-lab, .wf-stop, .wf-block, .wf-brk, .wf-gl i, .wf-tray, .wf-arrow) { transition-property: opacity, border-color, box-shadow; transition-duration: .18s; } .wf .mo-f5-off.mo-f5-off { opacity: .22; transition-delay: var(--mo-f5, 0s); }' +
      '.proposed .wf-oct.o::before { transition: opacity .16s ease; } .proposed .wf-oct.o > b { transition: color .16s ease; } .mo-f5-full.wf-oct.o::before { opacity: 0; } .mo-f5-full.wf-oct.o > b { color: var(--page); }' +
      '.wf-rail .mo-f5-here::before { border-top-style: solid; } .proposed .wf-out { transition: box-shadow .16s ease; } .wf-out.mo-f5-end { box-shadow: 0 0 0 1.5px var(--ink); transition-delay: var(--mo-f5); }' +
      '.mo-f5-line { position: absolute; width: 0; border-left: 3.5px solid var(--ink); margin-left: -1px; transform-origin: 0 0; pointer-events: none; }');
    var ids = all('.wf-stk .wf-card').map(function (n) { return n.getAttribute('data-n'); }), marks = all('.wf-gl i'), here = null, line = null, wait = 0;

    var clear = function () {
      clearTimeout(wait); if (!here) return; here = null; if (line) line.remove(); line = null;
      all('.mo-f5-off, .mo-f5-full, .mo-f5-here, .mo-f5-end').forEach(function (n) { n.classList.remove('mo-f5-off', 'mo-f5-full', 'mo-f5-here', 'mo-f5-end'); n.style.removeProperty('--mo-f5'); });
    };
    var show = function (stop) {
      clear(); if (getComputedStyle(flow.querySelector('.wf-fig')).getPropertyValue('--narrow').trim() === '1') return;
      var whole = !!stop.closest('.wf-stk'), l = whole ? stop.closest('.wf-rail').style.getPropertyValue('--row').trim() : stop.closest('[data-l]').getAttribute('data-l'), k = stop.querySelector('.wf-oct').getAttribute('data-stop');
      if (!LAST[l + k]) return; here = stop;
      var never = ids.slice(ids.indexOf(LAST[l + k]) + 1), view = stop.closest('[data-view]'), y0 = stop.getBoundingClientRect().top;
      // first what to turn pale, then, in one reading, when the line passes beside each one
      var off = all('.wf-card', view).filter(function (n) { return never.indexOf(n.getAttribute('data-n')) >= 0; });
      all('[data-e]', view).forEach(function (n) { if (!n.closest('.wf-tray') && n.getAttribute('data-e').split(' ').every(function (e) { return never.indexOf(e.split('>')[1]) >= 0; })) off.push(n); });
      if (whole) {
        off = off.concat(all('.wf-band', stk).filter(function (b) { return all('.wf-card', b).every(function (n) { return never.indexOf(n.getAttribute('data-n')) >= 0; }); }).map(function (b) { return b.querySelector('.wf-lab'); }));
        off = off.concat(all('.wf-stop', stk).filter(function (n) { return stop.compareDocumentPosition(n) & 4; }));               // the stops below this one
      } else {
        off = off.concat(marks.filter(function (_, i) { return never.indexOf(ids[i]) >= 0; }), all('.wf-block').filter(function (b) { return +b.getAttribute('data-l') > +l; }), all('.wf-panel:not([hidden]) .wf-tray.to', view));
      }
      if (never.indexOf('verify') >= 0) off = off.concat(all('.wf-fr, .wf-frl, .wf-brk', view));                                  // Rivet does not open
      var late = off.map(function (n) { return whole ? Math.max(0, n.getBoundingClientRect().top - y0) / SPEED : 0; });
      if (whole) {
        var base = stk.getBoundingClientRect(), o = stop.querySelector('.wf-oct').getBoundingClientRect(), out = stk.querySelector('.wf-out'), x = stop.closest('.wf-rail').getBoundingClientRect().left - base.left + 33, y = o.top + o.height / 2 - base.top, long = out.getBoundingClientRect().top - base.top - y - 7;
        line = document.createElement('i'); line.className = 'mo-f5-line'; line.setAttribute('aria-hidden', 'true'); line.style.cssText = 'left:' + x + 'px;top:' + y + 'px;height:' + long + 'px'; stk.insertBefore(line, stk.firstChild);
        line.animate([{ transform: 'scaleY(0)' }, { transform: 'none' }], { duration: long / SPEED, fill: 'backwards' }); out.style.setProperty('--mo-f5', long / SPEED + 'ms'); out.classList.add('mo-f5-end'); stop.classList.add('mo-f5-here');
      }
      off.forEach(function (n, i) { n.style.setProperty('--mo-f5', Math.round(late[i]) + 'ms'); n.classList.add('mo-f5-off'); });
      all('.wf-card .wf-oct.o[data-stop="' + k + '"]', view).forEach(function (n) { var c = n.closest('.wf-card'); if (c.closest('[data-l]').getAttribute('data-l') === l && never.indexOf(c.getAttribute('data-n')) < 0) n.classList.add('mo-f5-full'); });
    };

    all('.wf-stop').forEach(function (n) {
      n.addEventListener('pointerenter', function (e) { if (e.pointerType !== 'mouse') return; clearTimeout(wait); wait = setTimeout(function () { show(n); }, here ? 0 : 90); });
      n.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') { clearTimeout(wait); wait = setTimeout(clear, 60); } });       // from one stop to the next without a flash in between
      n.addEventListener('click', function () { if (matchMedia('(hover: none)').matches) { if (here === n) clear(); else show(n); } });
    });
    root.addEventListener('click', function (e) { if (here && !here.contains(e.target)) clear(); }, true);
    root.addEventListener('keydown', function (e) { if (here && e.key.length > 1) clear(); }, true);
    ['resize', 'beforeprint', 'hashchange'].forEach(function (t) { addEventListener(t, clear); });
  })();

  /* F4, follow the number: a small button beside the hint of Tech Layers sends the 27.34% of idle cash through the drawing, on the real links
     and in the real order. Each card gives back what that step returns: cash enters the Returns Engine and the share leaves it; the writer
     answers with a name in square brackets, an empty place, and the Letter Check puts the number in it. Each check it passes is filled in, and
     it stops at the advisor, who has not approved yet. When the next link is under the edge of the window it waits for the reader, and it never
     moves the page. The button stays, from 860 px of width; the rest goes when the run ends or at a click on a button of the drawing. */
  (function () {
    var root = document.querySelector('.wf'), stk = root && root.querySelector('.wf-flow.proposed .wf-stk'), SVG = 'http://www.w3.org/2000/svg';
    if (!stk) return;
    var NUMBER = '27.34%', NAME = '[[available_balance_share]]';
    // link, what goes on it, ms inside the card before it leaves, ms on the way: under five seconds in all, and the name of the empty place is the slowest, to be read.
    // The numbers are the ones of the column In the Final Run, in the table Step by Step
    var WAY = [['statement>returns', 'R$ 74,672.62 + CDB', 160, 280, 'raw'], ['returns>facts', NUMBER, 160, 260], ['facts>verify', NUMBER, 100, 150], ['verify>writer', NUMBER, 150, 460],
      ['writer>repeat', NAME, 220, 1000, 'name'], ['writer>check', NAME, -1000, 220, 'name'], ['check>repeat', NUMBER, 580, 380], ['repeat>fit', NUMBER, 200, 150], ['fit>pdf', NUMBER, 130, 150], ['pdf>advisor', NUMBER, 170, 440]];
    var NEXT = ['facts>verify', 'writer>check', 'repeat>fit', 'fit>pdf'];         // two cards side by side: the gap is narrower than the number, so only the line goes
    var REST = 1600, INK = '#171717';
    addStyle('.wf-top:has(.mo-f4-go) .wf-hint { grid-area: 1 / 1; } .wf-top:has(.mo-f4-go) h5 { grid-area: 1 / 2; } .mo-f4-go { grid-area: 1 / 1; place-self: center end; display: inline-flex; align-items: center; gap: 6px; margin: -4px 0; padding: 3px 4px 3px 10px; border: 1px solid var(--strong); border-radius: 14px; background: var(--page); font: inherit; font-size: 12px; line-height: 20px; color: var(--ink); cursor: pointer; transition: border-color var(--t); }' +
      '@media (hover: hover) { .mo-f4-go:hover { border-color: var(--ink); } } @container wf (max-width: 859px) { .mo-f4-go { display: none; } } @media print { .mo-f4-go { display: none; } }' +
      '@media (hover: none) and (pointer: coarse) { .mo-f4-go { position: relative; } .mo-f4-go::after { content: ""; position: absolute; inset: -8px 0; } }' +      // room for a finger, with the same look
      '.mo-f4-pill { padding: 0 8px; border-radius: 10px; background: var(--ink); color: var(--page); font-size: 12px; line-height: 20px; font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; }' +
      '.mo-f4-run { position: absolute; left: 0; top: 0; z-index: 1; border: 1.5px solid var(--ink); border-radius: 12px; opacity: 0; pointer-events: none; will-change: transform; } .mo-f4-run.raw, .mo-f4-run.name { background: var(--page); color: var(--ink); } .mo-f4-run.name { border-style: dashed; }' +
      '.mo-f4-way { position: absolute; inset: 0; z-index: 1; width: 100%; height: 100%; overflow: visible; pointer-events: none; } .mo-f4-way path { fill: none; stroke: var(--ink); stroke-width: 2; }');
    var button = document.createElement('button'); button.type = 'button'; button.className = 'mo-f4-go'; button.innerHTML = 'Follow the <span class="mo-f4-pill">' + NUMBER + '</span>';
    stk.parentNode.querySelector('.wf-top').appendChild(button);

    var legs = [], lit = {}, runs = [], svg = null, raf = 0, last = 0, T = 0, END = 0, rest = 0, waiting = false;
    var card = function (id) { return stk.querySelector('.wf-card[data-n="' + id + '"]'); };
    var stop = function () {
      cancelAnimationFrame(raf); clearTimeout(rest); raf = 0; waiting = false; runs.forEach(function (a) { a.cancel(); }); runs = []; lit = {};
      legs.forEach(function (l) { l.pill.remove(); }); legs = []; if (svg) svg.remove(); svg = null;
    };
    var go = function (n, frames, ms, pseudo) { var o = { duration: ms, easing: 'ease', fill: 'both' }; if (pseudo) o.pseudoElement = pseudo; var a = n.animate(frames, o); runs.push(a); return a; };
    var ring = function (id, on) {                              // the card in which the number is now
      var n = card(id); if (on && !lit[id]) lit[id] = go(n, [{}, { borderColor: INK, boxShadow: '0 0 0 ' + (n.closest('.wf-gp') ? 1.5 : 1) + 'px ' + INK }], 140);
      if (!on && lit[id]) { lit[id].reverse(); lit[id] = null; }
    };
    var pass = function (id) { [].forEach.call(card(id).querySelectorAll('.wf-oct.o'), function (n) { go(n, [{ opacity: 1 }, { opacity: 0 }], 160, '::before'); go(n.firstElementChild, [{ color: INK }, { color: '#fff' }], 160); }); };

    var build = function () {
      svg = document.createElementNS(SVG, 'svg'); svg.setAttribute('class', 'mo-f4-way'); svg.setAttribute('aria-hidden', 'true'); stk.appendChild(svg); var t = 0;
      legs = WAY.map(function (w, i) {
        var real = stk.querySelector('.wf-e[data-e~="' + w[0] + '"]'), ids = w[0].split('>'), v = real.getAttribute('d').match(/-?[\d.]+/g).map(Number), from = real.getAttribute('data-from').split('.')[1][0], to = real.getAttribute('data-to').split('.')[1][0];
        var l = { from: ids[0], to: ids[1], bare: NEXT.indexOf(w[0]) >= 0, at: t += w[2], ms: w[3], pill: document.createElement('div'), line: document.createElementNS(SVG, 'path'), way: document.createElementNS(SVG, 'path') }; t += w[3];
        l.pill.className = 'mo-f4-pill mo-f4-run ' + (w[4] || ''); l.pill.textContent = w[1]; l.pill.setAttribute('aria-hidden', 'true'); stk.appendChild(l.pill);
        var wide = l.pill.offsetWidth / 2 + 4, a = from === 'r' ? [v[0] - wide, v[1]] : [v[0], v[1] - 16], n = v.length, b = to === 'l' ? [v[n - 2] + wide, v[n - 1]] : [v[n - 2], v[n - 1] + 16];          // it starts and ends out of sight, behind the two cards
        if (i === WAY.length - 1) b = [v[n - 2], v[n - 1] - 13];                                    // the last one stays in front of the advisor's door
        l.line.setAttribute('d', real.getAttribute('d')); l.way.setAttribute('d', 'M' + a + 'L' + real.getAttribute('d').slice(1) + 'L' + b); svg.appendChild(l.line);
        l.long = l.line.getTotalLength(); l.far = l.way.getTotalLength(); l.skip = Math.hypot(v[0] - a[0], v[1] - a[1]); l.line.style.strokeDasharray = l.long + ' ' + (l.long + 9); return l;
      });
      END = Math.max.apply(null, legs.map(function (l) { return l.at + l.ms; }));
    };
    var paint = function () {                                   // puts everything where it is at the time T and says how low the run is
      var low = 0;
      legs.forEach(function (l, i) {
        var k = Math.min(1, Math.max(0, (T - l.at) / l.ms)), e = k * k * (3 - 2 * k), p = l.way.getPointAtLength(l.far * e), end = i === legs.length - 1;
        l.pill.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px) translate(-50%,-50%)'; l.pill.style.opacity = !l.bare && k > 0 && (k < 1 || end) ? 1 : 0;
        l.line.style.strokeDashoffset = l.long - Math.min(l.long, Math.max(0, l.far * e - l.skip)); l.line.style.opacity = l.far * e > l.skip ? 1 : 0;
        if (k > 0) { low = k < 1 ? Math.max(low, p.y) : p.y; if (!l.out) { l.out = true; ring(l.from, false); } }
        if (k === 1 && !l.in) { l.in = true; if (!end) { l.line.setAttribute('marker-end', 'url(#wf-m2)'); pass(l.to); } ring(l.to, true); }
      });
      return low;
    };
    var tick = function (now) {
      raf = 0; if (!stk.getClientRects().length) { stop(); return; }
      var y = stk.getBoundingClientRect().top + paint(), dt = last ? Math.min(50, now - last) : 0; last = now;
      if (T >= END) { rest = setTimeout(function () { var all = legs.map(function (l) { return l.pill; }).concat(svg).map(function (n) { return go(n, [{}, { opacity: 0 }], 280); }); all[0].onfinish = stop; }, REST); return; }
      if (y > innerHeight - 48) { waiting = true; last = 0; rest = setTimeout(stop, 20000); return; }                    // the rest is further down: the reader's next move of the page wakes it
      T += dt * (y < 120 ? 5 : 1); raf = requestAnimationFrame(tick);
    };

    button.addEventListener('click', function () { stop(); build(); T = last = 0; ring('statement', true); pass('statement'); raf = requestAnimationFrame(tick); });
    ['mouseenter', 'pointerenter'].forEach(function (t) { stk.addEventListener(t, function (e) { if (legs.length) e.stopPropagation(); }, true); });      // the pointer on its way over the cards does not light other links during the run
    addEventListener('scroll', function () { if (waiting) { waiting = false; clearTimeout(rest); raf = requestAnimationFrame(tick); } }, { passive: true });
    root.addEventListener('click', function (e) { if (legs.length && !e.target.closest('.mo-f4-go') && e.target.closest('button')) stop(); }, true);
    root.addEventListener('keydown', function (e) { if (legs.length && e.key.length > 1 && e.target !== button || e.key === 'Escape') stop(); }, true);
    ['resize', 'beforeprint', 'hashchange'].forEach(function (t) { addEventListener(t, stop); });
  })();

  /* F6, where the time goes: the first time the reader comes down to the line of five, one run goes through it, once. The small marks fill in one by
     one, in the order of the run, and each check fills in when its steps are done. Only the two orange marks take their time: the page gives
     3.6 seconds for the writer and 6.8 for the reviewer, and here they take a fifth of that, with the measured time beside them. The other
     steps have no measured time and get the same short beat. The run ends at the advisor; the client is never filled. Then all fades back.
     It adds nothing that stays; a click or a key in the drawing ends it. Overview, from 860 px of width. */
  (function () {
    var root = document.querySelector('.wf'), flow = root && root.querySelector('.wf-flow.proposed'), strip = flow && flow.querySelector('.wf-strip');
    if (!strip) return;
    var BEAT = 60, LINK = 70, MODEL = { writer: ['Writer', 3.6], reviewer: ['Reviewer', 6.8] }, SCALE = 200, REST = 460, AWAY = 240;           // ms; SCALE is what one second becomes
    var all = function (sel, n) { return [].slice.call(n.querySelectorAll(sel)); };
    addStyle('.mo-f6 .wf-gl i { position: relative; } .mo-f6 .wf-gl i::after { content: ""; position: absolute; inset: -1.25px; border-radius: 3px; background: var(--graphite); clip-path: inset(0 100% 0 0); } .mo-f6 .wf-gl .k-model::after { background: var(--orange); }' +
      '.mo-f6-time { position: absolute; right: 12px; bottom: 36px; opacity: 0; font-size: 12px; line-height: 16px; color: var(--graphite); white-space: nowrap; pointer-events: none; }');

    var runs = [], notes = [], eye = null;
    var stop = function () { var r = runs, n = notes; runs = []; notes = []; r.forEach(function (a) { a.cancel(); }); n.forEach(function (x) { x.remove(); }); strip.classList.remove('mo-f6'); };
    var go = function (n, frames, ms, at, pseudo, fill) { var o = { duration: ms, delay: at, easing: 'linear', fill: fill || 'both' }; if (pseudo) o.pseudoElement = pseudo; runs.push(n.animate(frames, o)); };
    var run = function () {
      var t = 500, end, back = [];                             // the page has come to rest by then
      strip.classList.add('mo-f6');
      all('.wf-block', strip).forEach(function (b, k) {
        var ids = all('.wf-stk [data-l="' + (k + 1) + '"] .wf-card', flow), done = {};
        if (k) { var from = getComputedStyle(b, '::before').borderTopColor, head = getComputedStyle(b, '::after').borderLeftColor; go(b, [{ borderTopColor: from }, { borderTopColor: '#171717' }], LINK, t, '::before'); go(b, [{ borderLeftColor: head }, { borderLeftColor: '#171717' }], LINK, t, '::after'); back.push([b, [{ borderTopColor: '#171717' }, { borderTopColor: from }], '::before'], [b, [{ borderLeftColor: '#171717' }, { borderLeftColor: head }], '::after']); t += LINK; }
        all('.wf-gl i', b).forEach(function (m, i) {
          var model = MODEL[ids[i].getAttribute('data-n')], ms = model ? model[1] * SCALE : BEAT;
          if (m.matches('.k-end')) return;                      // nothing was sent to the client
          if (m.matches('.k-person')) { end = t; go(m, [{ transform: 'none' }, { transform: 'scale(1.55)' }, { transform: 'none' }], 460, t); return; }          // the run waits here
          if (model) {
            go(m, [{ backgroundColor: getComputedStyle(m).backgroundColor }, { backgroundColor: '#fff' }], 160, 340);
            var note = document.createElement('span'); note.className = 'mo-f6-time'; note.setAttribute('aria-hidden', 'true'); note.textContent = model[0] + ' ' + model[1] + ' s'; b.appendChild(note); notes.push(note);
            go(note, [{ opacity: 0 }, { opacity: 1, offset: .12 }, { opacity: 1, offset: .9 }, { opacity: 0 }], ms + 120, t - 40);
          } else back.push([m, [{ opacity: 1 }, { opacity: 0 }], '::after']);
          go(m, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)' }], ms, t, '::after'); t += ms;
          all('.wf-oct', ids[i]).forEach(function (o) { done[o.getAttribute('data-stop')] = t; });
        });
        all('.wf-oct.o', b).forEach(function (o) {              // a check is filled in when the last of its steps has passed
          var at = done[o.getAttribute('data-stop')], n = o.firstElementChild; go(o, [{ opacity: 1 }, { opacity: 0 }], 90, at, '::before'); go(n, [{ color: '#171717' }, { color: '#fff' }], 90, at);
          back.push([o, [{ opacity: 0 }, { opacity: 1 }], '::before'], [n, [{ color: '#fff' }, { color: '#171717' }]]);
        });
      });
      back.forEach(function (x) { go(x[0], x[1], AWAY, end + REST, x[2], 'forwards'); });
      var mine = runs; Promise.all(mine.map(function (a) { return a.finished; })).then(stop, function () { if (mine === runs) stop(); });
    };

    // it starts when the whole line is in the upper three quarters of the window, so not under the fold when the page opens
    eye = new IntersectionObserver(function (e) {
      if (e[0].intersectionRatio < .99 || !strip.getClientRects().length || getComputedStyle(flow.querySelector('.wf-fig')).getPropertyValue('--narrow').trim() === '1') return;
      eye.disconnect(); run();
    }, { threshold: 1, rootMargin: '0px 0px -25% 0px' }); eye.observe(strip);
    ['click', 'keydown'].forEach(function (t) { root.addEventListener(t, function () { if (runs.length) stop(); }, true); });
    ['resize', 'beforeprint', 'hashchange'].forEach(function (t) { addEventListener(t, stop); });
  })();

  /* C2, up close: choosing a note, its pin or the passage on the page lifts that passage off the letter as a slip of paper, at a size
     one can read, laid beside its note while the rest steps back. A click anywhere, or Escape, and it goes back to its place on the page.
     The page keeps its text, its focus and its links; the slip is a crop of the same image and exists only while open. */
  (function () {

    // the passage of each note, in % of the page: top, bottom and, when it is not the whole width, left and right. Read from the PDFs
    var SPOTS = {
      'letter-1': [[4.7, 13.4, 48, 96.2], [27.1, 30.5], [31, 34.2], [35.5, 79.4], [86.5, 94.5]],
      'letter-2': [[4.6, 12.5], [12.8, 27.5], [27.7, 45], [45.3, 54.8], [55.2, 68.2], [68.5, 85.3], [85.7, 90.9]],
      'advisor-sheet-1': [[8.3, 28.4], [29.3, 57.7], [58.6, 65.1], [65.9, 84.7]]
    };
    var PAD = 18, GAP = 12, OUT = 'cubic-bezier(.34, .02, .1, 1)', BACK = 'cubic-bezier(.4, 0, .25, 1)';
    addStyle('.mo-c2 .sheet, .mo-c2 .stage .pin { cursor: zoom-in; } .mo-c2 .notes > li { cursor: pointer; } .mo-c2 .stage .pin { transition: opacity .2s ease; }' +
      '.mo-c2-lay, .mo-c2-veil { position: absolute; pointer-events: none; } .mo-c2-veil { background: var(--page); opacity: 0; transition: opacity .2s ease; }' +
      '.mo-c2-on .mo-c2-veil:not(.mo-c2-note) { opacity: .7; transition-duration: .26s; } .mo-c2-on .stage .pin { opacity: .3; }' +
      '.mo-c2-slip { position: absolute; z-index: 2; pointer-events: auto; overflow: auto hidden; overscroll-behavior-x: contain; background: var(--page); cursor: zoom-out; transform-origin: 0 0; scrollbar-width: none; box-shadow: 0 1px 2px rgba(0, 0, 0, .12), 0 4px 10px rgba(0, 0, 0, .06), 0 20px 44px -10px rgba(0, 0, 0, .2); }' +
      '.mo-c2-slip i { display: block; margin: ' + PAD + 'px 0; background-repeat: no-repeat; }' +
      '@media print { .mo-c2-lay, .mo-c2-veil { display: none; } .mo-c2-on .stage .pin { opacity: 1; } }');

    var open = null;                                            // { view, note, veil, slip, spot, scale }: one slip at a time on the whole site
    var bar = document.querySelector('.bar');
    var add = function (cls) { var n = document.createElement('div'); n.className = cls; n.setAttribute('aria-hidden', 'true'); return n; };
    var place = function (img, spot) {                          // where the passage is on the screen now
      var r = img.getBoundingClientRect(); return { left: r.left + r.width * spot.l, top: r.top + r.height * spot.t, scale: r.width / img.naturalWidth };
    };
    var from = function (o) {                                   // the transform that puts the slip exactly over its passage
      var p = place(o.view.img, o.spot), v = o.view.box.getBoundingClientRect(), k = p.scale / o.scale;
      return 'translate(' + (p.left - v.left - o.slip.offsetLeft) + 'px, ' + (p.top - v.top - o.slip.offsetTop - PAD * k) + 'px) scale(' + k + ')';
    };
    var shut = function (now) {
      var o = open; if (!o) return;
      open = null; o.view.box.classList.remove('mo-c2-on'); o.veil.classList.remove('mo-c2-note');
      var done = function () { o.slip.remove(); }, at = getComputedStyle(o.slip).transform, p = place(o.view.img, o.spot);
      if (now) return done();
      var near = p.top > -200 && p.top < innerHeight;            // its place on the page is on the screen: it goes back there
      o.slip.getAnimations().forEach(function (a) { a.cancel(); }); o.slip.style.pointerEvents = 'none';
      o.slip.animate(near ? [{ transform: at, opacity: 1 }, { opacity: 1, offset: .8 }, { transform: from(o), opacity: 0 }] : [{ opacity: 1 }, { opacity: 0 }], { duration: near ? 240 : 120, easing: BACK, fill: 'forwards' }).onfinish = done;
    };

    // what pales the rest: a veil over the page, under its pins, and one over each note, in a layer with its corner at the corner of the viewer.
    // The list itself is never positioned: that alone would change how the browser draws its letters
    var cover = function (view) {
      if (!view.lay) {
        view.lay = view.box.appendChild(add('mo-c2-lay')); view.veils = view.notes.map(function () { return view.lay.appendChild(add('mo-c2-veil')); });
        var page = add('mo-c2-veil'); page.style.inset = '-.4px'; view.img.after(page);
      }
      var v = view.box.getBoundingClientRect(), o; view.lay.style.margin = '0'; o = view.lay.getBoundingClientRect();
      view.lay.style.margin = v.top - o.top + 'px 0 0 ' + (v.left - o.left) + 'px';
      view.notes.forEach(function (n, i) {
        var r = n.getBoundingClientRect();
        view.veils[i].style.cssText = 'left:' + (r.left - v.left - .4) + 'px;top:' + (r.top - v.top - .4) + 'px;width:' + (r.width + .8) + 'px;height:' + (r.height + .8) + 'px';
      });
      view.lay.offsetWidth;                                     // in place and still clear, before they start to pale
    };
    var show = function (view, i) {
      var s = view.spots[i], img = view.img, spot = { t: s[0] / 100, b: s[1] / 100, l: (s[2] || 3.8) / 100, r: (s[3] || 96.2) / 100 }, W = img.naturalWidth, H = img.naturalHeight;
      var v = view.box.getBoundingClientRect(), n = view.notes[i].getBoundingClientRect(), w = (spot.r - spot.l) * W, h = (spot.b - spot.t) * H;
      var top = bar.getBoundingClientRect().bottom + GAP, room = innerHeight - GAP - top, scale = Math.max(.62, Math.min(v.width / (W * .924), (room - 2 * PAD) / h));
      var slip = add('mo-c2-slip'), paper = slip.appendChild(document.createElement('i'));
      paper.style.cssText = 'width:' + w * scale + 'px;height:' + h * scale + 'px;background-image:url("' + img.src + '");background-size:' + W * scale + 'px auto;background-position:' + -spot.l * W * scale + 'px ' + -spot.t * H * scale + 'px';
      var width = Math.min(v.width, w * scale), height = h * scale + 2 * PAD, p = place(img, spot);
      var fit = function (q) { return Math.max(top, Math.min(q, top + room - height)); }, want = p.top + h * p.scale / 2 - height / 2;         // always inside the screen
      var over = function (q) { return Math.max(0, Math.min(q + height, n.bottom + GAP) - Math.max(q, n.top - GAP)); };                        // how much of its own note, and of the air around it, it would hide
      var y = [want, n.top - GAP - height, n.bottom + GAP].map(fit).sort(function (a, b) { return over(a) - over(b) || Math.abs(a - want) - Math.abs(b - want); })[0];     // over its place on the page, or else where it hides the least of the note
      slip.style.cssText = 'left:' + Math.max(0, Math.min(p.left - v.left, v.width - width)) + 'px;top:' + (y - v.top) + 'px;width:' + width + 'px';
      cover(view); view.lay.appendChild(slip); view.box.classList.add('mo-c2-on'); view.veils[i].classList.add('mo-c2-note');
      open = { view: view, note: view.notes[i], veil: view.veils[i], slip: slip, spot: spot, scale: scale };
      var seen = p.top > -200 && p.top < innerHeight;
      slip.animate(seen ? [{ transform: from(open), opacity: 0 }, { opacity: 1, offset: .08 }, { transform: 'none', opacity: 1 }] : [{ transform: 'translateY(12px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: seen ? 380 : 220, easing: OUT });
    };

    [].forEach.call(document.querySelectorAll('.viewer'), function (viewer) {
      var img = viewer.querySelector('.sheet'), spots = img && SPOTS[img.getAttribute('src').split('/').pop().replace('.png', '')], list = viewer.querySelector('.notes');
      if (!spots || !list) return;
      var notes = [].slice.call(list.children), pins = [].slice.call(viewer.querySelectorAll('.stage .pin')), view = { box: viewer, img: img, notes: notes, spots: spots }, y = 0;
      viewer.classList.add('mo-c2');
      viewer.addEventListener('pointerdown', function (e) { y = e.clientY; });
      viewer.addEventListener('click', function (e) {
        if (e.target.closest('a, .mo-c2-slip') || e.target !== img && !getSelection().isCollapsed || window.visualViewport && visualViewport.scale > 1.05) return;      // not while text is being selected, nor when two fingers have enlarged the page
        var li = e.target.closest('.notes > li'), pin = e.target.closest('.stage .pin'), i = li ? notes.indexOf(li) : pin ? pins.indexOf(pin) : -1;
        if (e.target === img) { var r = img.getBoundingClientRect(), at = (y - r.top) / r.height * 100; spots.forEach(function (s, k) { if (at > s[0] - .4 && at < s[1] + .4) i = k; }); }
        if (i < 0 || (open && open.note === notes[i])) return;  // the listener below puts away what is open
        e.moC2 = true; shut(!!open); show(view, i);              // from one note to the next, the old slip is gone at once: two are never seen
      });
    });
    document.addEventListener('click', function (e) { if (open && !e.moC2 && (getSelection().isCollapsed || e.target === open.view.img)) shut(); });
    var down = null;                                            // an iPhone makes no click of a touch on plain text, so a touch outside is read from the pointer
    document.addEventListener('pointerdown', function (e) { down = open && e.pointerType === 'touch' ? e : null; });
    document.addEventListener('pointerup', function (e) {
      if (down && Math.abs(e.clientX - down.clientX) + Math.abs(e.clientY - down.clientY) < 12 && !e.target.closest('a, button, .mo-c2-slip, .mo-c2 :is(.sheet, .pin, .notes > li)')) shut();
    });
    addEventListener('keydown', function (e) { if (e.key === 'Escape') shut(); });
    addEventListener('hashchange', function () { shut(true); });
    var wide = innerWidth;
    addEventListener('resize', function () {                    // only a new width: an iPhone also says this when its bar hides
      if (wide === (wide = innerWidth)) return; shut(true);
      [].forEach.call(document.querySelectorAll('.mo-c2-lay > .mo-c2-veil'), function (n) { n.style.cssText = 'left:0;top:0;width:0;height:0'; });   // an old size would push the page sideways
    });
  })();

  /* C7, number by number: once, when the letter comes on screen (without C2, also at a click on a page of it), every value on it, money, % and p.p., lifts off toward the reader and is gone. What stays is the
     letter with an empty field wherever a value goes, because the model typed none of them. Then code does its part: the values come down into their fields,
     row by row, in reading order. It is the site's own sentence, "the model typed no figure in this letter", seen once, in three seconds. Another click, or
     Escape, and they are all back at once. The page keeps its image, its text and its focus; the loose values are cuts of the
     same image and exist only while it plays. */
  (function () {

    // the figures of each page, row by row: top, height, then left and width of each one, in thousandths of the page. Read from the PDF
    var FIGURES = {
      'letter-1': '69 13 883 52;72 14 346 105;85 13 883 52;96 14 346 105;101 13 884 51;118 13 884 51;118 14 346 105;236 14 447 44 693 96;252 14 245 44 429 44;273 14 232 53 627 62 799 72;289 14 472 72 559 72;' +
        '312 14 242 53 323 105 436 53;327 14 66 96;411 12 334 64 432 47 499 54 578 64 744 71 891 36;431 12 334 64 432 47 499 54 578 64 744 71 891 36;448 11 337 61 442 37 501 52 588 54 747 68 892 35;' +
        '465 11 337 61 442 37 501 52 588 54 747 68 892 35;483 11 345 54 442 37 501 52 588 54 747 68 892 35;500 11 345 54 442 37 509 45 600 42 754 60 892 35;517 12 334 64 440 39 507 47 585 57 751 63 891 36;' +
        '534 11 337 61 442 37 501 52 588 54 754 60 892 35;551 11 337 61 442 37 509 45 600 42 754 60 892 35;573 11 345 54 442 37 501 52 600 42 754 60 892 35;595 12 326 72 432 47 507 47 585 57 779 36 891 36;' +
        '617 11 330 69 434 45 509 45 588 54 780 35 892 35;639 11 356 42 442 37 509 45 615 27 788 27 900 27;657 12 334 64 432 47 507 47 597 45 779 36 891 36;676 11 337 61 434 45 509 45 600 42 780 35 892 35;' +
        '695 12 334 64 440 39 507 47 597 45 779 36 891 36;713 11 337 61 442 37 509 45 600 42 780 35 892 35;732 12 326 72 432 47 507 47 578 64 779 36 891 36;754 11 330 69 434 45 516 37 615 27 900 27;' +
        '774 12 326 72 424 55 507 47 578 64 891 36',
      'letter-2': '66 14 514 35 616 35 726 54;80 14 842 54;164 12 488 30 624 30 761 30 897 30;178 12 488 30 624 30 761 30 897 30;191 12 488 30 624 30 761 30 897 30;206 12 447 45 584 45 720 45 857 45;' +
        '219 12 490 28 627 28 763 28 900 28;232 12 480 38 617 38 753 38 890 38;247 12 480 37 617 37 753 37 890 37;365 12 583 66;372 12 335 38;396 12 583 66;403 12 334 38;428 12 592 58;435 12 290 35;' +
        '454 14 238 53;600 14 368 40;642 14 476 53 855 32;724 12 264 45 402 45;725 11 507 37 556 37;741 12 272 37 402 45 507 37 556 37;758 12 272 37 409 37 522 29 563 29;775 12 272 37 409 37 527 27 566 27;' +
        '791 12 264 45 402 45 535 19 566 27;808 12 264 45 402 45 525 19 556 37;825 12 264 45 409 37 542 19 574 19'
    };
    var OUT = 220, HOLD = 860, ROW = 52, NEXT = 24, DOWN = 380, NEAR = 'scale(1.03)';

    addStyle('.mo-c7 { cursor: pointer; } .mo-c7-play, .mo-c7-play i, .mo-c7-play img { position: absolute; pointer-events: none; max-width: none; } .mo-c7-play { inset: 0; } .mo-c7-play i { overflow: hidden; }' +
      '.mo-c7-gap { background: var(--strong); background: color-mix(in srgb, var(--strong) 55%, var(--line)); clip-path: inset(10% 0 0); }');

    var now = null;                                             // the page that is playing
    var stop = function (soft) {
      var o = now; if (!o) return; now = null;
      if (!soft) return o.remove();
      o.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: 'ease-out', fill: 'forwards' }).finished.then(function () { o.remove(); });
    };

    var play = function (box, img, rows, x, y) {
      // the cuts start on whole pixels and the copy has the size at which the page is drawn: at rest, a cut and the page under it are the same picture
      var r = img.getBoundingClientRect(), d = devicePixelRatio || 1, w = (Math.round(r.right * d) - Math.round(r.left * d)) / d, h = (Math.round(r.bottom * d) - Math.round(r.top * d)) / d;
      var layer = document.createElement('span'), moves = [];
      layer.className = 'mo-c7-play'; layer.setAttribute('aria-hidden', 'true');
      rows.split(';').forEach(function (row, k) {
        var n = row.split(' ').map(Number), top = Math.floor(n[0] * h / 1000), tall = Math.ceil((n[0] + n[1]) * h / 1000) - top;
        for (var c = 2; c < n.length; c += 2) {
          var left = Math.floor(n[c] * w / 1000), wide = Math.ceil((n[c] + n[c + 1]) * w / 1000) - left, place = 'left:' + left + 'px;top:' + top + 'px;width:' + wide + 'px;height:' + tall + 'px;';
          var gap = document.createElement('i'), fig = document.createElement('i'), copy = new Image();
          gap.className = 'mo-c7-gap'; gap.style.cssText = place;
          fig.style.cssText = place + 'transform-origin:' + (x - left) + 'px ' + (y - top) + 'px'; copy.src = img.src;
          copy.style.cssText = 'left:-' + left + 'px;top:-' + top + 'px;width:' + w + 'px;height:' + h + 'px';
          fig.append(copy); layer.append(gap, fig);
          moves.push([fig, HOLD + k * ROW + (c / 2 - 1) * NEXT]);
        }
      });
      img.after(layer); now = layer;                            // over the page and under its pins
      Promise.all(moves.map(function (m) {
        var all = m[1] + DOWN;                                  // away toward the reader, a wait, and down again: one movement per figure
        return m[0].animate([
          { opacity: 1, transform: 'none', easing: 'cubic-bezier(.4, 0, .8, .6)' },
          { opacity: 0, transform: NEAR, offset: OUT / all },
          { opacity: 0, transform: NEAR, offset: m[1] / all, easing: 'cubic-bezier(.2, .65, .2, 1)' },
          { opacity: 1, transform: 'none' }], { duration: all }).finished;
      })).then(function () { if (now === layer) stop(true); }, function () {});
    };

    var first = null, watch = function (box, img, rows) {        // the first page plays by itself once, when half of it is on the screen and stays there
      var wait = 0, eye = new IntersectionObserver(function (e) {
        clearTimeout(wait); if (e[e.length - 1].intersectionRatio < .5) return;
        wait = setTimeout(function () { eye.disconnect(); if (!now) play(box, img, rows, img.clientWidth / 2, img.clientHeight / 2); }, 700);
      }, { threshold: [0, .5] }); eye.observe(box); return eye;
    };

    [].forEach.call(document.querySelectorAll('.viewer .sheet'), function (img) {
      var rows = FIGURES[img.getAttribute('src').split('/').pop().replace('.png', '')], box = img.parentNode; if (!rows) return;
      box.classList.add('mo-c7'); if (!first) first = watch(box, img, rows);
      box.addEventListener('click', function (e) {
        var mine = now && now.parentNode === box, r = img.getBoundingClientRect(), hit = e.clientX || e.clientY;
        stop(true); if (mine || box.closest('.mo-c2')) return;  // with C2 on the page, a click lifts the passage
        play(box, img, rows, hit ? e.clientX - r.left : r.width / 2, hit ? e.clientY - r.top : r.height / 2);
      });
    });
    document.addEventListener('click', function (e) { if (now && !now.parentNode.contains(e.target)) stop(true); });
    addEventListener('keydown', function (e) { if (e.key === 'Escape') stop(true); });
    addEventListener('hashchange', function () { stop(); }); addEventListener('beforeprint', function () { stop(); }); var wide = innerWidth; addEventListener('resize', function () { if (wide !== (wide = innerWidth)) stop(); });   // only a new width: an iPhone also says this when its bar hides
  })();

  /* C3, the pen: when a row of Before and After is reached for the first time, it is marked in front of the reader. Pink goes over the wrong
     words, a thin red stroke passes through them and leaves, and then the orange marker runs over what the final letter says instead.
     The words are always there and always readable: only the colour behind them waits for its row, once each time the site is loaded. */
  (function () {
    var table = document.getElementById('product/before'), rows = table ? [].slice.call(table.querySelectorAll('tbody tr')) : [];
    if (!rows.length) return;

    addStyle('.paper .mo-c3 p mark { background-color: transparent; } .mo-c3-pen, .mo-c3-pen i { position: absolute; pointer-events: none; }' +
      '.mo-c3-pen { mix-blend-mode: darken; } .mo-c3-pen i { transform: scaleX(0); transform-origin: 0 50%; } .mo-c3-pen .mo-c3-line { height: 1.5px; background: var(--neg); }');     // darken: the words under the marker stay as dark as they are

    var DRAW = 'cubic-bezier(.45, .05, .25, 1)', free = 0, seen = [];          // free: when the pen is next at hand, so that rows reached together are marked one after the other
    var strokes = function (mark, line) {                                      // one box for each line of text that the mark covers, in a layer of its paragraph
      var p = mark.closest('p'), pen = p.querySelector('.mo-c3-pen');
      if (!pen) { pen = document.createElement('span'); pen.className = 'mo-c3-pen'; pen.setAttribute('aria-hidden', 'true'); p.appendChild(pen); }
      var o = pen.getBoundingClientRect();
      return [].map.call(mark.getClientRects(), function (r) {
        var i = document.createElement('i');
        i.style.cssText = 'left:' + (r.left - o.left) + 'px;top:' + (r.top - o.top + (line ? r.height * .56 : 0)) + 'px;width:' + r.width + 'px;' + (line ? '' : 'height:' + r.height + 'px;background:' + (mark.className.indexOf('err') < 0 ? '#FFE0AE' : '#FBE7E9'));
        if (line) i.className = 'mo-c3-line';
        pen.appendChild(i); return { el: i, w: r.width };
      });
    };
    var rest = function (row) { row.classList.remove('mo-c3'); [].forEach.call(row.querySelectorAll('.mo-c3-pen'), function (n) { n.remove(); }); };

    var mark = function (row) {
      var now = performance.now(), t = Math.max(0, free - now), list = [].slice.call(row.querySelectorAll('mark')), plan = [];
      list.forEach(function (m) {
        var wrong = m.classList.contains('err');
        if (!wrong && plan.length && plan[plan.length - 1].wrong) t += 260;    // a breath between the error and what replaced it
        strokes(m).forEach(function (s) {
          var d = Math.max(150, Math.min(420, s.w * 1.7)); plan.push({ el: s.el, at: t, d: d, mark: m, wrong: wrong }); t += d * .72;
        });
        if (wrong) strokes(m, true).forEach(function (s) { plan.push({ el: s.el, at: t, d: 620, pass: true, wrong: true }); });
      });
      free = now + (plan.length ? plan[0].at : 0) + 260;
      Promise.all(plan.map(function (s) {
        return s.el.animate(s.pass ? [{ transform: 'scaleX(0)', transformOrigin: '0 50%', easing: DRAW }, { transform: 'scaleX(1)', transformOrigin: '0 50%', offset: .4 }, { transform: 'scaleX(1)', transformOrigin: '100% 50%', offset: .6, easing: DRAW }, { transform: 'scaleX(0)', transformOrigin: '100% 50%' }]
          : [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { delay: s.at, duration: s.d, easing: s.pass ? 'linear' : DRAW, fill: 'both' }).finished;
      })).then(function () { rest(row); });
    };

    var watch = function (late, margin) {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); setTimeout(begin, late, e.target.closest('tr')); } });
      }, { rootMargin: margin, threshold: .5 }); return io;
    };
    var begun = [], begin = function (row) { if (begun.indexOf(row) < 0 && row.classList.contains('mo-c3')) { begun.push(row); mark(row); } };
    var reached = watch(0, '-64px 0px -14% 0px'), foot = watch(650, '-64px 0px 0px 0px');       // a row that stops at the foot of the screen does not wait for ever
    var wait = function () {                                                   // the rows that the reader has not reached yet put their colour away
      if (!table.getClientRects().length) return;
      rows.forEach(function (row) {
        if (seen.indexOf(row) >= 0 || row.getBoundingClientRect().bottom < 64) return;
        var first = row.querySelector('mark'); seen.push(row); row.classList.add('mo-c3'); reached.observe(first); foot.observe(first);
      });
    };
    wait(); addEventListener('hashchange', wait); addEventListener('beforeprint', function () { rows.forEach(rest); });
  })();

  /* C5, the same number: from one step of the recorded run to the next, what the two files share does not leave the screen. The orange block with
     27.34 goes from its place in one file to its place in the other and changes name on the way; the gray box stays and takes its new height;
     the rest of the text leaves first and arrives after. Forwards, backwards or straight to a distant step.
     The step on screen is always the site's own; what flies is a copy that exists for less than half a second. */
  (function () {
    var box = document.getElementById('run/recorded'), reel = box && box.querySelector('.reel');
    if (!reel) return;

    // the three facts that the run hands on, under each name they take in its files
    var FACTS = [['27.34', '27,34%', 'available_balance_share', '[[available_balance_share]]'], ['NTN-B 2030', 'proposal_1_product_1', '[[proposal_1_product_1]]'], ['Tesouro Selic 2028', '[[proposal_1_product_2]]']];
    var TIME = 380, MOVE = 'cubic-bezier(.45, 0, .1, 1)', opt = { duration: TIME, easing: MOVE, fill: 'both' };
    addStyle(// the section itself is never positioned, so the letters around the movement are drawn as always
      '.mo-c5-on > .step { position: relative; } .mo-c5-on .src { background: none; }' +
      '.mo-c5-lay, .mo-c5-lay > * { position: absolute; margin: 0; pointer-events: none; } .mo-c5-lay > * { transform-origin: 0 0; }' +
      '.mo-c5-back, .mo-c5-hole { background: var(--fill); } .mo-c5-hole { z-index: 1; } .mo-c5-old { z-index: 2; } .mo-c5-block { z-index: 3; background: #FFE0AE; }' +
      '.mo-c5-say { z-index: 4; overflow: hidden; font: 400 14px/1 var(--font); white-space: pre; color: var(--ink); }');

    var live = [], moves = [], was = null, over = null;         // what this passage put on the page, what it set in motion, and the layer that covers the step
    var clear = function () { live.forEach(function (n) { n.remove(); }); moves.forEach(function (a) { a.cancel(); }); live = []; moves = []; box.classList.remove('mo-c5-on'); };
    var run = function (n, frames, o) { var a = n.animate(frames, o); moves.push(a); return a; };
    var now = function () { return box.querySelector('.step:not([hidden]):not(.mo-c5-old)'); };
    var rect = function (n) { var r = n.getBoundingClientRect(), o = box.getBoundingClientRect(); return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }; };
    var lay = function (before) {                               // a layer with its corner at the corner of the section, under the step or over it
      var l = document.createElement('div'); l.className = 'mo-c5-lay'; l.setAttribute('aria-hidden', 'true'); box.insertBefore(l, before); live.push(l);
      l.style.margin = '0'; var r = rect(l); l.style.margin = -r.y + 'px 0 0 ' + -r.x + 'px'; return l;
    };

    var pieces = function (node, from, to) {                    // where a few letters are, one piece for each line that they take
      var out = [], range = document.createRange(), last;
      for (var i = from; i < to; i++) {
        range.setStart(node, i); range.setEnd(node, i + 1); var r = rect(range);
        if (!last || Math.abs(r.y - last.y) > 4) out.push(last = { x: r.x, y: r.y, w: 0, h: r.h, text: '' });
        last.w = r.x + r.w - last.x; last.text += node.data[i];
      }
      return out;
    };
    var facts = function (step) {                               // the facts in this file: in its marks or, in the review, in the sentence that it quotes
      var src = step.querySelector('.src'), first = src.firstChild;
      return FACTS.map(function (names) {
        var mark = [].filter.call(src.querySelectorAll('mark'), function (m) { return names.indexOf(m.textContent) >= 0; })[0];
        if (mark) return mark.firstChild.length === mark.textContent.length ? { mark: mark, lines: pieces(mark.firstChild, 0, mark.textContent.length) } : null;      // null: the browser has translated the page and its words are in other nodes
        var at = first.nodeType === 3 ? names.map(function (n) { return first.data.indexOf(n); }) : [], k = at.findIndex(function (i) { return i >= 0; });
        return k < 0 ? null : { mark: null, lines: pieces(first, at[k], at[k] + names[k].length) };
      });
    };
    var put = function (cls, r, where) {
      var i = document.createElement('i'); i.className = 'mo-c5-' + cls;
      i.style.cssText = 'left:' + r.x + 'px;top:' + r.y + 'px;width:' + r.w + 'px;height:' + r.h + 'px'; return (where || over).appendChild(i);
    };
    var fly = function (a, b) {
      var s = a.lines[0], t = b.lines[0], far = 'translate(' + (s.x - t.x) + 'px, ' + (s.y - t.y) + 'px)';
      b.lines.forEach(function (r) { put('hole', { x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2 }); });   // its place in the new file stays empty until it lands
      var block = put('block', t);
      run(block, [{ transform: far + ' scale(' + s.w / t.w + ', ' + s.h / t.h + ')' }, { transform: 'none' }], opt);
      if (!a.mark || !b.mark) run(block, a.mark ? [{ opacity: 1 }, { opacity: 1, offset: .94 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1, offset: .06 }, { opacity: 1 }], opt);   // the review quotes it with no color: it lets go only once it is there
      [[s, t.w, 1], [t, s.w, 0]].forEach(function (w) {         // the name it had and the name it takes, cut at the edge of the block
        var n = put('say', { x: t.x, y: t.y, w: w[0].w, h: t.h }), cut = 'inset(0 ' + Math.max(0, w[0].w - w[1]) + 'px 0 0)';
        n.textContent = w[0].text; n.style.lineHeight = t.h + 'px';
        run(n, [{ transform: far, clipPath: w[2] ? 'inset(0)' : cut }, { transform: 'none', clipPath: w[2] ? cut : 'inset(0)' }], opt);
        run(n, w[2] ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1 }], { delay: w[2] ? 40 : 130, duration: w[2] ? 100 : 130, fill: 'both' });
      });
    };

    reel.addEventListener('click', function (e) {               // before the site changes the step
      var b = e.target.closest('button'), step = now(); clear(); was = null;
      if (b && step && b.value !== step.getAttribute('data-rec')) was = { facts: facts(step), src: rect(step.querySelector('.src')), at: rect(step), copy: step.cloneNode(true) };
    }, true);
    reel.addEventListener('click', function () {                // and after
      var a = was, step = now(); was = null; if (!a || !step) return;
      var b = { facts: facts(step), src: rect(step.querySelector('.src')) }, H = Math.max(a.src.h, b.src.h), cut = function (h) { return 'inset(0 0 ' + (H - h) + 'px 0 round 8px)'; };
      var under = lay(step); over = lay(step.nextElementSibling); box.classList.add('mo-c5-on');
      run(put('back', { x: b.src.x, y: b.src.y, w: b.src.w, h: H }, under), [{ transform: 'translateY(' + (a.src.y - b.src.y) + 'px)', clipPath: cut(a.src.h) }, { transform: 'none', clipPath: cut(b.src.h) }], { duration: 300, easing: 'cubic-bezier(.3, 0, .1, 1)', fill: 'both' });
      a.copy.removeAttribute('data-rec'); a.copy.classList.add('mo-c5-old'); a.copy.inert = true;
      a.copy.style.cssText = 'left:' + a.at.x + 'px;top:' + a.at.y + 'px;width:' + a.at.w + 'px'; over.appendChild(a.copy);
      run(a.copy, [{ opacity: 1 }, { opacity: 0 }], { duration: 90, fill: 'both' });
      run(step, [{ opacity: 0 }, { opacity: 1 }], { delay: 85, duration: 165, fill: 'backwards' });
      var known = [], me = live;
      b.facts.forEach(function (f, i) { if (f && a.facts[i]) { fly(a.facts[i], f); known.push(f.mark); } });
      [].forEach.call(step.querySelectorAll('.src mark'), function (m) { if (known.indexOf(m) < 0) run(m, [{ backgroundColor: 'transparent' }, { backgroundColor: '#FFE0AE' }], { delay: 230, duration: 200, fill: 'backwards' }); });
      Promise.all(moves.map(function (m) { return m.finished; })).then(function () { if (live === me) clear(); }, function () {});
    });
    addEventListener('hashchange', clear); addEventListener('beforeprint', clear); var wide = innerWidth; addEventListener('resize', function () { if (wide !== (wide = innerWidth)) clear(); });   // only a new width: an iPhone also says this when its bar hides
  })();

  /* D2, the end of the page: the cloth of the cover comes back, low and pale, on the strip of grey under the white paper.
     It is seen from its edge, as a line, when the end of the page comes in, and opens as the reader arrives. Then it turns as slowly as on the
     cover, and gives way under the pointer as it does there. It sleeps when it is off the screen. It adds this one thing to the page, behind
     everything and under no text. The shape is the one of cover.js, drawn with a 2D canvas. */
  (function () {
    var main = document.querySelector('main');
    if (!main) return;
    var css = getComputedStyle(document.documentElement), TAU = Math.PI * 2, FROM = 9;   // the second the cover starts at
    var rgb = function (name) { var n = parseInt(css.getPropertyValue(name).trim().slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255]; };
    var clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); }, smooth = function (a, b, v) { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };

    // solid colours, mixed with the grey of the margin: five steps from the grey side to the orange one, sixteen of strength
    var paper = rgb('--fill'), front = rgb('--orange'), back = rgb('--muted').map(function (v) { return v + (255 - v) * .32; }), ink = [];
    for (var i = 0; i < 80; i++) (function (side, a) { ink.push('rgb(' + paper.map(function (v, k) { return Math.round(v + (back[k] + (front[k] - back[k]) * side - v) * a); }).join() + ')'); })((i >> 4) / 4, (i % 16 + 1) / 16);

    addStyle('main { position: relative; } .mo-d2 { position: absolute; left: 0; bottom: 0; z-index: -2; width: 100%; height: 96px; pointer-events: none; } .front:not([hidden]) ~ .mo-d2 { display: none; } @media print { .mo-d2 { display: none; } }');
    var canvas = document.createElement('canvas'), g = canvas.getContext('2d'); canvas.className = 'mo-d2'; canvas.setAttribute('aria-hidden', 'true'); main.appendChild(canvas);
    var W = 0, H = 0, raf = 0, last = 0, born = performance.now(), seen = false, aim = .5, over = 0, hand = [.5, 0], open = 0;

    var paint = function (t) {
      g.clearRect(0, 0, W, H);
      var n = Math.round(W / 6), m = 13, wide = Math.min(1, W / 900);
      for (var i = 0; i < n; i++) for (var j = 0; j < m; j++) {
        var s = (i + j % 2 * .5) / n, v = j / (m - 1) * 2 - 1, w = (15 + 13 * smooth(0, .8, s)) * (.7 + .3 * wide), h = (s - hand[0]) * 5.5;
        var a = .35 + 1.55 * Math.sin(TAU * (s * .82 - t * .016) + 4.6) + .42 * hand[1] * Math.exp(-h * h);   // the turn of cover.js
        a += (Math.PI / 2 - a) * (1 - open);                    // on its edge until the end of the page is in sight
        var c = Math.cos(a), d = Math.sin(a), bow = w * .16 * (v * v - .4) + .6 * Math.sin(v * 4 + s * 26 - t * .5) * open, near = 1 + (v * w * d + bow * c) / 260;
        var y = H * .56 - 9 * (s - .5) + 6 * Math.sin(TAU * (s * .95 + .34 + .05 * Math.sin(t * .11)) + Math.PI) * (.4 + s) - (v * w * c - bow * d) * near;
        var tilt = 1 / Math.hypot(1, .32 * v), nz = (c - .32 * v * d) * tilt, ny = (-d - .32 * v * c) * tilt, f = nz < 0 ? -1 : 1;
        var light = clamp((ny * .75 + nz * .55) * f, 0, 1), edge = 1 - smooth(.72, 1, Math.abs(v)), side = smooth(-.12, .22, c);
        var strength = (.5 + .28 * side) * (.35 + .65 * edge) * smooth(0, .22, s) * (1 - smooth(.9, 1, s));
        if (strength < .04) continue;
        g.fillStyle = ink[Math.round(side * 4) * 16 + clamp(Math.round(strength * 16) - 1, 0, 15)];
        g.beginPath(); g.arc(s * W, y, (1.35 - .7 * light) * (.55 + .45 * edge) * near, 0, TAU); g.fill();
      }
    };
    var tick = function (now) {
      raf = requestAnimationFrame(tick);
      if (now - last < 30) return;                              // it moves so slowly that thirty pictures a second are enough
      var k = clamp((now - last) / 16.7, 0, 6), toward = function (a, b, rate) { return a + (b - a) * (1 - Math.pow(1 - rate, k)); };
      last = now;
      var foot = clamp((innerHeight - canvas.getBoundingClientRect().top) / H, 0, 1);
      open = toward(open, smooth(.25, 1, foot), .09); hand = [toward(hand[0], aim, .07), toward(hand[1], over, .03)];
      paint(FROM + (now - born) / 1000);
    };
    var fit = function () {
      var r = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight; if (!w || w === W && canvas.width === Math.round(w * r)) return;
      W = w; H = h; canvas.width = Math.round(W * r); canvas.height = Math.round(H * r); g.setTransform(r, 0, 0, r, 0, 0);
    };
    var under = function () { var p = document.querySelector('[data-tab]:not([hidden]) .paper'); canvas.style.display = p && /, 0\)$/.test(getComputedStyle(p).backgroundColor) ? 'none' : ''; };      // only under a sheet: Code Library has none
    under(); addEventListener('hashchange', under);
    new ResizeObserver(fit).observe(canvas);
    new IntersectionObserver(function (e) {
      seen = e[e.length - 1].isIntersecting; cancelAnimationFrame(raf); raf = 0; fit();
      if (seen && W) { last = performance.now() - 31; raf = requestAnimationFrame(tick); } else open = 0;
    }).observe(canvas);
    if (matchMedia('(hover: hover)').matches) {
      addEventListener('pointermove', function (e) { if (seen && e.pointerType === 'mouse') { aim = e.clientX / innerWidth; over = 1; } }, { passive: true });
      document.documentElement.addEventListener('pointerleave', function () { over = 0; });
    }
  })();

  /* D5, one plate: the mark of what is chosen is one object, and it travels. Without this file it goes out in one place and lights up in another.
     In Index and Appendices one grey plate follows the pointer from row to row, and comes in and goes out by the side the pointer did.
     In the switches the white piece slides to the option that was chosen; in the recorded run the orange line slides to the step.
     The moving parts exist only while they move: at rest the page is exactly its own. */
  (function () {
    var GO = 'cubic-bezier(.3, .7, .15, 1)';
    addStyle('.mo-d5-r { position: relative; isolation: isolate; } @media (hover: hover) { .mo-d5-r a:hover:not(:focus-visible)::before { opacity: 0; } } .mo-d5-r a.mo-d5-on .ico { transform: translateX(4px); } .mo-d5-r a.mo-d5-on.doc .btn .ico { transform: none; }' +
      '.mo-d5-p { position: absolute; z-index: -1; left: -16px; right: -16px; top: 0; border-radius: var(--r-stage); background: var(--fill); pointer-events: none; }' +
      '.mo-d5-g { position: relative; isolation: isolate; } .mo-d5-s { position: absolute; z-index: -1; inset: 0; filter: drop-shadow(0 1px 1px rgba(0, 0, 0, .1)); pointer-events: none; } .mo-d5-s i { position: absolute; inset: 0; background: var(--page); }' +
      '.seg:is(.mo-d5-g, .mo-d5-z) button { transition: color var(--t); } .seg.mo-d5-g button[aria-pressed="true"] { background: none; box-shadow: none; }' +
      '.rail.mo-d5-g .mo-d5-s { z-index: 1; filter: none; } .rail.mo-d5-g .mo-d5-s i { background: var(--orange); } .rail.mo-d5-g button[aria-pressed="true"] { border-top-color: var(--strong); }');
    var bare = function (name) { var n = document.createElement('i'); n.className = name; n.setAttribute('aria-hidden', 'true'); return n; };

    // the rows: one plate for the whole list
    [].forEach.call(document.querySelectorAll('.toc ol'), function (list) {
      var plate = bare('mo-d5-p'), row = null, y = 0, run = null; list.classList.add('mo-d5-r');
      var at = function () { return plate.isConnected ? new DOMMatrix(getComputedStyle(plate).transform).m42 : y; };
      var move = function (from, to, ms, end) { if (run) run.cancel(); run = plate.animate([from, to], { duration: ms, easing: GO, fill: 'both' }); run.onfinish = end || null; };
      var side = function (a, e) { var b = a.getBoundingClientRect(); return e.clientY < b.top + b.height / 2 ? -1 : 1; };   // the half of the row the pointer is in
      list.addEventListener('pointerover', function (e) {
        var a = e.pointerType === 'mouse' && e.target.closest('a'); if (!a || a === row) return;
        var was = row, li = a.closest('li'), to = a.offsetTop + (a.offsetParent === li ? li.offsetTop + li.clientTop : 0), from, seen = 0;      // in a row that P6 is moving, the place is counted from the row
        if (was) was.classList.remove('mo-d5-on'); row = a; a.classList.add('mo-d5-on');
        if (plate.isConnected) { from = at(); seen = +getComputedStyle(plate).opacity; } else { from = to + 10 * side(a, e); plate.style.height = a.offsetHeight + 'px'; list.appendChild(plate); }
        y = to; move({ transform: 'translateY(' + from + 'px)', opacity: seen }, { transform: 'translateY(' + to + 'px)', opacity: 1 }, was ? 240 : 200);
      });
      var out = function (e) {
        if (!row) return; var a = row, d = side(a, e); a.classList.remove('mo-d5-on'); row = null;
        move({ transform: 'translateY(' + at() + 'px)', opacity: +getComputedStyle(plate).opacity }, { transform: 'translateY(' + (y + 8 * d) + 'px)', opacity: 0 }, 140, function () { plate.remove(); });
      };
      list.addEventListener('pointerleave', out);
      var wait = 0, clear = function () { clearTimeout(wait); if (row) row.classList.remove('mo-d5-on'); row = null; if (run) run.cancel(); plate.remove(); };
      addEventListener('hashchange', function () {              // the list has gone, and P6 or P2 still draws it for a moment; or it is back, and the pointer is somewhere else
        if (row && row.closest('[hidden]')) wait = setTimeout(clear, 500); else if (row) clear();
      });
    });

    // the switches and the steps: one piece as wide as the group, cut to the option; the cut slides
    [].forEach.call(document.querySelectorAll('.seg[data-switch], .rail[data-switch]'), function (seg) {
      var rail = seg.matches('.rail'), wrap = bare('mo-d5-s'), piece = document.createElement('i'), run = null, was = null; wrap.appendChild(piece);
      var cut = function (b) {
        var r = seg.scrollWidth - b.offsetLeft - b.offsetWidth, top = rail ? 0 : b.offsetTop, foot = seg.clientHeight - top - (rail ? 2 : b.offsetHeight);
        return 'inset(' + top + 'px ' + r + 'px ' + foot + 'px ' + b.offsetLeft + 'px round ' + (rail ? 0 : 6) + 'px)';
      };
      var chosen = function () { return seg.querySelector('[aria-pressed="true"]'); };
      var end = function () {                                   // the button takes its own white back at once, with no fade under the piece that leaves
        run = null; wrap.remove(); seg.classList.replace('mo-d5-g', 'mo-d5-z'); requestAnimationFrame(function () { requestAnimationFrame(function () { seg.classList.remove('mo-d5-z'); }); });
      };
      seg.addEventListener('click', function () { was = chosen(); }, true);   // before app.js moves the choice
      document.addEventListener('click', function (e) {                        // and after it
        if (!seg.contains(e.target)) return; var to = chosen(), from = was; was = null; if (!from || !to || to === from || !to.offsetWidth) return;
        var start = run ? getComputedStyle(piece).clipPath : null; if (run) run.cancel();
        seg.classList.add('mo-d5-g'); seg.appendChild(wrap); wrap.style.width = seg.scrollWidth + 'px';
        run = piece.animate([{ clipPath: start || cut(from) }, { clipPath: cut(to) }], { duration: 280, easing: GO, fill: 'both' });
        run.onfinish = end;
      });
      addEventListener('beforeprint', function () { if (run) { run.cancel(); end(); } });
    });
  })();

  /* D8, the sheet underneath: at the end of a page, pointing at Next or Previous makes the next sheet come out from under this one, a finger's
     width, down and to the side of the link. The white paper stops being a background and is what it is, one sheet of a small pile; the link
     says on which side the next one is. Leaving the link slides it back under.
     The sheet exists only while it shows. A phone has no margin and no pointer for it: nothing happens there. */
  (function () {
    var GO = 'cubic-bezier(.25, .7, .2, 1)';
    addStyle('.mo-d8-p { position: relative; } .mo-d8 { position: absolute; left: -1px; right: -1px; bottom: -1px; height: min(100% + 2px, 120vh); z-index: -1; border-radius: inherit; pointer-events: none; }' +
      '.mo-d8-a { border: 1px solid var(--line); background: var(--page); box-shadow: 0 4px 12px rgba(23, 23, 23, .05); } .mo-d8-b { box-shadow: 0 1px 4px rgba(23, 23, 23, .08), 0 6px 20px rgba(23, 23, 23, .17); } @media print { .mo-d8 { display: none; } }');
    var bare = function (name) { var n = document.createElement('i'); n.className = 'mo-d8 ' + name; n.setAttribute('aria-hidden', 'true'); return n; };

    [].forEach.call(document.querySelectorAll('.paper'), function (paper) {
      if (/, 0\)$/.test(getComputedStyle(paper).backgroundColor)) return;                    // Code Library has no sheet for another to be under
      var sheet = bare('mo-d8-a'), shade = bare('mo-d8-b'), runs = [], now = null;
      var play = function (to, light, ms, end) {                // from wherever the two are
        var from = sheet.isConnected ? getComputedStyle(sheet).transform : 'none', was = sheet.isConnected ? getComputedStyle(shade).opacity : 0;
        if (!sheet.isConnected) { paper.classList.add('mo-d8-p'); paper.prepend(sheet, shade); }   // the sheet first, then the shadow that this paper casts on it
        runs.forEach(function (r) { r.cancel(); }); var how = { duration: ms, easing: light ? GO : 'ease-in-out', fill: 'both' };
        runs = [sheet.animate([{ transform: from === 'none' ? 'translate(0, 0)' : from }, { transform: to }], how), shade.animate([{ opacity: was }, { opacity: light }], how)];
        runs[0].onfinish = end || null;
      };
      var gone = function () { runs.forEach(function (r) { r.cancel(); }); runs = []; sheet.remove(); shade.remove(); paper.classList.remove('mo-d8-p'); now = null; };
      var open = function (a) { if (now === a || paper.getBoundingClientRect().left < 20) return; now = a; play('translate(' + (a.matches('.fwd') ? 20 : -20) + 'px, 16px)', 1, 300); };
      var shut = function () { if (now) { now = null; play('translate(0, 0)', 0, 200, gone); } };
      [].forEach.call(paper.querySelectorAll('.next a:not(.up)'), function (a) {
        a.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') open(a); });
        a.addEventListener('focus', function () { if (a.matches(':focus-visible')) open(a); });
        ['pointerleave', 'blur'].forEach(function (k) { a.addEventListener(k, function () { if (now === a) shut(); }); });
      });
      addEventListener('hashchange', function () { if (sheet.isConnected) gone(); });
    });
  })();

  /* Printing: app.js measures the drawing first and the blocks end their movements after it. This last listener has it measured again, at rest. */
  var asked = false;
  addEventListener('beforeprint', function () { if (asked) return; asked = true; dispatchEvent(new Event('beforeprint')); asked = false; });
})();
