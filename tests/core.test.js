'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../core.js');

const at = (y, m, d, h, min, s) => new Date(y, m - 1, d, h, min, s || 0).getTime();

test('不足 1 小时只显示分秒，满 1 小时后显示小时', () => {
  assert.equal(Core.formatClock(0), '00:00');
  assert.equal(Core.formatClock(59), '00:59');
  assert.equal(Core.formatClock(3599), '59:59');
  assert.equal(Core.formatClock(3600), '1:00:00');
  assert.equal(Core.formatClock(3661), '1:01:01');
  assert.equal(Core.formatClock(360000 + 61), '100:01:01');
  assert.equal(Core.formatClock(-5), '00:00');
});

test('时长文案适合中文阅读', () => {
  assert.equal(Core.formatDuration(0), '0 分钟');
  assert.equal(Core.formatDuration(42), '42 秒');
  assert.equal(Core.formatDuration(60), '1 分钟');
  assert.equal(Core.formatDuration(3599), '59 分钟');
  assert.equal(Core.formatDuration(3600), '1 小时');
  assert.equal(Core.formatDuration(3660), '1 小时 1 分');
  assert.equal(Core.formatDuration(7325), '2 小时 2 分');
});

test('日期、星期和相对日期标签', () => {
  const now = at(2026, 11, 27, 12, 0, 0);
  assert.equal(Core.dateKey(now), '2026-11-27');
  assert.equal(Core.weekdayName('2026-11-27'), '周五');
  assert.equal(Core.dateLabel('2026-11-27', now), '今天');
  assert.equal(Core.dateLabel('2026-11-26', now), '昨天');
  assert.equal(Core.dateLabel('2026-11-20', now), '11月20日');
  assert.equal(Core.monthLabel('2026-11'), '2026年11月');
});

test('跨零点的计时会按自然日拆成两条', () => {
  const start = at(2026, 11, 27, 23, 59, 30);
  const end = at(2026, 11, 28, 0, 0, 30);
  const segments = Core.splitSession({
    id: 'base',
    subject: '数学',
    content: '概率论',
    start,
    end
  });

  assert.equal(segments.length, 2);
  assert.deepEqual(segments.map((item) => item.date), ['2026-11-27', '2026-11-28']);
  assert.equal(segments[0].id, 'base');
  assert.equal(segments[1].id, 'base-2');
  assert.equal(
    segments.reduce((sum, item) => sum + item.durationSec, 0),
    60
  );
  assert.equal(segments[0].subject, '数学');
  assert.equal(segments[1].content, '概率论');
});

test('本周累计从周一算起，并计入进行中的计时', () => {
  const now = at(2026, 11, 29, 16, 0, 0);
  const monday = at(2026, 11, 23, 10, 0, 0);
  const sunday = at(2026, 11, 29, 9, 0, 0);
  const previousSunday = at(2026, 11, 22, 10, 0, 0);
  const sessions = [
    { start: monday, end: monday + 10 * 60 * 1000 },
    { start: sunday, end: sunday + 20 * 60 * 1000 },
    { start: previousSunday, end: previousSunday + 30 * 60 * 1000 }
  ];
  const running = { start: now - 5 * 60 * 1000 };

  assert.equal(Core.startOfWeek(now), at(2026, 11, 23, 0, 0, 0));
  assert.equal(Core.weeklySeconds(sessions, running, now), 35 * 60);
});

test('正在进行的计时也计入今日累计，并正确跨天', () => {
  const now = at(2026, 11, 27, 15, 0, 0);
  const running = { start: now - 10 * 60 * 1000, subject: '英语' };
  const sessions = [
    { date: '2026-11-27', durationSec: 1200 },
    { date: '2026-11-26', durationSec: 999 }
  ];

  assert.equal(Core.runningSecondsToday(running, now), 600);
  assert.equal(Core.liveTotalForDate(sessions, running, '2026-11-27', now), 1800);
  assert.equal(Core.liveTotalForDate(sessions, running, '2026-11-26', now), 999);

  const afterMidnight = at(2026, 11, 27, 0, 10, 0);
  const overnight = { start: at(2026, 11, 26, 23, 50, 0), subject: '数学' };
  assert.equal(Core.runningSecondsToday(overnight, afterMidnight), 600);
});

