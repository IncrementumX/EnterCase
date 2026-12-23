// Local, read-only viewers. Repository text is never inserted as HTML.
(function () {
  'use strict';
  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function pieces(target, text, pattern, render) {
    let pos = 0;
    for (const match of text.matchAll(pattern)) {
      if (pos < match.index) target.append(text.slice(pos, match.index));
      target.append(render(...match));
      pos = match.index + match[0].length;
    }
    if (pos < text.length) target.append(text.slice(pos));
  }
  const lex = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\/\/.*|#.*|\/\*.*?\*\/)|(\b(?:and|as|assert|async|await|break|case|catch|class|const|continue|def|default|del|elif|else|except|export|extends|finally|for|from|function|if|import|in|instanceof|is|lambda|let|new|not|of|or|pass|raise|return|switch|throw|try|typeof|var|while|with|yield)\b)|(\b(?:true|false|null|True|False|None|undefined|\d+(?:\.\d+)?)\b)|([\w-]+)(?=:\s|:$)/g;
  function source(text, ext) {
    const block = el('pre', 'lr-code');
    const lines = text.split('\n');
    if (lines.at(-1) === '') lines.pop();
    const plain = ['md','txt','csv','gitignore','gitattributes'].includes(ext);
    if (text.length > 2000000 || lines.length > 15000) {
      block.textContent = text;
      return block;
    }
    for (const line of lines) {
      const row = el('span','lr-line');
      if (plain || line.length > 1800) row.textContent = line;
      else pieces(row, line, lex, (token, literal, comment, keyword, number) =>
        el('span', literal ? 'lr-string' : comment ? 'lr-comment' : keyword ? 'lr-keyword' : number ? 'lr-number' : 'lr-key', token));
      block.append(row);
    }
    return block;
  }

  // Only expand children on demand, even on the full package lock.
  function jsonTree(data) {
    const tree = el('div', 'lr-tree');
    function show(parent, name, value, root) {
      const label = name === null ? '' : name + ': ';
      if (value === null || typeof value !== 'object') {
        const line = el('div', 'lr-value', label);
        line.append(el('span', typeof value === 'string' ? 'lr-string' : 'lr-number', JSON.stringify(value)));
        parent.append(line);
        return;
      }
      const keys = Object.keys(value);
      const group = el('details');
      const title = el('summary', '', label);
      const count = Array.isArray(value) ? '[' + keys.length + ']' : '{' + keys.length + '}';
      title.append(el('span','lr-comment',count));
      group.append(title);
      parent.append(group);
      function expand() {
        const children = el('div','lr-children');
        let i = 0;
        const more = el('button','lr-more','Show more');
        more.type = 'button';
        function add() {
          more.remove();
          const end = Math.min(keys.length, i + 100);
          for (; i < end; i++) show(children, keys[i], value[keys[i]], false);
          if (i < keys.length) children.append(more);
        }
        more.onclick = add;
        add();
        group.append(children);
      }
      if (root) { group.open = true; expand(); }
      else group.addEventListener('toggle', expand, {once:true});
    }
    show(tree, null, data, true);
    return tree;
  }

  function csvRows(text) {
    const rows = [];
    let row = [], value = '', inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (inQuotes && text[i+1] === '"') { value += '"'; i++; }
        else inQuotes = !inQuotes;
      } else if (!inQuotes && (c === ',' || c === '\n')) {
        row.push(value);
        value = '';
        if (c === '\n') { rows.push(row); row = []; }
      } else value += c;
    }
    if (value || row.length) rows.push([...row, value]);
    return rows;
  }
  function table(rows, write) {
    const grid = el('table','lr-grid');
    const head = grid.createTHead(), body = grid.createTBody();
    rows.forEach((cells, n) => {
      const row = (n ? body : head).insertRow();
      cells.forEach(cell => {
        const td = el(n ? 'td' : 'th');
        if (!n) td.scope = 'col';
        if (write) write(td, cell.trim()); else td.textContent = cell;
        row.append(td);
      });
    });
    return grid;
  }

  let pending = null;
  // Limit formatting to the Markdown used by the brief and guides.
  function markdown(path, text, go) {
    const doc = el('div','lr-markdown');
    const headings = new Map();
    const base = new URL('https://github.com/IncrementumX/EnterCase/blob/main/');
    function link(token, caption, href) {
      const a = el('a','',caption);
      try {
        const url = new URL(href, new URL(path, base));
        if (url.protocol !== 'https:') return caption;
        a.href = url.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        if (url.href.startsWith(base.href)) {
          const file = decodeURIComponent(url.pathname.slice(base.pathname.length));
          const slug = decodeURIComponent(url.hash.slice(1));
          a.addEventListener('click', e => {
            if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            if (file === path && headings.has(slug)) {
              e.preventDefault();
              headings.get(slug).scrollIntoView({block:'start'});
            } else if (file !== path) {
              pending = slug ? {file, slug} : null;
              if (go(file)) e.preventDefault();
              else pending = null;
            }
          });
        }
        return a;
      } catch { return caption; }
    }
    function inline(holder, line) {
      pieces(holder, line, /\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*/g, (token, caption, href, code, bold) =>
        caption ? link(token, caption, href) : code ? el('code','',code) : el('strong','',bold));
    }
    const lines = text.split('\n');
    let lists = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const item = /^(\s*)([-*]|\d+\.) (.+)/.exec(line);
      if (item) {
        const depth = item[1].length && lists.length ? 1 : 0;
        const type = /\d/.test(item[2]) ? 'ol' : 'ul';
        lists.length = Math.min(lists.length, depth + 1);
        if (lists[depth]?.localName !== type) {
          const list = el(type);
          (depth ? lists[0].lastElementChild : doc).append(list);
          lists[depth] = list;
        }
        const li = el('li');
        inline(li, item[3]);
        lists[depth].append(li);
        continue;
      }
      lists = [];
      if (!line.trim()) continue;
      const title = /^(#{1,5}) (.+)/.exec(line);
      if (title) {
        const node = el('h'+(title[1].length+1));
        inline(node, title[2]);
        headings.set(node.textContent.toLowerCase().replace(/[^\w -]/g,'').replace(/ /g,'-'), node);
        doc.append(node);
      } else if (line.startsWith('```')) {
        const code = [];
        while (++i < lines.length && !lines[i].startsWith('```')) code.push(lines[i]);
        doc.append(el('pre','',code.join('\n')));
      } else if (line.startsWith('|') && /^\|[\s:|-]+$/.test(lines[i+1] || '')) {
        const cells = s => s.trim().slice(1,-1).split('|');
        const rows = [cells(line)];
        i++;
        while (lines[i+1]?.startsWith('|')) rows.push(cells(lines[++i]));
        const wrap = el('div','lr-twrap');
        wrap.append(table(rows, inline));
        doc.append(wrap);
      } else {
        const p = el('p');
        inline(p, line);
        doc.append(p);
      }
    }
    if (pending?.file === path) {
      const heading = headings.get(pending.slug);
      requestAnimationFrame(() => heading?.scrollIntoView({block:'start'}));
    }
    return doc;
  }

  window.readLibraryText = function (host, path, raw, go) {
    const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const ext = path.split('.').pop().toLowerCase();
    const views = new Map();
    if (text.length <= 2000000 && text.length) {
      if (ext === 'md') views.set('Preview', () => markdown(path, text, go));
      if (ext === 'csv') views.set('Table', () => table(csvRows(text)));
      if (ext === 'json') {
        try {
          const value = JSON.parse(text);
          views.set('Tree', () => jsonTree(value));
        } catch { /* An invalid file is still readable as source. */ }
      }
    }
    views.set('Source', () => source(text, ext));
    const body = el('div','lr-body');
    const menu = el('div','lr-menu');
    function render(name) {
      for (const b of menu.children) b.setAttribute('aria-pressed', String(name === b.textContent));
      body.replaceChildren(views.get(name)());
      host.scrollTop = host.scrollLeft = 0;
    }
    host.replaceChildren(body);
    if (views.size > 1) {
      for (const name of views.keys()) {
        const button = el('button','',name);
        button.type = 'button';
        button.onclick = () => render(name);
        menu.append(button);
      }
      host.prepend(menu);
    }
    render(views.keys().next().value);
    pending = null;
  };
})();
