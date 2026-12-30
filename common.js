/* 全院教學改進計畫系統（新版）共用程式
   連線設定：Supabase 專案網址與「可公開金鑰」（publishable key，本來就設計成放在網頁上，資料安全由資料庫權限規則保護） */
const TPQ = {
  url: 'https://tgjbjadctjxbqqttxizr.supabase.co',
  key: 'sb_publishable_AHEQc0G1aX_zECBJjERLfg_mroDQRWp',
  domain: { staff: 'staff.tpq.local', pi: 'pi.tpq.local' },
};
const sb = supabase.createClient(TPQ.url, TPQ.key, { auth: { persistSession: true, storageKey: 'tpq-auth' } });

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loginEmail = (kind, emp) => `${String(emp).trim().toLowerCase()}@${TPQ.domain[kind]}`;
const ROLE_NAME = { sysadmin: '系統管理者', officer: '承辦人', supervisor: '主管' };

function toast(msg, ms = 3200) {
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}

// 把資料庫或登入服務的錯誤轉成看得懂的中文
function errText(e) {
  const m = (e && (e.message || e.error_description || e.error)) || String(e || '');
  if (/Invalid login credentials/i.test(m)) return '員工代號或密碼錯誤';
  if (/Email not confirmed/i.test(m)) return '帳號尚未啟用，請洽教學部';
  if (/rate limit|too many/i.test(m)) return '嘗試次數過多，請稍後再試';
  if (/row-level security|permission denied/i.test(m)) return '權限不足';
  if (/Failed to fetch|NetworkError/i.test(m)) return '無法連線，請確認網路後再試';
  if (/check constraint.*start_before_end/i.test(m)) return '執行起日不可晚於執行迄日';
  if (/check constraint/i.test(m)) return '日期格式錯誤，請用 民國年/月/日（例：115/2/1），且必須是真實存在的日期';
  return m.replace(/^.*?ERROR:\s*/, '') || '發生錯誤，請稍後再試';
}

// 目前登入者：{ kind: 'staff'|'pi', emp, name, role? } 或 null
async function whoAmI() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  const { data: staff } = await sb.from('staff').select('emp,name,role,active').eq('user_id', session.user.id).maybeSingle();
  if (staff && staff.active) return { kind: 'staff', emp: staff.emp, name: staff.name, role: staff.role, user: session.user };
  const { data: pi } = await sb.from('pi_roster').select('emp,name,active,notify_mail').eq('user_id', session.user.id).maybeSingle();
  if (pi && pi.active) return { kind: 'pi', emp: pi.emp, name: pi.name, notify_mail: pi.notify_mail, user: session.user };
  return { kind: 'none', user: session.user };
}

async function logout() { await sb.auth.signOut(); location.href = 'login.html'; }

