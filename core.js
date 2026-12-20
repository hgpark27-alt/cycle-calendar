// 주기 계산 — 브라우저(window.Cycle)와 node 테스트에서 같이 쓴다.
(function (root) {
  const DAY = 86400000;
  const toNum = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY;
  const toStr = (n) => new Date(n * DAY).toISOString().slice(0, 10);
  const addDays = (s, n) => toStr(toNum(s) + n);
  const diffDays = (a, b) => toNum(b) - toNum(a);
  const sorted = (recs) => [...recs].sort((a, b) => (a.start < b.start ? -1 : 1));
  const avg = (xs) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);

  function stats(recs, settings) {
    const r = sorted(recs);
    const gaps = [];
    for (let i = 1; i < r.length; i++) gaps.push(diffDays(r[i - 1].start, r[i].start));
    const okGaps = gaps.filter((g) => g >= 15 && g <= 60).slice(-6);
    const lens = r.filter((x) => x.end).map((x) => diffDays(x.start, x.end) + 1).slice(-6);
    return {
      cycle: settings.cycle || (okGaps.length ? avg(okGaps) : 28),
      period: settings.period || (lens.length ? avg(lens) : 5),
      auto: { cycle: okGaps.length ? avg(okGaps) : null, period: lens.length ? avg(lens) : null },
    };
  }

  // 마지막 월경 시작일부터 count주기 앞까지. 1번째 주기의 가임기·배란일은 지나간 날일 수 있다.
  function predict(recs, settings, count) {
    const r = sorted(recs);
    if (!r.length) return [];
    const { cycle, period } = stats(r, settings);
    const last = r[r.length - 1];
    const out = [];
    let prevEnd = last.end || addDays(last.start, period - 1);
    for (let k = 1; k <= count; k++) {
      const ps = addDays(last.start, k * cycle);
      const ov = addDays(ps, -14);
      let fs = addDays(ov, -4);
      if (fs <= prevEnd) fs = addDays(prevEnd, 1);
      const fe = addDays(ov, 2) < ps ? addDays(ov, 2) : addDays(ps, -1);
      const pe = addDays(ps, period - 1);
      out.push({ period: { start: ps, end: pe }, ovulation: ov, fertile: { start: fs, end: fe } });
      prevEnd = pe;
    }
    return out;
  }

  // 구글·아이폰 캘린더 일정 이름은 티 안 나는 기호로: ● 월경(기록) ○ 월경 예상 ◇ 가임기 ◆ 배란일. 서버(Code.gs TITLES)가 최종으로 정한다
  function calendarEvents(recs, settings, count) {
    const ev = [];
    for (const p of predict(recs, settings, count)) {
      if (p.fertile.start <= p.fertile.end)
        ev.push({ kind: 'fertile', title: '◇', start: p.fertile.start, endExclusive: addDays(p.fertile.end, 1) });
      ev.push({ kind: 'ovulation', title: '◆', start: p.ovulation, endExclusive: addDays(p.ovulation, 1) });
      ev.push({ kind: 'pred-period', title: '○', start: p.period.start, endExclusive: addDays(p.period.end, 1) });
    }
    return ev;
  }

  // 날짜별 표시 종류: period(기록) / pred-period / ovulation / fertile
  function dayMap(recs, settings, count) {
    const m = {};
    const mark = (s, e, kind) => { for (let d = s; d <= e; d = addDays(d, 1)) if (!m[d]) m[d] = kind; };
    for (const x of recs) mark(x.start, x.end || x.start, 'period');
    for (const p of predict(recs, settings, count)) {
      if (!m[p.ovulation]) m[p.ovulation] = 'ovulation';
      mark(p.fertile.start, p.fertile.end, 'fertile');
      mark(p.period.start, p.period.end, 'pred-period');
    }
    return m;
  }

  function status(recs, settings, today) {
    const r = sorted(recs);
    if (!r.length) return { kind: 'none', text: '기록 없음' };
    for (const x of r)
      if (x.start <= today && today <= (x.end || x.start))
        return { kind: 'period', text: `월경 ${diffDays(x.start, today) + 1}일째` };
    const p = predict(r, settings, 1)[0];
    if (today === p.ovulation) return { kind: 'ovulation', text: '배란일' };
    if (p.fertile.start <= today && today <= p.fertile.end) return { kind: 'fertile', text: '가임기' };
    const d = diffDays(today, p.period.start);
    if (d > 0) return { kind: 'before', text: `월경 ${d}일 전` };
    if (d === 0) return { kind: 'due', text: '월경 예정일' };
    return { kind: 'late', text: `예정일 ${-d}일 지남` };
  }

  const api = { addDays, diffDays, stats, predict, calendarEvents, dayMap, status };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Cycle = api;
})(this);
