const {test} = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/core.js');
const now = Date.parse('2026-06-23T00:00:00Z');
const query = {word:'風景',mode:'safe',match:'s_tag_full'};
const work = {id:'1', xRestrict:0, likeCount:1, bookmarkCount:2, createDate:'2026-06-21T00:00:00Z'};
const signal = new AbortController().signal;
const page = (data,total=data.length) => ({illustManga:{data,total}});
const ids = list => list.map(w => w.id);

test('默认容量 78，按批获取，剩余作品无需再拉列表',async()=>{
  const rows = Array.from({length:90},(_,i)=>({id:String(i+1),xRestrict:0}));
  let requests = 0;
  const task = P.createSearch(query,new Map(),async()=>{requests++;return page(rows)});
  assert.equal((await task.next(signal)).length,78);
  assert.equal(task.more,true);
  assert.deepEqual(ids(await task.next(signal,3)),['79','80','81']);
  assert.equal((await task.next(signal,10)).length,9);
  assert.equal(requests,1);
  assert.equal(task.more,false);
  assert.equal(task.works.length,90);
  for (const n of [-1,'',2.5,NaN,Infinity,0]) assert.equal(P.capacity(n),78);
});
test('补计数和跨页排序都遵守本次容量，已缓存项不重复计数',async()=>{
  const rows = Array.from({length:14},(_,i)=>({id:String(i+1),xRestrict:0}));
  let requests=0;
  const task=P.createSearch(query,new Map(),async path=>{
    if (path.startsWith('/ajax/search/')) return page(rows);
    requests++;
    return {...work,id:path.split('/').pop().split('?')[0]};
  },async()=>{});
  await task.next(signal,10);
  await task.next(signal,10);
  await task.fill(task.works,signal,()=>{},10);
  assert.equal(requests,10);
  await task.fill(task.works,signal,()=>{},10);
  assert.equal(requests,14);
});
test('收藏标签按输入顺序合并，忽略大小写和重复井号',()=>{
  assert.deepEqual(P.mergeTags('猫 #Kiriko','＃猫 kiriko',' #overwatch '),['猫','Kiriko','overwatch']);
});
test('图像与小说分别筛选，收藏数不传给 Pixiv',()=>{
  const filters = {ai:'hide',tool:'CLIP STUDIO PAINT',language:'zh-cn',minWidth:'1000',maxWidth:'2000',ratio:'0',minSaves:'10',maxSaves:'20',minText:'500'};
  const url = type => new URL(P.searchPath({...query,filters},1,type),'https://www.pixiv.net').searchParams;
  assert.equal(url('manga').get('wlt'),'1000');
  assert.equal(url('manga').get('wgt'),'2000');
  assert.equal(url('manga').get('ratio'),'0');
  assert.equal(url('manga').get('tool'),filters.tool);
  assert.equal(url('novels').get('work_lang'),'zh-cn');
  assert.equal(url('novels').has('wlt'),false);
  assert.equal(url('novels').has('tool'),false);
  assert.equal(url('illustrations').has('work_lang'),false);
  assert.equal(url('illustrations').get('ai_type'),'1');
  assert.equal(url('illustrations').has('blt'),false);
  assert.deepEqual(P.sourceNames({kind:'all',filters}),['manga']);
  assert.deepEqual(P.sourceNames({kind:'all',filters:{language:'en'}}),['manga','novels']);
  const group={novel:{data:[{...work,textCount:500},{...work,id:'2',textCount:499},{...work,id:'3',textCount:600,aiType:2}]}};
  assert.deepEqual(ids(P.parsePage(group,new Set(),'safe','novels',filters).works),['1']);
  assert.equal(P.inRange(null,'0','10'),false);
  assert.equal(P.inRange(0,'0','10'),true);
  assert.equal(P.inRange(10,'0','10'),true);
});

test('井号标签兼容中英文输入、复制和反复提交', () => {
  for (const input of ['overwatch kiriko',' #overwatch  #kiriko ','＃overwatch， kiriko','##overwatch #kiriko']) {
    assert.equal(P.hashtags(input),'#overwatch #kiriko');
    assert.equal(P.normalize(P.hashtags(input)),'overwatch kiriko');
  }
  assert.equal(P.hashtags('#C#  #初音ミク'),'#C# #初音ミク');
  assert.equal(P.hashtags(' # ＃ '),'');
});

test('每种类型使用对应搜索参数，分级与日期同步传递', () => {
  for (const [src,param,value] of [['artworks','type','all'],['illustrations','type','illust_and_ugoira'],['manga','type','manga'],['novels','gs','0']]) {
    const u = new URL(P.searchPath({...query,mode:'r18',from:'2026-01-01',match:'s_tag'},1,src),'https://www.pixiv.net');
    assert.equal(u.searchParams.get(param),value);
    assert.equal(u.searchParams.get('mode'),'r18');
    assert.equal(u.searchParams.get('s_mode'),'s_tag');
    assert.equal(u.searchParams.get('scd'),'2026-01-01');
    assert.equal(u.pathname.split('/')[3],src);
  }
});

