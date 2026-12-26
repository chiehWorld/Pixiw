(() => {
  'use strict';
  if (location.hash !== '#pixiw-search' && new URL(location.href).searchParams.get('pixiw') !== '1') return;
  if (document.querySelector('html > dialog[data-pixiw]')) return;
  const Pixiv = (() => {
  const defaultCapacity = 78;
  function capacity(value) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : defaultCapacity;
  }
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
  function date(value) {
    const t = typeof value === 'string' ? Date.parse(value) : NaN;
    return Number.isFinite(t) ? t : null;
  }

  function heat(work, now = Date.now()) {
    const likes = count(work.likeCount), saves = count(work.bookmarkCount);
    const t = date(work.createDate);
    if (likes === null || saves === null || t === null || !Number.isFinite(now)) return null;
    const days = Math.max(7, (now - t) / 86400000);
    return (Math.log1p(likes) + 1.5 * Math.log1p(saves)) / Math.sqrt(days);
  }

  function rank(works, key, now) {
    const score = w => key === 'heat' ? heat(w, now) :
      key === 'date' ? date(w.createDate) : count(w[key]);
    return works.map(work => ({ work, score: score(work) }))
      .sort((a,b) => a.score === b.score ? 0 : a.score === null ? 1 :
        b.score === null ? -1 : b.score - a.score)
      .map(item => item.work);
  }

  function normalize(value) {
    return value.split(/[\s,，]+/u).map(t => t.replace(/^[#＃]+/u, '')).filter(Boolean).join(' ');
  }
  function hashtags(value) {
    return normalize(value).replace(/(^| )(?=\S)/gu, '$1#');
  }
  function mergeTags(...inputs) {
    const tags = new Map();
    for (const value of inputs) {
      if (typeof value !== 'string') continue;
      for (const tag of normalize(value).split(' ')) {
        const key = tag.toLowerCase();
        if (key && !tags.has(key)) tags.set(key,tag);
      }
    }
    return [...tags.values()];
  }
  function inRange(value, min, max) {
    if (min === '' || min == null) min = null;
    if (max === '' || max == null) max = null;
    if (min === null && max === null) return true;
    return count(value) !== null && (min === null || value >= Number(min)) && (max === null || value <= Number(max));
  }
  function matchesFilters(item, filters, novel) {
    if (filters.ai === 'hide' && Number(item.aiType) === 2) return false;
    if (novel) return inRange(item.textCount,filters.minText,filters.maxText);
    return inRange(item.width,filters.minWidth,filters.maxWidth) &&
      inRange(item.height,filters.minHeight,filters.maxHeight);
  }
  function sourceNames({kind,filters = {}}) {
    if (kind !== 'all') return [kind || 'artworks'];
    const visual = filters.tool || filters.ratio || filters.minWidth || filters.maxWidth || filters.minHeight || filters.maxHeight;
    const artSource = filters.language ? 'manga' : 'artworks';
    return visual ? [artSource] : [artSource,'novels'];
  }
  const sources = {
    artworks: {group:'illustManga', params:{type:'all'}},
    illustrations: {group:'illust', params:{type:'illust_and_ugoira'}},
    manga: {group:'manga', params:{type:'manga'}},
    novels: {group:'novel', params:{gs:'0'}}
  };
  function searchPath({word, match, mode, from, to,filters = {}}, page, source = 'artworks') {
    if (!word || word === '.' || word === '..') throw Error('请输入有效的标签');
    const params = new URLSearchParams({ word, order:'date_d', mode, p:page, s_mode:match, ...sources[source].params, lang:'zh' });
    if (from) params.set('scd', from);
    if (to) params.set('ecd', to);
    if (filters.ai === 'hide') params.set('ai_type','1');
    if (filters.language && ['novels','manga'].includes(source)) params.set('work_lang',filters.language);
    if (source !== 'novels') {
      const visual = {wlt:filters.minWidth,wgt:filters.maxWidth,hlt:filters.minHeight,hgt:filters.maxHeight,
        ratio:filters.ratio,tool:filters.tool};
      for (const [key,value] of Object.entries(visual)) if (value) params.set(key,value);
      if (source === 'illustrations' && filters.subtype) params.set('type',filters.subtype);
    }
    return '/ajax/search/' + source + '/' + encodeURIComponent(word) + '?' + params;
  }
  function parsePage(body, seen, mode, source = 'artworks', filters = {}) {
    const group = body?.[sources[source].group];
    const novel = source === 'novels';
    if (!Array.isArray(group?.data)) throw Error('无法识别 Pixiv 搜索结果，请稍后重试');
    const works = [];
    for (const item of group.data) {
      const id = String(item?.id ?? (novel ? item?.novelId : item?.illustId) ?? '');
      const key = (novel ? 'novel/' : 'illust/') + id;
      if (!/^[1-9]\d*$/.test(id) || item.isMasked || item.isAdContainer || seen.has(key)) continue;
      if (mode === 'r18' && ![1,'1'].includes(item.xRestrict)) continue;
      if (mode === 'safe' && ![0,'0'].includes(item.xRestrict)) continue;
      if (!matchesFilters(item,filters,novel)) continue;
      seen.add(key);
      works.push({
        key, kind:novel ? '小说' : source === 'manga' || Number(item.illustType) === 1 ? '漫画' : '插画',
        href: novel ? '/novel/show.php?id=' + id : '/artworks/' + id,
        textCount: novel ? count(item.textCount) : null,
        id, userId:item.userId, rating:Number(item.xRestrict), title: item.title || item.illustTitle || '无题', userName: item.userName || '佚名',
        tags: Array.isArray(item.tags) ? item.tags.filter(t => typeof t === 'string') : [],
        url: item.url, createDate: item.createDate, pageCount: count(item.pageCount),
        likeCount: count(item.likeCount), bookmarkCount: count(item.bookmarkCount)
      });
    }
    return {works, total:count(group.total), size:group.data.length};
  }

  function popularCandidates(body, source, query) {
    const filters = query.filters || {};
    const unsupported = ['tool', 'ratio', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight',
      'language', 'subtype', 'minText', 'maxText'];
    if (!sources[source] || query.match !== 's_tag_full' || typeof query.word !== 'string' ||
        !['all', 'safe', 'r18'].includes(query.mode) || query.from || query.to ||
        unsupported.some(key => filters[key] != null && filters[key] !== '') ||
        !body?.popular) return [];
    const tags = normalize(query.word).split(' ').filter(Boolean);
    if (!tags.length || tags.some(tag => tag.startsWith('-') || /[()]/u.test(tag) ||
        /^(?:AND|OR)$/.test(tag))) return [];
    const required = tags.map(tag => tag.toLowerCase());
    const seen = new Set(), buckets = [[], []];
    [body.popular.recent, body.popular.permanent].forEach((list, index) => {
      if (!Array.isArray(list)) return;
      const data = list.filter(item => {
        const rating = Number(item?.xRestrict);
        const original = new Set((Array.isArray(item?.tags) ? item.tags : [])
          .filter(tag => typeof tag === 'string').map(tag => tag.toLowerCase()));
        return [0, 1, 2, '0', '1', '2'].includes(item?.xRestrict) &&
          (query.mode !== 'safe' || rating === 0) && (query.mode !== 'r18' || rating === 1) &&
          required.every(tag => original.has(tag)) &&
          (source !== 'manga' || Number(item.illustType) === 1) &&
          (source !== 'illustrations' || [0, 2, '0', '2'].includes(item.illustType));
      });
      const parsed = parsePage({[sources[source].group]: {data}}, seen, query.mode, source, filters);
      for (const w of parsed.works) {
        w.picked = index ? '长期热门' : '近期热门';
        buckets[index].push(w);
      }
    });
    const works = [];
    for (let i = 0; i < Math.max(buckets[0].length, buckets[1].length); i++)
      for (const bucket of buckets) if (bucket[i]) works.push(bucket[i]);
    return works;
  }

  function pickBatch(queue, limit, sort, smart, now) {
    const amount = count(limit) ?? 0, size = Math.min(amount, queue.length);
    if (!size) return [];
    if (!smart) return queue.splice(0, size);
    const remove = works => {
      const keys = new Set(works.map(w => w.key));
      for (let i = queue.length - 1; i >= 0; i--) if (keys.has(queue[i].key)) queue.splice(i, 1);
      return works;
    };
    const ordered = (works, savedNovels = false) => {
      const groups = new Map();
      for (const w of works) {
        if (!groups.has(w.kind)) groups.set(w.kind, []);
        groups.get(w.kind).push(w);
      }
      const lists = [...groups.values()].map(list => rank(list,
        savedNovels && list[0].kind === '小说' && ['heat', 'likeCount'].includes(sort) ?
          'bookmarkCount' : sort, now));
      const result = [], depth = Math.max(0, ...lists.map(list => list.length));
      for (let i = 0; i < depth; i++)
        for (const list of lists) if (list[i]) result.push(list[i]);
      return result;
    };
    if (sort === 'date' || sort === 'bookmarkCount' && queue.every(w => w.kind === '小说'))
      return remove(rank(queue, sort, now).slice(0, size));
    const quota = Math.max(1, Math.floor(amount / 2));
    const preferred = new Set(queue.filter(w => w.picked).map(w => w.key));
    if (['heat', 'likeCount'].includes(sort)) {
      const novels = queue.filter(w => w.kind === '小说' && !preferred.has(w.key) &&
        count(w.bookmarkCount) !== null);
      for (const w of rank(novels, 'bookmarkCount', now).slice(0, quota)) preferred.add(w.key);
    }
    const candidates = ordered(queue.filter(w => preferred.has(w.key)), true);
    const normal = ordered(queue.filter(w => !preferred.has(w.key)));
    const chosen = candidates.slice(0, quota);
    chosen.push(...normal.slice(0, size - chosen.length));
    if (chosen.length < size) chosen.push(...candidates.slice(quota,quota+size-chosen.length));
    return remove(ordered(chosen));
  }

  const complete = w => count(w.likeCount) !== null && count(w.bookmarkCount) !== null;
  function needsCount(w, sort = 'heat', filters = {}) {
    const ranged = ['minSaves','maxSaves'].some(k => filters[k] !== '' && filters[k] != null);
    if (sort !== 'full' && ranged && count(w.bookmarkCount) !== null &&
        !inRange(w.bookmarkCount, filters.minSaves, filters.maxSaves)) return false;
    const saves = ranged || sort === 'heat' || sort === 'full' || sort === 'bookmarkCount';
    const likes = sort === 'heat' || sort === 'full' || sort === 'likeCount';
    return (saves && count(w.bookmarkCount) === null) ||
      (likes && count(w.likeCount) === null);
  }
  const fatal = message => Object.assign(Error(message), {fatal:true});
  async function request(path, signal) {
    const timer = AbortSignal.timeout(18000);
    try {
      const r = await fetch(path, {signal:AbortSignal.any([signal,timer]), credentials:'same-origin'});
      if (r.status === 429) throw fatal('Pixiv 请求频率受限，已停止。请稍后再试。');
      if ([401,403].includes(r.status)) throw fatal('访问受限，请在浏览器中登录 Pixiv 后使用扩展。');
      if (!r.ok) throw Error('请求失败（' + r.status + '），请检查 Pixiv 连接。');
      if (!r.headers.get('content-type')?.includes('json')) throw fatal('Pixiv 未返回数据。请在网页上确认登录或验证提示。');
      const data = await r.json();
      if (data.error || !data.body) throw Error(data.message || '该内容暂时无法访问');
      return data.body;
    } catch (e) {
      signal.throwIfAborted();
      if (timer.aborted) throw Error('请求超时，请检查网络后重试');
      if (e instanceof TypeError) throw Error('无法连接，请检查网络或本地服务');
      throw e;
    }
  }

  function delay(ms, signal) {
    signal.throwIfAborted();
    return new Promise((resolve,reject) => {
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', cancel);
        resolve();
      }, ms);
      function cancel() { clearTimeout(timer); reject(signal.reason); }
      signal.addEventListener('abort', cancel, {once:true});
    });
  }

  // Each search owns its page cursor and independent list. Reuse only public counters.
  function createSearch(query, cache, get = request, pause = delay) {
    const seen = new Set();
    const queued = [];
    const names = sourceNames(query);
    const cursors = names.map(source => ({source, page:0, more:true, total:null}));
    const state = {query, works:[], page:0, scanned:0, total:null, more:true, now:Date.now(), warning:''};
    const depth = query.smart && [3,5].includes(query.depth) ? query.depth : 1;
    async function loadPages(signal, sort) {
      const pending = cursors.filter(c => c.more);
      const pages = await Promise.allSettled(pending.map(async c => {
        const body = await get(searchPath(query, c.page + 1, c.source), signal);
        signal.throwIfAborted();
        const page = parsePage(body, new Set(), query.mode, c.source, query.filters);
        if (query.smart && !c.page && sort !== 'date') {
          page.works.push(...popularCandidates(body,c.source,query));
        }
        return page;
      }));
      signal.throwIfAborted();
      if (pages.length && pages.every(p => p.status === 'rejected')) throw pages[0].reason;
      const works = [];
      state.warning = '';
      pages.forEach((page,i) => {
        const c = pending[i];
        if (page.status === 'rejected') {
          state.warning = (c.source === 'novels' ? '小说' : '插画和漫画') + '加载失败，' + page.reason.message;
          return;
        }
        const {size,total,works:batch} = page.value;
        if (!c.page) c.pageSize = size;
        c.total = total;
        c.page++;
        c.more = size > 0 && (total === null || c.page * c.pageSize < total);
        for (const w of batch) {
          if (seen.has(w.key)) continue;
          seen.add(w.key);
          w.round = state.page;
          works.push(w);
        }
      });
      state.page++;
      state.scanned = seen.size;
      state.total = cursors.every(c => c.total !== null) ? cursors.reduce((sum,c) => sum + c.total,0) : null;
      if (pending.length > 1) {
        queued.push(...works.filter(w => w.picked),
          ...rank(works.filter(w => !w.picked),'date',state.now));
      } else queued.push(...works);
    }

    // Pixiv chooses the page size. Keep unshown works for the next user action.
    async function next(signal, limit = query.capacity, sort = 'heat') {
      signal.throwIfAborted();
      state.warning = '';
      if (!queued.length && state.more) {
        for (let i = 0; i < depth && cursors.some(c => c.more); i++) {
          if (i) await pause(420,signal);
          try {
            await loadPages(signal, sort);
          } catch (e) {
            signal.throwIfAborted();
            if (!queued.length) throw e;
            state.warning = '后续列表读取中断，' + e.message;
          }
          if (state.warning) break;
        }
        if (depth > 1 && sort !== 'date') {
          // Round-robin across pages, so a small budget can reach older works.
          const position = new Map();
          const slots = queued.map(w => {
            const n = position.get(w.round) || 0;
            position.set(w.round,n+1);
            return {w,n};
          });
          queued.splice(0,queued.length,...slots.sort((a,b)=>a.n-b.n).map(s=>s.w));
        }
      }
      signal.throwIfAborted();
      // Use already known counts before selection, and keep fresh list counts.
      for (const work of queued) {
        const entry = cache.get(work.key);
        if (entry && Date.now() - entry.time < 300000) {
          work.likeCount ??= entry.counts.likeCount;
          work.bookmarkCount ??= entry.counts.bookmarkCount;
        }
      }
      const f = query.filters || {};
      if (query.smart && (f.minSaves || f.maxSaves)) {
        for (let i=queued.length-1; i>=0; i--) {
          const saves = queued[i].bookmarkCount;
          if (count(saves) !== null && !inRange(saves,f.minSaves,f.maxSaves)) queued.splice(i,1);
        }
      }
      const works = pickBatch(queued,capacity(limit),sort,!!query.smart,state.now);
      state.more = queued.length > 0 || cursors.some(c => c.more);
      state.works.push(...works);
      return works;
    }

    async function fill(works, signal, progress, limit = query.capacity, sort = 'heat', filters = query.filters || {}) {
      signal.throwIfAborted();
      const pending = works.filter(w => needsCount(w, sort, filters))
        .sort((a,b) => (a.failures || 0) - (b.failures || 0))
        .slice(0, capacity(limit));
      if (!pending.length) return;

      const controller = new AbortController();
      const local = controller.signal;
      const abort = () => controller.abort(signal.reason);
      signal.addEventListener('abort', abort, {once:true});
      let index = 0, failures = 0, stopped, started = false;
      let turns = Promise.resolve();

      function stop(error) {
        if (!stopped) stopped = error;
        controller.abort();
      }
      async function turn() {
        const current = turns.then(async () => {
          if (started) await pause(420, local);
          started = true;
          local.throwIfAborted();
        });
        turns = current.catch(() => {});
        await current;
      }
      async function worker() {
        while (!stopped && index < pending.length) {
          const w = pending[index++];
          await turn();
          if (stopped) return;
          signal.throwIfAborted();
          try {
            const body = await get('/ajax/' + w.key + '?lang=zh', local);
            signal.throwIfAborted();
            if (stopped) return;
            if (String(body.id ?? body.illustId ?? body.novelId) !== w.id) throw Error('作品编号不匹配');
            w.likeCount = count(body.likeCount) ?? w.likeCount;
            w.bookmarkCount = count(body.bookmarkCount) ?? w.bookmarkCount;
            w.createDate = body.createDate || w.createDate;
            if (needsCount(w, sort, filters)) throw Error('部分计数不可见');
            if (complete(w)) {
              const {likeCount,bookmarkCount} = w;
              cache.set(w.key, {time:Date.now(),counts:{likeCount,bookmarkCount}});
              if (cache.size > 1200) cache.delete(cache.keys().next().value);
            }
            failures = 0;
          } catch (e) {
            signal.throwIfAborted();
            if (stopped || local.aborted) return;
            w.failures = (w.failures || 0) + 1;
            if (e.fatal || ++failures >= 3) {
              stop(e);
              return;
            }
          }
          progress(w);
        }
      }
      try {
        const results = await Promise.allSettled(
          Array.from({length:Math.min(2,pending.length)}, () => worker())
        );
        signal.throwIfAborted();
        if (stopped) throw stopped;
        const failed = results.find(r => r.status === 'rejected');
        if (failed) throw failed.reason;
      } finally {
        signal.removeEventListener('abort', abort);
      }
    }
    return Object.assign(state,{next,fill});
  }
  return {needsCount, defaultCapacity, capacity, mergeTags, inRange, sourceNames, count, heat, rank, complete, normalize, hashtags, searchPath, parsePage, createSearch, request};
})();
if (typeof module !== 'undefined') module.exports = Pixiv;

  // Private script or extension storage. The preview only uses in-memory settings.
async function preferences() {
  if (typeof GM_getValue === 'function' && typeof GM_setValue === 'function') {
    return {tags: GM_getValue('tags',[]), capacity: GM_getValue('capacity',78),
      set:(key,value) => GM_setValue(key,value)};
  }
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    const stored = await chrome.storage.local.get(['tags','capacity']);
    return {...stored, set:(key,value) => chrome.storage.local.set({[key]:value})};
  }
  return {set:()=>{}};
}

function favoriteTags($, prefs) {
  const input = $('#favoriteInput'), word = $('#word'), note = $('#favoriteNote');
  let tags = Array.isArray(prefs.tags) ? Pixiv.mergeTags(...prefs.tags) : [];
  function editor(open) {
    $('#favoriteForm').hidden = !open;
    $('#addTag').setAttribute('aria-expanded',String(open));
    note.textContent = '';
    input.value = '';
    if (open) input.focus();
  }
  function persist(next) {
    tags = next;
    render();
    Promise.resolve().then(()=>prefs.set('tags',tags)).catch(()=>{
      note.textContent = '保存失败，本次修改仅在当前页面生效。';
    });
  }
  function render() {
    $('#saved').replaceChildren();
    for (const tag of tags) {
      const group = document.createElement('span');
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.textContent = '#' + tag;
      pick.title = '加入搜索框 ' + pick.textContent;
      pick.onclick = () => {
        const next = Pixiv.hashtags(Pixiv.mergeTags(word.value,tag).join(' '));
        if (next.length > word.maxLength) {
          note.textContent = '搜索框已满，请先移除部分标签。';
          return;
        }
        note.textContent = '';
        word.value = next;
        word.focus({preventScroll:true});
        word.setSelectionRange(next.length,next.length);
      };
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.title = '取消收藏 #' + tag;
      remove.setAttribute('aria-label',remove.title);
      remove.onclick = () => {
        note.textContent = '';
        persist(tags.filter(t=>t !== tag));
      };
      group.append(pick, remove);
      $('#saved').append(group);
    }
  }
  $('#addTag').onclick = () => editor($('#favoriteForm').hidden);
  $('#cancelTag').onclick = () => editor(false);
  $('#favoriteForm').onsubmit = e => {
    e.preventDefault();
    const next = Pixiv.mergeTags(...tags,input.value);
    if (next.length === tags.length) {
      note.textContent = '请输入尚未收藏的标签。';
      return;
    }
    editor(false);
    persist(next);
  };
  render();
}

function searchConditions($, onApply) {
  const sheet = $('#conditions'), form = $('#filters');
  for (const [to,from] of [['#scope','#match'],['#rating','#mode']]) {
    $(to).replaceChildren(...Array.from($(from).options, opt => opt.cloneNode(true)));
  }
  const controls = Array.from(form.elements).filter(e=>e.matches('input,select'));
  const read = () => Object.fromEntries(controls.map(e=>[e.id,e.type === 'checkbox' ? e.checked : e.value.trim()]));
  let applied = read();
  const kindOf = type => ['illust','ugoira'].includes(type) ? 'illustrations' : type;
  function showFields() {
    const type = $('#type').value;
    $('#languageBox').hidden = !['all','manga','novels'].includes(type);
    $('#typeNote').hidden = type !== 'all';
    $('#imageOptions').hidden = type === 'novels';
    $('#textBox').hidden = type !== 'novels';
    $('#dateBox').hidden = $('#period').value !== 'custom';
    $('#widthBox').hidden = $('#heightBox').hidden = $('#resolution').value !== 'custom';
    for (const e of controls) e.disabled = !!e.closest('[hidden]');
    $('#filterError').hidden = true;
  }
  function open(kind) {
    for (const e of controls) {
      if (e.type === 'checkbox') e.checked = applied[e.id];
      else e.value = applied[e.id];
    }
    $('#scope').value = $('#match').value;
    $('#rating').value = $('#mode').value;
    $('#type').value = kind === kindOf(applied.type) ? applied.type : kind;
    showFields();
    sheet.showModal();
    $('.fields').scrollTop = 0;
  }
  form.onchange = showFields;
  form.oninput = () => { $('#filterError').hidden = true; };
  $('#cancelFilters').onclick = () => sheet.close();
  $('#reset').onclick = () => {
    HTMLFormElement.prototype.reset.call(form);
    $('#scope').selectedIndex = $('#rating').selectedIndex = 0;
    showFields();
  };
  form.onsubmit = e => {
    e.preventDefault();
    const fields = read();
    for (const [start,end,label] of [['from','to','日期'],['minText','maxText','字数'],['minSaves','maxSaves','收藏数'],
      ['minWidth','maxWidth','宽度'],['minHeight','maxHeight','高度']]) {
      if ($('#'+start).disabled || !fields[start] || !fields[end]) continue;
      if (start === 'from' ? fields[start] > fields[end] : Number(fields[start]) > Number(fields[end])) {
        $('#filterError').textContent = label + '范围有误，起始值不能大于结束值。';
        $('#filterError').hidden = false;
        $('#'+start).focus();
        return;
      }
    }
    applied = fields;
    $('#match').value = fields.scope;
    $('#mode').value = fields.rating;
    $('#mode').onchange();
    sheet.close();
    onApply(kindOf(fields.type));
  };
  function current(kind) {
    const a = applied, summary = [];
    const f = {ai:a.ai, minSaves:a.minSaves, maxSaves:a.maxSaves, bundle:a.bundle};
    const label = id => Array.from($('#'+id).options).find(o=>o.value === a[id])?.textContent;
    const range = (min,max) => (min || '0') + '–' + (max || '不限');
    let from = '', to = '';
    if (a.period === 'custom') {
      from = a.from;
      to = a.to;
      if (from || to) summary.push((from || '不限') + ' 至 ' + (to || '不限'));
    } else if (a.period) {
      const d = new Date();
      const iso = date => [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
      to = iso(d);
      d.setDate(d.getDate() - Number(a.period) + 1);
      from = iso(d);
      summary.push(label('period'));
    }
    if (a.ai) summary.push('隐藏 AI');
    if (a.minSaves || a.maxSaves) summary.push('收藏 ' + range(a.minSaves,a.maxSaves) + '（本地）');
    if (kind !== 'illustrations' && a.language) {
      f.language = a.language;
      summary.push(label('language'));
    }
    if (kind === 'novels') {
      f.minText = a.minText;
      f.maxText = a.maxText;
      if (f.minText || f.maxText) summary.push('字数 ' + range(f.minText,f.maxText));
    } else {
      if (kind === 'illustrations' && ['illust','ugoira'].includes(a.type)) {
        f.subtype = a.type;
        summary.push(label('type'));
      }
      if (a.resolution) {
        const bounds = {small:['','1000'],medium:['1001','3000'],large:['3000','']};
        if (a.resolution === 'custom') {
          for (const id of ['minWidth','maxWidth','minHeight','maxHeight']) f[id] = a[id];
        } else {
          [f.minWidth,f.maxWidth] = bounds[a.resolution];
          f.minHeight = f.minWidth;
          f.maxHeight = f.maxWidth;
        }
        summary.push(label('resolution'));
      }
      f.ratio = a.ratio;
      f.tool = a.tool;
      if (a.ratio) summary.push(label('ratio'));
      if (a.tool) summary.push(a.tool);
    }
    if (a.bundle) summary.push('整合同作者');
    $('#filter span').textContent = summary.length || '';
    $('#applied').hidden = !summary.length;
    $('#applied').textContent = summary.join('　·　');
    return {from,to,filters:f};
  }
  return {open,current};
}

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

  const host = document.createElement('dialog');
  host.dataset.pixiw = '';
  host.style.cssText = 'all:initial!important;display:block!important;position:fixed!important;inset:0!important;width:100vw!important;height:100dvh!important;overflow:auto!important;overscroll-behavior:contain!important;background:white!important;';
  const container = document.createElement('div');
  host.append(container);
  const root = container.attachShadow({mode:'closed'});
  const sheet = new CSSStyleSheet();
  sheet.replaceSync("body{margin:0}\n#app{--ink:#192941;--muted:#64758d;--blue:#1764ea;--soft:#eaf2ff;--line:#e1e8f1;min-height:100vh;background:linear-gradient(#eff6ff, #f9fbff 430px,#f9fbff);color:var(--ink);font:15px/1.55 'Segoe UI','Microsoft YaHei UI','PingFang SC',sans-serif;text-align:left;letter-spacing:normal;color-scheme:light}\n*{box-sizing:border-box}\n[hidden]{display:none!important}\nbutton,select,input{font:inherit;border:none;background:none;color:inherit;min-width:0;outline-offset:3px}\nbutton,a,select{cursor:pointer;transition:color .18s,background-color .18s,box-shadow .18s}\nbutton,a,.links,nav,.heading,h2,.bar,.controls,#sort,.options,#filters,#progress,.stats,.stats span,.chips,.author{display:flex;align-items:center;gap:7px}\nbutton{padding:0;justify-content:center}\nbutton:hover,a:hover,select:hover{color:var(--blue)}\na{color:inherit;text-decoration:none}\n.icon{width:1.2em;height:1.2em;fill:none;stroke:currentColor;stroke-width:1.85;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}\nheader{background:#ffffffdc;border-bottom:1px solid var(--line)}\nnav,main{width:min(1120px,90%);margin:auto}\nnav,.heading,.controls,#progress,.author{justify-content:space-between}\nnav{height:72px}\n#brand{font-weight:800;letter-spacing:-.04em;font-size:26px;gap:9px}\n.links{color:#52647c;gap:26px;font-size:14px;font-weight:500}\n.links a{border-left:1px solid #d6dfed;padding-left:26px}\n#searchBox{max-width:920px;margin:0 auto;padding:36px 0 34px}\n#kinds{display:flex;justify-content:center;gap:clamp(12px,3vw,38px);margin:0 auto 14px;color:#546784}\n#kinds button{padding:0 4px 8px;position:relative;font-weight:600}\n#kinds button[aria-pressed=true]{color:var(--blue)}\n#kinds button[aria-pressed=true]::after{content:\"\";position:absolute;height:3px;background:currentColor;bottom:0;left:4px;right:4px;border-radius:8px}\n@media(max-width:420px){#kinds{justify-content:space-between;gap:0;font-size:14px}#kinds button{gap:4px}}\nh1{text-align:center;margin:0 0 26px;font-size:clamp(29px,3.4vw,44px);font-weight:750;letter-spacing:-.04em;line-height:1.22}\nem{color:var(--blue);font-style:normal;font-weight:800;letter-spacing:-.045em}\n.bar{border:1px solid #cddbee;box-shadow:0 6px 25px #264a870e,0 2px 5px #264a8706;background:white;border-radius:19px;padding:7px 7px 7px 20px;gap:14px}\n.bar:focus-within{box-shadow:0 0 0 3px #216dff19;border-color:#75a6ff}\n.bar .icon{width:24px;height:24px;color:#72869f}\n#word{font-size:17px;flex:1;outline:none;padding:0;height:46px}\n#word::placeholder{color:#8696ab}\nselect{color:#516179;font-size:14px;padding:2px 5px}\n#match{border-left:1px solid var(--line);padding-left:14px}\n.primary{background:var(--blue);border-radius:13px;padding:0 31px;font-weight:600;color:white;height:48px;font-size:16px}\n.primary:hover{background:#0c52cd;color:white}\n.controls{margin-top:16px;font-size:14px;color:#566880;flex-wrap:wrap}\n.capacity{display:flex;align-items:center;gap:7px;white-space:nowrap}\n#capacity{width:65px;height:34px;border-radius:9px;border:1px solid #cddbee;background:white;padding:0 5px 0 9px;font-weight:600;color:var(--ink);font-variant-numeric:tabular-nums}\n#capacity:focus{outline:2px solid #75a6ff;outline-offset:0}\n.options{flex-wrap:wrap;margin-left:auto}\n#plan{color:var(--blue);background:#eaf2ff;border-radius:9px;height:34px;padding:0 6px;margin-right:6px}\n.picked{position:absolute;bottom:10px;left:10px;padding:3px 8px;border-radius:6px;background:#fff4dd;color:#894608;font-weight:600;font-size:12px}\n@media(max-width:950px){#sort,.options{width:100%;justify-content:space-between}.options{row-gap:6px}}\n@media(max-width:480px){.controls .options{display:grid;grid-template-columns:1fr 1fr;gap:7px 16px}.options .capacity{justify-content:center}.options #plan,.options #mode{text-align:center;margin:0}}\n.controls button,#mode{height:36px;border-radius:10px;padding:0 13px;font-weight:500}\n#mode{padding:0 3px 0 8px}\n#mode:has(option[value=r18]:checked){color:#c6295c;background:#ffebf1}\n#sort button:hover,#filter:hover,#filter[aria-expanded=true]{background:#e7effc}\n#sort button[aria-pressed=true]{color:var(--blue);background:#dfeaff;font-weight:650}\n#reset,#expandAuthors{color:var(--blue)}\n#applied{font-size:13px;color:var(--blue);margin:12px 0 0;overflow-wrap:anywhere}\n.favorites{margin-top:14px;border-top:1px solid var(--line);padding:14px 0 0;font-size:14px;color:#52647c}\n.favoriteRow,.favoriteRow b,#saved,#saved span,#favoriteForm{display:flex;align-items:center;gap:8px}\n.favoriteRow,#saved{flex-wrap:wrap}\n.favoriteRow b{font-weight:550;margin-right:6px}\n.favoriteRow b .icon{color:#de8a16}\n#saved{display:contents}\n#saved span{gap:0;border:1px solid #dbe5f4;border-radius:9px;background:white;max-width:100%;overflow:hidden}\n#saved span button:first-child{padding:4px 4px 4px 10px;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#1a62ce}\n#saved span button:last-child{padding:2px 9px 3px 5px;color:#7d8da3}\n#saved span button:hover{background:#ebf2ff}\n#addTag{color:var(--blue);padding:4px 9px;border:1px dashed #aeccf8;border-radius:9px}\n#favoriteForm{margin-top:12px}\n#favoriteInput{background:white;flex:1;border:1px solid #cddbee;border-radius:10px;padding:8px 12px}\n#favoriteForm button{height:38px;padding:0 14px;font-size:14px}\n#favoriteNote:empty{display:none}\n#favoriteNote,#filterError{display:block;color:#a64326;margin-top:6px}\n#conditions{width:min(550px,96%);padding:0;max-height:94dvh}\n#filters{display:flex;align-items:stretch;gap:0;flex-direction:column;max-height:92dvh;font-size:14px}\n#filters button{margin:0}\n.sheetHead,.sheetFoot{display:flex;align-items:center;justify-content:space-between;padding:16px 24px}\n.sheetHead{border-bottom:1px solid var(--line)}\n.sheetFoot{border-top:1px solid var(--line);padding-block:13px}\n#applyFilters{height:41px;font-size:15px}\n#cancelFilters{color:var(--muted);font-size:26px;line-height:1;width:30px;height:30px}\n.fields,#imageOptions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}\n.fields{padding:20px 24px;overflow-y:auto;overscroll-behavior:contain}\n.fields .wide{grid-column:1/-1}\n.fields fieldset{display:flex;align-items:center;margin:0;border:none;min-width:0;padding:0;gap:10px}\n.fields label,.fields legend{color:var(--ink);font-weight:600;padding:0}\n.fields select,.fields input:not([type=checkbox]){display:block;margin-top:6px;width:100%;height:39px;border:1px solid #dce4f0;border-radius:9px;background:#f7f9fc;padding:0 10px;font:400 14px 'Segoe UI','Microsoft YaHei UI',sans-serif;color:#455871}\n.fields small{font-size:12px;font-weight:400;color:var(--muted)}\n.fields .bundle{display:flex;align-items:center;gap:5px;font-weight:500}\n.bundle input{width:16px;height:16px;accent-color:var(--blue);margin:0}\n#filter span:empty{display:none}\n#filter span:not(:empty){font-size:12px;background:var(--blue);color:white;border-radius:10px;min-width:18px}\n@media(max-width:540px){\n  .fields,#imageOptions{grid-template-columns:minmax(0,1fr);gap:12px}\n  .fields,.sheetHead,.sheetFoot{padding:14px 16px}\n  .options{justify-content:space-between;width:100%;gap:1px}\n  #filter{padding:0 3px;gap:4px}\n  #capacity{width:54px}\n  #mode{font-size:13px;padding-left:1px}\n  .capacity{gap:4px}\n}\n#adult,#validation,#notice{font-size:14px;text-align:center;color:#9b471c;margin:14px 0 0}\n#adult{color:var(--muted)}\n#adult a{display:inline;color:var(--blue)}\n.heading{margin-bottom:18px}\n.heading>span,#back,#progress{font-size:14px;color:var(--muted)}\nh2{margin:0;font-size:21px;gap:9px;overflow-wrap:anywhere}\nh2 .icon{color:var(--blue)}\n.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px}\n.tile{position:relative;background:#26405d;border-radius:17px;overflow:hidden;color:#fff;display:flex;flex-direction:column;align-items:start;justify-content:end;padding:19px 21px;gap:1px;aspect-ratio:1.49;text-shadow:0 1px 6px #10203966;isolation:isolate}\n.picture,.tile::after,.frame img{position:absolute;inset:0;width:100%;height:100%}\n.picture{background-image:url(tags.png);background-size:402% 202%;height:auto;aspect-ratio:1;top:50%;transform:translateY(-50%);transition:transform .4s;z-index:-2}\n.tile::after{content:'';background:linear-gradient(transparent 34%,rgba(5,16,34,.72));z-index:-1}\n.tile:hover{color:white;box-shadow:0 6px 20px #1835712e}\n.tile:hover .picture{transform:translateY(-50%) scale(1.055)}\n.tile strong{font-size:22px;letter-spacing:.03em}\n.tile small{font-size:14px;color:#f1f5ff}\n.tile .icon{position:absolute;bottom:23px;right:20px;width:21px;height:21px}\nfooter{padding:34px 0;text-align:center;color:#77879d;font-size:13px}\ndialog{padding:28px;width:min(460px,94%);border:0;border-radius:20px;color:var(--ink);box-shadow:0 20px 50px #10285930}\ndialog::backdrop{background:#0b224a55}\ndialog p{color:#54657b;line-height:1.8;font-size:14px}\ndialog button{margin:24px auto 0}\n.compact h1{display:none}\n.compact #searchBox{padding:28px 0 32px}\n#back,#stop,#retry{color:var(--blue);white-space:nowrap}\n#progress{justify-content:start;gap:12px;min-height:24px;flex-wrap:wrap}\n#meter{height:3px;margin-top:8px;background:#dfeaff}\n#meter div{height:100%;background:var(--blue);transition:width .2s}\n#works{margin:22px 0}\narticle{min-width:0;border:1px solid var(--line);background:#fff;border-radius:16px;overflow:hidden;padding-bottom:13px}\n.art{display:block}\n.frame{position:relative;aspect-ratio:1.16;background:#edf2fb;overflow:hidden;display:grid;place-items:center;color:var(--muted)}\n.frame img{object-fit:cover}\n.pages,.rating{position:absolute;top:10px;right:10px;background:#092443ad;color:white;font-size:12px;border-radius:6px;padding:2px 7px}\n.rating{right:auto;left:10px;background:#c6205b}\n.art strong,.author,.stats,.chips{margin:10px 13px 0}\n.art strong,.author span,.chips button{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.author,.chips button{font-size:12px;color:var(--muted)}\n.author{margin-top:4px}\ntime{white-space:nowrap}\n.stats{font-size:13px;justify-content:space-between;flex-wrap:wrap;color:#536883;font-variant-numeric:tabular-nums}\n.stats span{gap:4px}\n.highlight,.chips button{color:var(--blue)}\n.highlight{font-weight:700}\n#more{margin:auto}\n@media(max-width:940px){.grid{gap:12px}.tile{padding:14px;aspect-ratio:1.12}.tile .icon{right:12px;bottom:17px}.tile strong{font-size:18px}#works{grid-template-columns:repeat(3,minmax(0,1fr))}}\n@media(max-width:700px){\n  nav,main{width:92%}nav{height:60px}#brand{font-size:19px;gap:6px}#brand svg{width:28px}.links{gap:12px;font-size:12px}.links a{padding-left:12px}\n  #searchBox{padding:32px 0}.bar{padding:5px 5px 5px 12px;gap:6px;border-radius:14px}.bar .icon{display:none}\n  #word{height:40px;font-size:14px}#match{font-size:12px;padding-left:5px}.primary{height:40px;padding:0 16px;font-size:14px;border-radius:10px}\n  .controls{flex-wrap:wrap;gap:8px;font-size:13px}.controls button{padding:0 8px}#sort{justify-content:space-between;gap:0;flex:1 0 100%}.options{margin-left:auto}\n  .heading>span{font-size:12px}h2{font-size:18px}.grid,#works{grid-template-columns:repeat(2,minmax(0,1fr))}.tile{aspect-ratio:1.16}\n  .stats,.chips,.author,.art strong{margin-left:8px;margin-right:8px}.stats{font-size:11px;gap:4px}.stats span{gap:2px}.author{flex-wrap:wrap;gap:0 5px}\n}\n@media(prefers-reduced-motion:reduce){*{transition:none!important}}\n".replace('url(tags.png)', 'url(' + artworkURL() + ')'));
  root.adoptedStyleSheets = [sheet];
  const template = document.createElement('template');
  template.innerHTML = "\n<div id=\"app\">\n  <header><nav>\n    <button id=\"brand\" aria-label=\"Pixiw首页\"><svg viewBox=\"0 0 40 40\" width=\"36\" height=\"36\" aria-hidden=\"true\"><g fill=\"#2474ff\"><path d=\"M18 19Q-4 18 3 6C9-3 19 2 18 19M21 18Q22-4 34 3C43 9 38 19 21 18M22 21Q44 22 37 34C31 43 21 38 22 21M19 22Q18 44 6 37C-3 31 2 21 19 22\"/></g></svg>Pixiw</button>\n    <div class=\"links\"><button id=\"help\"><i data-icon=\"info\"></i>排序说明</button>\n    <a id=\"account\" href=\"https://www.pixiv.net/\" target=\"_blank\" rel=\"noopener noreferrer\"><span>打开 Pixiv</span><i data-icon=\"external\"></i></a></div>\n  </nav></header>\n  <main>\n    <div id=\"searchBox\">\n      <h1>探索 <em>Pixiv</em> 作品</h1>\n      <form id=\"form\">\n        <div id=\"kinds\" role=\"group\" aria-label=\"作品类型\">\n          <button type=\"button\" data-kind=\"all\" aria-pressed=\"true\"><i data-icon=\"grid\"></i>全部</button>\n          <button type=\"button\" data-kind=\"illustrations\" aria-pressed=\"false\"><i data-icon=\"image\"></i>插画</button>\n          <button type=\"button\" data-kind=\"manga\" aria-pressed=\"false\"><i data-icon=\"panels\"></i>漫画</button>\n          <button type=\"button\" data-kind=\"novels\" aria-pressed=\"false\"><i data-icon=\"book\"></i>小说</button>\n        </div>\n        <div class=\"bar\">\n          <i data-icon=\"search\"></i>\n          <input type=\"search\" aria-label=\"标签，以空格分隔\" id=\"word\" placeholder=\"#overwatch #kiriko\" maxlength=\"200\" required autocomplete=\"off\" spellcheck=\"false\">\n          <select aria-label=\"检索范围\" id=\"match\"><option value=\"s_tag_full\">精确匹配</option><option value=\"s_tag\">部分匹配</option><option value=\"s_tc\">标题与说明</option></select>\n          <button class=\"primary\" type=\"submit\">搜索</button>\n        </div>\n        <div class=\"controls\">\n          <div id=\"sort\" role=\"group\" aria-label=\"排序方式\">\n            <button type=\"button\" data-sort=\"heat\" aria-pressed=\"true\"><i data-icon=\"fire\"></i>热度</button>\n            <button type=\"button\" data-sort=\"likeCount\" aria-pressed=\"false\"><i data-icon=\"heart\"></i>点赞数</button>\n            <button type=\"button\" data-sort=\"bookmarkCount\" aria-pressed=\"false\"><i data-icon=\"save\"></i>收藏数</button>\n            <button type=\"button\" data-sort=\"date\" aria-pressed=\"false\"><i data-icon=\"clock\"></i>最新</button>\n          </div>\n          <div class=\"options\">\n          <select id=\"plan\" aria-label=\"候选范围\" title=\"智能选取会利用列表中已有的热门作品。多页模式扩大候选范围，每批仍受排序容量限制。\">\n            <option value=\"1\">智能 · 1 页</option>\n            <option value=\"3\">跨页 · 3 页</option>\n            <option value=\"5\">跨页 · 5 页</option>\n            <option value=\"0\">按页顺序</option>\n          </select>\n          <label class=\"capacity\" title=\"每次最多加载和计数的作品数，修改后从下一批生效\">排序容量\n            <input id=\"capacity\" type=\"number\" min=\"1\" step=\"1\" inputmode=\"numeric\" required aria-label=\"排序容量\" autocomplete=\"off\">\n          </label>\n          <select id=\"mode\" aria-label=\"作品分级\"><option value=\"safe\">全年龄</option><option value=\"r18\">仅 R-18</option><option value=\"all\">全部可见</option></select>\n          <button id=\"filter\" type=\"button\" aria-haspopup=\"dialog\"><i data-icon=\"filter\"></i>搜索条件<span></span></button></div>\n        </div>\n        <div id=\"applied\" hidden></div>\n        <p id=\"adult\" hidden>仅显示账号可见的 R-18 作品，不含 R-18G。请先<a href=\"https://www.pixiv.net/\" target=\"_blank\" rel=\"noopener noreferrer\">登录 Pixiv</a> 并确认<a href=\"https://www.pixiv.net/settings/viewing\" target=\"_blank\" rel=\"noopener noreferrer\">浏览设置</a>。</p>\n        <p id=\"validation\" role=\"alert\" hidden></p>\n      </form>\n      <div class=\"favorites\">\n        <div class=\"favoriteRow\"><b><i data-icon=\"star\"></i>收藏标签</b><div id=\"saved\"></div>\n          <button id=\"addTag\" type=\"button\" aria-expanded=\"false\">＋ 添加标签</button>\n        </div>\n        <form id=\"favoriteForm\" hidden>\n          <input id=\"favoriteInput\" aria-label=\"添加收藏标签\" placeholder=\"输入标签，多个标签用空格分隔\" maxlength=\"200\" autocomplete=\"off\" required>\n          <button class=\"primary\" type=\"submit\">收藏</button><button type=\"button\" id=\"cancelTag\">取消</button>\n        </form>\n        <small id=\"favoriteNote\" role=\"status\"></small>\n      </div>\n    </div>\n    <section id=\"explore\">\n      <div class=\"heading\"><h2><i data-icon=\"compass\"></i>发现标签</h2><span>点击标签开始搜索</span></div>\n      <div class=\"grid\" id=\"tags\"></div>\n    </section>\n    <section id=\"results\" hidden>\n      <div class=\"heading\"><h2 id=\"title\"></h2><button id=\"back\"><i data-icon=\"back\"></i>发现标签</button></div>\n      <div id=\"progress\"><span id=\"status\" role=\"status\"></span><button id=\"stop\">停止</button><button id=\"retry\">补齐计数</button><button id=\"expandAuthors\" hidden>展开同作者作品</button></div>\n      <div id=\"meter\" hidden><div></div></div>\n      <div id=\"notice\" role=\"alert\" hidden></div>\n      <div class=\"grid\" id=\"works\"></div>\n      <button class=\"primary\" id=\"more\">加载下一批</button>\n    </section>\n    <footer>仅对已加载的作品排序 · <span id=\"source\"></span></footer>\n  </main>\n  <dialog id=\"conditions\" aria-labelledby=\"conditionTitle\">\n    <form id=\"filters\">\n      <div class=\"sheetHead\"><h2 id=\"conditionTitle\">搜索条件</h2><button type=\"button\" id=\"cancelFilters\" aria-label=\"关闭搜索条件\">×</button></div>\n      <div class=\"fields\">\n        <label>检索范围<select id=\"scope\"></select></label>\n        <label>作品类型<select id=\"type\"><option value=\"all\">全部作品</option><option value=\"illustrations\">插画与动图</option><option value=\"illust\">仅插画</option><option value=\"ugoira\">仅动图</option><option value=\"manga\">漫画</option><option value=\"novels\">小说</option></select></label>\n        <label>年龄限制<select id=\"rating\"></select></label>\n        <label>AI 生成作品<select id=\"ai\"><option value=\"\">按账号设置显示</option><option value=\"hide\">隐藏</option></select></label>\n        <label>投稿时间<select id=\"period\"><option value=\"\">不限</option><option value=\"1\">今天</option><option value=\"7\">最近 7 天</option><option value=\"30\">最近 30 天</option><option value=\"365\">最近 365 天</option><option value=\"custom\">自定义日期</option></select></label>\n        <label id=\"languageBox\">作品语言<select id=\"language\">\n          <option value=\"\">所有语言</option><option value=\"zh-cn\">简体中文</option><option value=\"zh-tw\">繁体中文</option><option value=\"ja\">日语</option><option value=\"en\">英语</option><option value=\"ko\">韩语</option><option value=\"fr\">法语</option><option value=\"de\">德语</option><option value=\"es\">西班牙语</option><option value=\"it\">意大利语</option><option value=\"pt\">葡萄牙语</option><option value=\"ru\">俄语</option><option value=\"th\">泰语</option><option value=\"id\">印尼语</option><option value=\"vi\">越南语</option>\n        </select></label>\n        <fieldset id=\"dateBox\" class=\"wide\" hidden><legend>自定义日期</legend><input type=\"date\" id=\"from\" aria-label=\"开始日期\"><span>至</span><input type=\"date\" id=\"to\" aria-label=\"结束日期\"></fieldset>\n        <fieldset class=\"wide\"><legend>收藏数 <small>在已加载作品中筛选</small></legend>\n          <input type=\"number\" id=\"minSaves\" min=\"0\" placeholder=\"最少\" aria-label=\"最少收藏数\"><span>至</span><input type=\"number\" id=\"maxSaves\" min=\"0\" placeholder=\"最多\" aria-label=\"最多收藏数\">\n        </fieldset>\n        <fieldset id=\"textBox\" class=\"wide\" hidden><legend>小说字数 <small>按返回的字数筛选</small></legend>\n          <input type=\"number\" id=\"minText\" min=\"0\" placeholder=\"最少字数\" aria-label=\"最少字数\"><span>至</span><input type=\"number\" id=\"maxText\" min=\"0\" placeholder=\"最多字数\" aria-label=\"最多字数\">\n        </fieldset>\n        <div id=\"imageOptions\" class=\"wide\">\n          <label>分辨率<select id=\"resolution\"><option value=\"\">全部分辨率</option><option value=\"small\">小 · 至多 1000 × 1000</option><option value=\"medium\">中 · 1001 至 3000 像素</option><option value=\"large\">大 · 至少 3000 × 3000</option><option value=\"custom\">自定义尺寸</option></select></label>\n          <label>横纵比<select id=\"ratio\"><option value=\"\">所有横纵比</option><option value=\"0.5\">横向</option><option value=\"-0.5\">纵向</option><option value=\"0\">正方形</option></select></label>\n          <fieldset id=\"widthBox\" class=\"wide\" hidden><legend>宽度（像素）</legend><input type=\"number\" id=\"minWidth\" min=\"1\" placeholder=\"最小宽度\" aria-label=\"最小宽度\"><span>至</span><input type=\"number\" id=\"maxWidth\" min=\"1\" placeholder=\"最大宽度\" aria-label=\"最大宽度\"></fieldset>\n          <fieldset id=\"heightBox\" class=\"wide\" hidden><legend>高度（像素）</legend><input type=\"number\" id=\"minHeight\" min=\"1\" placeholder=\"最小高度\" aria-label=\"最小高度\"><span>至</span><input type=\"number\" id=\"maxHeight\" min=\"1\" placeholder=\"最大高度\" aria-label=\"最大高度\"></fieldset>\n          <label class=\"wide\">绘图工具<input id=\"tool\" maxlength=\"70\" list=\"tools\" placeholder=\"不限，可选择或输入工具名\" autocomplete=\"off\"></label>\n          <datalist id=\"tools\"><option value=\"CLIP STUDIO PAINT\"></option><option value=\"Photoshop\"></option><option value=\"SAI\"></option><option value=\"Illustrator\"></option><option value=\"Procreate\"></option><option value=\"ComicStudio\"></option><option value=\"Painter\"></option><option value=\"Metasequoia\"></option><option value=\"鉛筆\"></option><option value=\"シャープペンシル\"></option></datalist>\n        </div>\n        <small id=\"typeNote\" class=\"wide\">指定语言时搜索漫画和小说，指定图片条件时仅搜索图像作品。</small>\n        <label class=\"wide bundle\"><input type=\"checkbox\" id=\"bundle\">整合显示同作者作品</label>\n        <div id=\"filterError\" class=\"wide\" role=\"alert\" hidden></div>\n      </div>\n      <div class=\"sheetFoot\"><button type=\"button\" id=\"reset\">清空搜索条件</button><button id=\"applyFilters\" class=\"primary\">应用</button></div>\n    </form>\n  </dialog>\n  <dialog id=\"about\">\n    <h2>排序说明</h2>\n    <p><b>候选范围</b>默认每类读取 1 页。智能选取会参考搜索结果自带的近期和长期热门作品，以及列表已有的收藏数。跨页模式每轮最多读取每类 3 页或 5 页。选「按页顺序」可只看原始列表。</p>\n    <p><b>排序容量</b>默认每批最多 78 件。设为 10 时，从候选中选出至多 10 件参与排序。「加载下一批」继续加入剩余作品，合并排名。修改容量从下一批生效。排名只覆盖已加载的作品。</p>\n    <p>只获取当前排序和筛选所需的计数。「补齐计数」可手动读取其余数据，同样受容量限制。</p>\n    <p><b>热度</b>是本工具的估算分。点赞和收藏分别取自然对数 ln(1 + 数量)，收藏加权 1.5 倍，合计后除以投稿天数的平方根。前 7 天按 7 天计算。</p>\n    <p><b>点赞数、收藏数</b>分别按 Pixiv 公开计数从高到低排列。缺少数据的作品排在末尾，显示为「—」。计数可在当前页面复用 5 分钟。</p>\n    <p>Pixiw 是独立工具，与 Pixiv 无隶属关系。首页为标签示意插画。</p>\n    <button id=\"close\" class=\"primary\">知道了</button>\n  </dialog>\n</div>\n";
  root.append(template.content);
  document.documentElement.append(host);
  host.addEventListener('cancel', e => e.preventDefault());
  host.showModal();
  start(root,true);

  function artworkURL() { return chrome.runtime.getURL('tags.png'); }
})();