function openDialog(html, { wide = false } = {}) {
  const d = document.createElement('div');
  d.className = 'dlg';
  d.innerHTML = `<div class="box${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  const prev = document.activeElement;
  d.close = () => { d.remove(); prev && prev.focus && prev.focus(); };
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('keydown', (e) => { if (e.key === 'Escape') d.close(); });
  document.body.appendChild(d);
  const f = d.querySelector('input,select,textarea,button'); f && f.focus();
  return d;
}

// 民國日期 → Date；計算剩餘天數
function rocDate(s) {
  const m = /^(\d{2,3})\/(\d{1,2})\/(\d{1,2})$/.exec(s || ''); if (!m) return null;
  return new Date(+m[1] + 1911, +m[2] - 1, +m[3]);
}
function daysLeft(s) {
  const d = rocDate(s); if (!d) return null;
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((d - t) / 86400000);
}
const done = (v) => v === true || (v && typeof v === 'object');
const money = (n) => (n == null ? '—' : Number(n).toLocaleString('zh-TW'));

/* ---------- 檔案上傳／下載（私有空間 reports，路徑：計畫編號/隨機id.副檔名） ---------- */
const KIND_NAME = { interim: '期中報告', final: '成果報告', ext: '展延申請附件', chat: '留言附件' };
const FILE_OK = /\.(pdf|docx?|pptx?|xlsx?|zip)$/i;
async function uploadFile(code, kind, file) {
  if (!FILE_OK.test(file.name)) throw new Error('只接受 PDF、Word、PowerPoint、Excel 或 ZIP 檔');
  if (file.size > 30 * 1024 * 1024) throw new Error('檔案超過 30 MB，請壓縮後再上傳');
  const ext = file.name.split('.').pop().toLowerCase();
  const path = `${code}/${crypto.randomUUID()}.${ext}`;
  const { error: e1 } = await sb.storage.from('reports').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
  if (e1) throw new Error(/mime|type/i.test(e1.message) ? '不支援這種檔案格式' : errText(e1));
  const { data, error: e2 } = await sb.from('uploads').insert({ project_code: code, kind, storage_path: path, file_name: file.name, size_bytes: file.size }).select('id').single();
  if (e2) throw new Error(errText(e2));
  return data.id;
}
async function downloadFile(path, name) {
  const { data, error } = await sb.storage.from('reports').createSignedUrl(path, 120, { download: name });
  if (error) return toast(errText(error));
  location.href = data.signedUrl;
}
/* 計畫書（核定前，放在 reports/apps/{申請案id}/） */
async function uploadAppFile(appId, file) {
  if (!/\.(pdf|docx?)$/i.test(file.name)) throw new Error('計畫書請上傳 PDF 或 Word 檔');
  if (file.size > 30 * 1024 * 1024) throw new Error('檔案超過 30 MB，請壓縮後再上傳');
  const path = `apps/${appId}/${crypto.randomUUID()}.${file.name.split('.').pop().toLowerCase()}`;
  const { error: e1 } = await sb.storage.from('reports').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
  if (e1) throw new Error(/mime|type/i.test(e1.message) ? '不支援這種檔案格式' : errText(e1));
  const { error: e2 } = await sb.rpc('register_app_file', { p_app: appId, p_path: path, p_name: file.name, p_size: file.size });
  if (e2) throw new Error(errText(e2));
}
/* 申請期間：get_cycle() → 文字 */
const md = (d) => d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : '';
async function getCycle() { const { data } = await sb.rpc('get_cycle'); return data || {}; }
function cycleText(c) {
  if (!c || !c.apply_from) return APPLY_WINDOW;
  return `${esc(c.year)} 年度：申請表 <b>${md(c.apply_from)}–${md(c.apply_to)}</b>，完整計畫書 <b>${md(c.proposal_from)}–${md(c.proposal_to)}</b>（登入後在「我的申請」上傳）。`;
}
const fileSize = (n) => n == null ? '' : n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const when = (t) => t ? new Date(t).toLocaleString('zh-TW', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

/* ---------- 留言串（計畫內）：canPost=false 時唯讀 ---------- */
/* ---------- 留言：功能列、貼上截圖、附件 ---------- */
const CHAT_OK = /\.(pdf|docx?|pptx?|xlsx?|zip|png|jpe?g|gif|webp)$/i;
const isImg = (n) => /\.(png|jpe?g|gif|webp)$/i.test(n || '');
// 留言內文：只支援 **粗體**、條列（- ）、編號（1. ）與網址，一律先轉義，不存 HTML
function richText(t) {
  const inline = (x) => esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?，。；：！？）)])/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
  const out = []; let list = null;
  String(t || '').split('\n').forEach(line => {
    const ul = /^\s*[-•]\s+(.*)$/.exec(line), ol = /^\s*\d+[.、]\s+(.*)$/.exec(line);
    const kind = ul ? 'ul' : ol ? 'ol' : null;
    if (kind) { if (!list || list.k !== kind) { if (list) out.push(`</${list.k}>`); list = { k: kind }; out.push(`<${kind}>`); } out.push(`<li>${inline((ul || ol)[1])}</li>`); return; }
    if (list) { out.push(`</${list.k}>`); list = null; }
    out.push(inline(line) + '<br>');
  });
  if (list) out.push(`</${list.k}>`);
  return out.join('').replace(/(<br>)+$/, '');
}
// 截圖壓縮：長邊超過 1920 或超過 1.5 MB 才處理；GIF 不動
async function shrinkImage(file, named) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return file;
  const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
  const rename = (f, ext) => new File([f], named ? `截圖_${stamp}.${ext}` : file.name.replace(/\.[^.]+$/, '') + '.' + ext, { type: f.type });
  let bmp; try { bmp = await createImageBitmap(file); } catch (_) { return file; }
  const big = Math.max(bmp.width, bmp.height), k = big > 1920 ? 1920 / big : 1;
  if (k === 1 && file.size <= 1.5 * 1048576) return named ? rename(file, file.type === 'image/jpeg' ? 'jpg' : 'png') : file;
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = (type, q) => new Promise(r => c.toBlob(r, type, q));
  let out = file.type === 'image/png' ? await blob('image/png') : null;
  if (!out || out.size > 1.5 * 1048576) { out = await blob('image/jpeg', 0.85); return rename(out, 'jpg'); }
  return rename(out, 'png');
}
async function uploadChatFile(code, file) {
  if (!CHAT_OK.test(file.name)) throw new Error(`「${file.name}」格式不支援，可傳圖片、PDF、Word、PowerPoint、Excel 或 ZIP`);
  if (file.size > 30 * 1024 * 1024) throw new Error(`「${file.name}」超過 30 MB`);
  const ext = file.name.split('.').pop().toLowerCase();
  const path = `${code}/${crypto.randomUUID()}.${ext}`;
  const type = file.type || (isImg(file.name) ? 'image/' + (ext === 'jpg' ? 'jpeg' : ext) : 'application/octet-stream');
  const { error: e1 } = await sb.storage.from('reports').upload(path, file, { contentType: type, upsert: false });
  if (e1) throw new Error(/mime|type/i.test(e1.message) ? `「${file.name}」格式不支援` : errText(e1));
  const { data, error: e2 } = await sb.from('uploads').insert({ project_code: code, kind: 'chat', storage_path: path, file_name: file.name, size_bytes: file.size }).select('id').single();
  if (e2) throw new Error(errText(e2));
  return data.id;
}

async function messageThread(box, code, { canPost = true, onRead, markRead = true, mineRole = null } = {}) {
  box.innerHTML = '<div class="loading">載入留言…</div>';
  const { data, error } = await sb.from('messages').select('id,author_name,author_role,author_uid,body,attachments,created_at').eq('project_code', code).order('id');
  if (error) { box.innerHTML = `<div class="err">${esc(errText(error))}</div>`; return; }
  const { data: { session } } = await sb.auth.getSession();
  const me = session?.user?.id;
  // 附件：一次取回所有檔案資料與圖片縮圖連結
  const ids = [...new Set(data.flatMap(m => m.attachments || []))];
  const files = {};
  if (ids.length) {
    const { data: ups } = await sb.from('uploads').select('id,file_name,size_bytes,storage_path').in('id', ids);
    (ups || []).forEach(u => files[u.id] = u);
    const imgs = (ups || []).filter(u => isImg(u.file_name));
    if (imgs.length) {
      const { data: urls } = await sb.storage.from('reports').createSignedUrls(imgs.map(u => u.storage_path), 1800);
      (urls || []).forEach((r, i) => { if (r && r.signedUrl) imgs[i].url = r.signedUrl; });
    }
  }
  const attHtml = (m) => {
    const list = (m.attachments || []).map(id => files[id]).filter(Boolean);
    if (!list.length) return '';
    const im = list.filter(u => isImg(u.file_name) && u.url), fs = list.filter(u => !(isImg(u.file_name) && u.url));
    return `${im.length ? `<div class="mimgs">${im.map(u => `<a href="${esc(u.url)}" target="_blank" rel="noopener" title="點一下看原圖"><img src="${esc(u.url)}" alt="${esc(u.file_name)}" loading="lazy"></a>`).join('')}</div>` : ''}
      ${fs.length ? `<div class="mfiles">${fs.map(u => `<button type="button" class="mfile" data-mdl="${esc(u.storage_path)}" data-nm="${esc(u.file_name)}">📎 ${esc(u.file_name)}<span>${fileSize(u.size_bytes)}</span></button>`).join('')}</div>` : ''}`;
  };
  const tid = 'mt-' + String(code).replace(/[^\w-]/g, '');
  box.innerHTML = `<div class="msgs" role="log" aria-live="polite">${data.length ? data.map(m => `
      <div class="msg ${m.author_role === 'system' ? 'sys' : (mineRole ? m.author_role === mineRole : m.author_uid === me) ? 'mine' : ''}">
        <div class="mh"><b>${esc(m.author_role === 'system' ? '系統通知' : m.author_name || '')}</b>${m.author_role === 'system' && m.author_name ? `<span>（${esc(m.author_name)}）</span>` : m.author_role === 'staff' ? '<span>教學部</span>' : m.author_role === 'pi' ? '<span>計畫主持人</span>' : ''}<time>${when(m.created_at)}</time></div>
        ${m.body ? `<div class="mb rich">${richText(m.body)}</div>` : ''}${attHtml(m)}</div>`).join('') : '<p class="muted" style="margin:0">還沒有留言。有問題可以直接在下方留言，教學部會在這裡回覆。</p>'}</div>
    ${canPost ? `<form class="mf2" novalidate>
      <div class="ctools" role="toolbar" aria-label="留言工具">
        <button type="button" data-fmt="b" title="粗體（Ctrl+B）"><b>B</b> 粗體</button>
        <button type="button" data-fmt="ul" title="條列">• 條列</button>
        <button type="button" data-fmt="ol" title="編號">1. 編號</button>
        <button type="button" data-fmt="link" title="插入連結">🔗 連結</button>
        <span class="sep" aria-hidden="true"></span>
        <button type="button" data-fmt="img" title="插入圖片">🖼 圖片</button>
        <button type="button" data-fmt="file" title="附加檔案">📎 附件</button>
        <span class="chint">可直接 Ctrl+V 貼上截圖</span>
      </div>
      <label class="sr" for="${tid}">留言內容</label>
      <textarea id="${tid}" rows="3" maxlength="4000" placeholder="輸入留言…（Ctrl+Enter 送出）"></textarea>
      <div class="cpend" hidden></div>
      <div class="cfoot"><span class="hint">圖片會自動壓縮；每則最多 6 個附件，單檔 30 MB 內</span><button class="btn">送出</button></div>
      <input type="file" hidden multiple data-pick="img" accept="image/png,image/jpeg,image/gif,image/webp">
      <input type="file" hidden multiple data-pick="file" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.zip,.png,.jpg,.jpeg,.gif,.webp">
    </form><div class="err" role="alert"></div>` : ''}`;
  const list = box.querySelector('.msgs'); list.scrollTop = list.scrollHeight;
  list.querySelectorAll('img').forEach(i => i.addEventListener('load', () => { list.scrollTop = list.scrollHeight; }, { once: true }));
  box.querySelectorAll('[data-mdl]').forEach(b => b.onclick = () => downloadFile(b.dataset.mdl, b.dataset.nm));
  if (markRead) { await sb.rpc('mark_read', { p_code: code }); onRead && onRead(); }
  if (!canPost) return;

  const form = box.querySelector('.mf2'), ta = form.querySelector('textarea'), pend = form.querySelector('.cpend'), err = box.querySelector('.err');
  let pending = [];
  const drawPend = () => {
    pend.hidden = !pending.length;
    pend.innerHTML = pending.map((p, i) => p.url
      ? `<span class="pimg"><img src="${p.url}" alt=""><button type="button" data-rm="${i}" aria-label="移除 ${esc(p.f.name)}">×</button></span>`
      : `<span class="pfile">📎 ${esc(p.f.name)} <small>${fileSize(p.f.size)}</small><button type="button" data-rm="${i}" aria-label="移除 ${esc(p.f.name)}">×</button></span>`).join('');
  };
  const addFiles = async (fl, fromPaste) => {
    err.textContent = '';
    for (const f0 of fl) {
      if (pending.length >= 6) { err.textContent = '每則留言最多 6 個附件'; break; }
      const f = isImg(f0.name) || /^image\//.test(f0.type) ? await shrinkImage(f0, fromPaste || /^image\.(png|jpe?g)$/i.test(f0.name)) : f0;
      if (!CHAT_OK.test(f.name)) { err.textContent = `「${f.name}」格式不支援，可傳圖片、PDF、Word、PowerPoint、Excel 或 ZIP`; continue; }
      if (f.size > 30 * 1048576) { err.textContent = `「${f.name}」超過 30 MB`; continue; }
      pending.push({ f, url: isImg(f.name) ? URL.createObjectURL(f) : null });
    }
    drawPend();
  };
  pend.onclick = (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; const p = pending.splice(+b.dataset.rm, 1)[0]; p.url && URL.revokeObjectURL(p.url); drawPend(); };
  const wrap = (before, after, ph) => {
    const s0 = ta.selectionStart, s1 = ta.selectionEnd, sel = ta.value.slice(s0, s1) || ph;
    ta.setRangeText(before + sel + after, s0, s1, 'end');
    if (sel === ph) { ta.selectionStart = s0 + before.length; ta.selectionEnd = s0 + before.length + sel.length; }
    ta.focus();
  };
  const prefix = (fn) => {
    const v = ta.value, s0 = v.lastIndexOf('\n', ta.selectionStart - 1) + 1, e0 = ta.selectionEnd, e1 = v.indexOf('\n', e0) < 0 ? v.length : v.indexOf('\n', e0);
    const lines = v.slice(s0, e1).split('\n').map((l, i) => fn(l.replace(/^\s*([-•]|\d+[.、])\s+/, ''), i));
    ta.setRangeText(lines.join('\n'), s0, e1, 'end'); ta.focus();
  };
  form.querySelector('.ctools').onclick = (e) => {
    const b = e.target.closest('[data-fmt]'); if (!b) return;
    const k = b.dataset.fmt;
    if (k === 'b') wrap('**', '**', '粗體文字');
    else if (k === 'ul') prefix(l => '- ' + l);
    else if (k === 'ol') prefix((l, i) => `${i + 1}. ` + l);
    else if (k === 'link') { const u = prompt('請輸入網址（https:// 開頭）', 'https://'); if (u && /^https?:\/\/\S+$/.test(u.trim())) wrap(' ' + u.trim() + ' ', '', ''); else if (u && u !== 'https://') toast('網址要以 http:// 或 https:// 開頭'); }
    else form.querySelector(`[data-pick="${k}"]`).click();
  };
  form.querySelectorAll('[data-pick]').forEach(inp => inp.onchange = () => { addFiles([...inp.files]); inp.value = ''; });
  ta.addEventListener('paste', (e) => {
    const fl = [...(e.clipboardData?.files || [])];
    if (fl.length) { e.preventDefault(); addFiles(fl, true); }
  });
  ta.addEventListener('dragover', (e) => { e.preventDefault(); ta.classList.add('drop'); });
  ta.addEventListener('dragleave', () => ta.classList.remove('drop'));
  ta.addEventListener('drop', (e) => { e.preventDefault(); ta.classList.remove('drop'); addFiles([...e.dataTransfer.files]); });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); }
    if (e.key.toLowerCase() === 'b' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); wrap('**', '**', '粗體文字'); }
  });
  form.onsubmit = async (e) => {
    e.preventDefault(); err.textContent = '';
    const body = ta.value.trim();
    if (!body && !pending.length) { err.textContent = '請輸入留言或加入附件'; return; }
    const btn = form.querySelector('.btn'); btn.disabled = true;
    try {
      const att = [];
      for (const [i, p] of pending.entries()) { btn.textContent = `上傳附件 ${i + 1}／${pending.length}…`; att.push(await uploadChatFile(code, p.f)); }
      btn.textContent = '送出中…';
      const { error } = await sb.from('messages').insert({ project_code: code, body, attachments: att });
      if (error) throw new Error(errText(error));
      pending.forEach(p => p.url && URL.revokeObjectURL(p.url));
      messageThread(box, code, { canPost, onRead, markRead, mineRole });
    } catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = '送出'; }
  };
}

/* ---------- Excel 匯出（需要時才載入元件） ---------- */
async function loadXLSX() {
  if (window.XLSX) return;
  await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'; s.onload = ok; s.onerror = () => no(new Error('無法載入 Excel 元件，請確認網路')); document.head.appendChild(s); });
}
function saveBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
const stamp = () => { const d = new Date(); return `${d.getFullYear() - 1911}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };

