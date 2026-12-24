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
const fileSize = (n) => n == null ? '' : n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const when = (t) => t ? new Date(t).toLocaleString('zh-TW', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

/* ---------- 留言串（計畫內）：canPost=false 時唯讀 ---------- */
async function messageThread(box, code, { canPost = true, onRead } = {}) {
  box.innerHTML = '<div class="loading">載入留言…</div>';
  const { data, error } = await sb.from('messages').select('id,author_name,author_role,author_uid,body,created_at').eq('project_code', code).order('id');
  if (error) { box.innerHTML = `<div class="err">${esc(errText(error))}</div>`; return; }
  const { data: { session } } = await sb.auth.getSession();
  const me = session?.user?.id;
  box.innerHTML = `<div class="msgs" role="log" aria-live="polite">${data.length ? data.map(m => `
      <div class="msg ${m.author_role === 'system' ? 'sys' : m.author_uid === me ? 'mine' : ''}">
        <div class="mh"><b>${esc(m.author_role === 'system' ? '系統通知' : m.author_name || '')}</b>${m.author_role === 'system' && m.author_name ? `<span>（${esc(m.author_name)}）</span>` : m.author_role === 'staff' ? '<span>教學部</span>' : m.author_role === 'pi' ? '<span>計畫主持人</span>' : ''}<time>${when(m.created_at)}</time></div>
        <div class="mb">${esc(m.body)}</div></div>`).join('') : '<p class="muted" style="margin:0">還沒有留言。</p>'}</div>
    ${canPost ? `<form class="mf"><label class="sr" for="mt-${esc(code)}">留言內容</label><textarea id="mt-${esc(code)}" rows="2" maxlength="4000" placeholder="輸入留言…"></textarea><button class="btn">送出</button></form><div class="err" role="alert"></div>` : ''}`;
  const list = box.querySelector('.msgs'); list.scrollTop = list.scrollHeight;
  await sb.rpc('mark_read', { p_code: code }); onRead && onRead();
  if (!canPost) return;
  box.querySelector('.mf').onsubmit = async (e) => {
    e.preventDefault();
    const t = box.querySelector('textarea'), body = t.value.trim(); if (!body) return;
    const btn = box.querySelector('.mf .btn'); btn.disabled = true;
    const { error } = await sb.from('messages').insert({ project_code: code, body });
    btn.disabled = false;
    if (error) { box.querySelector('.err').textContent = errText(error); return; }
    messageThread(box, code, { canPost, onRead });
  };
}

/* ---------- Excel 匯出（需要時才載入元件） ---------- */
async function loadXLSX() {
  if (window.XLSX) return;
  await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'; s.onload = ok; s.onerror = () => no(new Error('無法載入 Excel 元件，請確認網路')); document.head.appendChild(s); });
}
function saveBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
const stamp = () => { const d = new Date(); return `${d.getFullYear() - 1911}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };
