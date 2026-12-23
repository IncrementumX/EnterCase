// The catalog only loads when the library opens. Hashes are relative repository
// paths. Resolve them against the public catalog before opening any content.
(function () {
  'use strict';
  const root = document.getElementById('library');
  const ui = name => root.querySelector('.lib-' + name);
  const grid = ui('grid'), tree = ui('tree'), host = ui('reader');
  const search = ui('search').querySelector('input');
  const repository = 'https://github.com/IncrementumX/EnterCase/blob/main/';
  const initial = 'workflow/run.mjs';
  const outputs = {
    'report/Enter_XP_Report.pdf': 'Case report',
    'letter/Enter_VF_Letter_April_2025.pdf': 'Albert’s letter',
    'docs/assets/advisor-sheet.pdf': 'Advisor sheet'
  };
  const graph = 'workflow/rivet/enter_challenge.rivet-project';
  const node = (tag, label) => {
    const el = document.createElement(tag);
    if (label !== undefined) el.textContent = label;
    return el;
  };
  const encode = path => path.split('/').map(encodeURIComponent).join('/');
  const link = path => '#library/' + encode(path);
  const nameOf = path => path.split('/').pop();
  let catalog, active, objectURL, rawText, previewFont, version = 0;
  function browsing(show) {
    grid.classList.toggle('browsing', show);
    ui('browse').setAttribute('aria-expanded', String(show));
    ui('browse').textContent = show ? 'Close' : 'Files';
    for (const n of [host,ui('actions'),ui('info')]) n.inert = show;
    if (show) search.focus();
  }
  const narrow = matchMedia('(max-width: 760px)');
  narrow.addEventListener('change', () => browsing(false));
  ui('browse').onclick = () => browsing(!grid.classList.contains('browsing'));
  function expand(on) {
    grid.classList.toggle('large', on);
    const button = ui('expand');
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? 'Exit expanded view' : 'Expand viewer';
    button.setAttribute('aria-label', button.title);
    button.querySelector('path').setAttribute('d', on ? 'M2 6h4V2m4 0v4h4m0 4h-4v4m-4 0v-4H2' : 'M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4');
    for (const elem of document.querySelectorAll('.bar,.lib-title,#library .next')) elem.inert = on;
  }
  ui('expand').onclick = () => expand(!grid.classList.contains('large'));
  document.addEventListener('keydown', e => {
    if (root.hidden || e.key !== 'Escape') return;
    if (grid.classList.contains('browsing')) { browsing(false); ui('browse').focus(); }
    else if (grid.classList.contains('large')) { expand(false); ui('expand').focus(); }
  });
  async function copy(button, text) {
    const label = button.dataset.label || button.textContent;
    button.dataset.label = label;
    try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; }
    catch {
      const box = document.createElement('textarea');
      box.value = text; box.style.cssText = 'position:fixed;left:-9999px';
      document.body.append(box); box.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch {}
      box.remove(); button.focus();
      if (!copied) window.prompt('Copy to clipboard', text);
      button.textContent = copied ? 'Copied' : label;
    }
    setTimeout(() => { button.textContent = label; }, 1450);
  }
  ui('share').onclick = () => copy(ui('share'), 'https://incrementumx.github.io/EnterCase/' + link(active));
  ui('copy').onclick = () => copy(ui('copy'), rawText);

  function mark(reveal) {
    for (const a of tree.querySelectorAll('a')) {
      if (a.dataset.file !== active) { a.removeAttribute('aria-current'); continue; }
      a.setAttribute('aria-current','page');
      if (!reveal) continue;
      for (let el = a.parentNode; el !== tree; el = el.parentNode)
        if (el.tagName === 'DETAILS') el.open = true;
      const r = a.getBoundingClientRect(), frame = tree.getBoundingClientRect();
      if (r.bottom > frame.bottom || r.top < frame.top) tree.scrollTop += r.top - frame.top - 70;
    }
  }
  function file(parent, path, label, result) {
    const a = node('a');
    a.href = link(path); a.title = path; a.dataset.file = path;
    const icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
    icon.setAttribute('viewBox','0 0 16 16'); icon.setAttribute('class','ico'); icon.setAttribute('aria-hidden','true');
    const shape = document.createElementNS(icon.namespaceURI,'path');
    shape.setAttribute('d','M3 1.5h6L13 5v9.5H3ZM9 2v3h3.5M6 8h4M6 11h3');
    icon.append(shape);
    if (!result) a.append(icon);
    a.append(node('span', label || nameOf(path)));
    if (label) a.append(node('small','PDF'));
    if (result) { a.className = 'lib-hit'; a.append(node('small',path)); }
    parent.append(a);
  }
  function folder(parent, name, open) {
    const group = node('details'), list = node('div');
    group.open = open;
    group.append(node('summary',name),list);
    parent.append(group);
    return list;
  }
  function listFiles() {
    if (!catalog) return;
    const q = search.value.trim().toLowerCase();
    tree.replaceChildren();
    if (q) {
      for (const path of Object.keys(catalog))
        if ((path + ' ' + (outputs[path] || '')).toLowerCase().includes(q)) file(tree, path, '', true);
      if (!tree.children.length) tree.append(node('p','No matching files.'));
    } else {
      const top = folder(tree,'Deliverables',true);
      for (const [path,label] of Object.entries(outputs)) file(top,path,label);
      const folders = new Map();
      for (const name of ['workflow','inputs','docs']) folders.set(name, folder(tree,name,name === 'workflow'));
      const start = [initial, 'workflow/README.md'];
      for (const path of [...start, ...Object.keys(catalog).filter(path => !start.includes(path))]) {
        if (outputs[path]) continue;
        let parent = tree, prefix = '';
        for (const segment of path.split('/').slice(0,-1)) {
          prefix = prefix ? prefix + '/' + segment : segment;
          if (!folders.has(prefix)) folders.set(prefix, folder(parent,segment,false));
          parent = folders.get(prefix);
        }
        file(parent,path);
      }
    }
    mark(true);
  }
  search.oninput = listFiles;
  tree.onclick = e => {
    const a = e.target.closest('a');
    if (!a || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    browsing(false);
    if (narrow.matches) host.focus({preventScroll:true});
  };
  function go(path) {
    if (!Object.hasOwn(catalog, path)) return false;
    search.value = ''; listFiles(); browsing(false);
    location.hash = link(path);
    return true;
  }
  async function unpack(data) {
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).blob();
  }
  function fail(message, keepDownload = false) {
    host.replaceChildren(node('p',message));
    ui('save').hidden = !keepDownload;
    ui('copy').hidden = ui('open').hidden = true;
  }
  async function show(path) {
    const request = ++version;
    if (objectURL) URL.revokeObjectURL(objectURL);
    if (previewFont) document.fonts.delete(previewFont);
    objectURL = rawText = null;
    active = path;
    mark(true);
    const entry = catalog[path], name = nameOf(path);
    const crumbs = path.split('/').map((s,i,all) => node(i === all.length - 1 ? 'b' : 'span',s));
    ui('path').replaceChildren(...crumbs);
    host.replaceChildren(); host.scrollTop = host.scrollLeft = 0;
    ui('save').hidden = ui('copy').hidden = ui('open').hidden = true;
    ui('view').href = repository + encode(path);
    ui('save').href = 'https://github.com/IncrementumX/EnterCase/raw/refs/heads/main/' + encode(path);
    ui('save').download = name;
    const ext = name.split('.').pop().toLowerCase();
    const info = ui('info').querySelector('span');
    info.textContent = (entry.size < 1024 ? entry.size + ' B' : (entry.size/1024).toFixed(1) + ' KB');
    if (path === graph) info.textContent += ' · Rivet template';
    if (path === 'docs/assets/advisor-sheet.pdf') info.textContent += ' · For internal use only';
    try {
      let blob, url = entry.asset;
      if (!url) {
        blob = await unpack(entry.data);
        if (request !== version) return;
        if (blob.size !== entry.size) throw Error('File size mismatch');
        objectURL = url = URL.createObjectURL(blob);
      }
      ui('save').href = url;
      ui('save').download = name;
      ui('save').hidden = false;
      if (ext === 'pdf') {
        const frame = node('iframe');
        frame.title = outputs[path] || name; frame.src = url + '#view=FitH';
        ui('open').href = url; ui('open').hidden = false;
        host.append(frame);
      } else if (ext === 'png') {
        const image = node('img'); image.src = url; image.alt = name; host.append(image);
      } else if (ext === 'woff2') {
        const font = await new FontFace('LibraryPreview', 'url(' + url + ')').load();
        if (request !== version) return;
        previewFont = font;
        document.fonts.add(font);
        const sample = node('div', name + ' — Aa Bb Cc Dd Ee Ff Gg 0123456789');
        sample.className = 'lib-sample'; sample.style.font = '32px/1.5 LibraryPreview';
        host.append(sample);
      } else {
        const text = await blob.text();
        if (request !== version) return;
        rawText = text;
        if (!text.length) { host.append(node('p','Empty file.')); return; }
        ui('copy').hidden = false;
        window.readLibraryText(host,path,text,go);
      }
    } catch {
      if (request === version) fail('Preview unavailable. Open the file on GitHub.', true);
    }
  }
  let loading;
  function route() {
    if (root.hidden) {
      if (grid.classList.contains('large')) expand(false);
      browsing(false);
      return;
    }
    if (!catalog) {
      if (loading) return;
      ui('share').hidden = ui('save').hidden = ui('open').hidden = ui('copy').hidden = ui('view').hidden = true;
      loading = node('script');
      loading.src = 'assets/js/catalog.js';
      loading.onload = () => { catalog = window.caseFiles; ui('view').hidden = false; listFiles(); route(); };
      loading.onerror = () => { loading.remove(); loading = null; fail('Could not load the files. Open the repository above.'); };
      document.body.append(loading);
      return;
    }
    let path;
    try { path = decodeURIComponent(location.hash.slice('#library/'.length)) || initial; } catch {}
    if (!Object.hasOwn(catalog,path)) {
      ++version; active = null; mark(false);
      ui('path').textContent = 'File not found';
      ui('info').querySelector('span').textContent = '';
      ui('view').href = 'https://github.com/IncrementumX/EnterCase';
      ui('share').hidden = true;
      fail('Choose a file from the list.'); return;
    }
    ui('share').hidden = false;
    if (active !== path) {
      if (search.value && ![...tree.querySelectorAll('a')].some(a => a.dataset.file === path)) { search.value = ''; listFiles(); }
      show(path);
    }
  }
  addEventListener('hashchange', route);
  route();
})();
