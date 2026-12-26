import {readFileSync,writeFileSync,copyFileSync} from 'node:fs';
const read = file => readFileSync('src/' + file,'utf8').replace(/\r\n/g,'\n');
const body = read('index.html').split('<body>')[1].split('</body>')[0];
const css = read('style.css');
const header = `// ==UserScript==
// @name         Pixiw · Pixiv 标签搜索
// @namespace    local.pixiw.pixiv
// @version      1.0.0
// @description  使用当前 Pixiv 登录状态搜索标签，在已加载的作品中按热度、点赞和收藏排序。
// @match        https://www.pixiv.net/*
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-end
// @sandbox      DOM
// @noframes
// ==/UserScript==
`;
const menu = `if (typeof GM_registerMenuCommand === 'function') {
    GM_registerMenuCommand('打开 Pixiw 搜索', () => {
      GM_openInTab('https://www.pixiv.net/?pixiw=1#pixiw-search', { active: true, insert: true });
    });
  }`;
function build(userscript) {
  const assetURL = userscript
    ? JSON.stringify('data:image/webp;base64,' + readFileSync('src/tags.webp').toString('base64'))
    : "chrome.runtime.getURL('tags.png')";
  return (userscript ? header : '') + `(() => {
  'use strict';
  ${userscript ? menu + '\n  ' : ''}if (location.hash !== '#pixiw-search' && new URL(location.href).searchParams.get('pixiw') !== '1') return;
  if (document.querySelector('html > dialog[data-pixiw]')) return;
  ${read('core.js')}
  ${read('controls.js')}
  ${read('ui.js')}
  const host = document.createElement('dialog');
  host.dataset.pixiw = '';
  host.style.cssText = 'all:initial!important;display:block!important;position:fixed!important;inset:0!important;width:100vw!important;height:100dvh!important;overflow:auto!important;overscroll-behavior:contain!important;background:white!important;';
  const container = document.createElement('div');
  host.append(container);
  const root = container.attachShadow({mode:'closed'});
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(${JSON.stringify(css)}.replace('url(tags.png)', 'url(' + artworkURL() + ')'));
  root.adoptedStyleSheets = [sheet];
  const template = document.createElement('template');
  template.innerHTML = ${JSON.stringify(body)};
  root.append(template.content);
  document.documentElement.append(host);
  host.addEventListener('cancel', e => e.preventDefault());
  host.showModal();
  start(root,true);

  function artworkURL() { return ${assetURL}; }
})();`;
}
writeFileSync('extension/search.js',build(false));
writeFileSync('Pixiw.user.js',build(true));
for (const asset of ['tags.png','icon.png']) copyFileSync('src/' + asset, 'extension/' + asset);
