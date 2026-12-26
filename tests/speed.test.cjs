const test = require('node:test');
const assert = require('node:assert/strict');
const Pixiv = require('../src/core.js');
const work = (id, extra = {}) => ({
  key: `novel/${id}`, id: String(id), likeCount: null, bookmarkCount: null, createDate: null, ...extra
});
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const detail = id => ({ id, likeCount: 10, bookmarkCount: 20, createDate: '2026-01-01' });
const signal = () => new AbortController().signal;
test('排序与收藏筛选避免多余详情请求', async () => {
  const saves = [work('1', { bookmarkCount: 4 }), work('2', { bookmarkCount: 8 })];
  const sorted = Pixiv.rank(saves, 'bookmarkCount');
  assert.deepEqual(sorted.map(w => w.id), ['2', '1']);
  const liked = work('3', { likeCount: 6 });
  const dated = work('4', { createDate: '2026-01-01' });
  let calls = 0;
  const task = Pixiv.createSearch({}, new Map(), async () => { calls++; }, async () => {});
  await task.fill(sorted, signal(), () => {}, 10, 'bookmarkCount');
  await task.fill([liked], signal(), () => {}, 10, 'likeCount');
  await task.fill([dated], signal(), () => {}, 10, 'date');
  assert.equal(calls, 0);
  assert.equal(Pixiv.needsCount(liked, 'likeCount', { minSaves: 1 }), true);
  assert.equal(Pixiv.needsCount(dated, 'date', { maxSaves: 9 }), true);
  const excluded = work('5', { bookmarkCount: 2 });
  assert.equal(Pixiv.needsCount(excluded, 'heat', { minSaves: 3 }), false);
  assert.equal(Pixiv.needsCount(excluded, 'full', { minSaves: 3 }), true);
  const filtered = Pixiv.createSearch({ filters: { minSaves: 3 } }, new Map(), async () => { calls++; }, async () => {});
  await filtered.fill([excluded], signal(), () => {}, 1, 'heat');
  assert.equal(calls, 0);
});
test('fill 使用注入暂停并限制并发、数量和缓存', async () => {
  const works = ['1', '2', '3', '4'].map(id => work(id));
  const gates = new Map(works.map(w => [w.id, deferred()]));
  const cache = new Map(), progressed = [], pauses = [];
  let active = 0, peak = 0, calls = 0;
  const both = deferred();
  const get = async path => {
    const id = path.match(/novel\/(\d+)/)[1];
    calls++; active++; peak = Math.max(peak, active);
    if (calls === 2) both.resolve();
    try { return await gates.get(id).promise; } finally { active--; }
  };
  const task = Pixiv.createSearch({}, cache, get, async (ms, s) => {
    pauses.push([ms, s]);
  });
  const sig = signal();
  const running = task.fill(works, sig, w => progressed.push(w.id), 3, 'full');
  await both.promise;
  assert.equal(calls, 2);
  for (const id of ['1', '2', '3']) gates.get(id).resolve(detail(id));
  await running;
  assert.equal(calls, 3);
  assert.equal(peak, 2);
  assert.deepEqual(progressed.sort(), ['1', '2', '3']);
  assert.equal(Pixiv.complete(works[3]), false);
  assert.equal(cache.size, 3);
  for (const w of works.slice(0, 3)) assert.deepEqual(cache.get(w.key).counts, { likeCount: 10, bookmarkCount: 20 });
  assert.equal(pauses.length, 2);
  assert.ok(pauses.every(([ms, s]) => ms === 420 && s instanceof AbortSignal && !s.aborted));
});
test('停止后忽略迟到详情', async () => {
  const w = work('1'), gate = deferred(), started = deferred(), cache = new Map();
  const controller = new AbortController();
  let progress = 0;
  const task = Pixiv.createSearch({}, cache, async () => { started.resolve(); return gate.promise; }, async () => {});
  const running = task.fill([w], controller.signal, () => progress++, 1, 'full');
  await started.promise;
  const rejection = assert.rejects(running, { message: 'stop' });
  controller.abort(new Error('stop'));
  gate.resolve(detail(w.id));
  await rejection;
  assert.deepEqual([w.likeCount, w.bookmarkCount, w.createDate], [null, null, null]);
  assert.equal(cache.size, 0);
  assert.equal(progress, 0);
});
test('首件 429 fatal 后停止派发且无未处理拒绝', async t => {
  const unhandled = [], onUnhandled = reason => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  t.after(() => process.off('unhandledRejection', onUnhandled));
  const works = ['1', '2', '3', '4'].map(id => work(id));
  let calls = 0;
  const task = Pixiv.createSearch({}, new Map(), async () => {
    calls++; throw Object.assign(new Error('429'), { fatal: true });
  }, async () => {});
  await assert.rejects(task.fill(works, signal(), () => {}, 4, 'full'), e => e.fatal);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(calls >= 1 && calls <= 2);
  assert.deepEqual(unhandled, []);
});
