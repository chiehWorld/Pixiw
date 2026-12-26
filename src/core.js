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