test('数据清洗会去重、修正日期并拒绝坏记录', () => {
  const start = at(2026, 11, 27, 9, 0, 0);
  const state = Core.normalizeState({
    sessions: [
      {
        id: 'a',
        subject: '  数学  ',
        content: '  第三章  ',
        start,
        end: start + 90 * 1000,
        date: '1999-01-01'
      },
      {
        id: 'a',
        subject: '重复',
        start: start + 1000,
        end: start + 2000
      },
      { id: 'bad', start: 'oops', end: 3 }
    ],
    running: { id: 'r', subject: '英语', start: start + 60 * 1000, content: '' },
    recentSubjects: ['数学', '英语', '数学', '  阅读 ']
  });

  assert.equal(state.sessions.length, 1);
  assert.equal(state.sessions[0].subject, '数学');
  assert.equal(state.sessions[0].content, '第三章');
  assert.equal(state.sessions[0].date, '2026-11-27');
  assert.equal(state.sessions[0].durationSec, 90);
  assert.equal(state.running.subject, '英语');
  assert.deepEqual(state.recentSubjects, ['数学', '英语', '阅读']);

  const empty = Core.normalizeState('not json');
  assert.deepEqual(empty, { version: 1, sessions: [], running: null, recentSubjects: [] });
});

test('最近学科会前移、去重并限制为 8 个', () => {
  const recent = Core.addRecentSubject(
    ['数学', '英语', '专业课', '阅读', '编程', '政治', '历史', '地理'],
    '英语'
  );
  assert.equal(recent[0], '英语');
  assert.equal(recent.length, 8);
  assert.equal(recent.filter((item) => item === '英语').length, 1);
});

test('按日期归档时每天汇总正确并按时间倒序', () => {
  const sessions = [
    { id: '1', date: '2026-11-26', start: at(2026, 11, 26, 9, 0, 0), durationSec: 600 },
    { id: '2', date: '2026-11-27', start: at(2026, 11, 27, 8, 0, 0), durationSec: 300 },
    { id: '3', date: '2026-11-27', start: at(2026, 11, 27, 10, 0, 0), durationSec: 900 }
  ];
  const groups = Core.groupByDate(sessions);

  assert.equal(groups.length, 2);
  assert.equal(groups[0].date, '2026-11-27');
  assert.equal(groups[0].totalSec, 1200);
  assert.deepEqual(groups[0].sessions.map((item) => item.id), ['3', '2']);
  assert.deepEqual(Core.archiveTotals(sessions), {
    totalSec: 1800,
    days: 2,
    count: 3
  });
});

test('导入备份时按 id 合并，不覆盖已有记录', () => {
  const start = at(2026, 11, 27, 9, 0, 0);
  const existing = [
    { id: 'a', subject: '数学', start, end: start + 600000 }
  ];
  const incoming = [
    { id: 'a', subject: '被改过的数学', start, end: start + 999000 },
    { id: 'b', subject: '英语', start: start + 700000, end: start + 1300000 }
  ];
  const result = Core.mergeSessions(existing, incoming);

  assert.equal(result.added, 1);
  assert.equal(result.sessions.length, 2);
  assert.equal(result.sessions.find((item) => item.id === 'a').subject, '数学');
  assert.equal(result.sessions.find((item) => item.id === 'b').durationSec, 600);
});

test('CSV 会转义逗号、引号和换行，并带中文表头', () => {
  const start = at(2026, 11, 27, 9, 0, 0);
  const csv = Core.toCsv([
    {
      date: '2026-11-27',
      subject: '数学, 必修',
      content: '第一行\n第二行 "重点"',
      start,
      end: start + 600000,
      durationSec: 600
    }
  ]);

  assert.match(csv, /^日期,学科,学习内容,开始时间,结束时间,时长（秒）,时长/);
  assert.match(csv, /"数学, 必修"/);
  assert.match(csv, /"第一行\n第二行 ""重点"""/);
  assert.match(csv, /09:00,09:10,600,10 分钟/);
});

test('备份解析兼容对象与纯数组，拒绝无效文件', () => {
  const asObject = Core.parseBackup(
    JSON.stringify({ sessions: [{ id: 'a' }], recentSubjects: ['数学'] })
  );
  assert.equal(asObject.sessions.length, 1);
  assert.deepEqual(asObject.recentSubjects, ['数学']);

  const asArray = Core.parseBackup('[]');
  assert.deepEqual(asArray, { sessions: [], recentSubjects: [] });

  assert.equal(Core.parseBackup('{"foo":1}'), null);
  assert.equal(Core.parseBackup('broken'), null);
});
