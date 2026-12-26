async function start(root, extension) {
  const $ = selector => root.querySelector(selector);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const paths = {
    star:'M12 2l3.1 6.4 7 1-5 5 1.2 7-6.3-3.3-6.3 3.3 1.2-7-5-5 7-1z',
    grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    image:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2zM3 17l5-5 4 4 4-5 5 6M15 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
    panels:'M3 3h18v18H3zM3 12l18-3M11 11v10',
    book:'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15',
    info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 16v-5M12 7.5v.2',
    external:'M14 4h6v6m0-6L10 14M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5',
    search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
    filter:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
    fire:'M9 12C5 10 9 6 12 2c0 5 8 6 8 12a8 8 0 0 1-16 0q0-2 1-4 1 2 4 2ZM9 21q-2-4 3-8 5 4 3 8',
    heart:'M12 21 3.7 12.4C-2 5.7 7 0 12 6.6 17 0 26 5.7 20.3 12.4Z',
    save:'M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-5z',
    clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
    compass:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M16.5 7.5l-3 6-6 3 3-6z',
    arrow:'M5 19 19 5M6 5h13v13',
    back:'M20 12H4m7-7-7 7 7 7'
  };
  const icon = name => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path = document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.classList.add('icon');
    path.setAttribute('d',paths[name]);
    svg.append(path);
    return svg;
  };
  root.querySelectorAll('[data-icon]').forEach(i => i.replaceWith(icon(i.dataset.icon)));
  const tags = [['風景','风景'],['銀髪','银发'],['猫','猫咪'],['ファンタジー','奇幻'],
    ['夜景','夜景'],['夕焼け','晚霞'],['狐','狐狸'],['星空','星空']];
  for (const [i,[word,label]] of tags.entries()) {
    const button = el('button','tile');
    const picture = el('span','picture');
    picture.style.backgroundPosition = (i % 4) * 100/3 + '% ' + Math.floor(i/4) * 100 + '%';
    button.append(picture,el('strong','',label),el('small','','#'+word),icon('arrow'));
    button.onclick = () => searchTag(word);
    $('#tags').append(button);
  }
  $('#source').textContent = extension ? '使用当前 Pixiv 网页会话' : '本地界面预览';
  function session() {
    const next = document.getElementById('__NEXT_DATA__');
    if (next) {
      try {
        const flag = JSON.parse(next.textContent)?.props?.pageProps?.isLoggedIn;
        if (typeof flag === 'boolean') return flag;
      } catch { /* Try the other page format. */ }
    }
    const meta = document.querySelector('#meta-global-data,meta[name="global-data"]')?.content;
    if (!meta) return;
    try {
      const user = JSON.parse(meta).userData;
      if (user === null) return false;
      if (user?.id || user?.userId || user?.self?.id || user?.self?.userId) return true;
    } catch { /* Unknown page format. Let the server decide. */ }
  }
  const loggedIn = session();
  if (loggedIn === false) $('#account span').textContent = '登录 Pixiv';
  if (loggedIn === true) $('#account span').textContent = '已登录 Pixiv';
  $('#mode').onchange = () => {
    $('#adult').hidden = $('#mode').value !== 'r18';
    $('#validation').hidden = true;
  };
  $('#help').onclick = () => $('#about').showModal();
  $('#close').onclick = () => $('#about').close();
  const prefs = await preferences().catch(()=>({set:()=>Promise.reject()}));
  favoriteTags($,prefs);
  const cache = new Map(), cards = new Map();
  let sort = 'heat', search, controller, category = $('#kinds button');
  const capacityInput = $('#capacity');
  capacityInput.max = String(Number.MAX_SAFE_INTEGER);
  capacityInput.value = Pixiv.capacity(prefs.capacity);
  function saveCapacity() {
    if (!capacityInput.validity.valid || prefs.capacity === capacityInput.valueAsNumber) return;
    prefs.capacity = capacityInput.valueAsNumber;
    Promise.resolve().then(()=>prefs.set('capacity',prefs.capacity)).catch(()=>{
      $('#favoriteNote').textContent = '容量仅在当前页面生效。';
    });
  }
  capacityInput.onchange = saveCapacity;
  const wordInput = $('#word');
  function prefixTags() {
    const value = wordInput.value;
    const caret = wordInput.selectionStart;
    const prefix = s => s.replace(/[\s,，]+/gu,' ').replace(/(^| )[#＃]*(?=[^\s#＃])/gu,'$1#');
    const next = prefix(value);
    if (next === value) return;
    wordInput.value = next;
    const pos = prefix(value.slice(0,caret)).length;
    wordInput.setSelectionRange(pos,pos);
  }
  wordInput.oninput = e => {
    if (!e.isComposing && !e.inputType?.startsWith('delete')) prefixTags();
  };
  wordInput.oncompositionend = prefixTags;
  wordInput.onblur = () => { wordInput.value = Pixiv.hashtags(wordInput.value); };
  function chooseKind(button) {
    category.setAttribute('aria-pressed','false');
    category = button;
    category.setAttribute('aria-pressed','true');
    conditions.current(category.dataset.kind);
  }
  const conditions = searchConditions($,kind => {
    chooseKind($('[data-kind="'+kind+'"]'));
    if (Pixiv.normalize(wordInput.value)) $('#form').requestSubmit();
    else wordInput.focus({preventScroll:true});
  });
  $('#filter').onclick = () => conditions.open(category.dataset.kind);
  $('#kinds').onclick = e => {
    const button = e.target.closest('[data-kind]');
    if (!button || button === category) return;
    chooseKind(button);
    if (search && Pixiv.normalize(wordInput.value)) $('#form').requestSubmit();
    else wordInput.focus({preventScroll:true});
  };
  const scrollTop = () => (extension ? root.host.parentElement : window).scrollTo(0,0);
  const link = (url, cls) => Object.assign(el('a',cls), {href:url, target:'_blank',rel:'noopener noreferrer'});
  const number = n => n === null ? '—' : n.toLocaleString('zh-CN');
  function stats(w) {
    const row = cards.get(w.key).querySelector('.stats');
    const snapshot = [sort,w.likeCount,w.bookmarkCount,w.createDate].join('|');
    if (row.dataset.snapshot === snapshot) return;
    row.dataset.snapshot = snapshot;
    const score = Pixiv.heat(w, search.now);
    row.replaceChildren();
    for (const [name, key, value, label] of [
      ['fire','heat',score === null ? '—' : score.toFixed(2),'热度'],
      ['heart','likeCount',number(w.likeCount),'点赞数'],
      ['save','bookmarkCount',number(w.bookmarkCount),'收藏数']]) {
      const item = el('span',key === sort ? 'highlight' : '');
      item.title = label;
      item.setAttribute('aria-label',label + ' ' + value);
      item.append(icon(name),value);
      row.append(item);
    }
  }
  function thumb(url) {
    try {
      const u = new URL(url);
      if (u.origin !== 'https://i.pximg.net' || u.username || u.password) return '';
      return u.href;
    } catch { return ''; }
  }
  function addCard(w) {
    const card = el('article');
    const a = link('https://www.pixiv.net' + w.href,'art');
    const frame = el('div','frame');
    const img = el('img'), url = thumb(w.url);
    img.loading = 'lazy';
    img.alt = '';
    img.referrerPolicy = 'origin';
    img.onerror = () => img.remove();
    frame.append(el('span','fallback','查看原作 ↗'));
    if (url) { img.src = url; frame.append(img); }
    if (w.rating) frame.append(el('small','rating',w.rating === 1 ? 'R-18' : 'R-18G'));
    const detail = w.textCount !== null ? ' · ' + number(w.textCount) + ' 字' :
      w.pageCount > 1 ? ' · ' + w.pageCount + ' P' : '';
    frame.append(el('small','pages',w.kind + detail));
    if (w.picked) frame.append(el('small','picked',w.picked));
    a.append(frame,el('strong','',w.title));
    a.title = w.title;
    const author = el('div','author');
    author.append(el('span','',w.userName),el('time','',String(w.createDate || '').slice(0,10)));
    const row = el('div','chips');
    for (const tag of w.tags.slice(0,3)) {
      const b = el('button','','#'+tag);
      b.onclick = () => searchTag(tag);
      row.append(b);
    }
    card.append(a,author,el('div','stats'),row);
    cards.set(w.key,card);
    stats(w);
  }
  const passesSaves = w => Pixiv.inRange(w.bookmarkCount,search.query.filters.minSaves,search.query.filters.maxSaves);
  let expanded = false;
  $('#expandAuthors').onclick = () => { expanded = !expanded; reorder(); status(); };
  function reorder() {
    const sorted = Pixiv.rank(search.works.filter(passesSaves),sort,search.now);
    for (const w of sorted) stats(w);
    const authors = new Set();
    const visible = search.query.filters.bundle ? sorted.filter(w=>{
      if (!w.userId) return true;
      if (authors.has(w.userId)) return false;
      authors.add(w.userId);
      return true;
    }) : sorted;
    $('#expandAuthors').hidden = sorted.length === visible.length;
    $('#expandAuthors').textContent = expanded ? '收起同作者作品' : '展开同作者作品 +' + (sorted.length-visible.length);
    const grid = $('#works');
    const order = expanded ? sorted : visible;
    for (let i=0; i<order.length; i++) {
      const card = cards.get(order[i].key);
      if (grid.children[i] !== card) grid.insertBefore(card,grid.children[i] || null);
    }
    while (grid.children.length > order.length) grid.lastElementChild.remove();
  }
  function status() {
    const works = search.works, total = works.length, f = search.query.filters;
    const done = works.filter(Pixiv.complete).length;
    const ready = works.filter(w => !Pixiv.needsCount(w,sort,f)).length;
    const busy = !!controller;
    const progress = operation?.manual ? done : ready;
    $('#stop').hidden = !busy;
    $('#retry').hidden = busy || done === total;
    $('#more').hidden = busy || !search.more || !search.page;
    $('#meter').hidden = !busy || !total || progress === total;
    $('#meter div').style.width = (total ? 100*progress/total : 0) + '%';
    let text;
    if (busy && operation.phase === 'list' && !total) text = '正在读取候选列表…';
    else if (!search.page) text = busy ? '正在搜索…' : '搜索未完成';
    else if (!total) text = search.query.mode === 'r18' ?
      '未找到可见的 R-18 作品，请确认登录和浏览设置，或调整标签。' :
      '没有可显示的作品，试试部分匹配或调整日期。';
    else text = '候选 ' + number(search.scanned) + ' · 已加载 ' + total +
      (search.total == null ? '' : ' / 约 ' + number(search.total)) +
      ' · 排序就绪 ' + ready + ' / ' + total + ' · 完整计数 ' + done + ' / ' + total;
    if (total && (f.minSaves || f.maxSaves))
      text += ' · 本地收藏命中 ' + works.filter(passesSaves).length + ' 件';
    $('#status').textContent = text;
  }
  let operation = null;
  async function run(next, manual = false) {
    reorder();
    if (!capacityInput.reportValidity()) { status(); return; }
    saveCapacity();
    const limit = capacityInput.valueAsNumber, task = search;
    const control = new AbortController(), {signal} = control;
    const op = {controller:control, manual, phase:next ? 'list' : 'fill'};
    operation = op;
    controller = control;
    let timer = null, dirty = false;
    const active = () => operation === op && search === task && !signal.aborted;
    op.cleanup = () => { clearTimeout(timer); timer = null; };
    const flush = () => {
      timer = null;
      if (!dirty || !active()) return;
      dirty = false;
      reorder();
      status();
    };
    $('#notice').hidden = true;
    status();
    try {
      const items = next ? await task.next(signal,limit,sort) : task.works;
      signal.throwIfAborted();
      if (!active()) return;
      if (next) {
        items.forEach(addCard);
        reorder();
        status();
        if (task.warning) {
          $('#notice').textContent = task.warning;
          $('#notice').hidden = false;
          return;
        }
      }
      const f = task.query.filters, mode = manual ? 'full' : sort;
      if (items.length && (manual || items.some(w => Pixiv.needsCount(w,mode,f)))) {
        op.phase = 'fill';
        await task.fill(items,signal,w => {
          if (!active()) return;
          stats(w);
          dirty = true;
          if (timer === null) timer = setTimeout(flush,600);
        },limit,mode);
      }
    } catch (e) {
      if (active()) {
        $('#notice').textContent = e.message;
        $('#notice').hidden = false;
      }
    } finally {
      op.cleanup();
      if (operation === op) {
        operation = null;
        if (controller === control) controller = null;
        if (search === task) {
          reorder();
          status();
        }
      }
    }
  }
  $('#stop').onclick = () => { operation?.cleanup(); controller?.abort(); };
  $('#retry').onclick = () => run(false,true);
  $('#more').onclick = () => run(true);
  $('#sort').onclick = e => {
    const button = e.target.closest('[data-sort]');
    if (!button || button.dataset.sort === sort) return;
    sort = button.dataset.sort;
    for (const b of $('#sort').children) b.setAttribute('aria-pressed',String(b === button));
    if (!search) return;
    const old = operation;
    if (old && old.phase !== 'list') {
      operation = null;
      if (controller === old.controller) controller = null;
      old.cleanup();
      old.controller.abort();
    }
    if (old?.phase === 'list') {
      reorder();
      status();
      return;
    }
    if ($('#notice').hidden && search.works.some(w => Pixiv.needsCount(w,sort,search.query.filters))) run(false);
    else { reorder(); status(); }
  };
  function searchTag(tag) {
    wordInput.value = Pixiv.hashtags(tag);
    $('#form').requestSubmit();
  }
  function clear() {
    operation?.cleanup();
    operation = null;
    controller?.abort();
    expanded = false;
    $('#expandAuthors').hidden = true;
    controller = search = null;
    cards.clear();
    $('#works').replaceChildren();
    $('#validation').hidden = true;
    scrollTop();
  }
  $('#brand').onclick = $('#back').onclick = () => {
    clear();
    $('#app').classList.remove('compact');
    $('#results').hidden = true;
    $('#explore').hidden = false;
    $('#word').value = '';
    $('#word').focus();
  };
  $('#plan').onchange = () => {
    if (search && Pixiv.normalize(wordInput.value)) $('#form').requestSubmit();
  };
  $('#form').onsubmit = e => {
    e.preventDefault();
    wordInput.value = Pixiv.hashtags(wordInput.value);
    const query = {word:Pixiv.normalize(wordInput.value), match:$('#match').value, kind:category.dataset.kind,
      smart:$('#plan').value !== '0',depth:Number($('#plan').value) || 1,
      mode:$('#mode').value,...conditions.current(category.dataset.kind)};
    if (!extension || (query.mode === 'r18' && loggedIn === false)) {
      $('#validation').textContent = !extension ? '请在扩展管理页加载 extension 文件夹，点击 Pixiw 图标搜索。' : '请先登录 Pixiv，然后刷新本页再搜索。';
      $('#validation').hidden = false;
      return;
    }
    if (!query.word || (query.to && query.from > query.to)) {
      $('#validation').textContent = !query.word ? '请输入标签' : '结束日期不能早于开始日期';
      $('#validation').hidden = false;
      return;
    }
    clear();
    search = Pixiv.createSearch(query,cache);
    $('#app').classList.add('compact');
    $('#title').textContent = wordInput.value + ' · ' + category.textContent + ' · ' + $('#mode').selectedOptions[0].textContent;
    $('#explore').hidden = true;
    $('#results').hidden = false;
    run(true);
  };
  $('#word').focus({preventScroll:true});
}
