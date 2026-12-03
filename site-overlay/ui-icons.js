/* Local, theme-aware artwork for shared controls and the app catalog. */
(() => {
  'use strict';
  const ns = 'http://www.w3.org/2000/svg';
  const paths = {
    menu: 'M4 6h16M4 12h16M4 18h16',
    settings: 'm10 2 4 0 .6 3 1.6.9 2.9-1 2 3.4-2.2 2.1v1.9l2.2 2.1-2 3.4-2.9-1-1.6.9-.6 3h-4l-.6-3-1.6-.9-2.9 1-2-3.4 2.2-2.1v-1.9L2.9 8.3l2-3.4 2.9 1 1.6-.9L10 2Zm5 10a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z',
    commands: 'm5 7 5 5-5 5m8 0h6',
    workspace: 'M3 5h18v14H3zM3 9h18m-12 0v10',
    notepad: 'M5 5h14v16H5zM8 3v4m4-4v4m4-4v4M8 11h8m-8 4h8',
    close: 'm6 6 12 12M18 6 6 18',
    add: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    undo: 'm9 5-5 5 5 5m-5-5h9a6 6 0 0 1 6 6v2',
    redo: 'm15 5 5 5-5 5m5-5h-9a6 6 0 0 0-6 6v2',
    left: 'M20 12H4m6-6-6 6 6 6',
    right: 'M4 12h16m-6-6 6 6-6 6',
    up: 'M12 20V4m-6 6 6-6 6 6',
    down: 'M12 4v16m-6-6 6 6 6-6',
    external: 'M6 18 18 6M7 6h11v11',
    chevronLeft: 'm15 6-6 6 6 6',
    chevronRight: 'm9 6 6 6-6 6',
    play: 'm8 5 11 7-11 7z',
    pause: 'M9 5v14m6-14v14',
    stop: 'M6 6h12v12H6z',
    first: 'M5 5v14m14-14-11 7 11 7z',
    record: 'M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z',
    rotate: 'M4 11a8 8 0 1 1 2 7M4 5v6h6',
    download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
    upload: 'M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4',
    star: 'm12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9z',
    search: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-1.8 4.2L20 20',
    more: 'M4 12h.01M12 12h.01M20 12h.01',
    copy: 'M8 8h12v12H8zM16 4H4v12',
    trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
    pen: 'm4 16 12-12 4 4L8 20H4zm10-10 4 4',
    highlighter: 'm9 15 8-8 4 4-8 8H9zm0 0-4 4v2h8',
    redact: 'M4 8h16v8H4zM8 12h8',
    hand: 'M8 12V7a1.5 1.5 0 0 1 3 0v4-6a1.5 1.5 0 0 1 3 0v6-4a1.5 1.5 0 0 1 3 0v5-2a1.5 1.5 0 0 1 3 0v5a6 6 0 0 1-6 6h-1a5 5 0 0 1-4-2l-5-5a1.5 1.5 0 0 1 2-2l2 2',
    cursor: 'M5 3v15l4-4 3 6 3-2-3-5h6z',
    move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3',
    text: 'M5 6V4h14v2m-7-2v16m-4 0h8',
    image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6m-6-9h.01',
    qr: 'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h3v3h-3zm3 7h4v-4m0-3v.1m-7 6.9v.1',
    nfc: 'M4 14a11 11 0 0 1 16 0M7 17a7 7 0 0 1 10 0m-7 3a3 3 0 0 1 4 0M2 10a15 15 0 0 1 20 0',
    scan: 'M4 8V4h4m8 0h4v4m0 8v4h-4m-8 0H4v-4m3-4h10',
    paper: 'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6',
    grid: 'M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z',
    audio: 'M3 12h2l2-5 3 10 3-12 3 14 2-7h3',
    music: 'M9 17V6l10-3v11M9 17c0 3-5 4-5 1s5-4 5-1Zm10-3c0 3-5 4-5 1s5-4 5-1Z',
    cube: 'm12 3 8 4.5v9L12 21l-8-4.5v-9Zm0 9L4 7.5m8 4.5 8-4.5M12 12v9',
    video: 'M3 6h14v12H3zm14 4 4-3v10l-4-3',
    scissors: 'M7 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm3-4 10 8m-10-1 10-10',
    code: 'm8 6-6 6 6 6m8-12 6 6-6 6m-3-14-2 16',
    target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
    book: 'M4 4h6l2 2 2-2h6v15h-6l-2 2-2-2H4zm8 2v15',
    device: 'M3 5h18v12H3zm5 16h8m-4-4v4',
    timer: 'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm0-12v4l3 2M9 2h6',
    bolt: 'm13 2-8 12h6l-1 8 9-12h-6z',
    sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-13v2m0 14v2M3 12h2m14 0h2M6 6l1 1m10 10 1 1M6 18l1-1M17 7l1-1',
    moon: 'M20 15a8 8 0 0 1-11-11A8.5 8.5 0 1 0 20 15Z',
    check: 'm4 12 5 5L20 6',
    chess: 'M6 21h12M8 18h8l-1-6 3-4-5-5-5 2-2 5 3 1 2-2-3 5z',
    lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
    unlock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 7.5-2m-3.5 9v3',
    visible: 'M2 12c3-5 7-7 10-7s7 2 10 7c-3 5-7 7-10 7s-7-2-10-7Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    invisible: 'm3 3 18 18M10 5c4-1 8 1 12 7l-3 4M6 6c-2 1-3 3-4 6 3 5 7 7 10 7l4-1',
    help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.7-11a2.7 2.7 0 1 1 4.4 2c-1.1.8-1.7 1.1-1.7 2.2m0 2.8h.01',
    keyPrevious: 'M13 7l5 5-5 5-5-5zM5 8l-3 4 3 4',
    keyNext: 'M11 7l5 5-5 5-5-5zm8 1 3 4-3 4',
    keyRemove: 'M15 7l5 5-5 5-5-5zM3 12h4',
    bold: 'M6 4h7a4 4 0 0 1 0 8H6V4Zm0 8h8a4 4 0 0 1 0 8H6v-8Z',
    italic: 'M11 4h8M5 20h8M15 4 9 20',
    underline: 'M6 4v7a6 6 0 0 0 12 0V4M4 21h16',
    strikethrough: 'M17 6c-1-1.4-3-2-5-2-3 0-5 1.4-5 3.5 0 1.2.8 2.4 2.2 3M15 14c1.2.6 2 1.5 2 2.5 0 2.1-2 3.5-5 3.5-2 0-4-.6-5-2M4 12h16',
    trimStart: 'M15 4H9v16h6',
    trimEnd: 'M9 4h6v16H9',
    inspector: 'M4 5h16v14H4zm10 0v14m2-9h2m-2 4h2',
    grip: 'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01',
    resize: 'm8 19 11-11m-6 11 6-6m-1 6 1-1',
  };
  const glyphs = new Map(Object.entries({
    '☰':'menu', '⚙':'settings', '⌘':'commands', '▦':'workspace', '×':'close',
    '+':'add', '＋':'add', '−':'minus', '↶':'undo', '↷':'redo', '←':'left',
    '→':'right', '↑':'up', '↓':'down', '↗':'external', '‹':'chevronLeft',
    '›':'chevronRight', '◂':'chevronLeft', '▸':'chevronRight', '▶':'play',
    '▷':'play', '⏸':'pause', '❚❚':'pause', 'Ⅱ':'pause', '■':'stop', '|◀':'first',
    '⏺':'record', '●':'record', '↻':'rotate', '⤓':'download', '⤒':'upload',
    '☆':'star', '★':'star', '⌕':'search', '⋯':'more', '…':'more', '⋮':'more',
    '⧉':'copy', '⎘':'copy', '⌫':'trash', '✕':'close', '✖':'close',
    '✎':'pen', '✏':'pen', '▧':'image', '▣':'scan', '✥':'move',
    '↔':'move', '↖':'cursor', '◢':'resize', '◫':'grid', '◈':'image',
    '⬡':'cube', '≋':'audio', '♫':'music', '✂':'scissors', '▤':'paper',
    '⊕':'target', '⊙':'target', '◎':'target', '{}':'code', '{ }':'code',
    '◉':'record', '◷':'timer', '◴':'timer', '↯':'bolt', 'ϟ':'bolt',
    '?':'help', '◀ ◆':'keyPrevious', '◆ ▶':'keyNext', '− ◆':'keyRemove', '⠿':'grip',
    '☀':'sun', '☾':'moon', '✓':'check', '♞':'chess',
  }));
  const labels = {
    menu:'Open menu', settings:'Settings', commands:'Commands', workspace:'Local workspace',
    close:'Close', add:'Add', minus:'Decrease', undo:'Undo', redo:'Redo', left:'Back',
    right:'Next', up:'Move up', down:'Move down', chevronLeft:'Previous',
    chevronRight:'Next', play:'Play', pause:'Pause', stop:'Stop', first:'Go to start',
    record:'Record', rotate:'Rotate', download:'Download', upload:'Open file',
    star:'Favorite', search:'Search', more:'More actions', copy:'Copy', trash:'Delete',
    pen:'Edit', image:'Image', scan:'Scan', hand:'Pan', move:'Move', cursor:'Select',
    external:'Open', resize:'Resize', help:'Help', grip:'Reorder',
    bold:'Bold', italic:'Italic', underline:'Underline', strikethrough:'Strikethrough',
    keyPrevious:'Previous keyframe', keyNext:'Next keyframe', keyRemove:'Delete keyframe',
  };
  const selector = 'button,.lane-grip[role=button],[data-ui-icon],#nav .nav-apps>a,.card-icon,.featured-app>span,.featured-app>i,#nav button>span:first-child,.card-bottom>span,.searchbox>span,.hero-art .tile';
  const implicitNames = new WeakMap();
  const catalogIcons = {
    photo:'image', editor:'video', daw:'music', audio:'audio', cad:'cube', notes:'notepad',
    ebook:'book', pdf:'paper', soundboard:'grid', office:'paper', recorder:'record',
    files:'workspace', scanner:'scan', cleaner:'image', 'qr-code':'qr', nfc:'nfc', image:'image', video:'scissors',
    mic:'audio', camera:'video', keyboard:'commands', mouse:'cursor', speaker:'audio',
    screen:'device', player:'play', json:'code', csv:'code', base64:'code', url:'code',
    hash:'code', text:'text', diff:'paper', regex:'code', password:'text', uuid:'code',
    color:'image', units:'move', timer:'timer', stopwatch:'timer', timestamp:'timer',
    metadata:'paper', gzip:'download', fingerprint:'search', reaction:'bolt', aim:'target',
    memory:'copy', chess:'chess', wikipedia:'book', 'local-ai':'commands', emulator:'device',
  };
  const officeIcons = new Map([['B','bold'],['I','italic'],['U','underline'],['S̶','strikethrough']]);
  const pdfIcons = {select:'cursor',pan:'hand',edit:'pen',image:'move',text:'text',highlight:'highlighter',pen:'pen',redact:'redact'};

  function svg(name, filled) {
    const icon = document.createElementNS(ns, 'svg');
    icon.setAttribute('class', 'dp-icon');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('focusable', 'false');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', paths[name]);
    if (filled) path.setAttribute('fill', 'currentColor');
    if (name === 'more' || name === 'grip') path.setAttribute('stroke-width', '3');
    icon.append(path);
    return icon;
  }

  function replaceText(node, name, symbol, label = '') {
    const fallback = document.createElement('span');
    fallback.hidden = true;
    fallback.textContent = symbol;
    node.replaceChildren(fallback, svg(name, symbol === '★'));
    if (label) node.append(document.createTextNode(label));
  }

  function decorate(node) {
    // Chess pieces are board content, not toolbar icons. The icon-only
    // sizing would shrink occupied squares that have no coordinate text.
    if (node.matches('.chessboard .square[data-square]') || node.querySelector('.dp-icon')) return;
    let name = node.dataset.uiIcon;
    const text = node.textContent.trim();
    if (!node.matches('button,.lane-grip[role=button]')) {
      const navLink = node.matches('#nav .nav-apps>a');
      const [symbol, label] = navLink ? (text.match(/^(\S+)(\s+.+)$/u)?.slice(1) || []) : [text];
      name ||= catalogIcons[node.dataset.catalogIcon] || glyphs.get(symbol);
      if (Object.hasOwn(paths, name)) {
        replaceText(node, name, symbol, label);
        if (navLink) node.classList.add('dp-nav-icon');
      }
      return;
    }
    if (node.id === 'notepadLauncher') name = 'notepad';
    if (!/\p{L}/u.test(text) && node.matches('[data-project-action=delete],[data-photo-project-action=delete],.delete-project,[data-note-action=delete]')) name = 'trash';
    const child = node.firstElementChild;
    if (child?.localName === 'span' && node.matches('.pdf-tool-rail button, [data-ui-icon]')) {
      name ||= pdfIcons[node.dataset.pdfTool] || glyphs.get(child.textContent.trim());
      if (!Object.hasOwn(paths, name)) return;
      replaceText(child, name, child.textContent);
      child.setAttribute('aria-hidden', 'true');
      node.classList.add('dp-button-icon', 'dp-button-stacked');
      return;
    }
    const directGraphic = node.querySelector(':scope > svg, :scope > span:only-child > svg');
    if (directGraphic && (!text || text === directGraphic.textContent.trim())) {
      node.classList.add('dp-button-icon', 'dp-button-icon-only');
      if (!node.hasAttribute('aria-label') && !node.hasAttribute('aria-labelledby') && node.title) {
        node.setAttribute('aria-label', node.title);
      }
      return;
    }
    // Convert a glyph in a plain wrapper as well as one directly inside the button.
    if (child && name !== 'notepad' && (child.localName !== 'span' ||
        node.children.length !== 1 || child.textContent.trim() !== text || child.children.length || !glyphs.has(text.replace(/[\uFE0E\uFE0F]/gu, '')))) return;
    const normalized = text.replace(/[\uFE0E\uFE0F]/gu, '');
    const match = text.match(/^(\S+)(\s+.+)?$/u);
    const symbol = match?.[1]?.replace(/[\uFE0E\uFE0F]/gu, '') || '';
    const fullGlyph = glyphs.get(normalized);
    const label = fullGlyph ? '' : match?.[2] || '';
    if (node.closest('.office-ribbon')) name ||= officeIcons.get(text);
    name ||= fullGlyph || glyphs.get(symbol);
    if (!Object.hasOwn(paths, name) || (label && !glyphs.has(symbol))) {
      if (node.getAttribute('aria-label') === implicitNames.get(node)) node.removeAttribute('aria-label');
      node.classList.remove('dp-button-icon', 'dp-button-icon-only', 'dp-button-stacked');
      return;
    }
    const existingName = node.getAttribute('aria-label');
    if (!label && !node.hasAttribute('aria-labelledby') && (!existingName || existingName === implicitNames.get(node))) {
      const accessibleName = node.title || labels[name];
      if (!accessibleName) return;
      node.setAttribute('aria-label', accessibleName);
      implicitNames.set(node, accessibleName);
    }
    const fallback = fullGlyph ? text : match?.[1] || '';
    if (label && node.getAttribute('aria-label') === implicitNames.get(node)) node.removeAttribute('aria-label');
    replaceText(child?.localName === 'span' && name !== 'notepad' ? child : node, name, fallback, label);
    node.classList.add('dp-button-icon');
    node.classList.toggle('dp-button-icon-only', !label);
  }

  function scan(root) {
    if (root.matches?.(selector)) decorate(root);
    root.querySelectorAll?.(selector).forEach(decorate);
  }

  scan(document);
  // Many editors redraw transport and project controls after an action.
  new MutationObserver(records => {
    const added = new Set();
    const controls = new Set();
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      const control = target?.closest?.(selector);
      if (control) controls.add(control);
      for (const node of record.addedNodes) {
        if (node.namespaceURI === 'http://www.w3.org/1999/xhtml') added.add(node);
      }
    }
    for (const control of controls) if (control.isConnected) decorate(control);
    for (const node of added) if (node.isConnected) scan(node);
  }).observe(document.body, {childList:true, characterData:true, subtree:true});
})();