/* ---------- 申請單（三步驟；已登入主持人與免登入共用） ---------- */
const APPLY_CATS = ['全人健康照護', '能力導向教育(CBME)', '其他'];
const MAIL_DOMAINS = ['@tool.caaumed.org.tw', '@gmail.com'];
const APPLY_WINDOW = '依作業要點第四條：教學部每年 1–3 月公告；申請期間每年一次，2、3 月填具計畫申請單，4/1–5/31 繳交完整計畫書。實際日期以當年度公告為準。';
const bigrams = (s) => { const t = String(s || '').replace(/[\s「」：:（）()，,、。]/g, '').toLowerCase(); const o = new Set(); for (let i = 0; i < t.length - 1; i++) o.add(t.slice(i, i + 2)); return o; };
const jaccard = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; a.forEach(x => { if (b.has(x)) n++; }); return n / (a.size + b.size - n); };
function similarProjects(title, list, limit = 3) {
  const b = bigrams(title); if (b.size < 3) return [];
  return list.map(p => ({ p, s: jaccard(b, bigrams(p.name)) })).filter(x => x.s >= 0.2).sort((x, y) => y.s - x.s).slice(0, limit);
}
// 前端檢核（與資料庫 application_error 同一套規則）
function applyErrors(v, keys) {
  const e = {}, EMP = /^[A-Z]?\d{3,9}$/;
  if (!v.name) e.name = '請填寫姓名';
  if (!v.emp) e.emp = '請填寫員工代號'; else if (!EMP.test(v.emp)) e.emp = '格式應為 1 個英文字母加數字，例如 D11929';
  if (!v.mail) e.mail = '請填寫信箱'; else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.mail)) e.mail = '信箱格式不正確';
  if (!v.tel) e.tel = '請填寫聯絡電話'; else if (v.tel.replace(/\D/g, '').length < 3) e.tel = '電話或分機至少 3 碼';
  if (!v.unit) e.unit = '請填寫所屬單位名稱';
  if (!v.unit_code) e.unit_code = '請填寫單位代碼，例如 教學部(1K00)';
  if (!v.category) e.category = '請選擇計畫類別';
  if (!v.title) e.title = '請填寫計畫名稱'; else if (v.title.length < 6) e.title = '計畫名稱至少 6 個字';
  const seen = [];
  v.co.forEach((c, i) => {
    const lab = `共同主持人 ${i + 1}`;
    if (!c.name || !c.emp) e.co = `${lab} 的姓名與員工代號請一併填寫`;
    else if (!EMP.test(c.emp)) e.co = `${lab} 的員工代號格式不正確`;
    else if (c.emp === v.emp) e.co = `${lab} 不可與計畫主持人相同`;
    else if (seen.includes(c.emp)) e.co = '兩位共同主持人的員工代號不可相同';
    seen.push(c.emp);
  });
  if (!v.elig) e.elig = '請勾選資格聲明';
  if (keys) Object.keys(e).forEach(k => { if (!keys.includes(k)) delete e[k]; });
  return e;
}
const APPLY_STEPS = [['基本資料', ['name', 'emp', 'mail', 'tel', 'unit', 'unit_code']], ['計畫內容', ['category', 'title', 'co']], ['確認送出', ['elig']]];
/* box：容器；opt.mode 'login'|'public'；opt.me {emp,name}；opt.draft 草稿；opt.projects 相似比對用；opt.elig(v) 回傳資格提醒陣列
   opt.save(v, submit) 儲存/送出（回傳 Promise）；opt.done() 送出成功後 */