test('综合搜索独立翻页，同编号作品保留各自的详情和缓存',async () => {
  const cache = new Map(), calls = [];
  const get = async path => {
    const u = new URL(path,'https://www.pixiv.net');
    calls.push(u.pathname);
    if (path.startsWith('/ajax/search/artworks/')) return page([{id:'1',xRestrict:0}]);
    if (path.startsWith('/ajax/search/novels/')) return {novel:{data:[{id:u.searchParams.get('p'),xRestrict:0}],total:2}};
    return {...work,likeCount:u.pathname.includes('/novel/')?99:10};
  };
  const task = P.createSearch({...query,kind:'all'},cache,get,async()=>{});
  const first = await task.next(signal);
  assert.equal(first.length,2);
  assert.equal(task.total,3);
  await task.fill(first,signal,()=>{});
  assert.deepEqual(first.map(w=>w.likeCount),[10,99]);
  assert.equal(cache.size,2);
  assert(task.more);
  const second = await task.next(signal);
  assert.equal(second[0].key,'novel/2');
  assert(!task.more);
  assert.equal(calls.filter(s=>s.includes('/artworks/')).length,1);
  const cached = P.createSearch({...query,kind:'novels'},cache,get);
  assert.equal((await cached.next(signal))[0].likeCount,99);
});

test('某类请求失败不会吞掉其他作品，失败分类保留原页码',async()=>{
  let round=0;
  const task = P.createSearch({...query,kind:'all'},new Map(),async path => {
    if (path.includes('/artworks/')) return page([work]);
    if (!round++) throw Error('timeout');
    assert.match(path,/&p=1&/);
    return {novel:{total:1,data:[work]}};
  });
  assert.equal((await task.next(signal))[0].kind,'插画');
  assert.match(task.warning,/小说/);
  assert(task.more);
  assert.equal((await task.next(signal))[0].kind,'小说');
  assert.equal(task.warning,'');
  assert.equal(task.more,false);
});

test('多标签、特殊字符与日期编码', () => {
  const word = P.normalize(' #初音ミク,　#雨/雪  #C#  A&B');
  const u = new URL(P.searchPath({...query,word,from:'2020-01-01',to:'2026-12-01',mode:'r18'},3),'https://www.pixiv.net');
  assert.equal(word,'初音ミク 雨/雪 C# A&B');
  assert.equal(decodeURIComponent(u.pathname.split('/').pop()),word);
  assert.deepEqual(Object.fromEntries(u.searchParams),{word,mode:'r18',type:'all',order:'date_d',p:'3',lang:'zh',s_mode:'s_tag_full',scd:'2020-01-01',ecd:'2026-12-01'});
  assert.throws(()=>P.searchPath({...query,word:'..'},1));
});

test('热度、零值、缺失计数、七天缓冲和时间衰减', () => {
  const score = P.heat(work,now);
  assert.equal(score,(Math.log1p(1)+1.5*Math.log1p(2))/Math.sqrt(7));
  assert.equal(P.heat(work,now+5*86400000),score);
  assert.equal(P.heat(work,now+26*86400000),score/2);
  assert.equal(P.heat(work,now-3*86400000),score);
  assert.equal(P.heat({...work,likeCount:0,bookmarkCount:0},now),0);
  for (const v of [NaN,Infinity,null,-1,'2',undefined]) assert.equal(P.heat({...work,likeCount:v},now),null);
  assert.equal(P.heat({...work,createDate:'invalid'},now),null);
});

test('点赞和收藏独立稳定排序，未知排在零之后', () => {
  const works = [work,{...work,id:'2',likeCount:null,bookmarkCount:4},{...work,id:'3',likeCount:0},{...work,id:'4',likeCount:6,bookmarkCount:1}];
  assert.deepEqual(ids(P.rank(works,'likeCount',now)),['4','1','3','2']);
  assert.deepEqual(ids(P.rank(works,'bookmarkCount',now)),['2','1','3','4']);
  assert.deepEqual(ids(P.rank(works,'heat',now)),['4','1','3','2']);
  assert.deepEqual(ids(works),['1','2','3','4']);
});

test('仅 R-18 严格按照站点分级筛选，排除遮罩、广告、缺失分级与 R-18G', () => {
  const list = page([work,{id:'2',xRestrict:'1'},{id:'3',xRestrict:2},{id:'4',xRestrict:1,isMasked:true},{id:'5'},{id:'6',xRestrict:1,isAdContainer:true},{id:'7',xRestrict:1},{id:'7',xRestrict:1}]);
  assert.deepEqual(ids(P.parsePage(list,new Set(),'r18').works),['2','7']);
  assert.deepEqual(ids(P.parsePage(list,new Set(),'safe').works),['1']);
  assert.throws(()=>P.parsePage({},new Set(),'r18'));
});

test('跨页去重，失败重试保留页码，复用计数', async () => {
  let n = 0;
  const cache = new Map();
  const task = P.createSearch(query,cache,async path => {
    if (path.startsWith('/ajax/illust/')) return work;
    if (++n === 2) throw Error('timeout');
    return n === 1 ? page([{id:'1',xRestrict:0},{...work,id:'2'}],4) : page([{...work,id:'2'},{...work,id:'3'}],4);
  },async()=>{});
  const first = await task.next(signal);
  await task.fill(first,signal,()=>{});
  assert.equal(first[0].bookmarkCount,2);
  await assert.rejects(task.next(signal));
  assert.equal(task.page,1);
  await task.next(signal);
  assert.equal(task.more,false);
  assert.deepEqual(ids(task.works),['1','2','3']);
  const fresh = P.createSearch(query,cache,async()=>page([{id:'1',xRestrict:0}]));
  assert.equal((await fresh.next(signal))[0].likeCount,1);
});

test('停止后迟到的数据不写入', async () => {
  const c = new AbortController();
  const task = P.createSearch(query,new Map(),async()=>{c.abort();return page([work]);});
  await assert.rejects(task.next(c.signal),{name:'AbortError'});
  assert.equal(task.works.length,0);
});
test('限流立即停止并提示', async t => {
  const get = t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:429}));
  const task = P.createSearch(query,new Map(),P.request,async()=>{});
  await assert.rejects(task.fill([{id:'1'},{id:'2'}],signal,()=>{}), /频率/);
  assert.equal(get.mock.callCount(),1);
});
