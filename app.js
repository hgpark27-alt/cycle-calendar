// 주기 캘린더 화면. 계산은 core.js(window.Cycle), 저장은 Apps Script 서버.
const C = window.Cycle;
const $ = (id) => document.getElementById(id);
const AHEAD = 6; // 구글 캘린더에 넣을 주기 수
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const DEMO = new URLSearchParams(location.search).has('demo');
const API_URL = 'https://script.google.com/macros/s/AKfycbxEy9-JA-w9SvhFH84tw0PirkFrmxF-AMPRjB0aLQJKTQ7wrBSA2sYKvIC4Zhnnbac3/exec';

const state = {
  records: [], settings: {},
  month: null, editId: null,
};

const pad = (n) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dowOf = (s) => DOW[new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)).getDay()];
const md = (s) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}(${dowOf(s)})`;
const span = (a, b) => (a === b ? md(a) : `${md(a)} ~ ${md(b)}`);

function setSync(text, cls) { const b = $('sync'); b.textContent = text; b.className = 'badge' + (cls ? ' ' + cls : ''); }
function showMsg(text, ok) { const m = $('msg'); m.textContent = text; m.className = 'msg' + (ok ? ' ok' : ''); m.hidden = !text; }

// ---- 움직임: 한 번만 재생하는 효과 ----
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function play(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); el.addEventListener('animationend', () => el.classList.remove(cls), { once: true }); }
function fail(text, box) { showMsg(text); play(box, 'shake'); }
// 상태 문구의 숫자를 처음 한 번만 0부터 올린다.
let counted = false, countTok = 0; // countTok: 새 문구가 오면 돌던 숫자 올리기를 멈춘다
function countUp(el, text) {
  const m = text.match(/(\d+)/);
  const tok = ++countTok;
  if (counted || !m || calm.matches) { el.textContent = text; counted = counted || !!m; return; }
  counted = true;
  const n = +m[1], t0 = performance.now(), dur = 600;
  const step = (now) => {
    if (tok !== countTok) return;
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.textContent = text.replace(m[1], Math.round(n * e));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  // 화면이 가려져 프레임이 멈춰도 끝 숫자는 반드시 보이게 한다.
  setTimeout(() => { if (tok === countTok) { countTok++; el.textContent = text; } }, dur + 100);
}

// ---- 서버 ----
async function api(action, data) {
  if (DEMO) return demoApi(action, data);
  const r = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // 사전 확인 요청 없이 Apps Script로 보냄
    body: JSON.stringify({ ...data, action }),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || '서버 오류');
  return j;
}

function applyLoad(j) {
  state.records = j.records || [];
  state.settings = j.settings || {};
  localStorage.setItem('cc.cache', JSON.stringify({ records: state.records, settings: state.settings }));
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
    play($('sync'), 'pulse');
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
  $('statusText').className = st.kind === 'late' ? 'late' : '';
  if (st.kind === 'none') { countTok++; $('statusText').textContent = '월경 기록을 넣어 주세요'; }
  else countUp($('statusText'), st.text);
  const p = C.predict(state.records, state.settings, 1)[0];
  const s = C.stats(state.records, state.settings);
  $('nextInfo').innerHTML = p ? `
    <dt>다음 월경</dt><dd>${span(p.period.start, p.period.end)}</dd>
    <dt>배란일</dt><dd>${md(p.ovulation)}</dd>
    <dt>가임기</dt><dd>${span(p.fertile.start, p.fertile.end)}</dd>
    <dt>평균</dt><dd>주기 ${s.cycle}일 · 기간 ${s.period}일${state.settings.cycle || state.settings.period ? ' (직접 지정)' : ''}</dd>` : '';
  $('btnStart').disabled = st.kind === 'period';
  renderWeek(t);
}

const LABEL = { 'period': '월경', 'pred-period': '월경 예상', 'fertile': '가임기', 'ovulation': '배란일' };
// 이번 주(일~토) 7일. 구간이 시작하는 날에만 이름표를 단다.
let lastWeek = '';
function renderWeek(t) {
  const map = C.dayMap(state.records, state.settings, AHEAD);
  const sun = C.addDays(t, -new Date(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10)).getDay());
  let html = '';
  for (let i = 0; i < 7; i++) {
    const d = C.addDays(sun, i), k = map[d], prev = map[C.addDays(d, -1)];
    const tag = k && (i === 0 || prev !== k || k === 'ovulation') ? `<span class="tag k-${k}">${LABEL[k]}</span>` : '<span class="tag"></span>';
    html += `<div class="wd${d === t ? ' today' : ''}" style="--d:${i}"><span class="w">${DOW[i]}</span><span class="n">${+d.slice(8, 10)}</span>${tag}</div>`;
  }
  if (html !== lastWeek) $('week').innerHTML = lastWeek = html; // 같으면 다시 그리지 않아 등장 효과가 두 번 돌지 않는다
}

function renderCal() {
  const [y, m] = state.month;
  $('monthTitle').textContent = `${y}년 ${m + 1}월`;
  const map = C.dayMap(state.records, state.settings, AHEAD);
  const first = new Date(y, m, 1);
  const startStr = `${y}-${pad(m + 1)}-01`;
  const gridStart = C.addDays(startStr, -first.getDay());
  const t = todayStr();
  let html = '';
  for (let i = 0; i < 42; i++) {
    const d = C.addDays(gridStart, i);
    if (i === 35 && +d.slice(5, 7) !== m + 1) break; // 6번째 주가 통째로 다음 달이면 생략
    const k = map[d];
    const prev = map[C.addDays(d, -1)], next = map[C.addDays(d, 1)];
    // 배란일은 가임기 안에 끼어 있으므로 가임기 막대를 끊지 않는다.
    const same = (x) => x === k || (k === 'fertile' && x === 'ovulation');
    const s = k === 'ovulation' || !same(prev), e = k === 'ovulation' || !same(next);
    const bar = k ? `<div class="bar k-${k}${s ? ' s' : ''}${e ? ' e' : ''}">${s ? LABEL[k] : '&nbsp;'}</div>` : '';
    html += `<div class="day${+d.slice(5, 7) !== m + 1 ? ' out' : ''}${d === t ? ' today' : ''}"><span class="n">${+d.slice(8, 10)}</span>${bar}</div>`;
  }
  $('grid').innerHTML = html;
}

// 처음 보일 때는 위에서부터 차례로(앞 8개), 그 뒤에는 새로 생긴 줄만 떠오른다.
let shownIds = null;
function renderList() {
  const recs = [...state.records].sort((a, b) => (a.start < b.start ? 1 : -1));
  const first = shownIds === null && recs.length > 0;
  const anim = (r, i) => (first ? (i < 8 ? ` class="in" style="--i:${i}"` : '') : shownIds && !shownIds.has(r.id) ? ' class="in"' : '');
  $('recList').innerHTML = recs.length
    ? recs.map((r, i) => {
        const days = C.diffDays(r.start, r.end) + 1;
        const gap = recs[i + 1] ? ` · 주기 ${C.diffDays(recs[i + 1].start, r.start)}일` : '';
        return `<li data-id="${r.id}"${anim(r, i)}><span class="d">${r.start.replace(/-/g, '.')} ~ ${r.end.slice(5).replace('-', '.')}</span><span class="meta">${days}일${gap}</span></li>`;
      }).join('')
    : '<li class="empty">아직 기록이 없습니다. 위에서 월경일을 기록해 주세요.</li>';
  if (recs.length || shownIds) shownIds = new Set(recs.map((r) => r.id));
}

function renderSettings() {
  const s = C.stats(state.records, state.settings);
  $('sCycle').value = state.settings.cycle || '';
  $('sPeriod').value = state.settings.period || '';
  $('sCycle').placeholder = `자동 ${s.auto.cycle || 28}`;
  $('sPeriod').placeholder = `자동 ${s.auto.period || 5}`;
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
  play($('recForm'), 'pop');
  showMsg('');
  $('recForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function closeForm() {
  state.editId = null;
  const f = $('recForm');
  if (f.hidden) return;
  if (calm.matches) { f.hidden = true; return; }
  f.classList.add('leave');
  setTimeout(() => { f.hidden = true; f.classList.remove('leave'); }, 150);
}

function overlaps(start, end, skipId) {
  return state.records.some((r) => r.id !== skipId && start <= r.end && r.start <= end);
}

$('fStart').addEventListener('change', () => {
  if (!state.editId) $('fEnd').value = C.addDays($('fStart').value, C.stats(state.records, state.settings).period - 1);
});

$('recForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const start = $('fStart').value, end = $('fEnd').value;
  const form = $('recForm');
  if (!start || !end || end < start) return fail('종료일이 시작일보다 빠릅니다', form);
  if (C.diffDays(start, end) > 14) return fail('월경 기간이 15일을 넘습니다. 날짜를 확인해 주세요', form);
  if (overlaps(start, end, state.editId)) return fail('이미 기록된 날짜와 겹칩니다', form);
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
  if (overlaps(t, t)) return fail('오늘은 이미 기록되어 있습니다', $('btnStart'));
  await change('addRecord', { start: t, end: C.addDays(t, C.stats(state.records, state.settings).period - 1) }, '오늘 시작으로 기록했습니다. 끝나면 기록에서 종료일을 고쳐 주세요');
});
$('recList').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-id]');
  if (li) openForm(state.records.find((r) => r.id === li.dataset.id));
});

// ---- 달력 이동 ----
// 다음 달은 오른쪽에서, 이전 달은 왼쪽에서 들어온다.
function showMonth(d, dir) {
  state.month = [d.getFullYear(), d.getMonth()];
  renderCal();
  if (dir) play($('grid'), dir > 0 ? 'from-next' : 'from-prev');
}
function moveMonth(n) { const [y, m] = state.month; showMonth(new Date(y, m + n, 1), n); }
$('prevM').addEventListener('click', () => moveMonth(-1));
$('nextM').addEventListener('click', () => moveMonth(1));
$('thisM').addEventListener('click', () => {
  const d = new Date(), [y, m] = state.month;
  showMonth(d, Math.sign((d.getFullYear() - y) * 12 + d.getMonth() - m));
});

// ---- 설정 ----
$('saveSettings').addEventListener('click', async () => {
  const num = (v, lo, hi) => { const n = parseInt(v, 10); return n >= lo && n <= hi ? n : null; };
  const settings = {};
  const c = num($('sCycle').value, 15, 60), p = num($('sPeriod').value, 1, 15);
  if ($('sCycle').value && !c) { play($('sCycle'), 'shake'); return showMsg('평균 주기는 15~60일로 넣어 주세요'); }
  if ($('sPeriod').value && !p) { play($('sPeriod'), 'shake'); return showMsg('월경 기간은 1~15일로 넣어 주세요'); }
  if (c) settings.cycle = c;
  if (p) settings.period = p;
  await change('saveSettings', { settings }, '주기를 저장했습니다');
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
  return Promise.resolve({ ok: true, records: demoData.records.map((r) => ({ ...r })), settings: demoData.settings });
}

// 사파리에서 누르면 아이폰 캘린더 구독 창이 뜬다.
$('subLink').href = API_URL.replace(/^https:/, 'webcal:') + '?ics=1';

// ---- 시작 ----
(function init() {
  const d = new Date();
  state.month = [d.getFullYear(), d.getMonth()];
  const cache = JSON.parse(localStorage.getItem('cc.cache') || 'null');
  if (cache && !DEMO) Object.assign(state, cache);
  render();
  // 처음 열 때 칸들이 차례로 떠오른다(한 번만).
  [...document.querySelectorAll('main > *')].forEach((el, i) => el.style.setProperty('--i', Math.min(i, 8)));
  document.body.classList.add('intro');
  setTimeout(() => document.body.classList.remove('intro'), 1500);
  // 저장된 기록이 없으면 불러오는 동안 뼈대를 반짝인다.
  if (!state.records.length && !DEMO) {
    $('statusText').className = 'sk';
    $('statusText').textContent = '불러오는 중';
    $('nextInfo').innerHTML = '<dt class="sk">다음 월경</dt><dd class="sk">00/00 ~ 00/00</dd><dt class="sk">배란일</dt><dd class="sk">00/00</dd>';
  }
  load();
})();
