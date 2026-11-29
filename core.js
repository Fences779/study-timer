/*
 * 学习计时 · 纯逻辑层
 * 浏览器里挂到 window.StudyCore，Node 测试里用 require 引入。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.StudyCore = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_SUBJECT = 24;
  const MAX_CONTENT = 500;
  const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  let fallbackId = 0;

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function uid() {
    try {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
      }
    } catch (_) {
      /* file:// 等非安全上下文可能不可用 */
    }
    fallbackId += 1;
    return 's-' + Date.now().toString(36) + '-' + fallbackId + '-' +
      Math.random().toString(36).slice(2, 8);
  }

  function asDate(value) {
    return value instanceof Date ? value : new Date(value);
  }

  function dateKey(value) {
    const d = asDate(value);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function parseDateKey(key) {
    const parts = String(key).split('-').map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function startOfDay(value) {
    const d = asDate(value);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }

  function addDays(value, days) {
    const d = asDate(value);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days).getTime();
  }

  function nextDayStart(value) {
    return addDays(value, 1);
  }

  function startOfWeek(value) {
    const d = asDate(value);
    const offset = (d.getDay() + 6) % 7;
    return startOfDay(addDays(d, -offset));
  }

  function weeklySeconds(sessions, running, now) {
    const stamp = now == null ? Date.now() : now;
    const from = startOfWeek(stamp);
    let milliseconds = 0;

    (Array.isArray(sessions) ? sessions : []).forEach(function (session) {
      milliseconds += overlapMs(session.start, session.end, from, stamp);
    });
    if (running && Number.isFinite(running.start)) {
      milliseconds += overlapMs(running.start, stamp, from, stamp);
    }
    return milliseconds / 1000;
  }

  function formatClock(totalSeconds) {
    const total = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    if (hours > 0) {
      return hours + ':' + pad2(minutes) + ':' + pad2(seconds);
    }
    return pad2(minutes) + ':' + pad2(seconds);
  }

  function formatDuration(totalSeconds) {
    const total = Math.max(0, Math.round(Number(totalSeconds) || 0));
    if (total < 60) {
      return total > 0 ? total + ' 秒' : '0 分钟';
    }
    const minutes = Math.floor(total / 60);
    if (minutes < 60) {
      return minutes + ' 分钟';
    }
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? hours + ' 小时 ' + rest + ' 分' : hours + ' 小时';
  }

  function formatTimeOfDay(value) {
    const d = asDate(value);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function formatDateTime(value) {
    const d = asDate(value);
    return dateKey(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' +
      pad2(d.getSeconds());
  }

  function weekdayName(key) {
    return WEEKDAYS[parseDateKey(key).getDay()];
  }

  function dateLabel(key, now) {
    const today = dateKey(now == null ? Date.now() : now);
    if (key === today) return '今天';
    const yesterday = dateKey(addDays(now == null ? Date.now() : now, -1));
    if (key === yesterday) return '昨天';
    return Number(key.slice(5, 7)) + '月' + Number(key.slice(8, 10)) + '日';
  }

  function monthLabel(monthKey) {
    return monthKey.slice(0, 4) + '年' + Number(monthKey.slice(5, 7)) + '月';
  }

  function isDateKey(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  }

  function cleanSubject(value) {
    const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    return text.slice(0, MAX_SUBJECT) || '未分类';
  }

  function cleanContent(value) {
    return String(value == null ? '' : value).trim().slice(0, MAX_CONTENT);
  }

  function overlapMs(start, end, from, to) {
    return Math.max(0, Math.min(end, to) - Math.max(start, from));
  }

  function runningSecondsToday(running, now) {
    if (!running || !Number.isFinite(running.start)) return 0;
    const stamp = now == null ? Date.now() : now;
    if (stamp <= running.start) return 0;
    const from = Math.max(running.start, startOfDay(stamp));
    const to = Math.min(stamp, nextDayStart(stamp));
    return Math.max(0, to - from) / 1000;
  }

  /**
   * 把一段计时按自然日切开，跨零点时会生成两条归档。
   * 这样「当日累计」和归档始终一致。
   */
  function splitSession(input) {
    if (!input) return [];
    const start = Number(input.start);
    const end = Number(input.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];

    const subject = cleanSubject(input.subject);
    const content = cleanContent(input.content);
    const baseId = input.id ? String(input.id) : uid();
    const result = [];
    let cursor = start;
    let guard = 0;

    while (cursor < end && guard < 400) {
      guard += 1;
      const segmentEnd = Math.min(end, nextDayStart(cursor));
      const durationSec = Math.max(1, Math.round((segmentEnd - cursor) / 1000));
      result.push({
        id: result.length === 0 ? baseId : baseId + '-' + (result.length + 1),
        subject: subject,
        content: content,
        start: cursor,
        end: segmentEnd,
        date: dateKey(cursor),
        durationSec: durationSec
      });
      cursor = segmentEnd;
    }
    return result;
  }

  function normalizeSession(input) {
    if (!input || typeof input !== 'object') return null;
    const start = Number(input.start);
    const end = Number(input.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
    return {
      id: input.id ? String(input.id) : uid(),
      subject: cleanSubject(input.subject),
      content: cleanContent(input.content),
      start: start,
      end: end,
      date: dateKey(start),
      durationSec: Math.max(1, Math.round((end - start) / 1000))
    };
  }

  function normalizeState(input) {
    let raw = input;
    if (typeof raw === 'string') {
      try {
        raw = JSON.parse(raw);
      } catch (_) {
        raw = null;
      }
    }
    if (!raw || typeof raw !== 'object') {
      return { version: 1, sessions: [], running: null, recentSubjects: [] };
    }

    const seen = new Set();
    const sessions = [];
    if (Array.isArray(raw.sessions)) {
      raw.sessions.forEach(function (item) {
        const session = normalizeSession(item);
        if (!session || seen.has(session.id)) return;
        seen.add(session.id);
        sessions.push(session);
      });
    }
    sessions.sort(function (a, b) { return a.start - b.start; });

    let running = null;
    if (raw.running && typeof raw.running === 'object') {
      const start = Number(raw.running.start);
      if (Number.isFinite(start) && start > 0) {
        running = {
          id: raw.running.id ? String(raw.running.id) : uid(),
          subject: cleanSubject(raw.running.subject),
          content: cleanContent(raw.running.content),
          start: start
        };
      }
    }

    const recent = [];
    if (Array.isArray(raw.recentSubjects)) {
      raw.recentSubjects.forEach(function (name) {
        const value = String(name == null ? '' : name).trim().slice(0, MAX_SUBJECT);
        if (value && !recent.includes(value) && recent.length < 8) recent.push(value);
      });
    }

    return { version: 1, sessions: sessions, running: running, recentSubjects: recent };
  }

  function addRecentSubject(recentSubjects, subject) {
    const name = cleanSubject(subject);
    return [name].concat(Array.isArray(recentSubjects) ? recentSubjects : [])
      .filter(function (item, index, list) { return item && list.indexOf(item) === index; })
      .slice(0, 8);
  }

  function totalSecondsForDate(sessions, key) {
    return (Array.isArray(sessions) ? sessions : []).reduce(function (sum, session) {
      return session.date === key ? sum + session.durationSec : sum;
    }, 0);
  }

  function liveTotalForDate(sessions, running, key, now) {
    const recorded = totalSecondsForDate(sessions, key);
    const stamp = now == null ? Date.now() : now;
    if (dateKey(stamp) !== key) return recorded;
    return recorded + runningSecondsToday(running, stamp);
  }

  /** 返回按日期倒序分组的数据。 */
  function groupByDate(sessions) {
    const groups = new Map();
    (Array.isArray(sessions) ? sessions : []).forEach(function (session) {
      if (!groups.has(session.date)) {
        groups.set(session.date, { date: session.date, totalSec: 0, sessions: [] });
      }
      const group = groups.get(session.date);
      group.totalSec += session.durationSec;
      group.sessions.push(session);
    });
    const result = Array.from(groups.values());
    result.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    result.forEach(function (group) {
      group.sessions.sort(function (a, b) { return b.start - a.start; });
    });
    return result;
  }

  function archiveTotals(sessions) {
    const list = Array.isArray(sessions) ? sessions : [];
    const days = new Set();
    let totalSec = 0;
    list.forEach(function (session) {
      totalSec += session.durationSec;
      days.add(session.date);
    });
    return { totalSec: totalSec, days: days.size, count: list.length };
  }

  function mergeSessions(existing, incoming) {
    const byId = new Map();
    (Array.isArray(existing) ? existing : []).forEach(function (item) {
      const session = normalizeSession(item);
      if (session && !byId.has(session.id)) byId.set(session.id, session);
    });
    let added = 0;
    (Array.isArray(incoming) ? incoming : []).forEach(function (item) {
      const session = normalizeSession(item);
      if (!session) return;
      if (!byId.has(session.id)) {
        byId.set(session.id, session);
        added += 1;
      }
    });
    const merged = Array.from(byId.values());
    merged.sort(function (a, b) { return a.start - b.start; });
    return { sessions: merged, added: added };
  }

  function csvEscape(value) {
    const text = String(value == null ? '' : value);
    if (/[",\r\n]/.test(text)) {
      return '"' + text.replace(/"/g, '""') + '"';
    }
    return text;
  }

  function toCsv(sessions) {
    const header = ['日期', '学科', '学习内容', '开始时间', '结束时间', '时长（秒）', '时长'];
    const rows = (Array.isArray(sessions) ? sessions.slice() : [])
      .sort(function (a, b) { return a.start - b.start; })
      .map(function (session) {
        return [
          session.date,
          session.subject,
          session.content,
          formatTimeOfDay(session.start),
          formatTimeOfDay(session.end),
          session.durationSec,
          formatDuration(session.durationSec)
        ].map(csvEscape).join(',');
      });
    return [header.join(',')].concat(rows).join('\r\n');
  }

  function toBackup(sessions, recentSubjects) {
    return {
      app: 'study-timer',
      version: 1,
      exportedAt: new Date().toISOString(),
      sessions: Array.isArray(sessions) ? sessions : [],
      recentSubjects: Array.isArray(recentSubjects) ? recentSubjects : []
    };
  }

  function parseBackup(input) {
    let raw = input;
    if (typeof raw === 'string') {
      try {
        raw = JSON.parse(raw);
      } catch (_) {
        return null;
      }
    }
    if (Array.isArray(raw)) return { sessions: raw, recentSubjects: [] };
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.sessions)) return null;
    return {
      sessions: raw.sessions,
      recentSubjects: Array.isArray(raw.recentSubjects) ? raw.recentSubjects : []
    };
  }

  return {
    MAX_SUBJECT: MAX_SUBJECT,
    MAX_CONTENT: MAX_CONTENT,
    WEEKDAYS: WEEKDAYS,
    uid: uid,
    dateKey: dateKey,
    parseDateKey: parseDateKey,
    startOfDay: startOfDay,
    addDays: addDays,
    nextDayStart: nextDayStart,
    startOfWeek: startOfWeek,
    weeklySeconds: weeklySeconds,
    formatClock: formatClock,
    formatDuration: formatDuration,
    formatTimeOfDay: formatTimeOfDay,
    formatDateTime: formatDateTime,
    weekdayName: weekdayName,
    dateLabel: dateLabel,
    monthLabel: monthLabel,
    isDateKey: isDateKey,
    cleanSubject: cleanSubject,
    cleanContent: cleanContent,
    runningSecondsToday: runningSecondsToday,
    splitSession: splitSession,
    normalizeSession: normalizeSession,
    normalizeState: normalizeState,
    addRecentSubject: addRecentSubject,
    totalSecondsForDate: totalSecondsForDate,
    liveTotalForDate: liveTotalForDate,
    groupByDate: groupByDate,
    archiveTotals: archiveTotals,
    mergeSessions: mergeSessions,
    toCsv: toCsv,
    toBackup: toBackup,
    parseBackup: parseBackup
  };
});
