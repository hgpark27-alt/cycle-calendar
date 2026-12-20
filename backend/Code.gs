/**
 * 주기 캘린더 — Apps Script 백엔드 (배포 방법: SETUP.md)
 * 기록(월경)과 예측(월경 예상·가임기·배란일)을 모두 전용 구글 캘린더의 종일 일정으로 둔다.
 * 스크립트 속성: PIN(선택, 넣으면 PIN이 맞아야 동작), CAL_ID·SETTINGS(자동)
 */
const CAL_NAME = '달력';
// 일정 이름은 종류(kind)로 서버가 정한다. 티 안 나는 색 없는 기호만 쓴다
const TITLES = { 'period': '●', 'pred-period': '○', 'fertile': '◇', 'ovulation': '◆' };
const COLORS = {
  'period': CalendarApp.EventColor.RED,         // 월경(기록)
  'pred-period': CalendarApp.EventColor.PALE_RED, // 월경 예상
  'fertile': CalendarApp.EventColor.PALE_GREEN,   // 가임기
  'ovulation': CalendarApp.EventColor.GREEN,      // 배란일
};
const PRED_KINDS = ['pred-period', 'fertile', 'ovulation'];

// 아이폰 구독용 iCal: webcal://…/exec?ics=1 (PIN을 넣었으면 &pin=…)
function doGet(e) {
  const p = e.parameter || {};
  if (!p.ics) return ContentService.createTextOutput('ok');
  checkPin(p.pin);
  const stamp = Utilities.formatDate(new Date(), 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  const d8 = (d) => Utilities.formatDate(d, 'Asia/Seoul', 'yyyyMMdd');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Rodrigo IT Solutions//Cycle Calendar//KO',
    'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:' + CAL_NAME, 'X-WR-TIMEZONE:Asia/Seoul',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  eventsOf(['period'].concat(PRED_KINDS)).forEach((ev) => {
    lines.push('BEGIN:VEVENT', 'UID:' + ev.getId(), 'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + d8(ev.getAllDayStartDate()), 'DTEND;VALUE=DATE:' + d8(ev.getAllDayEndDate()),
      'SUMMARY:' + (TITLES[ev.getTag('kind')] || ev.getTitle()), 'TRANSP:TRANSPARENT', 'END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return ContentService.createTextOutput(lines.join('\r\n') + '\r\n').setMimeType(ContentService.MimeType.ICAL);
}

function doPost(e) {
  let out;
  try {
    const body = JSON.parse(e.postData.contents);
    checkPin(body.pin);
    out = { ok: true, ...route(body) };
  } catch (err) {
    out = { ok: false, error: String(err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function route(b) {
  switch (b.action) {
    case 'load': return load();
    case 'addRecord': addRecord(b.start, b.end); return load();
    case 'updateRecord': deleteRecord(b.id); addRecord(b.start, b.end); return load();
    case 'deleteRecord': deleteRecord(b.id); return load();
    case 'saveSettings': props().setProperty('SETTINGS', JSON.stringify(b.settings || {})); return load();
    case 'syncPredictions': return syncPredictions(b.events || []);
  }
  throw new Error('알 수 없는 요청: ' + b.action);
}

function props() { return PropertiesService.getScriptProperties(); }

function checkPin(pin) {
  const real = props().getProperty('PIN');
  if (!real) return; // PIN을 안 쓰기로 함. 스크립트 속성에 PIN을 넣으면 다시 잠긴다.
  if (String(pin) !== real) throw new Error('PIN이 맞지 않습니다');
}

function cal() {
  const id = props().getProperty('CAL_ID');
  let c = id && CalendarApp.getCalendarById(id);
  if (!c) {
    c = CalendarApp.createCalendar(CAL_NAME, { timeZone: 'Asia/Seoul' });
    props().setProperty('CAL_ID', c.getId());
  }
  return c;
}

const ymd = (d) => Utilities.formatDate(d, 'Asia/Seoul', 'yyyy-MM-dd');
const toDate = (s) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
function range() {
  const now = new Date();
  return [new Date(now.getFullYear() - 5, 0, 1), new Date(now.getFullYear() + 3, 0, 1)];
}
function eventsOf(kinds) {
  const [a, b] = range();
  return cal().getEvents(a, b).filter((ev) => kinds.indexOf(ev.getTag('kind')) >= 0);
}

function load() {
  const c = cal();
  if (c.getName() !== CAL_NAME) c.setName(CAL_NAME); // 예전 이름을 바꾼다
  retitle();
  const records = eventsOf(['period']).map((ev) => {
    const endEx = ev.getAllDayEndDate();
    endEx.setDate(endEx.getDate() - 1);
    return { id: ev.getId(), start: ymd(ev.getAllDayStartDate()), end: ymd(endEx) };
  });
  return {
    records,
    settings: JSON.parse(props().getProperty('SETTINGS') || '{}'),
    calendarId: cal().getId(),
  };
}

function addRecord(start, end) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start)
    throw new Error('날짜가 올바르지 않습니다');
  const endEx = toDate(end);
  endEx.setDate(endEx.getDate() + 1);
  const ev = cal().createAllDayEvent(TITLES['period'], toDate(start), endEx);
  ev.setTag('kind', 'period');
  ev.setColor(COLORS['period']);
}

function deleteRecord(id) {
  const ev = cal().getEventById(id);
  if (ev && ev.getTag('kind') === 'period') ev.deleteEvent();
}

// 예측 일정은 통째로 지우고 받은 목록으로 다시 만든다.
function syncPredictions(events) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    eventsOf(PRED_KINDS).forEach((ev) => ev.deleteEvent());
    const c = cal();
    events.forEach((x) => {
      if (PRED_KINDS.indexOf(x.kind) < 0) return;
      const ev = c.createAllDayEvent(TITLES[x.kind], toDate(x.start), toDate(x.endExclusive));
      ev.setTag('kind', x.kind);
      ev.setColor(COLORS[x.kind]);
    });
    return { synced: events.length, at: new Date().toISOString() };
  } finally {
    lock.releaseLock();
  }
}

// 이미 들어간 일정의 이름을 지금 규칙(TITLES)으로 바꾼다
function retitle() {
  eventsOf(['period'].concat(PRED_KINDS)).forEach((ev) => {
    const t = TITLES[ev.getTag('kind')];
    if (t && ev.getTitle() !== t) ev.setTitle(t);
  });
}

// 편집기에서 한 번 실행: 캘린더를 만들고 ID를 로그에 찍는다.
function setup() {
  retitle();
  Logger.log('캘린더 ID: ' + cal().getId());
  Logger.log('PIN 설정됨: ' + !!props().getProperty('PIN'));
}
