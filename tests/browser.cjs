const {chromium} = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ext = path.resolve('extension');
const url = 'https://www.pixiv.net/?pixiw=1#pixiw-search';
const live = process.argv.includes('--live');
const userscript = process.argv.includes('--userscript');
const injected = process.argv.includes('--simulate') || userscript;
const executablePath = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const artwork = (id, xRestrict=1) => ({id:String(id),xRestrict,title:'示例 '+id,userId:'5',userName:'作者',tags:['風景'],createDate:'2026-12-24T12:00:00+09:00'});
const timeout = setTimeout(()=>{console.error('Browser timeout'); process.exit(2)},55000);
(async()=>{
  const context = await chromium.launchPersistentContext('',{
    executablePath,headless:true,timeout:15000,
    args:injected ? [] : ['--disable-extensions-except='+ext,'--load-extension='+ext],
    ignoreDefaultArgs: ['--disable-extensions'],viewport:{width:1366,height:900}
  });
  try {
    const p = context.pages()[0] || await context.newPage();
    p.setDefaultTimeout(9000);
    p.on('pageerror', e=>console.error(e.message.slice(0,150)));
    p.on('console', m=>{ if(m.type()==='error' && !live) console.error(m.text().slice(0,120)) });
    const called = [];
    let guest = false;
    if (!live) await p.route('**/*', async r=>{
      const u = new URL(r.request().url());
      if (u.pathname === '/') return r.fulfill({contentType:'text/html',body:'<!doctype html><html><head><script type="application/json" id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps:{isLoggedIn:!guest}}})+'</script></head><body>Pixiv</body></html>'});
      if (u.pathname === '/tags.png') return r.fulfill({path:'extension/tags.png'});
      called.push(u);
      if (u.pathname.startsWith('/ajax/search/novels/')) return r.fulfill({json:{body:{novel:{total:2,data:[{...artwork(1),title:'小说一',textCount:1689,bookmarkCount:15},artwork(9,2)]}}}});
      if (u.pathname.startsWith('/ajax/search/manga/')) return r.fulfill({json:{body:{manga:{total:1,data:[{...artwork(6),illustType:1,pageCount:8}]}}}});
      if (u.pathname.startsWith('/ajax/search/')) {
        const group = u.pathname.includes('/illustrations/') ? 'illust' : 'illustManga';
        return r.fulfill({json:{body:{[group]:{total:6,data:[artwork(1),artwork(2),artwork(3,0),artwork(4,2),{...artwork(5),isMasked:true},artwork(6)]}}}});
      }
      if (u.pathname === '/ajax/novel/1') return r.fulfill({json:{body:{id:'1',bookmarkCount:15,likeCount:3}}});
      if (u.pathname.startsWith('/ajax/illust/')) {
        const id = +u.pathname.split('/').pop();
        return r.fulfill({json:{body:{id:String(id),bookmarkCount:10-id,likeCount:id}}});
      }
      return r.abort();
    });
    if (userscript) await p.addInitScript(() => {
      window.GM_registerMenuCommand = (name,open) => {window.menu={name,open}};
      window.GM_openInTab = target => {window.opened=target};
      window.GM_getValue = (k,v) => JSON.parse(localStorage.getItem(k)) ?? v;
      window.GM_setValue = (k,v) => localStorage.setItem(k,JSON.stringify(v));
    });
    else if (injected) await p.addInitScript(() => {
      window.chrome.runtime={id:'test',getURL:s=>'/'+s};
      window.chrome.storage={local:{get:async()=>JSON.parse(localStorage.getItem('store'))||{},
        set:async delta=>localStorage.setItem('store',JSON.stringify({...JSON.parse(localStorage.getItem('store')),...delta}))}};
    });
    const script = fs.readFileSync(userscript ? 'Pixiw.user.js' : 'extension/search.js','utf8').replace("mode:'closed'","mode:'open'");
    if (userscript && !live) {
      await p.goto('https://www.pixiv.net/');
      await p.addScriptTag({content:script});
      assert.equal(await p.locator('dialog').count(),0);
      assert.equal(await p.evaluate(()=>{ window.menu.open(); return window.opened }),url);
    }
    const load = async ()=>{
      await p.goto(url,{waitUntil:'domcontentloaded',timeout:24000});
      if (injected) await p.addScriptTag({content:script});
      await p.locator('html > dialog[open]').waitFor();
    };
    await load();
    console.log('Mounted',p.url(),context.serviceWorkers().length);
    await p.waitForTimeout(650);
    if (!injected) await p.screenshot({path:'preview.png'});
    if (injected && live && process.argv.includes('--efficiency')) {
      const traffic = [];
      p.on('request',r=>{
        const u = new URL(r.url());
        if (/^\/ajax\/(search\/|novel\/\d+|illust\/\d+)/.test(u.pathname)) traffic.push(u);
      });
      await p.click('[data-kind=novels]');
      await p.click('[data-sort=bookmarkCount]');
      await p.selectOption('#plan','3');
      await p.fill('#capacity','10');
      await p.fill('#word','オリジナル');
      const start = Date.now();
      await p.press('#word','Enter');
      await p.locator('#stop').waitFor({state:'hidden',timeout:25000});
      const elapsed = Date.now()-start;
      const lists=traffic.filter(u=>u.pathname.includes('/search/novels/'));
      const details=traffic.filter(u=>u.pathname.startsWith('/ajax/novel/'));
      console.log('Live 3 pages',await p.innerText('#status'),{lists:lists.length,details:details.length,elapsed});
      assert.equal(lists.length,3);
      assert.equal(details.length,0);
      assert.equal(await p.locator('article').count(),10);
      await p.click('#back');
      await p.click('[data-kind=all]');
      await p.selectOption('#plan','1');
      await p.fill('#word','風景');
      await p.fill('#capacity','4');
      await p.press('#word','Enter');
      await p.locator('#stop').waitFor({state:'hidden',timeout:20000});
      console.log('Live smart candidates',await p.innerText('#status'),await p.locator('.picked').allTextContents());
      assert((await p.locator('.picked').count())>0);
      return;
    }
    if (injected && live) {
      await p.click('[data-sort=date]');
      await p.fill('#word','オリジナル');
      assert.equal(await p.inputValue('#word'),'#オリジナル');
      await p.press('#word','Enter');
      await p.locator('#stop').waitFor({state:'hidden'});
      assert(await p.locator('a[href*="/novel/show.php"]').count());
      assert(await p.locator('a[href*="/artworks/"]').count());
      for (const [type,label] of [['illustrations','插画'],['manga','漫画'],['novels','小说']]) {
        const req = p.waitForResponse(r=>r.url().includes('/ajax/search/'+type+'/'));
        await p.click('[data-kind='+type+']');
        assert.equal((await req).status(),200);
        await p.locator('#stop').waitFor({state:'hidden'});
        const badges = await p.locator('.pages').allTextContents();
        assert(badges.length && badges.every(t=>t.startsWith(label)),type+' did not load');
        console.log(type,badges.length);
      }
      const response = p.waitForResponse(r=>r.url().includes('/ajax/novel/'));
      await p.click('[data-sort=likeCount]');
      const data = (await (await response).json()).body;
      assert(Number.isInteger(data?.likeCount) && Number.isInteger(data?.bookmarkCount));
      await p.click('#stop');
      console.log('Live novel detail OK');
      await p.click('[data-sort=date]');
      await p.fill('#capacity','10');
      await p.click('#filter');
      await p.selectOption('#language','zh-cn');
      await p.selectOption('#ai','hide');
      await p.fill('#minText','100');
      const loadFiltered = p.waitForResponse(r=>r.url().includes('/ajax/search/novels/') && r.url().includes('work_lang=zh-cn'));
      await p.click('#applyFilters');
      const json = await (await loadFiltered).json();
      assert(json.body.novel.data.some(w=>w.language==='zh-cn'));
      await p.locator('#stop').waitFor({state:'hidden'});
      const visible = await p.locator('.pages').allTextContents();
      assert(visible.length > 0 && visible.length <= 10 && visible.every(t=>Number(t.replace(/\D/g,'')) >= 100));
      console.log('Live language, length and capacity OK',visible.length);
      return;
    }
    if (!injected || live) {
      await p.keyboard.type('landscape');
      const result = p.waitForResponse(r=>r.url().includes('/ajax/search/artworks/'));
      await p.keyboard.press('Enter');
      const response = await result;
      console.log('Pixiv search', response.status(),(await response.json()).body?.illustManga?.data?.length);
      if(live) {
        const detail = await p.waitForResponse(r=>r.url().includes('/ajax/illust/'));
        const data = (await detail.json()).body;
        assert(Number.isInteger(data?.likeCount) && Number.isInteger(data?.bookmarkCount));
        console.log('Live detail OK');
      }
      return;
    }
    assert.equal(await p.inputValue('#capacity'),'78');
    await p.fill('#capacity','2');
    await p.click('#addTag');
    await p.fill('#favoriteInput','overwatch #kiriko #Kiriko');
    await p.press('#favoriteInput','Enter');
    assert.equal(await p.locator('#saved span').count(),2);
    await p.goto('about:blank');
    await load();
    assert.equal(await p.inputValue('#capacity'),'2');
    await p.fill('#word','art');
    await p.click('#saved span:first-child button:first-child');
    await p.click('#saved span:last-child button:first-child');
    await p.click('#saved span:first-child button:first-child');
    assert.equal(await p.inputValue('#word'),'#art #overwatch #kiriko');
    assert.equal(called.length,0);
    await p.click('#saved span:last-child button:last-child');
    assert.equal(await p.locator('#saved span').count(),1);
    await p.fill('#word','');
    await p.locator('#mode').selectOption('r18');
    await p.click('[data-kind=illustrations]');
    await p.locator('#word').pressSequentially('overwatch kiriko');
    assert.equal(await p.inputValue('#word'),'#overwatch #kiriko');
    await p.locator('#word').press('Enter');
    await p.locator('#stop').waitFor({state:'hidden'});
    assert.equal(called[0].searchParams.get('mode'),'r18');
    assert.equal(called[0].searchParams.get('word'),'overwatch kiriko');
    assert.deepEqual(called.slice(1).map(u=>u.pathname),['/ajax/illust/1','/ajax/illust/2']);
    assert.equal(await p.locator('article').count(),2);
    await p.click('#more');
    await p.locator('#stop').waitFor({state:'hidden'});
    assert.deepEqual(called.slice(1).map(u=>u.pathname),['/ajax/illust/1','/ajax/illust/2','/ajax/illust/6']);
    await p.click('[data-sort=likeCount]');
    assert.equal(await p.locator('.art strong').first().textContent(),'示例 6');
    await p.click('[data-sort=bookmarkCount]');
    assert.equal(await p.locator('.art strong').first().textContent(),'示例 1');
    await p.fill('#capacity','78');
    await p.click('[data-kind=all]');
    await p.locator('#stop').waitFor({state:'hidden'});
    assert.equal(await p.locator('article').count(),4);
    assert.equal(await p.locator('.art').first().getAttribute('href'),'https://www.pixiv.net/novel/show.php?id=1');
    assert.equal(await p.locator('.pages').first().textContent(),'小说 · 1,689 字');
    await p.click('[data-kind=manga]');
    await p.locator('#stop').waitFor({state:'hidden'});
    assert.equal(await p.locator('.pages').first().textContent(),'漫画 · 8 P');
    await p.click('[data-kind=novels]');
    await p.locator('#stop').waitFor({state:'hidden'});
    assert.equal(await p.locator('article').count(),1);
    assert.equal(await p.locator('.art strong').first().textContent(),'小说一');
    assert.equal(called.filter(u=>u.pathname.startsWith('/ajax/novel/')).length,0);
    assert.match(await p.innerText('#status'),/排序就绪 1 \/ 1/);
    await p.click('[data-sort=heat]');
    await p.locator('#stop').waitFor({state:'hidden'});
    assert.equal(called.filter(u=>u.pathname.startsWith('/ajax/novel/')).length,1);
    await p.click('[data-sort=bookmarkCount]');
    assert.equal(await p.inputValue('#word'),'#overwatch #kiriko');
    assert(called.filter(u=>u.pathname.startsWith('/ajax/search/')).every(u=>u.searchParams.get('mode')==='r18'));
    await p.click('#filter');
    assert.equal(await p.isVisible('#textBox'),true);
    assert.equal(await p.isVisible('#imageOptions'),false);
    await p.selectOption('#type','manga');
    await p.selectOption('#language','en');
    await p.selectOption('#ai','hide');
    await p.selectOption('#scope','s_tc');
    await p.selectOption('#ratio','0');
    await p.selectOption('#period','7');
    await p.fill('#tool','Photoshop');
    await p.fill('#minSaves','6');
    await p.fill('#maxSaves','3');
    await p.click('#applyFilters');
    assert(await p.isVisible('#filterError'));
    await p.fill('#maxSaves','16');
    if (userscript) await p.screenshot({path:'filters-preview.png'});
    const selected = p.waitForRequest(r=>r.url().includes('/ajax/search/manga/'));
    await p.click('#applyFilters');
    const params = new URL((await selected).url()).searchParams;
    await p.locator('#stop').waitFor({state:'hidden'});
    for (const [key,val] of Object.entries({work_lang:'en',ai_type:'1',s_mode:'s_tc',ratio:'0',tool:'Photoshop',mode:'r18'})) {
      assert.equal(params.get(key),val,key);
    }
    assert(params.get('scd') && params.get('ecd'));
    assert.equal(params.has('blt'),false);
    assert.equal(await p.locator('article').count(),0);
    await p.click('#filter');
    await p.click('#reset');
    await p.selectOption('#rating','r18');
    await p.check('#bundle');
    await p.click('#applyFilters');
    await p.locator('#stop').waitFor({state:'hidden'});
    assert.equal(await p.locator('article').count(),1);
    await p.click('#expandAuthors');
    assert.equal(await p.locator('article').count(),4);
    const requests = called.length;
    await p.click('#back');
    await p.setViewportSize({width:390,height:844});
    assert.equal(await p.locator('#app').evaluate(app=>app.scrollWidth<=app.clientWidth),true);
    await p.click('#filter');
    assert(await p.locator('.fields').evaluate(el=>el.scrollWidth<=el.clientWidth));
    await p.click('#cancelFilters');
    await p.click('#help');
    await p.click('#close');
    guest = true;
    await p.goto('about:blank');
    await load();
    await p.locator('#mode').selectOption('r18');
    await p.locator('#word').fill('風景');
    await p.locator('#word').press('Enter');
    assert.match(await p.locator('#validation').innerText(),/先登录/);
    assert.equal(called.length,requests);
    console.log('UI tests passed');
  } finally {await context.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>clearTimeout(timeout));
