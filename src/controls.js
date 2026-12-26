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
