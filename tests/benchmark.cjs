// Offline benchmark of detail scheduling only. Both versions see identical data.
const {setTimeout:wait} = require('node:timers/promises');
const {performance} = require('node:perf_hooks');
const P = require('../src/core.js');
const n = 10, latency = 180;

async function measure(novel, legacy) {
  let calls = 0;
  const works = Array.from({length:n}, (_,i) => ({
    id:String(i+1), key:(novel?'novel/':'illust/')+(i+1), createDate:'2026-01-01',
    bookmarkCount:novel ? i*8 : null, likeCount:null
  }));
  const get = async path => {
    calls++;
    await wait(latency);
    const id = path.split('/').pop().split('?')[0];
    return {id,likeCount:Number(id)*3,bookmarkCount:(Number(id)-1)*8};
  };
  const start = performance.now();
  if (legacy) {
    for (const w of works.filter(w=>!P.complete(w))) {
      await wait(420);
      Object.assign(w,await get('/ajax/'+w.key+'?lang=zh'));
    }
  } else {
    const task = P.createSearch({},new Map(),get);
    await task.fill(works,new AbortController().signal,()=>{},n,novel?'bookmarkCount':'heat');
  }
  return {case:novel?'小说按收藏':'插画按热度', version:legacy?'串行基线':'v1.0', calls, ms:Math.round(performance.now()-start)};
}
console.log('Local simulation: '+n+' works, '+latency+' ms per response, no network or DOM');
Promise.all([measure(false,true),measure(false,false),measure(true,true),measure(true,false)]).then(console.table);
