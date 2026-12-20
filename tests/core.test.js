const test = require('node:test');
const assert = require('node:assert');
const C = require('../core.js');

// 첨부 화면: 11/21 시작 7일 기록, 주기 28일 → 12/19 월경 예상, 12/5 배란일, 12/1~12/7 가임기
const recs = [
  { start: '2026-09-26', end: '2026-10-02' },
  { start: '2026-10-24', end: '2026-10-30' },
  { start: '2026-11-21', end: '2026-11-27' },
];

test('평균 주기·기간', () => {
  const s = C.stats(recs, {});
  assert.strictEqual(s.cycle, 28);
  assert.strictEqual(s.period, 7);
});

test('기록 1개면 기본 28일, 기간은 기록값', () => {
  const s = C.stats([{ start: '2026-11-21', end: '2026-11-25' }], {});
  assert.strictEqual(s.cycle, 28);
  assert.strictEqual(s.period, 5);
});

test('이상한 간격(15~60일 밖)은 평균에서 제외', () => {
  const s = C.stats([
    { start: '2026-01-01', end: '2026-01-05' },
    { start: '2026-05-01', end: '2026-05-05' }, // 120일 간격 → 제외
    { start: '2026-05-31', end: '2026-06-04' }, // 30일
  ], {});
  assert.strictEqual(s.cycle, 30);
});

test('직접 지정한 값이 우선', () => {
  const s = C.stats(recs, { cycle: 30, period: 5 });
  assert.strictEqual(s.cycle, 30);
  assert.strictEqual(s.period, 5);
});

test('첨부 화면과 같은 예측', () => {
  const p = C.predict(recs, {}, 2);
  assert.deepStrictEqual(p[0], {
    period: { start: '2026-12-19', end: '2026-12-25' },
    ovulation: '2026-12-05',
    fertile: { start: '2026-12-01', end: '2026-12-07' },
  });
  assert.strictEqual(p[1].period.start, '2027-01-16');
  assert.strictEqual(p[1].ovulation, '2027-01-02');
});

test('짧은 주기에서 가임기가 월경과 겹치지 않음', () => {
  const p = C.predict([{ start: '2026-11-01', end: '2026-11-07' }], { cycle: 21 }, 1);
  assert.strictEqual(p[0].ovulation, '2026-11-08');
  assert.strictEqual(p[0].fertile.start, '2026-11-08');
});

test('캘린더 일정 목록: 이름은 색 없는 기호, 종료일은 다음 날(구글 종일 일정 규칙)', () => {
  const ev = C.calendarEvents(recs, {}, 1);
  assert.deepStrictEqual(ev, [
    { kind: 'fertile', title: '◇', start: '2026-12-01', endExclusive: '2026-12-08' },
    { kind: 'ovulation', title: '◆', start: '2026-12-05', endExclusive: '2026-12-06' },
    { kind: 'pred-period', title: '○', start: '2026-12-19', endExclusive: '2026-12-26' },
  ]);
});

test('오늘 상태 문구', () => {
  assert.strictEqual(C.status(recs, {}, '2026-12-17').text, '월경 2일 전');
  assert.strictEqual(C.status(recs, {}, '2026-12-05').text, '배란일');
  assert.strictEqual(C.status(recs, {}, '2026-12-02').text, '가임기');
  assert.strictEqual(C.status(recs, {}, '2026-11-23').text, '월경 3일째');
  assert.strictEqual(C.status(recs, {}, '2026-12-19').text, '월경 예정일');
  assert.strictEqual(C.status(recs, {}, '2026-12-22').text, '예정일 3일 지남');
  assert.strictEqual(C.status([], {}, '2026-12-17').text, '기록 없음');
});

test('날짜 하루 단위 계산', () => {
  assert.strictEqual(C.addDays('2026-12-31', 1), '2027-01-01');
  assert.strictEqual(C.diffDays('2026-11-21', '2026-12-19'), 28);
});
