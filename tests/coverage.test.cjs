const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/core.js');
const signal = new AbortController().signal;
const query = {kind:'illustrations',smart:true,word:'風景',match:'s_tag_full',mode:'safe'};
const row = id => ({id:String(id),xRestrict:0,illustType:0,tags:['風景'],createDate:'2026-01-01'});
const popular = {recent:[row(30),row(31)],permanent:[row(40),row(41)]};
const mock = async () => ({illust:{data:[row(1),row(2),row(3),row(4)],total:4},popular});

test('热门候选与新作交错，剩余作品不会丢失或重复',async()=>{
  const task=P.createSearch(query,new Map(),mock);
  const first=await task.next(signal,4,'heat');
  assert.deepEqual(first.map(w=>w.id),['30','40','1','2']);
  assert.equal(task.scanned,8);
  const more=await task.next(signal,4,'heat');
  assert.equal(more.length,4);
  assert.equal(new Set(task.works.map(w=>w.id)).size,8);
  assert(!task.more);
});
test('日期、类型、实际标签、遮罩和分级约束优先，顺序和最新模式不补热门',async()=>{
  for (const options of [{...query,from:'2025-01-01'},{...query,smart:false},
    {...query,filters:{tool:'SAI'}},{...query,match:'s_tag'}]) {
    assert.equal((await P.createSearch(options,new Map(),mock).next(signal,78)).length,4);
  }
  assert.equal((await P.createSearch(query,new Map(),mock).next(signal,78,'date')).length,4);
  const data = await mock();
  data.popular = {recent:[{...row(10),xRestrict:1},{...row(11),tags:['海']},{...row(12),isMasked:true},
    {...row(13),illustType:1},{...row(14),aiType:2},row(1),row(15)]};
  const task = P.createSearch({...query,filters:{ai:'hide'}},new Map(),async()=>data);
  assert.deepEqual((await task.next(signal,78)).map(w=>w.id),['15','1','2','3','4']);
});
test('三页模式用固定容量从不同页取样，后续批次不再重复请求列表',async()=>{
  const calls=[];
  const task = P.createSearch({...query,depth:3},new Map(),async path=>{
    const n = Number(new URL(path,'https://www.pixiv.net').searchParams.get('p'));
    calls.push(n);
    return {illust:{data:[row(n*10+1),row(n*10+2)],total:6}};
  },async()=>{});
  assert.deepEqual((await task.next(signal,3)).map(w=>w.id),['11','21','31']);
  assert.deepEqual((await task.next(signal,3)).map(w=>w.id),['12','22','32']);
  assert.deepEqual(calls,[1,2,3]);
  assert(!task.more);
});
test('小说收藏排序直接从多页中选出收藏最高的作品',async()=>{
  let calls=0;
  const task = P.createSearch({...query,kind:'novels',depth:5},new Map(),async path=>{
    assert(path.includes('/search/novels/'));
    const id=++calls;
    return {novel:{total:4,data:[{...row(id),bookmarkCount:[4,8,90,0][id-1]}]}};
  },async()=>{});
  const batch=await task.next(signal,2,'bookmarkCount');
  await task.fill(batch,signal,()=>{},2,'bookmarkCount');
  assert.equal(calls,4);
  assert.deepEqual(batch.map(w=>w.id),['3','2']);
});
test('多页模式遇到限流时保留已读取的候选并停止翻页',async()=>{
  let n=0;
  const task = P.createSearch({...query,depth:5},new Map(),async()=>{
    if(++n>1) throw Object.assign(Error('429'),{fatal:true});
    return {illust:{total:7,data:[row(1)]}};
  },async()=>{});
  assert.equal((await task.next(signal,5)).length,1);
  assert.equal(n,2);
  assert.match(task.warning,/429/);
});
test('收藏范围先于候选截断，列表中更新的收藏计数优先于缓存',async()=>{
  const cache=new Map([['novel/2',{time:Date.now(),counts:{likeCount:50,bookmarkCount:80}}]]);
  const task=P.createSearch({...query,kind:'novels',filters:{maxSaves:'20'}},cache,async()=>({
    novel:{total:3,data:[90,17,2].map((bookmarkCount,i)=>({...row(i+1),bookmarkCount}))}
  }));
  const [best]=await task.next(signal,1,'bookmarkCount');
  assert.equal(best.id,'2');
  assert.equal(best.likeCount,50);
  assert.equal(best.bookmarkCount,17);
});