function applyForm(box, opt) {
  const d = opt.draft || {};
  const co = (d.co_members || []).map(s => ({ name: s.split('／')[0], emp: s.split('／')[1] }));
  let step = Math.min(d.draft_step || 0, 2), tmr = null;
  const f = (k, label, inner, hint = '') => `<div class="af" data-k="${k}"><label for="a_${k}">${label}<i aria-hidden="true">*</i></label>${inner}<div class="err" role="alert"></div>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
  const inp = (k, v, ph = '', extra = '') => `<input id="a_${k}" value="${esc(v || '')}" placeholder="${esc(ph)}" autocomplete="off" ${extra}>`;
  box.innerHTML = `
    <div class="banner info" style="margin-bottom:14px">${opt.banner || APPLY_WINDOW}</div>
    <ol class="wiz" aria-label="申請步驟">${APPLY_STEPS.map(([n], i) => `<li data-i="${i}"><i>${i + 1}</i><span>${n}</span></li>`).join('')}</ol>
    <form class="aform" novalidate>
      <div class="ast" data-s="0">
        ${f('name', '1. 計畫主持人姓名', inp('name', d.name || opt.me?.name))}
        ${f('emp', '2. 計畫主持人員工代號', inp('emp', opt.me?.emp || d.applicant_emp, '例如 D11929、T3831', opt.me ? 'readonly' : 'autocapitalize="characters"'), '<span id="a_empHint"></span>')}
        ${(() => { const m = String(d.mail || ''), dom = MAIL_DOMAINS.find(x => m.toLowerCase().endsWith(x)), other = m && !dom;
          return f('mail', '3. 常用聯繫信箱或院內信箱', `<div class="mailpair"><input id="a_mail" value="${esc(dom ? m.slice(0, -dom.length) : m)}" placeholder="${other ? '完整信箱' : '帳號'}" autocomplete="off" inputmode="email" autocapitalize="off" aria-describedby="a_maild_l"><select id="a_maild" aria-label="信箱網域">${MAIL_DOMAINS.map(x => `<option value="${x}" ${x === dom || (!m && x === MAIL_DOMAINS[0]) ? 'selected' : ''}>${x}</option>`).join('')}<option value="" ${other ? 'selected' : ''}>其他（輸入完整信箱）</option></select></div>`, '<span id="a_maild_l">院內信箱請選 @tool.caaumed.org.tw，只要填 @ 前面的帳號。</span>'); })()}
        ${f('tel', '4. 聯絡電話', inp('tel', d.tel, '手機或分機', 'type="tel"'))}
        ${f('unit', '5. 所屬單位名稱', inp('unit', d.unit))}
        ${f('unit_code', '6. 所屬單位代碼', inp('unit_code', d.unit_code, '例如 教學部(1K00)'))}
      </div>
      <div class="ast" data-s="1">
        <div class="af" data-k="category"><span class="lb">7. 計畫類別<i aria-hidden="true">*</i></span><div class="radios" role="radiogroup">${APPLY_CATS.map(c => `<label><input type="radio" name="a_cat" value="${esc(c)}" ${d.category === c ? 'checked' : ''}>${esc(c)}</label>`).join('')}</div><div class="err" role="alert"></div></div>
        ${f('title', '8. 計畫名稱', inp('title', d.title === '（未填）' ? '' : d.title), '建議先看下方「相似計畫提醒」，避免與已核定的計畫重複。')}
        <div class="af" data-k="co"><span class="lb">共同主持人（選填；主持人含共同主持人以三人為限，第四條）</span>
          <div class="cogrid">${[0, 1].map(i => `<input id="a_co${i}n" placeholder="共同主持人 ${i + 1} 姓名" value="${esc(co[i]?.name || '')}" aria-label="共同主持人 ${i + 1} 姓名"><input id="a_co${i}e" placeholder="共同主持人 ${i + 1} 員工代號" value="${esc(co[i]?.emp || '')}" aria-label="共同主持人 ${i + 1} 員工代號" autocapitalize="characters">`).join('')}</div>
          <div class="err" role="alert"></div></div>
        <div id="a_sim"></div>
      </div>
      <div class="ast" data-s="2">
        <div id="a_sum"></div>
        <div id="a_elig"></div>
        <div class="af" data-k="elig"><label class="chk"><input type="checkbox" id="a_elig" ${d.elig ? 'checked' : ''}><span>本人為本院專任在職員工，職務已滿二年（第四條），並已了解申請受第十條、第十一條、第十二條、第十四條規定限制。<i aria-hidden="true">*</i></span></label><div class="err" role="alert"></div></div>
        ${opt.mode === 'public' ? '<input id="a_web" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px">' : ''}
      </div>
      <div class="err" id="a_err" role="alert"></div>
      <div class="acts" style="justify-content:space-between">
        <button type="button" class="btn ghost" id="a_prev">上一步</button>
        <span class="row">${opt.mode === 'login' ? '<span class="hint" id="a_saved"></span><button type="button" class="btn ghost" id="a_save">儲存草稿</button>' : ''}<button class="btn" id="a_next">下一步</button></span>
      </div>
    </form>`;
  const $a = (s) => box.querySelector(s);
  $a('#a_maild').addEventListener('change', () => { $a('#a_mail').placeholder = $a('#a_maild').value ? '帳號' : '完整信箱'; $a('#a_mail').focus(); });
  const val = () => ({
    name: $a('#a_name').value.trim(), emp: $a('#a_emp').value.trim().toUpperCase(), mail: (() => { const u = $a('#a_mail').value.trim(), dm = $a('#a_maild').value; return !dm || u.includes('@') ? u : (u ? u + dm : ''); })(), tel: $a('#a_tel').value.trim(),
    unit: $a('#a_unit').value.trim(), unit_code: $a('#a_unit_code').value.trim(), category: ($a('input[name=a_cat]:checked') || {}).value || '',
    title: $a('#a_title').value.trim(), elig: $a('#a_elig').checked, step,
    co: [0, 1].map(i => ({ name: $a(`#a_co${i}n`).value.trim(), emp: $a(`#a_co${i}e`).value.trim().toUpperCase() })).filter(c => c.name || c.emp),
    website: $a('#a_web') ? $a('#a_web').value : ''
  });
  const showErr = (errs) => box.querySelectorAll('.af').forEach(el => { const m = errs[el.dataset.k]; el.classList.toggle('bad', !!m); el.querySelector('.err').textContent = m || ''; });
  const sim = () => {
    const s = similarProjects($a('#a_title').value, opt.projects || []);
    $a('#a_sim').innerHTML = s.length ? `<div class="card" style="box-shadow:none;border:1px solid var(--line);margin-top:10px"><b>相似計畫提醒</b><span class="hint">（供參考，不影響送出）</span>${s.map(x => `<div class="hint" style="margin-top:6px">${Math.round(x.s * 100)}%　${esc(x.p.code)} ${esc(x.p.name)}（${esc(x.p.pi_name || '')}）</div>`).join('')}</div>` : '';
  };
  const draw = () => {
    box.querySelectorAll('.wiz li').forEach(li => { const i = +li.dataset.i; li.className = i === step ? 'on' : i < step ? 'done' : ''; li.querySelector('i').textContent = i < step ? '✓' : i + 1; });
    box.querySelectorAll('.ast').forEach(el => el.hidden = +el.dataset.s !== step);
    $a('#a_prev').style.visibility = step ? 'visible' : 'hidden';
    $a('#a_next').textContent = step === 2 ? (opt.submitLabel || '送出申請') : '下一步';
    if (step === 1) sim();
    if (step === 2) {
      const v = val();
      $a('#a_sum').innerHTML = `<div class="card" style="box-shadow:none;background:var(--p95);margin-bottom:12px"><h4 style="margin:0 0 8px">請確認以下內容</h4><dl class="kv">
        ${[['計畫主持人', `${v.name}（${v.emp}）`], ['聯絡', `${v.mail}／${v.tel}`], ['單位', `${v.unit}（${v.unit_code}）`], ['計畫類別', v.category], ['計畫名稱', v.title], ['共同主持人', v.co.map(c => `${c.name}／${c.emp}`).join('、') || '無']].map(([k, x]) => `<dt>${k}</dt><dd>${esc(x)}</dd>`).join('')}</dl></div>`;
      const el = opt.elig ? opt.elig(v) : [];
      $a('#a_elig').innerHTML = el.length ? `<div class="banner warn">${el.map(x => `<div>${x.bad ? '✕' : '！'} ${esc(x.t)}</div>`).join('')}<div class="hint" style="margin-top:6px">依系統資料提醒，正式資格由教學部審核。</div></div>` : '';
    }
  };
  const autosave = () => { if (opt.mode !== 'login') return; clearTimeout(tmr); tmr = setTimeout(async () => { try { await opt.save(val(), false); $a('#a_saved').textContent = '草稿已自動儲存 ' + new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' }); } catch (x) {} }, 1200); };
  $a('form').addEventListener('input', (e) => { if (e.target.id === 'a_title') { clearTimeout(sim.t); sim.t = setTimeout(sim, 250); } autosave(); });
  $a('form').addEventListener('change', autosave);
  $a('#a_prev').onclick = () => { step = Math.max(0, step - 1); $a('#a_err').textContent = ''; draw(); };
  if ($a('#a_save')) $a('#a_save').onclick = async () => { try { await opt.save(val(), false); toast('草稿已儲存（換電腦登入也能接著填）'); } catch (x) { $a('#a_err').textContent = x.message; } };
  $a('form').onsubmit = async (e) => {
    e.preventDefault(); $a('#a_err').textContent = '';
    const v = val(), errs = applyErrors(v, APPLY_STEPS[step][1]);
    showErr(errs);
    if (Object.keys(errs).length) { const b = box.querySelector('.af.bad input, .af.bad'); b && b.focus && b.focus(); return; }
    if (step < 2) { step++; draw(); autosave(); box.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    const all = applyErrors(v); showErr(all);
    if (Object.keys(all).length) { $a('#a_err').textContent = '前面的步驟還有欄位需要修正'; return; }
    const btn = $a('#a_next'); btn.disabled = true; btn.textContent = '送出中…';
    try { await opt.save(v, true); opt.done && opt.done(v); }
    catch (x) { $a('#a_err').textContent = x.message; btn.disabled = false; btn.textContent = opt.submitLabel || '送出申請'; }
  };
  draw();
}
const APP_STATUS = { draft: ['草稿', 'mute'], submitted: ['審核中', 'warn'], approved: ['已核定', 'ok'], rejected: ['未核定', 'bad'] };

/* ---------- 投稿與發表（第十二、十四條）：主持人本人與承辦人可登錄 ---------- */
const PUB_KINDS = ['期刊', '研討會', '其他'], PUB_STATUS = ['規劃中', '投稿中', '已接受', '已刊登', '已發表', '未錄取'];
function pubEditor(box, code, pubs, canEdit, onSaved) {
  let rows = pubs.map(x => Object.assign({}, x)), editing = false;
  const sel = (arr, v, k, i) => `<select data-pk="${k}" data-pi="${i}" aria-label="${k === 'kind' ? '類型' : '狀態'}">${arr.map(x => `<option ${x === v ? 'selected' : ''}>${x}</option>`).join('')}</select>`;
  const draw = () => {
    if (!editing) {
      box.innerHTML = (rows.length ? `<ul class="files">${rows.map(x => `<li><span class="pill ${/已刊登|已發表/.test(x.status) ? 'ok' : x.status === '未錄取' ? 'mute' : 'warn'}">${esc(x.status)}</span>
        <span class="fn">${x.link && /^https?:\/\//.test(x.link) ? `<a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.title)}</a>` : esc(x.title)}</span>
        <span class="fm">${esc(x.kind)}${x.venue ? '・' + esc(x.venue) : ''}${x.date ? '・' + esc(x.date) : ''}</span></li>`).join('')}</ul>` : '<p class="muted" style="margin:0">尚無投稿或發表紀錄。</p>')
        + (canEdit ? '<div class="row" style="margin-top:8px"><button class="btn small ghost" data-pe="1">登錄／修改投稿與發表</button><span class="hint">第十四條：結案後一年內投稿、二年內獲得刊登</span></div>' : '');
      const b = box.querySelector('[data-pe]'); if (b) b.onclick = () => { editing = true; if (!rows.length) rows.push({ kind: '期刊', status: '投稿中' }); draw(); };
      return;
    }
    box.innerHTML = `<div class="tw" style="box-shadow:none;border:1px solid var(--line)"><table class="fedit"><thead><tr><th>類型</th><th>題目</th><th>期刊或研討會</th><th>狀態</th><th>日期</th><th>連結</th><th></th></tr></thead><tbody>
      ${rows.map((x, i) => `<tr><td>${sel(PUB_KINDS, x.kind, 'kind', i)}</td><td><input data-pk="title" data-pi="${i}" value="${esc(x.title || '')}" aria-label="題目"></td><td><input data-pk="venue" data-pi="${i}" value="${esc(x.venue || '')}" aria-label="期刊或研討會"></td>
        <td>${sel(PUB_STATUS, x.status, 'status', i)}</td><td><input data-pk="date" data-pi="${i}" value="${esc(x.date || '')}" placeholder="115/12/1" style="max-width:110px" aria-label="日期"></td>
        <td><input data-pk="link" data-pi="${i}" value="${esc(x.link || '')}" placeholder="https://" aria-label="連結"></td><td><button class="btn small ghost" data-prm="${i}">刪除</button></td></tr>`).join('')}
      </tbody></table></div>
      <div class="row" style="margin-top:8px"><button class="btn small ghost" data-padd="1">＋新增一筆</button><button class="btn small" data-psave="1">儲存</button><button class="btn small ghost" data-pcancel="1">取消</button><span class="err" role="alert" style="margin:0"></span></div>`;
    box.querySelectorAll('[data-pk]').forEach(el => el.onchange = el.oninput = () => { rows[+el.dataset.pi][el.dataset.pk] = el.value; });
    box.querySelectorAll('[data-prm]').forEach(b => b.onclick = () => { rows.splice(+b.dataset.prm, 1); draw(); });
    box.querySelector('[data-padd]').onclick = () => { rows.push({ kind: '期刊', status: '投稿中' }); draw(); };
    box.querySelector('[data-pcancel]').onclick = () => { rows = pubs.map(x => Object.assign({}, x)); editing = false; draw(); };
    box.querySelector('[data-psave]').onclick = async () => {
      const clean = rows.filter(x => (x.title || '').trim());
      const { error } = await sb.rpc('save_pubs', { p_code: code, p_pubs: clean });
      if (error) { box.querySelector('.err').textContent = errText(error); return; }
      pubs = clean; rows = clean.map(x => Object.assign({}, x)); editing = false; draw(); toast('已儲存投稿與發表'); onSaved && onSaved(clean);
    };
  };
  draw();
}
