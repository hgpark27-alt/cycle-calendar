// 주기 캘린더 화면. 계산은 core.js(window.Cycle), 저장은 Apps Script 서버.
const C = window.Cycle;
const $ = (id) => document.getElementById(id);
const AHEAD = 6; // 구글 캘린더에 넣을 주기 수
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const DEMO = new URLSearchParams(location.search).has('demo');

const state = {
  records: [], settings: {}, calendarId: '',
  url: localStorage.getItem('cc.url') || '',
  pin: localStorage.getItem('cc.pin') || '',
  month: null, editId: null,
};

const pad = (n) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dowOf = (s) => DOW[new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)).getDay()];
const md = (s) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}(${dowOf(s)})`;
const span = (a, b) => (a === b ? md(a) : `${md(a)} ~ ${md(b)}`);

function setSync(text, cls) { const b = $('sync'); b.textContent = text; b.className = 'badge' + (cls ? ' ' + cls : ''); }
function showMsg(text, ok) { const m = $('msg'); m.textContent = text; m.className = 'msg' + (ok ? ' ok' : ''); m.hidden = !text; }

// ---- 서버 ----
async function api(action, data) {
  if (DEMO) return demoApi(action, data);
  if (!state.url || !state.pin) throw new Error('설정에서 서버 주소와 PIN을 넣어 주세요');
  const r = await fetch(state.url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // 사전 확인 요청 없이 Apps Script로 보냄
    body: JSON.stringify({ ...data, action, pin: state.pin }),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || '서버 오류');
  return j;
}

function applyLoad(j) {
  state.records = j.records || [];
  state.settings = j.settings || {};
  state.calendarId = j.calendarId || '';
  localStorage.setItem('cc.cache', JSON.stringify({ records: state.records, settings: state.settings, calendarId: state.calendarId }));
  render();
}

async function load() {
  setSync('불러오는 중');
  try { applyLoad(await api('load', {})); setSync('연결됨', 'ok'); }
  catch (e) { setSync('연결 안 됨', 'err'); showMsg(e.message); }
}

// 기록·설정이 바뀌면 예측 일정을 구글 캘린더에 다시 쓴다.
async function change(action, data, okText) {
  setSync('저장 중');
  try {
    applyLoad(await api(action, data));
    setSync('캘린더 반영 중');
    await api('syncPredictions', { events: C.calendarEvents(state.records, state.settings, AHEAD) });
    const t = new Date();
    setSync(`반영됨 ${pad(t.getHours())}:${pad(t.getMinutes())}`, 'ok');
    showMsg(okText || '', true);
    return true;
  } catch (e) { setSync('실패', 'err'); showMsg(e.message); return false; }
}

// ---- 화면 ----
function render() { renderToday(); renderCal(); renderList(); renderSettings(); }

function renderToday() {
  const t = todayStr();
  $('todayDate').textContent = `${+t.slice(5, 7)}월 ${+t.slice(8, 10)}일(${dowOf(t)})`;
  const st = C.status(state.records, state.settings, t);
  $('statusText').textContent = st.kind === 'none' ? '월경 기록을 넣어 주세요' : st.text;
  $('statusText').className = st.kind === 'late' ? 'late' : '';
  const p = C.predict(state.records, state.settings, 1)[0];
  const s = C.stats(state.records, state.settings);
  $('nextInfo').innerHTML = p ? `
    <dt>다음 월경</dt><dd>${span(p.period.start, p.period.end)}</dd>
    <dt>배란일</dt><dd>${md(p.ovulation)}</dd>
    <dt>가임기</dt><dd>${span(p.fertile.start, p.fertile.end)}</dd>
    <dt>평균</dt><dd>주기 ${s.cycle}일 · 기간 ${s.period}일${state.settings.cycle || state.settings.period ? ' (직접 지정)' : ''}</dd>` : '';
  $('btnStart').disabled = st.kind === 'period';
}

function renderCal() {
  const [y, m] = state.month;
  $('monthTitle').textContent = `${y}년 ${m + 1}월`;
  const map = C.dayMap(state.records, state.settings, AHEAD);
  const first = new Date(y, m, 1);
  const startStr = `${y}-${pad(m + 1)}-01`;
  const gridStart = C.addDays(startStr, -first.getDay());
  const t = todayStr();
  const label = { 'period': '월경', 'pred-period': '월경 예상', 'fertile': '가임기', 'ovulation': '배란일' };
  let html = '';
  for (let i = 0; i < 42; i++) {
    const d = C.addDays(gridStart, i);
    if (i === 35 && +d.slice(5, 7) !== m + 1) break; // 6번째 주가 통째로 다음 달이면 생략
    const k = map[d];
    const prev = map[C.addDays(d, -1)], next = map[C.addDays(d, 1)];
    // 배란일은 가임기 안에 끼어 있으므로 가임기 막대를 끊지 않는다.
    const same = (x) => x === k || (k === 'fertile' && x === 'ovulation');
    const s = k === 'ovulation' || !same(prev), e = k === 'ovulation' || !same(next);
    const bar = k ? `<div class="bar k-${k}${s ? ' s' : ''}${e ? ' e' : ''}">${s ? label[k] : '&nbsp;'}</div>` : '';
    html += `<div class="day${+d.slice(5, 7) !== m + 1 ? ' out' : ''}${d === t ? ' today' : ''}"><span class="n">${+d.slice(8, 10)}</span>${bar}</div>`;
  }
  $('grid').innerHTML = html;
}

function renderList() {
  const recs = [...state.records].sort((a, b) => (a.start < b.start ? 1 : -1));
  $('recList').innerHTML = recs.length
    ? recs.map((r, i) => {
        const days = C.diffDays(r.start, r.end) + 1;
        const gap = recs[i + 1] ? ` · 주기 ${C.diffDays(recs[i + 1].start, r.start)}일` : '';
        return `<li data-id="${r.id}"><span class="d">${r.start.replace(/-/g, '.')} ~ ${r.end.slice(5).replace('-', '.')}</span><span class="meta">${days}일${gap}</span></li>`;
      }).join('')
    : '<li class="empty">아직 기록이 없습니다. 위에서 월경일을 기록해 주세요.</li>';
}

function renderSettings() {
  const s = C.stats(state.records, state.settings);
  $('sCycle').value = state.settings.cycle || '';
  $('sPeriod').value = state.settings.period || '';
  $('sCycle').placeholder = `자동 ${s.auto.cycle || 28}`;
  $('sPeriod').placeholder = `자동 ${s.auto.period || 5}`;
  $('sUrl').value = state.url;
  $('sPin').value = state.pin;
  $('calId').textContent = state.calendarId ? `구글 캘린더 ID: ${state.calendarId}` : '';
}

// ---- 기록 입력 ----
function openForm(rec) {
  state.editId = rec ? rec.id : null;
  const s = C.stats(state.records, state.settings);
  const start = rec ? rec.start : todayStr();
  $('formTitle').textContent = rec ? '기록 고치기' : '월경일 기록';
  $('fStart').value = start;
  $('fEnd').value = rec ? rec.end : C.addDays(start, s.period - 1);
  $('fDelete').hidden = !rec;
  $('recForm').hidden = false;
  showMsg('');
  $('recForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function closeForm() { $('recForm').hidden = true; state.editId = null; }

function overlaps(start, end, skipId) {
  return state.records.some((r) => r.id !== skipId && start <= r.end && r.start <= end);
}

$('fStart').addEventListener('change', () => {
  if (!state.editId) $('fEnd').value = C.addDays($('fStart').value, C.stats(state.records, state.settings).period - 1);
});

$('recForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const start = $('fStart').value, end = $('fEnd').value;
  if (!start || !end || end < start) return showMsg('종료일이 시작일보다 빠릅니다');
  if (C.diffDays(start, end) > 14) return showMsg('월경 기간이 15일을 넘습니다. 날짜를 확인해 주세요');
  if (overlaps(start, end, state.editId)) return showMsg('이미 기록된 날짜와 겹칩니다');
  const ok = state.editId
    ? await change('updateRecord', { id: state.editId, start, end }, '고쳤습니다')
    : await change('addRecord', { start, end }, '기록했습니다');
  if (ok) closeForm();
});

$('fDelete').addEventListener('click', async () => {
  if (!confirm('이 기록을 지울까요?')) return;
  if (await change('deleteRecord', { id: state.editId }, '지웠습니다')) closeForm();
});
$('fCancel').addEventListener('click', closeForm);
$('btnRecord').addEventListener('click', () => openForm(null));
$('btnStart').addEventListener('click', async () => {
  const t = todayStr();
  if (overlaps(t, t)) return showMsg('오늘은 이미 기록되어 있습니다');
  await change('addRecord', { start: t, end: C.addDays(t, C.stats(state.records, state.settings).period - 1) }, '오늘 시작으로 기록했습니다. 끝나면 기록에서 종료일을 고쳐 주세요');
});
$('recList').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-id]');
  if (li) openForm(state.records.find((r) => r.id === li.dataset.id));
});

// ---- 달력 이동 ----
function moveMonth(n) { const [y, m] = state.month; const d = new Date(y, m + n, 1); state.month = [d.getFullYear(), d.getMonth()]; renderCal(); }
$('prevM').addEventListener('click', () => moveMonth(-1));
$('nextM').addEventListener('click', () => moveMonth(1));
$('thisM').addEventListener('click', () => { const d = new Date(); state.month = [d.getFullYear(), d.getMonth()]; renderCal(); });

// ---- 설정 ----
$('saveSettings').addEventListener('click', async () => {
  const num = (v, lo, hi) => { const n = parseInt(v, 10); return n >= lo && n <= hi ? n : null; };
  const settings = {};
  const c = num($('sCycle').value, 15, 60), p = num($('sPeriod').value, 1, 15);
  if ($('sCycle').value && !c) return showMsg('평균 주기는 15~60일로 넣어 주세요');
  if ($('sPeriod').value && !p) return showMsg('월경 기간은 1~15일로 넣어 주세요');
  if (c) settings.cycle = c;
  if (p) settings.period = p;
  await change('saveSettings', { settings }, '주기를 저장했습니다');
  window.scrollTo({ top: 0, behavior: 'smooth' });
});
$('saveConn').addEventListener('click', async () => {
  state.url = $('sUrl').value.trim();
  state.pin = $('sPin').value.trim();
  localStorage.setItem('cc.url', state.url);
  localStorage.setItem('cc.pin', state.pin);
  showMsg('');
  await load();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});
$('resync').addEventListener('click', async () => {
  await change('load', {}, '구글 캘린더에 다시 반영했습니다');
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

// ---- 미리보기용(?demo): 서버 없이 화면 확인 ----
let demoData = null;
function demoApi(action, data) {
  if (!demoData) {
    demoData = { records: [
      { id: 'a', start: '2026-09-26', end: '2026-10-02' },
      { id: 'b', start: '2026-10-24', end: '2026-10-30' },
      { id: 'c', start: '2026-11-21', end: '2026-11-27' },
    ], settings: {} };
  }
  if (action === 'addRecord') demoData.records.push({ id: String(Date.now()), start: data.start, end: data.end });
  if (action === 'updateRecord') Object.assign(demoData.records.find((r) => r.id === data.id), { start: data.start, end: data.end });
  if (action === 'deleteRecord') demoData.records = demoData.records.filter((r) => r.id !== data.id);
  if (action === 'saveSettings') demoData.settings = data.settings;
  if (action === 'syncPredictions') return Promise.resolve({ ok: true });
  return Promise.resolve({ ok: true, records: demoData.records.map((r) => ({ ...r })), settings: demoData.settings, calendarId: 'demo' });
}

// ---- 시작 ----
(function init() {
  const d = new Date();
  state.month = [d.getFullYear(), d.getMonth()];
  const cache = JSON.parse(localStorage.getItem('cc.cache') || 'null');
  if (cache && !DEMO) Object.assign(state, cache);
  render();
  if (DEMO || (state.url && state.pin)) load();
  else { setSync('연결 전'); $('statusText').textContent = '설정에서 서버를 연결해 주세요'; }
})();
