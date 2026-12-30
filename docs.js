/* =====================================================================
   檔案下載區：主持人頁（下載、情境捷徑）與後台（上傳、排序、換新版）共用
   檔案放在私有空間 docs；下載時才產生 2 分鐘有效的連結
   ===================================================================== */
let DOCS = { cats: [], docs: [] };
const DOC_LINKS = { apply: '申請案', register: '研究計畫登錄', expense: '經費申請與核銷', interim: '期中報告', extend: '展延申請', final: '成果報告' };
const DOC_MIME = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', odt: 'application/vnd.oasis.opendocument.text', zip: 'application/zip' };
const DOC_OK = /\.(pdf|docx?|pptx?|xlsx?|odt|zip)$/i;

async function loadDocs() {
  const { data, error } = await sb.rpc('docs_list');
  DOCS = error || !data ? { cats: [], docs: [] } : data;
  return DOCS;
}
function docType(name) {
  const e = String(name || '').split('.').pop().toLowerCase();
  if (e === 'pdf') return { t: 'PDF', c: 'pdf' };
  if (/^docx?$|^odt$/.test(e)) return { t: 'Word', c: 'word' };
  if (/^pptx?$/.test(e)) return { t: 'PPT', c: 'ppt' };
  if (/^xlsx?$/.test(e)) return { t: 'Excel', c: 'xls' };
  return { t: e.toUpperCase() || '檔案', c: 'other' };
}
const docRecent = (d) => Date.now() - new Date(d.updated_at).getTime() < 30 * 864e5;
// 剛上線時全部都是 30 天內上傳，標「新」沒有意義；只有少數檔案更新時才標示
const docIsNew = (d) => { const vis = DOCS.docs.filter(x => !x.hidden); return docRecent(d) && vis.filter(docRecent).length <= vis.length / 2; };
const docDate = (s) => { const d = new Date(s); return `${d.getFullYear() - 1911}/${d.getMonth() + 1}/${d.getDate()}`; };
function docDownloadName(d) {
  const ext = String(d.file_name).split('.').pop();
  return /[\\/:*?"<>|]/.test(d.title) ? d.file_name : `${d.title}.${ext}`;
}
async function downloadDoc(id) {
  const d = DOCS.docs.find(x => String(x.id) === String(id)); if (!d) return toast('找不到這個檔案，請重新整理頁面');
  const { data, error } = await sb.storage.from('docs').createSignedUrl(d.storage_path, 120, { download: docDownloadName(d) });
  if (error) return toast(errText(error));
  location.href = data.signedUrl;
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-doc]'); if (b) { e.preventDefault(); downloadDoc(b.dataset.doc); } });

// 情境捷徑：例如「上傳期中報告」旁邊顯示「期中報告格式」
function docLinks(key) {
  const list = DOCS.docs.filter(d => !d.hidden && (d.links || []).includes(key));
  if (!list.length) return '';
  return `<div class="doclinks"><span>相關文件</span>${list.map(d => `<button type="button" class="doclink" data-doc="${d.id}"><i class="ft ${docType(d.file_name).c}">${docType(d.file_name).t}</i>${esc(d.title)}</button>`).join('')}</div>`;
}

// 主持人頁的「檔案下載」卡片
function docsCard() {
  const groups = DOCS.cats.map(c => ({ c, list: DOCS.docs.filter(d => d.category_id === c.id && !d.hidden) })).filter(g => g.list.length);
  if (!groups.length) return '';
  let closed = false; try { closed = localStorage.getItem('tpq-docs-closed') === '1'; } catch (_) {}
  const nNew = DOCS.docs.filter(d => !d.hidden && docIsNew(d)).length;
  return `<details class="card docs" id="docsCard" ${closed ? '' : 'open'}>
    <summary><h2>檔案下載</h2><span class="hint">表單範本、辦法與操作說明${nNew ? `・<b class="newtag">${nNew} 個 30 天內更新</b>` : ''}</span></summary>
    <div class="dgrid">${groups.map(g => `<section><h3>${esc(g.c.name)}</h3><ul>${g.list.map(d => `<li>
      <button type="button" class="dfile" data-doc="${d.id}"><i class="ft ${docType(d.file_name).c}">${docType(d.file_name).t}</i><span><b>${esc(d.title)}</b>${docIsNew(d) ? '<em class="newtag">新</em>' : ''}
      <small>${d.note ? esc(d.note) + '・' : ''}${fileSize(d.size_bytes)}・${docDate(d.updated_at)} 更新</small></span></button></li>`).join('')}</ul></section>`).join('')}</div>
  </details>`;
}
function bindDocsCard() {
  const el = document.getElementById('docsCard'); if (!el) return;
  el.addEventListener('toggle', () => { try { localStorage.setItem('tpq-docs-closed', el.open ? '0' : '1'); } catch (_) {} });
}

/* ---------------- 後台：檔案下載管理 ---------------- */
function docGuess(fileName) {
  const base = fileName.replace(/\.[^.]+$/, '');
  const title = base.replace(/^\d+[_\-.\s]+/, '').replace(/[_\-\s]*\d{7,8}$/, '').replace(/[_\s]+$/, '').replace(/_/g, ' ').trim() || base;
  const rules = [[/操作|指南|流程/, '操作說明'], [/申請書|審查/, '申請與審查'], [/經費|簽收|計時|核銷|費用/, '經費使用與核銷'], [/期中|展延/, '期中與展延'], [/成果|競賽/, '成果與競賽']];
  const hit = rules.find(([re]) => re.test(base));
  const cat = (hit && DOCS.cats.find(c => c.name === hit[1])) || DOCS.cats[0];
  const links = [];
  if (/申請書|審查要點/.test(base)) links.push('apply');
  if (/研究計畫登錄/.test(base)) links.push('register');
  if (/經費|簽收|計時|費用|核銷/.test(base)) links.push('expense');
  if (/期中/.test(base)) links.push('interim');
  if (/展延/.test(base)) links.push('extend');
  if (/成果|競賽/.test(base)) links.push('final');
  const n = /^(\d+)/.exec(base);
  return { title, category_id: cat ? cat.id : null, links, order: n ? +n[1] : 999 };
}
async function docUpload(file) {
  if (!DOC_OK.test(file.name)) throw new Error(`「${file.name}」格式不支援，請用 PDF、Word、PowerPoint、Excel 或 ZIP`);
  if (file.size > 30 * 1024 * 1024) throw new Error(`「${file.name}」超過 30 MB`);
  const ext = file.name.split('.').pop().toLowerCase();
  const path = `${crypto.randomUUID()}.${ext}`;
  const mime = file.type || DOC_MIME[ext] || 'application/octet-stream';
  const { error } = await sb.storage.from('docs').upload(path, file, { contentType: mime, upsert: false });
  if (error) throw new Error(/mime|type/i.test(error.message) ? `「${file.name}」格式不支援` : errText(error));
  return { storage_path: path, file_name: file.name, mime, size_bytes: file.size };
}
const linkBoxes = (sel = []) => `<div class="radios" style="flex-wrap:wrap">${Object.entries(DOC_LINKS).map(([k, v]) => `<label><input type="checkbox" name="lk" value="${k}" ${sel.includes(k) ? 'checked' : ''}>${v}</label>`).join('')}</div>`;
const catOptions = (sel) => DOCS.cats.map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('');

async function loadDocsAdmin() {
  const v = $('#v-docs'); v.innerHTML = '<div class="loading">載入中…</div>';
  await loadDocs();
  const mgr = canManage();
  const total = DOCS.docs.length, hid = DOCS.docs.filter(d => d.hidden).length;
  v.innerHTML = `<div class="card" style="margin-bottom:16px">
      <div class="row" style="align-items:center"><div style="flex:1;min-width:240px"><h2 style="margin:0;font-size:18px">主持人檔案下載</h2>
      <p class="hint" style="margin:4px 0 0">主持人登入後在「我的計畫」最上方看得到；共 ${total} 個檔案${hid ? `，其中 ${hid} 個隱藏中` : ''}。換新版時連結不變，主持人永遠下載到最新版。</p></div>
      ${mgr ? `<button class="btn" id="dBatch">批次上傳</button><button class="btn ghost" id="dNew">新增單一檔案</button><button class="btn ghost" id="dCat">新增類別</button>` : ''}</div></div>
    ${DOCS.cats.map((c, ci) => { const list = DOCS.docs.filter(d => d.category_id === c.id); return `<div class="card dcat" style="margin-bottom:14px" data-cat="${c.id}">
      <div class="row" style="align-items:center;margin-bottom:8px"><h3 style="margin:0;font-size:16px;flex:1">${esc(c.name)} <span class="muted" style="font-weight:400;font-size:13px">${list.length} 個檔案</span></h3>
      ${mgr ? `<button class="btn small ghost" data-cup="${ci}" ${ci ? '' : 'disabled'} aria-label="類別上移">↑</button><button class="btn small ghost" data-cdown="${ci}" ${ci < DOCS.cats.length - 1 ? '' : 'disabled'} aria-label="類別下移">↓</button>
        <button class="btn small ghost" data-cren="${c.id}">改名</button><button class="btn small ghost danger" data-cdel="${c.id}">刪除類別</button>` : ''}</div>
      ${list.length ? `<ul class="files">${list.map((d, i) => `<li data-id="${d.id}">
        ${mgr ? `<span style="display:flex;flex-direction:column;gap:2px"><button class="linkbtn" data-up="${d.id}" ${i ? '' : 'disabled'} aria-label="上移">▲</button><button class="linkbtn" data-down="${d.id}" ${i < list.length - 1 ? '' : 'disabled'} aria-label="下移">▼</button></span>` : ''}
        <i class="ft ${docType(d.file_name).c}">${docType(d.file_name).t}</i>
        <span style="flex:1;min-width:220px"><b>${esc(d.title)}</b> ${d.hidden ? '<span class="pill mute">隱藏中</span>' : ''} ${docRecent(d) ? '<span class="pill warn">30 天內更新</span>' : ''}<br>
          <span class="fm">${esc(d.file_name)}・${fileSize(d.size_bytes)}・第 ${d.version} 版・${docDate(d.updated_at)} 更新${d.note ? '・' + esc(d.note) : ''}</span>
          ${(d.links || []).length ? `<br><span class="fm">捷徑：${d.links.map(k => DOC_LINKS[k]).join('、')}</span>` : ''}</span>
        <span class="fa"><button class="btn small ghost" data-doc="${d.id}">下載</button>
        ${mgr ? `<button class="btn small ghost" data-edit="${d.id}">編輯</button><button class="btn small ghost" data-rep="${d.id}">換新版</button><button class="btn small ghost danger" data-del="${d.id}">刪除</button>` : ''}</span></li>`).join('')}</ul>`
        : '<p class="muted" style="margin:0">這個類別還沒有檔案。</p>'}</div>`; }).join('')}
    <input type="file" id="dRepFile" hidden accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.odt,.zip">`;
  if (!mgr) return;
  $('#dBatch').onclick = docBatchDialog;
  $('#dNew').onclick = () => docEditDialog(null);
  $('#dCat').onclick = () => docCatDialog(null);
  v.onclick = async (e) => {
    const t = e.target.closest('button'); if (!t || t.dataset.doc) return;
    const ds = t.dataset;
    if (ds.edit) return docEditDialog(DOCS.docs.find(d => String(d.id) === ds.edit));
    if (ds.cren) return docCatDialog(DOCS.cats.find(c => String(c.id) === ds.cren));
    if (ds.cdel) {
      const c = DOCS.cats.find(x => String(x.id) === ds.cdel);
      if (!confirm(`要刪除類別「${c.name}」嗎？`)) return;
      const { error } = await sb.rpc('doc_cat_delete', { p_id: c.id }); if (error) return toast(errText(error), 5000);
      toast('已刪除類別'); return loadDocsAdmin();
    }
    if (ds.cup || ds.cdown) {
      const ids = DOCS.cats.map(c => c.id), i = +(ds.cup || ds.cdown), j = ds.cup ? i - 1 : i + 1;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      const { error } = await sb.rpc('doc_cat_reorder', { p_ids: ids }); if (error) return toast(errText(error));
      return loadDocsAdmin();
    }
    if (ds.up || ds.down) {
      const d = DOCS.docs.find(x => String(x.id) === (ds.up || ds.down));
      const ids = DOCS.docs.filter(x => x.category_id === d.category_id).map(x => x.id), i = ids.indexOf(d.id), j = ds.up ? i - 1 : i + 1;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      const { error } = await sb.rpc('doc_reorder', { p_ids: ids }); if (error) return toast(errText(error));
      return loadDocsAdmin();
    }
    if (ds.del) {
      const d = DOCS.docs.find(x => String(x.id) === ds.del);
      if (!confirm(`要刪除「${d.title}」嗎？主持人將無法再下載，檔案也會一起刪除，無法復原。`)) return;
      const { data: path, error } = await sb.rpc('doc_delete', { p_id: d.id }); if (error) return toast(errText(error));
      await sb.storage.from('docs').remove([path]);
      toast('已刪除'); return loadDocsAdmin();
    }
    if (ds.rep) {
      const d = DOCS.docs.find(x => String(x.id) === ds.rep), fi = $('#dRepFile');
      fi.value = '';
      fi.onchange = async () => {
        const f = fi.files[0]; if (!f) return;
        if (!confirm(`用「${f.name}」取代「${d.title}」目前的檔案嗎？\n主持人之後下載到的會是新檔案，連結不變。`)) return;
        t.disabled = true; t.textContent = '上傳中…';
        try {
          const up = await docUpload(f);
          const { data: r, error } = await sb.rpc('doc_save', { p: Object.assign({ id: d.id }, up) });
          if (error) { await sb.storage.from('docs').remove([up.storage_path]); throw new Error(errText(error)); }
          if (r && r.old_path) await sb.storage.from('docs').remove([r.old_path]);
          toast(`已更新為第 ${d.version + 1} 版`); loadDocsAdmin();
        } catch (x) { toast(x.message, 5000); t.disabled = false; t.textContent = '換新版'; }
      };
      fi.click();
    }
  };
}

function docEditDialog(d) {
  const isNew = !d;
  const dlg = openDialog(`<h3>${isNew ? '新增下載檔案' : '編輯下載檔案'}</h3>
    <form id="df" novalidate>
      ${isNew ? '<label for="dfile">檔案</label><input id="dfile" type="file" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.odt,.zip">' : `<p class="hint" style="margin:0 0 4px">目前檔案：${esc(d.file_name)}（第 ${d.version} 版）。要換檔請用「換新版」。</p>`}
      <label for="dcat">類別</label><select id="dcat">${catOptions(d ? d.category_id : DOCS.cats[0] && DOCS.cats[0].id)}</select>
      <label for="dtitle">主持人看到的名稱</label><input id="dtitle" maxlength="100" value="${esc(d ? d.title : '')}">
      <label for="dnote">補充說明（選填，例如「每年申請必附」）</label><input id="dnote" maxlength="200" value="${esc(d && d.note ? d.note : '')}">
      <label>也顯示在主持人頁的這些位置旁邊（選填）</label>${linkBoxes(d ? d.links : [])}
      <label class="chk"><input type="checkbox" id="dhid" ${d && d.hidden ? 'checked' : ''}> 先隱藏，主持人暫時看不到</label>
      <div class="err" id="derr" role="alert"></div>
      <div class="acts"><button type="button" class="btn ghost" id="dcan">取消</button><button class="btn" id="dok">${isNew ? '上傳' : '儲存'}</button></div></form>`);
  $('#dcan', dlg).onclick = dlg.close;
  if (isNew) $('#dfile', dlg).onchange = (e) => { const f = e.target.files[0]; if (!f) return; const g = docGuess(f.name); if (!$('#dtitle', dlg).value) $('#dtitle', dlg).value = g.title; if (g.category_id) $('#dcat', dlg).value = g.category_id; $$('input[name=lk]', dlg).forEach(c => c.checked = g.links.includes(c.value)); };
  $('#df', dlg).onsubmit = async (e) => {
    e.preventDefault();
    const p = { category_id: +$('#dcat', dlg).value, title: $('#dtitle', dlg).value.trim(), note: $('#dnote', dlg).value.trim(),
      links: $$('input[name=lk]:checked', dlg).map(c => c.value), hidden: $('#dhid', dlg).checked };
    if (!p.title) return $('#derr', dlg).textContent = '請填寫名稱';
    if (!p.category_id) return $('#derr', dlg).textContent = '請先新增類別';
    const b = $('#dok', dlg); b.disabled = true; b.textContent = '處理中…';
    try {
      if (isNew) {
        const f = $('#dfile', dlg).files[0]; if (!f) throw new Error('請選擇檔案');
        const up = await docUpload(f);
        const { error } = await sb.rpc('doc_save', { p: Object.assign(p, up) });
        if (error) { await sb.storage.from('docs').remove([up.storage_path]); throw new Error(errText(error)); }
      } else {
        const { error } = await sb.rpc('doc_save', { p: Object.assign(p, { id: d.id }) }); if (error) throw new Error(errText(error));
      }
      dlg.close(); toast(isNew ? '已上傳' : '已儲存'); loadDocsAdmin();
    } catch (x) { $('#derr', dlg).textContent = x.message; b.disabled = false; b.textContent = isNew ? '上傳' : '儲存'; }
  };
}

function docCatDialog(c) {
  const dlg = openDialog(`<h3>${c ? '類別改名' : '新增類別'}</h3><form id="cf"><label for="cn">類別名稱</label><input id="cn" maxlength="30" value="${esc(c ? c.name : '')}">
    <div class="err" id="cer" role="alert"></div><div class="acts"><button type="button" class="btn ghost" id="cc">取消</button><button class="btn">儲存</button></div></form>`);
  $('#cc', dlg).onclick = dlg.close;
  $('#cf', dlg).onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await sb.rpc('doc_cat_save', { p_id: c ? c.id : null, p_name: $('#cn', dlg).value.trim() });
    if (error) return $('#cer', dlg).textContent = errText(error);
    dlg.close(); toast('已儲存'); loadDocsAdmin();
  };
}

// 批次上傳：一次選多個檔案，系統依檔名猜類別、名稱與捷徑，確認後一起上傳
function docBatchDialog() {
  const dlg = openDialog(`<h3>批次上傳</h3>
    <p class="hint" style="margin:0">一次選好所有檔案（可按住 Ctrl 多選）。系統會依檔名自動帶入類別、名稱與捷徑，檔名開頭的數字會當作排序。上傳前都可以修改。</p>
    <input id="bf" type="file" multiple accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.odt,.zip" style="margin-top:12px">
    <div id="bl" style="margin-top:12px"></div>
    <div class="err" id="ber" role="alert"></div>
    <div class="acts"><button type="button" class="btn ghost" id="bc">取消</button><button class="btn" id="bok" disabled>上傳</button></div>`, { wide: true });
  let rows = [];
  $('#bc', dlg).onclick = dlg.close;
  $('#bf', dlg).onchange = (e) => {
    rows = [...e.target.files].map(f => Object.assign({ f }, docGuess(f.name))).sort((a, b) => a.order - b.order || a.f.name.localeCompare(b.f.name, 'zh-Hant'));
    $('#bl', dlg).innerHTML = rows.length ? `<div class="tw" style="box-shadow:none;border:1px solid var(--line);max-height:50vh"><table><thead><tr><th>檔案</th><th>類別</th><th>主持人看到的名稱</th><th>捷徑</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr><td style="font-size:13px;word-break:break-all"><i class="ft ${docType(r.f.name).c}">${docType(r.f.name).t}</i> ${esc(r.f.name)}<br><span class="fm">${fileSize(r.f.size)}</span>${DOC_OK.test(r.f.name) ? '' : '<br><span class="pill bad">格式不支援</span>'}</td>
        <td><select data-bc="${i}">${catOptions(r.category_id)}</select></td><td><input data-bt="${i}" maxlength="100" value="${esc(r.title)}"></td>
        <td style="font-size:12.5px">${r.links.map(k => DOC_LINKS[k]).join('、') || '—'}</td></tr>`).join('')}</tbody></table></div>
      <p class="hint">捷徑之後可以在每個檔案的「編輯」裡調整。</p>` : '';
    $('#bok', dlg).disabled = !rows.length;
  };
  $('#bok', dlg).onclick = async () => {
    $('#ber', dlg).textContent = '';
    rows.forEach((r, i) => { r.category_id = +$(`[data-bc="${i}"]`, dlg).value; r.title = $(`[data-bt="${i}"]`, dlg).value.trim(); });
    const bad = rows.find(r => !r.title || !DOC_OK.test(r.f.name) || r.f.size > 30 * 1024 * 1024);
    if (bad) return $('#ber', dlg).textContent = `「${bad.f.name}」${!bad.title ? '沒有名稱' : bad.f.size > 30 * 1024 * 1024 ? '超過 30 MB' : '格式不支援'}`;
    const b = $('#bok', dlg); b.disabled = true;
    let okN = 0; const fails = [];
    for (const [i, r] of rows.entries()) {
      b.textContent = `上傳中 ${i + 1}／${rows.length}…`;
      try {
        const up = await docUpload(r.f);
        const { error } = await sb.rpc('doc_save', { p: Object.assign({ category_id: r.category_id, title: r.title, links: r.links }, up) });
        if (error) { await sb.storage.from('docs').remove([up.storage_path]); throw new Error(errText(error)); }
        okN++;
      } catch (x) { fails.push(`${r.f.name}：${x.message}`); }
    }
    if (fails.length) { $('#ber', dlg).innerHTML = `已上傳 ${okN} 個，${fails.length} 個失敗：<br>${fails.map(esc).join('<br>')}`; b.textContent = '完成'; b.disabled = false; b.onclick = () => { dlg.close(); loadDocsAdmin(); }; return; }
    dlg.close(); toast(`已上傳 ${okN} 個檔案`); loadDocsAdmin();
  };
}
