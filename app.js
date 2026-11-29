(function () {
  'use strict';

  const Core = window.StudyCore;
  const STORAGE_KEY = 'study-timer.v1';
  const DRAFT_KEY = 'study-timer.draft.v1';
  const TRASH_KEY = 'study-timer.trash.v1';
  const TRASH_TTL = 7 * 24 * 60 * 60 * 1000;
  const TRASH_MAX = 30;
  const AUDIT_KEY = 'study-timer.audit.v1';
  const AUDIT_MAX = 100;
  const PRESET_SUBJECTS = ['数学', '英语', '语文', '物理', '化学', '生物'];
  const SUBJECT_COLORS = ['#8fbfa3', '#e0b466', '#9db2ce', '#dc9a84', '#b4a0cc', '#80b8b0'];

  const $ = function (selector) { return document.querySelector(selector); };

  const dom = {
    todayDate: $('#todayDate'),
    weekTotal: $('#weekTotal'),
    todayButton: $('#todayButton'),
    todayTotal: $('#todayTotal'),
    allTimeTotal: $('#allTimeTotal'),
    allTimeMeta: $('#allTimeMeta'),
    openTotal: $('#openTotal'),
    drawerTab: $('#drawerTab'),
    drawerScrim: $('#drawerScrim'),
    todayDrawer: $('#todayDrawer'),
    drawerHandle: $('#drawerHandle'),
    drawerBody: $('#drawerBody'),
    subjectLayer: $('#subjectLayer'),
    subjectCard: $('#subjectCard'),
    subjectList: $('#subjectList'),
    subjectCardTotal: $('#subjectCardTotal'),
    subjectRingSegments: $('#subjectRingSegments'),
    subjectRingTotal: $('#subjectRingTotal'),
    timerCard: $('#timerCard'),
    runningHead: $('#runningHead'),
    runningSince: $('#runningSince'),
    clock: $('#clock'),
    setupForm: $('#setupForm'),
    subject: $('#subject'),
    subjectField: $('#subject').closest('.field'),
    subjectError: $('#subjectError'),
    subjectChips: $('#subjectChips'),
    customSubjectBtn: $('#customSubjectBtn'),
    customSubjectWrap: $('#customSubjectWrap'),
    content: $('#content'),
    contentPanel: $('#contentPanel'),
    startBtn: $('#startBtn'),
    runningInfo: $('#runningInfo'),
    runningSubject: $('#runningSubject'),
    runningContent: $('#runningContent'),
    stopBtn: $('#stopBtn'),
    correctEndBtn: $('#correctEndBtn'),
    openManual: $('#openManual'),
    todayCount: $('#todayCount'),
    todayList: $('#todayList'),
    archivePage: $('#archivePage'),
    closeArchive: $('#closeArchive'),
    openManualArchive: $('#openManualArchive'),
    archiveStats: $('#archiveStats'),
    archiveList: $('#archiveList'),
    archiveEmpty: $('#archiveEmpty'),
    trashSection: $('#trashSection'),
    trashList: $('#trashList'),
    auditSection: $('#auditSection'),
    auditList: $('#auditList'),
    exportBackup: $('#exportBackup'),
    exportCsv: $('#exportCsv'),
    importTrigger: $('#importTrigger'),
    importFile: $('#importFile'),
    editModal: $('#editModal'),
    editSheet: $('#editModal .sheet'),
    editMeta: $('#editMeta'),
    editTimePanel: $('#editTimePanel'),
    editDate: $('#editDate'),
    editStart: $('#editStart'),
    editMinutes: $('#editMinutes'),
    editTimeError: $('#editTimeError'),
    editSubject: $('#editSubject'),
    editContent: $('#editContent'),
    editSubjectField: $('#editSubject').closest('.field'),
    saveRecord: $('#saveRecord'),
    deleteRecord: $('#deleteRecord'),
    correctModal: $('#correctModal'),
    correctSheet: $('#correctModal .sheet'),
    correctMeta: $('#correctMeta'),
    correctDate: $('#correctDate'),
    correctTime: $('#correctTime'),
    correctError: $('#correctError'),
    correctCancel: $('#correctCancel'),
    correctSave: $('#correctSave'),
    manualModal: $('#manualModal'),
    manualSheet: $('#manualModal .sheet'),
    manualForm: $('#manualForm'),
    manualDate: $('#manualDate'),
    manualStart: $('#manualStart'),
    manualMinutes: $('#manualMinutes'),
    manualSubject: $('#manualSubject'),
    manualContent: $('#manualContent'),
    manualError: $('#manualError'),
    manualCancel: $('#manualCancel'),
    installModal: $('#installModal'),
    installSheet: $('#installModal .sheet'),
    installGuideIos: $('#installGuideIos'),
    installGuideGeneric: $('#installGuideGeneric'),
    installBrowserNote: $('#installBrowserNote'),
    closeInstall: $('#closeInstall'),
    copyLink: $('#copyLink'),
    toast: $('#toast'),
    toastMessage: $('#toastMessage'),
    toastAction: $('#toastAction'),
    installBtn: $('#installBtn')
  };

  let loadFailed = false;
  let state = loadState();
  let trash = loadTrash();
  let audit = loadAudit();
  let editingId = null;
  let editTimeDirty = false;
  let customSubjectOpen = false;
  let archiveReturnFocus = null;
  let editorReturnFocus = null;
  let correctReturnFocus = null;
  let manualReturnFocus = null;
  let installReturnFocus = null;
  let lastSeenDate = Core.dateKey(Date.now());
  let draftTimer = null;
  let toastTimer = null;
  let deferredInstallPrompt = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return Core.normalizeState(null);
      return Core.normalizeState(JSON.parse(raw));
    } catch (_) {
      loadFailed = true;
      return Core.normalizeState(null);
    }
  }

  function saveState() {
    try {
      state.sessions.sort(function (a, b) { return a.start - b.start; });
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      showToast('无法保存数据，请检查浏览器存储空间');
    }
  }

  function loadTrash() {
    try {
      const raw = JSON.parse(localStorage.getItem(TRASH_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      const cutoff = Date.now() - TRASH_TTL;
      const entries = [];
      raw.forEach(function (item) {
        if (!item || typeof item !== 'object') return;
        const session = Core.normalizeSession(item.session || item);
        const deletedAt = Number(item.deletedAt);
        if (!session || !Number.isFinite(deletedAt) || deletedAt < cutoff) return;
        entries.push({ session: session, deletedAt: deletedAt });
      });
      entries.sort(function (a, b) { return b.deletedAt - a.deletedAt; });
      return entries.slice(0, TRASH_MAX);
    } catch (_) {
      return [];
    }
  }

  function saveTrash() {
    try {
      localStorage.setItem(TRASH_KEY, JSON.stringify(trash));
    } catch (_) {
      showToast('无法保存最近删除');
    }
  }

  function loadAudit() {
    try {
      const raw = JSON.parse(localStorage.getItem(AUDIT_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      const entries = raw.filter(function (item) {
        return item && item.before && item.after &&
          Number.isFinite(Number(item.before.start)) &&
          Number.isFinite(Number(item.before.end)) &&
          Number.isFinite(Number(item.after.start)) &&
          Number.isFinite(Number(item.after.end));
      });
      return entries.slice(0, AUDIT_MAX);
    } catch (_) {
      return [];
    }
  }

  function saveAudit() {
    try {
      localStorage.setItem(AUDIT_KEY, JSON.stringify(audit));
    } catch (_) {
      showToast('无法保存修改记录');
    }
  }

  function auditSnapshot(session) {
    return {
      date: session.date,
      start: session.start,
      end: session.end,
      durationSec: session.durationSec
    };
  }

  function addAudit(session, before) {
    if (!before ||
        (before.start === session.start && before.end === session.end &&
          before.date === session.date && before.durationSec === session.durationSec)) {
      return;
    }
    audit.unshift({
      id: Core.uid(),
      at: Date.now(),
      sessionId: session.id,
      subject: session.subject,
      before: before,
      after: auditSnapshot(session)
    });
    audit = audit.slice(0, AUDIT_MAX);
    saveAudit();
  }

  function writeDraft() {
    if (state.running) return;
    try {
      const draft = {
        subject: dom.subject.value,
        content: dom.content.value
      };
      if (draft.subject || draft.content) {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      } else {
        localStorage.removeItem(DRAFT_KEY);
      }
    } catch (_) {
      /* 草稿保存失败不影响主流程 */
    }
  }

  function scheduleDraftSave() {
    if (draftTimer) window.clearTimeout(draftTimer);
    draftTimer = window.setTimeout(writeDraft, 200);
  }

  function clearDraft() {
    if (draftTimer) window.clearTimeout(draftTimer);
    draftTimer = null;
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch (_) {
      /* ignore */
    }
  }

  function restoreDraft() {
    if (state.running) return;
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const draft = JSON.parse(raw);
      if (draft && typeof draft.subject === 'string') dom.subject.value = draft.subject;
      if (draft && typeof draft.content === 'string') dom.content.value = draft.content;
      if (dom.content.value.trim()) dom.contentPanel.open = true;
    } catch (_) {
      /* ignore */
    }
  }

  function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
  }

  function isIOS() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function isSafariOnIOS() {
    if (!isIOS()) return false;
    return /safari/i.test(navigator.userAgent) &&
      !/crios|fxios|edgios|opios|micromessenger/i.test(navigator.userAgent);
  }

  function canShareBackup() {
    try {
      if (!navigator.share || !navigator.canShare || typeof File !== 'function') return false;
      const probe = new File(['{}'], 'study-timer.json', { type: 'application/json' });
      return navigator.canShare({ files: [probe] });
    } catch (_) {
      return false;
    }
  }

  function hideToast() {
    dom.toast.classList.remove('is-visible');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = null;
    dom.toastAction.hidden = true;
    dom.toastAction.onclick = null;
  }

  function showToast(message, options) {
    if (toastTimer) window.clearTimeout(toastTimer);
    dom.toastMessage.textContent = message;

    const action = options && options.action;
    if (action) {
      dom.toastAction.textContent = (options && options.actionLabel) || '撤销';
      dom.toastAction.hidden = false;
      dom.toastAction.onclick = function () {
        hideToast();
        action();
      };
    } else {
      dom.toastAction.hidden = true;
      dom.toastAction.onclick = null;
    }

    dom.toast.classList.add('is-visible');
    toastTimer = window.setTimeout(hideToast,
      (options && options.duration) || 2600);
  }

  function markSubjectInvalid(message) {
    dom.subjectField.classList.add('is-invalid');
    dom.subjectError.textContent = message;
    dom.subjectError.hidden = false;
  }

  function clearSubjectInvalid() {
    dom.subjectField.classList.remove('is-invalid');
    dom.subjectError.hidden = true;
  }

  function renderDate(now) {
    const d = new Date(now);
    dom.todayDate.textContent = d.getFullYear() + '年' + (d.getMonth() + 1) + '月' +
      d.getDate() + '日 ' + Core.WEEKDAYS[d.getDay()];
  }

  function syncSubjectPicker() {
    const value = dom.subject.value.trim();
    const isPreset = PRESET_SUBJECTS.indexOf(value) !== -1;

    if (isPreset) {
      customSubjectOpen = false;
    } else if (value) {
      customSubjectOpen = true;
    }

    dom.customSubjectWrap.hidden = !customSubjectOpen;
    dom.customSubjectBtn.classList.toggle('is-active', customSubjectOpen);
    dom.customSubjectBtn.setAttribute('aria-expanded', String(customSubjectOpen));
    Array.from(dom.subjectChips.querySelectorAll('.chip')).forEach(function (button) {
      button.classList.toggle('is-selected', button.dataset.subject === value);
    });
  }

  function renderSubjectChoices() {
    const fragment = document.createDocumentFragment();
    PRESET_SUBJECTS.forEach(function (name) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chip';
      button.dataset.subject = name;
      button.textContent = name;
      fragment.appendChild(button);
    });
    dom.subjectChips.replaceChildren(fragment);
    syncSubjectPicker();
  }

  function updateCorrectButton(now) {
    const running = state.running;
    if (!running) {
      dom.correctEndBtn.hidden = true;
      return;
    }
    const longRunning = now - running.start > 3 * 60 * 60 * 1000;
    dom.correctEndBtn.hidden = !longRunning;
    dom.correctEndBtn.textContent = '计时超过 3 小时？修正结束时间';
  }

  function updateRunningText(now) {
    if (!state.running) return;
    const elapsed = Math.max(0, (now - state.running.start) / 1000);
    const text = Core.formatClock(elapsed);
    dom.clock.textContent = text;
    updateCorrectButton(now);
    if (document.title !== text + ' · 学习计时') {
      document.title = text + ' · 学习计时';
    }
  }

  function renderMode() {
    const running = state.running;
    document.body.classList.toggle('is-running', Boolean(running));
    dom.runningHead.hidden = !running;
    dom.setupForm.hidden = Boolean(running);
    dom.runningInfo.hidden = !running;

    if (running) {
      dom.runningSince.textContent = Core.formatTimeOfDay(running.start) + ' 开始';
      dom.runningSubject.textContent = running.subject;
      dom.runningContent.hidden = !running.content;
      dom.runningContent.textContent = running.content || '';
      updateCorrectButton(Date.now());
    } else {
      dom.clock.textContent = '00:00';
      document.title = '学习计时';
      dom.runningSince.textContent = '';
      dom.runningSubject.textContent = '';
      dom.runningContent.hidden = true;
      dom.runningContent.textContent = '';
    }
  }

  function buildRecord(session) {
    const li = document.createElement('li');
    li.className = 'record';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'record-btn';
    button.dataset.editId = session.id;
    button.setAttribute('aria-label', '编辑这条记录：' + session.subject + '，' +
      Core.formatDuration(session.durationSec));

    const top = document.createElement('div');
    top.className = 'record-top';

    const subject = document.createElement('span');
    subject.className = 'record-subject';
    subject.textContent = session.subject;

    const duration = document.createElement('span');
    duration.className = 'record-duration';
    duration.textContent = Core.formatDuration(session.durationSec);

    top.append(subject, duration);

    const content = document.createElement('p');
    content.className = 'record-content';
    if (session.content) {
      content.textContent = session.content;
    }

    const time = document.createElement('div');
    time.className = 'record-time';
    time.textContent = Core.formatTimeOfDay(session.start) + '–' +
      Core.formatTimeOfDay(session.end);

    button.append(top);
    if (session.content) button.appendChild(content);
    button.appendChild(time);

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'record-delete';
    deleteButton.dataset.deleteId = session.id;
    deleteButton.setAttribute('aria-label', '删除这条记录：' + session.subject);
    deleteButton.innerHTML =
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" ' +
      'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M4 7h16"></path><path d="M9 7V4h6v3"></path>' +
      '<path d="M6 7l1 13h10l1-13"></path><path d="M10 11v5M14 11v5"></path></svg>';

    li.append(button, deleteButton);
    return li;
  }

  function renderAllTime() {
    const totals = Core.archiveTotals(state.sessions);
    dom.allTimeTotal.textContent = Core.formatDuration(totals.totalSec);
    dom.allTimeMeta.textContent = totals.days + ' 天 · ' + totals.count + ' 段';
  }

  function renderToday(now) {
    const todayKey = Core.dateKey(now);
    const todaySessions = state.sessions
      .filter(function (session) { return session.date === todayKey; })
      .sort(function (a, b) { return b.start - a.start; });

    const total = Core.liveTotalForDate(state.sessions, state.running, todayKey, now);
    dom.todayTotal.textContent = Core.formatDuration(total);
    dom.weekTotal.textContent = Core.formatDuration(
      Core.weeklySeconds(state.sessions, state.running, now)
    );
    renderAllTime();
    dom.todayCount.textContent = todaySessions.length + ' 段';

    const fragment = document.createDocumentFragment();
    todaySessions.forEach(function (session) {
      fragment.appendChild(buildRecord(session));
    });
    dom.todayList.replaceChildren(fragment);
  }

  function renderTrash() {
    dom.trashSection.hidden = trash.length === 0;
    const fragment = document.createDocumentFragment();

    trash.forEach(function (entry) {
      const session = entry.session;
      const item = document.createElement('div');
      item.className = 'trash-item';

      const info = document.createElement('div');
      info.className = 'trash-info';

      const top = document.createElement('div');
      top.className = 'trash-top';
      const subject = document.createElement('span');
      subject.className = 'trash-subject';
      subject.textContent = session.subject;
      const duration = document.createElement('span');
      duration.className = 'trash-duration';
      duration.textContent = Core.formatDuration(session.durationSec);
      top.append(subject, duration);
      info.appendChild(top);

      if (session.content) {
        const content = document.createElement('p');
        content.className = 'trash-content';
        content.textContent = session.content;
        info.appendChild(content);
      }

      const time = document.createElement('div');
      time.className = 'trash-time';
      time.textContent = Core.dateLabel(session.date) + ' ' +
        Core.formatTimeOfDay(session.start) + '–' +
        Core.formatTimeOfDay(session.end);
      info.appendChild(time);

      const restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'restore-btn';
      restore.dataset.restoreId = session.id;
      restore.textContent = '恢复';
      restore.setAttribute('aria-label', '恢复记录：' + session.subject);

      item.append(info, restore);
      fragment.appendChild(item);
    });

    dom.trashList.replaceChildren(fragment);
  }

  function restoreFromTrash(id) {
    const index = trash.findIndex(function (entry) {
      return entry.session.id === id;
    });
    if (index === -1) return false;
    if (state.sessions.some(function (item) { return item.id === id; })) {
      showToast('这条记录已经存在');
      return false;
    }

    const entry = trash[index];
    trash.splice(index, 1);
    state.sessions.push(entry.session);
    state.sessions.sort(function (a, b) { return a.start - b.start; });
    saveState();
    saveTrash();
    renderToday(Date.now());
    renderArchive();
    showToast('已恢复');
    return true;
  }

  function formatAuditSide(side) {
    return Core.dateLabel(side.date) + ' ' +
      Core.formatTimeOfDay(side.start) + '–' +
      Core.formatTimeOfDay(side.end) + ' · ' +
      Core.formatDuration(side.durationSec);
  }

  function renderAudit() {
    dom.auditSection.hidden = audit.length === 0;
    const fragment = document.createDocumentFragment();

    audit.forEach(function (entry) {
      const item = document.createElement('div');
      item.className = 'audit-item';

      const head = document.createElement('div');
      head.className = 'audit-head';
      const subject = document.createElement('span');
      subject.className = 'audit-subject';
      subject.textContent = entry.subject;
      const when = document.createElement('span');
      when.className = 'audit-when';
      when.textContent = '修改于 ' + Core.dateLabel(Core.dateKey(entry.at)) + ' ' +
        Core.formatTimeOfDay(entry.at);
      head.append(subject, when);

      const oldRow = document.createElement('div');
      oldRow.className = 'audit-row';
      const oldTag = document.createElement('span');
      oldTag.className = 'audit-tag';
      oldTag.textContent = '原';
      const oldValue = document.createElement('span');
      oldValue.className = 'audit-value';
      oldValue.textContent = formatAuditSide(entry.before);
      oldRow.append(oldTag, oldValue);

      const newRow = document.createElement('div');
      newRow.className = 'audit-row';
      const newTag = document.createElement('span');
      newTag.className = 'audit-tag is-new';
      newTag.textContent = '改';
      const newValue = document.createElement('span');
      newValue.className = 'audit-value';
      newValue.textContent = formatAuditSide(entry.after);
      newRow.append(newTag, newValue);

      item.append(head, oldRow, newRow);
      fragment.appendChild(item);
    });

    dom.auditList.replaceChildren(fragment);
  }

  function renderArchive() {
    renderTrash();
    renderAudit();
    const totals = Core.archiveTotals(state.sessions);
    dom.archiveStats.textContent = totals.count
      ? '累计 ' + Core.formatDuration(totals.totalSec) + ' · ' + totals.days + ' 天 · ' +
        totals.count + ' 段'
      : '还没有归档记录';
    dom.archiveEmpty.hidden = totals.count > 0;

    const groups = Core.groupByDate(state.sessions);
    const months = [];

    groups.forEach(function (group) {
      const monthKey = group.date.slice(0, 7);
      let month = months.length ? months[months.length - 1] : null;
      if (!month || month.key !== monthKey) {
        month = { key: monthKey, totalSec: 0, groups: [] };
        months.push(month);
      }
      month.totalSec += group.totalSec;
      month.groups.push(group);
    });

    const fragment = document.createDocumentFragment();
    months.forEach(function (month) {
      const section = document.createElement('section');
      section.className = 'archive-month';

      const head = document.createElement('div');
      head.className = 'month-head';
      const title = document.createElement('h3');
      title.className = 'month-title';
      title.textContent = Core.monthLabel(month.key);
      const monthTotal = document.createElement('span');
      monthTotal.textContent = Core.formatDuration(month.totalSec);
      head.append(title, monthTotal);
      section.appendChild(head);

      month.groups.forEach(function (group) {
        const block = document.createElement('div');
        block.className = 'day-block';

        const dayHead = document.createElement('div');
        dayHead.className = 'day-head';
        const dayTitle = document.createElement('strong');
        dayTitle.textContent = Core.dateLabel(group.date);
        const dayMeta = document.createElement('span');
        dayMeta.textContent = Core.weekdayName(group.date) + ' · ' +
          Core.formatDuration(group.totalSec);
        dayHead.append(dayTitle, dayMeta);
        block.appendChild(dayHead);

        const list = document.createElement('ul');
        list.className = 'record-list';
        group.sessions.forEach(function (session) {
          list.appendChild(buildRecord(session));
        });
        block.appendChild(list);
        section.appendChild(block);
      });

      fragment.appendChild(section);
    });

    dom.archiveList.replaceChildren(fragment);
  }

  function renderAll() {
    const now = Date.now();
    lastSeenDate = Core.dateKey(now);
    renderDate(now);
    renderSubjectChoices();
    renderMode();
    if (state.running) updateRunningText(now);
    renderToday(now);
    if (!dom.archivePage.hidden) renderArchive();
  }

  function startSession() {
    if (state.running) return;

    const subject = dom.subject.value.trim();
    if (!subject) {
      markSubjectInvalid('先选一下学科');
      if (customSubjectOpen) dom.subject.focus();
      return;
    }

    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }

    const now = Date.now();
    state.running = {
      id: Core.uid(),
      subject: Core.cleanSubject(subject),
      content: Core.cleanContent(dom.content.value),
      start: now
    };
    state.recentSubjects = Core.addRecentSubject(state.recentSubjects, subject);
    clearDraft();
    clearSubjectInvalid();
    saveState();
    renderAll();
  }

  function stopSession(endOverride) {
    const running = state.running;
    if (!running) return;

    const end = Number.isFinite(endOverride) ? endOverride : Date.now();
    const elapsed = end - running.start;

    if (elapsed < 1000) {
      state.running = null;
      saveState();
      renderAll();
      showToast('不足 1 秒，本次没有记录');
      return;
    }

    const segments = Core.splitSession({
      id: running.id,
      subject: running.subject,
      content: running.content,
      start: running.start,
      end: end
    });

    state.sessions = state.sessions.concat(segments);
    state.sessions.sort(function (a, b) { return a.start - b.start; });
    state.running = null;
    state.recentSubjects = Core.addRecentSubject(state.recentSubjects, running.subject);
    saveState();

    dom.subject.value = running.subject;
    dom.content.value = '';
    dom.contentPanel.open = false;
    clearDraft();
    writeDraft();
    renderAll();

    const totalSec = segments.reduce(function (sum, item) {
      return sum + item.durationSec;
    }, 0);
    showToast('已记录 · ' + Core.formatDuration(totalSec));
  }

  function openCorrectEnd() {
    const running = state.running;
    if (!running) return;

    correctReturnFocus = document.activeElement;
    const now = new Date();
    dom.correctDate.value = Core.dateKey(now);
    dom.correctTime.value = Core.formatTimeOfDay(now);
    dom.correctError.hidden = true;
    dom.correctMeta.textContent = '开始于 ' +
      Core.dateLabel(Core.dateKey(running.start)) + ' ' +
      Core.formatTimeOfDay(running.start) + ' · 已计时 ' +
      Core.formatDuration((Date.now() - running.start) / 1000);

    dom.correctModal.hidden = false;
    syncScrollLock();
    dom.correctSheet.focus({ preventScroll: true });
  }

  function closeCorrectEnd() {
    dom.correctModal.hidden = true;
    syncScrollLock();
    if (correctReturnFocus && correctReturnFocus.isConnected) {
      correctReturnFocus.focus({ preventScroll: true });
    }
  }

  function setCorrectError(message) {
    dom.correctError.textContent = message;
    dom.correctError.hidden = false;
  }

  function saveCorrectEnd() {
    const running = state.running;
    if (!running) {
      closeCorrectEnd();
      return;
    }

    const dateValue = dom.correctDate.value;
    const timeValue = dom.correctTime.value;
    if (!Core.isDateKey(dateValue) || !timeValue) {
      setCorrectError('请选择结束日期和时间');
      return;
    }

    const dateParts = dateValue.split('-').map(Number);
    const timeParts = timeValue.split(':').map(Number);
    if (timeParts.length < 2 || !Number.isFinite(timeParts[0]) ||
        !Number.isFinite(timeParts[1]) || timeParts[0] < 0 || timeParts[0] > 23 ||
        timeParts[1] < 0 || timeParts[1] > 59) {
      setCorrectError('结束时间不正确');
      return;
    }

    const end = new Date(dateParts[0], dateParts[1] - 1, dateParts[2],
      timeParts[0], timeParts[1], 0, 0).getTime();
    if (Core.dateKey(end) !== dateValue) {
      setCorrectError('结束日期不正确');
      return;
    }
    if (end <= running.start) {
      setCorrectError('结束时间要晚于开始时间');
      return;
    }
    if (end > Date.now() + 60 * 1000) {
      setCorrectError('结束时间不能晚于现在');
      return;
    }

    closeCorrectEnd();
    stopSession(end);
  }

  function syncScrollLock() {
    const locked = !dom.archivePage.hidden || !dom.editModal.hidden ||
      !dom.correctModal.hidden || !dom.manualModal.hidden || !dom.installModal.hidden ||
      dom.todayDrawer.classList.contains('is-open') || !dom.subjectLayer.hidden;
    document.body.classList.toggle('has-overlay', locked);
  }

  function openArchive() {
    if (isDrawerOpen()) closeDrawer();
    if (!dom.subjectLayer.hidden) closeSubjectCard();
    archiveReturnFocus = document.activeElement;
    dom.archivePage.hidden = false;
    dom.archivePage.scrollTop = 0;
    renderArchive();
    syncScrollLock();
    dom.closeArchive.focus({ preventScroll: true });
  }

  function closeArchive() {
    if (!dom.editModal.hidden) closeEditor();
    dom.archivePage.hidden = true;
    syncScrollLock();
    if (archiveReturnFocus && archiveReturnFocus.isConnected) {
      archiveReturnFocus.focus({ preventScroll: true });
    }
  }

  function isDrawerOpen() {
    return dom.todayDrawer.classList.contains('is-open');
  }

  function openDrawer() {
    if (isDrawerOpen()) return;
    if (!dom.subjectLayer.hidden) closeSubjectCard();
    dom.todayDrawer.classList.add('is-open');
    dom.drawerScrim.classList.add('is-visible');
    dom.todayDrawer.setAttribute('aria-hidden', 'false');
    dom.drawerTab.setAttribute('aria-expanded', 'true');
    dom.drawerBody.scrollTop = 0;
    renderToday(Date.now());
    syncScrollLock();
    dom.todayDrawer.focus({ preventScroll: true });
  }

  function closeDrawer() {
    if (!isDrawerOpen()) return;
    dom.todayDrawer.classList.remove('is-open');
    dom.drawerScrim.classList.remove('is-visible');
    dom.todayDrawer.setAttribute('aria-hidden', 'true');
    dom.drawerTab.setAttribute('aria-expanded', 'false');
    syncScrollLock();
    dom.drawerTab.focus({ preventScroll: true });
  }

  function todaySubjectTotals(now) {
    const todayKey = Core.dateKey(now);
    const totals = new Map();

    state.sessions.forEach(function (session) {
      if (session.date !== todayKey) return;
      totals.set(session.subject, (totals.get(session.subject) || 0) + session.durationSec);
    });

    if (state.running) {
      const seconds = Core.runningSecondsToday(state.running, now);
      if (seconds > 0) {
        totals.set(state.running.subject,
          (totals.get(state.running.subject) || 0) + seconds);
      }
    }

    return Array.from(totals.entries())
      .filter(function (entry) { return entry[1] > 0; })
      .sort(function (a, b) { return b[1] - a[1]; });
  }

  function openSubjectCard() {
    const rows = todaySubjectTotals(Date.now());
    if (!rows.length) return;

    const total = rows.reduce(function (sum, entry) { return sum + entry[1]; }, 0);
    const svgNS = 'http://www.w3.org/2000/svg';
    const segmentFragment = document.createDocumentFragment();
    const legendFragment = document.createDocumentFragment();
    let offset = 0;

    rows.forEach(function (entry, index) {
      const percent = total > 0 ? (entry[1] / total) * 100 : 0;
      const gap = rows.length > 1 ? 1.2 : 0;
      const length = Math.max(0.4, percent - gap);
      const color = SUBJECT_COLORS[index % SUBJECT_COLORS.length];

      const circle = document.createElementNS(svgNS, 'circle');
      circle.setAttribute('class', 'subject-ring-segment');
      circle.setAttribute('cx', '60');
      circle.setAttribute('cy', '60');
      circle.setAttribute('r', '46');
      circle.setAttribute('pathLength', '100');
      circle.setAttribute('stroke', color);
      circle.setAttribute('stroke-dasharray', '0 100');
      circle.setAttribute('stroke-dashoffset', String(-offset));
      segmentFragment.appendChild(circle);

      const row = document.createElement('div');
      row.className = 'subject-legend-row';
      const dot = document.createElement('span');
      dot.className = 'subject-dot';
      dot.style.background = color;
      const name = document.createElement('span');
      name.className = 'subject-name';
      name.textContent = entry[0];
      const duration = document.createElement('span');
      duration.className = 'subject-duration';
      duration.textContent = Core.formatDuration(entry[1]);
      row.append(dot, name, duration);
      legendFragment.appendChild(row);

      const segmentLength = length;
      window.requestAnimationFrame(function () {
        circle.style.strokeDasharray = segmentLength + ' ' + (100 - segmentLength);
      });
      offset += percent;
    });

    dom.subjectRingSegments.replaceChildren(segmentFragment);
    dom.subjectList.replaceChildren(legendFragment);
    dom.subjectCardTotal.textContent = rows.length + ' 个学科';
    dom.subjectRingTotal.textContent = Core.formatDuration(total);
    dom.subjectLayer.hidden = false;
    dom.todayButton.classList.add('is-active');

    const rect = dom.todayButton.getBoundingClientRect();
    const cardMax = Math.min(window.innerHeight * 0.72, 560);
    const top = Math.max(76, Math.min(rect.bottom + 12,
      window.innerHeight - cardMax - 16));
    dom.subjectLayer.style.setProperty('--subject-top', top + 'px');

    syncScrollLock();
    dom.subjectCard.focus({ preventScroll: true });
  }

  function closeSubjectCard() {
    if (dom.subjectLayer.hidden) return;
    dom.subjectLayer.hidden = true;
    dom.todayButton.classList.remove('is-active');
    syncScrollLock();
    dom.todayButton.focus({ preventScroll: true });
  }

  function anyOverlayOpen() {
    return !dom.archivePage.hidden || !dom.editModal.hidden ||
      !dom.correctModal.hidden || !dom.manualModal.hidden ||
      !dom.installModal.hidden || isDrawerOpen() || !dom.subjectLayer.hidden;
  }

  function isFormControl(target) {
    return Boolean(target && target.closest &&
      target.closest('input, textarea, select, summary, label'));
  }

  let todayPressTimer = null;
  let todayPressX = 0;
  let todayPressY = 0;

  function cancelTodayPress() {
    if (todayPressTimer) window.clearTimeout(todayPressTimer);
    todayPressTimer = null;
  }

  function handleTodayPressStart(event) {
    if (event.button != null && event.button !== 0) return;
    todayPressX = event.clientX;
    todayPressY = event.clientY;
    cancelTodayPress();
    todayPressTimer = window.setTimeout(function () {
      todayPressTimer = null;
      openSubjectCard();
    }, 520);
  }

  function handleTodayPressMove(event) {
    if (!todayPressTimer) return;
    if (Math.abs(event.clientX - todayPressX) > 10 ||
        Math.abs(event.clientY - todayPressY) > 10) {
      cancelTodayPress();
    }
  }

  function handleTodayKeydown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openSubjectCard();
  }

  let swipeStartX = 0;
  let swipeStartY = 0;
  let swipeTarget = null;
  let swipeTracking = false;

  function handleSwipeStart(event) {
    if (event.touches.length !== 1) {
      swipeTracking = false;
      return;
    }
    swipeStartX = event.touches[0].clientX;
    swipeStartY = event.touches[0].clientY;
    swipeTarget = event.target;
    swipeTracking = true;
  }

  function handleSwipeEnd(event) {
    if (!swipeTracking) return;
    swipeTracking = false;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - swipeStartX;
    const dy = touch.clientY - swipeStartY;

    if (dy < -56 && Math.abs(dx) < 80 &&
        !anyOverlayOpen() && !isFormControl(swipeTarget)) {
      openDrawer();
      return;
    }
    if (dy > 64 && isDrawerOpen() && dom.drawerBody.scrollTop <= 0 &&
        dom.todayDrawer.contains(swipeTarget)) {
      closeDrawer();
    }
  }

  function openEditor(id) {
    const session = state.sessions.find(function (item) { return item.id === id; });
    if (!session) return;

    editorReturnFocus = document.activeElement;
    editingId = id;
    editTimeDirty = false;
    dom.editSubject.value = session.subject;
    dom.editContent.value = session.content;
    dom.editDate.value = session.date;
    dom.editStart.value = Core.formatTimeOfDay(session.start);
    dom.editMinutes.value = String(Math.max(1, Math.round(session.durationSec / 60)));
    dom.editTimeError.hidden = true;
    dom.editTimePanel.open = false;
    dom.editMeta.textContent = Core.dateLabel(session.date) + ' · ' +
      Core.weekdayName(session.date) + ' · ' + Core.formatTimeOfDay(session.start) + '–' +
      Core.formatTimeOfDay(session.end) + ' · ' + Core.formatDuration(session.durationSec);
    dom.editSubjectField.classList.remove('is-invalid');
    dom.editModal.hidden = false;
    syncScrollLock();
    dom.editSheet.focus({ preventScroll: true });
  }

  function closeEditor() {
    dom.editModal.hidden = true;
    dom.editSubjectField.classList.remove('is-invalid');
    dom.editTimeError.hidden = true;
    dom.editTimePanel.open = false;
    editTimeDirty = false;
    editingId = null;
    syncScrollLock();
    if (editorReturnFocus && editorReturnFocus.isConnected) {
      editorReturnFocus.focus({ preventScroll: true });
    } else if (!dom.archivePage.hidden) {
      dom.closeArchive.focus({ preventScroll: true });
    }
  }

  function setEditTimeError(message) {
    dom.editTimeError.textContent = message;
    dom.editTimeError.hidden = false;
    dom.editTimePanel.open = true;
  }

  function updateEditedTime(session) {
    const dateValue = dom.editDate.value;
    const startValue = dom.editStart.value;
    if (!Core.isDateKey(dateValue) || !startValue) {
      setEditTimeError('请选择日期和开始时间');
      return false;
    }

    const timeParts = startValue.split(':').map(Number);
    if (timeParts.length < 2 || !Number.isFinite(timeParts[0]) ||
        !Number.isFinite(timeParts[1]) || timeParts[0] < 0 || timeParts[0] > 23 ||
        timeParts[1] < 0 || timeParts[1] > 59) {
      setEditTimeError('开始时间不正确');
      return false;
    }

    const dateParts = dateValue.split('-').map(Number);
    const start = new Date(dateParts[0], dateParts[1] - 1, dateParts[2],
      timeParts[0], timeParts[1], 0, 0).getTime();
    if (Core.dateKey(start) !== dateValue) {
      setEditTimeError('日期不正确');
      return false;
    }

    const minutes = Math.round(Number(dom.editMinutes.value));
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
      setEditTimeError('时长请填 1–1440 分钟');
      dom.editMinutes.focus();
      return false;
    }

    const end = start + minutes * 60 * 1000;
    if (start > Date.now() + 60 * 1000) {
      setEditTimeError('开始时间不能晚于现在');
      return false;
    }
    if (end > Date.now() + 60 * 1000) {
      setEditTimeError('结束时间不能晚于现在');
      return false;
    }
    if (end > Core.nextDayStart(start)) {
      setEditTimeError('一条记录不能跨天，跨天请分段补记');
      return false;
    }

    session.start = start;
    session.end = end;
    session.date = dateValue;
    session.durationSec = Math.max(1, Math.round((end - start) / 1000));
    return true;
  }

  function openInstallGuide() {
    installReturnFocus = document.activeElement;

    const ios = isIOS();
    dom.installGuideIos.hidden = !ios;
    dom.installGuideGeneric.hidden = ios;

    let browserNote = '';
    if (ios && /micromessenger/i.test(navigator.userAgent)) {
      browserNote = '当前是微信内置浏览器，请先点右上角「…」→「在 Safari 中打开」，再按上面步骤添加。';
    } else if (ios && !isSafariOnIOS()) {
      browserNote = '当前不是 Safari。请复制下面的网址，在 Safari 中打开后再添加。';
    }
    dom.installBrowserNote.textContent = browserNote;
    dom.installBrowserNote.hidden = !browserNote;

    dom.installModal.hidden = false;
    syncScrollLock();
    dom.installSheet.focus({ preventScroll: true });
  }

  function closeInstallGuide() {
    dom.installModal.hidden = true;
    syncScrollLock();
    if (installReturnFocus && installReturnFocus.isConnected) {
      installReturnFocus.focus({ preventScroll: true });
    }
  }

  function legacyCopyText(text) {
    return new Promise(function (resolve, reject) {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '0';
      area.style.left = '-9999px';
      document.body.appendChild(area);
      area.select();
      area.setSelectionRange(0, area.value.length);
      let copied = false;
      try {
        copied = document.execCommand('copy');
      } catch (_) {
        copied = false;
      }
      area.remove();
      if (copied) resolve();
      else reject(new Error('copy failed'));
    });
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(function () {
        return legacyCopyText(text);
      });
    }
    return legacyCopyText(text);
  }

  function copyCurrentLink() {
    copyText(location.href).then(function () {
      showToast('网址已复制，去 Safari 粘贴打开');
    }).catch(function () {
      showToast('复制失败，请手动复制地址栏网址');
    });
  }

  function setManualError(message) {
    dom.manualError.textContent = message;
    dom.manualError.hidden = false;
  }

  function clearManualError() {
    dom.manualError.hidden = true;
  }

  function openManualRecord() {
    manualReturnFocus = document.activeElement;
    const start = new Date(Date.now() - 30 * 60 * 1000);

    dom.manualDate.value = Core.dateKey(start);
    dom.manualStart.value = Core.formatTimeOfDay(start);
    dom.manualMinutes.value = '30';
    dom.manualSubject.value = dom.subject.value.trim() || state.recentSubjects[0] || '';
    dom.manualContent.value = '';
    clearManualError();

    dom.manualModal.hidden = false;
    syncScrollLock();
    dom.manualSheet.focus({ preventScroll: true });
  }

  function closeManualRecord() {
    dom.manualModal.hidden = true;
    syncScrollLock();
    if (manualReturnFocus && manualReturnFocus.isConnected) {
      manualReturnFocus.focus({ preventScroll: true });
    }
  }

  function saveManualRecord() {
    const subject = dom.manualSubject.value.trim();
    if (!subject) {
      setManualError('先写一下学科');
      dom.manualSubject.focus();
      return;
    }

    const dateValue = dom.manualDate.value;
    const timeValue = dom.manualStart.value;
    if (!Core.isDateKey(dateValue) || !timeValue) {
      setManualError('请选择日期和开始时间');
      return;
    }

    const dateParts = dateValue.split('-').map(Number);
    const timeParts = timeValue.split(':').map(Number);
    if (timeParts.length < 2 || !Number.isFinite(timeParts[0]) ||
        !Number.isFinite(timeParts[1]) || timeParts[0] < 0 || timeParts[0] > 23 ||
        timeParts[1] < 0 || timeParts[1] > 59) {
      setManualError('开始时间不正确');
      return;
    }

    const start = new Date(dateParts[0], dateParts[1] - 1, dateParts[2],
      timeParts[0], timeParts[1], 0, 0).getTime();
    if (Core.dateKey(start) !== dateValue) {
      setManualError('日期不正确');
      return;
    }

    const minutes = Math.round(Number(dom.manualMinutes.value));
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
      setManualError('时长请填 1–1440 分钟');
      dom.manualMinutes.focus();
      return;
    }

    const end = start + minutes * 60 * 1000;
    if (start > Date.now() + 60 * 1000) {
      setManualError('开始时间不能晚于现在');
      return;
    }
    if (end > Date.now() + 60 * 1000) {
      setManualError('结束时间不能晚于现在');
      return;
    }

    const segments = Core.splitSession({
      id: Core.uid(),
      subject: subject,
      content: Core.cleanContent(dom.manualContent.value),
      start: start,
      end: end
    });
    if (!segments.length) {
      setManualError('这段记录的时间不正确');
      return;
    }

    state.sessions = state.sessions.concat(segments);
    state.sessions.sort(function (a, b) { return a.start - b.start; });
    state.recentSubjects = Core.addRecentSubject(state.recentSubjects, subject);
    saveState();
    renderToday(Date.now());
    renderArchive();
    closeManualRecord();

    const totalSec = segments.reduce(function (sum, item) {
      return sum + item.durationSec;
    }, 0);
    showToast('已补记 · ' + Core.formatDuration(totalSec));
  }

  function saveEditedRecord() {
    if (!editingId) return;
    const subject = dom.editSubject.value.trim();
    if (!subject) {
      dom.editSubjectField.classList.add('is-invalid');
      dom.editSubject.focus();
      showToast('学科不能为空');
      return;
    }

    const session = state.sessions.find(function (item) { return item.id === editingId; });
    if (!session) {
      closeEditor();
      return;
    }

    let timeBefore = null;
    if (editTimeDirty) {
      timeBefore = auditSnapshot(session);
      if (!updateEditedTime(session)) return;
    }

    session.subject = Core.cleanSubject(subject);
    session.content = Core.cleanContent(dom.editContent.value);
    if (timeBefore) addAudit(session, timeBefore);
    state.recentSubjects = Core.addRecentSubject(state.recentSubjects, subject);
    saveState();
    renderSubjectChoices();
    renderToday(Date.now());
    renderArchive();
    closeEditor();
    showToast('已保存');
  }

  function deleteSession(id) {
    const session = state.sessions.find(function (item) { return item.id === id; });
    if (!session) return false;

    const message = '删除这条记录？\n\n' + session.subject + ' · ' +
      Core.formatDuration(session.durationSec) + '\n可以在「最近删除」里找回。';
    if (!window.confirm(message)) return false;

    state.sessions = state.sessions.filter(function (item) { return item.id !== id; });
    trash.unshift({ session: session, deletedAt: Date.now() });
    trash = trash.slice(0, TRASH_MAX);
    saveTrash();
    saveState();
    renderToday(Date.now());
    renderArchive();

    showToast('已删除', {
      actionLabel: '撤销',
      duration: 8000,
      action: function () { restoreFromTrash(id); }
    });
    return true;
  }

  function deleteEditedRecord() {
    if (!editingId) return;
    if (!deleteSession(editingId)) return;
    closeEditor();
  }

  function handleRecordClick(event) {
    const deleteButton = event.target.closest('button[data-delete-id]');
    if (deleteButton) {
      deleteSession(deleteButton.dataset.deleteId);
      return;
    }

    const editButton = event.target.closest('button[data-edit-id]');
    if (!editButton) return;
    openEditor(editButton.dataset.editId);
  }

  function downloadFile(filename, text, mimeType) {
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function shareOrDownload(filename, text, mimeType) {
    if (typeof File === 'function' && navigator.share && navigator.canShare) {
      try {
        const file = new File([text], filename, { type: mimeType });
        if (navigator.canShare({ files: [file] })) {
          navigator.share({ files: [file], title: filename }).catch(function (error) {
            if (error && error.name === 'AbortError') return;
            downloadFile(filename, text, mimeType);
            showToast('已导出');
          });
          return true;
        }
      } catch (_) {
        /* 分享不可用时走下载 */
      }
    }
    downloadFile(filename, text, mimeType);
    return false;
  }

  function exportBackup() {
    if (!state.sessions.length) {
      showToast('还没有记录可导出');
      return;
    }
    const data = Core.toBackup(state.sessions, state.recentSubjects);
    const filename = '学习计时备份-' + Core.dateKey(Date.now()) + '.json';
    const shared = shareOrDownload(filename, JSON.stringify(data, null, 2),
      'application/json;charset=utf-8');
    if (!shared) showToast('备份已导出');
  }

  function exportCsv() {
    if (!state.sessions.length) {
      showToast('还没有记录可导出');
      return;
    }
    const filename = '学习计时-' + Core.dateKey(Date.now()) + '.csv';
    const shared = shareOrDownload(filename, '\ufeff' + Core.toCsv(state.sessions),
      'text/csv;charset=utf-8');
    if (!shared) showToast('CSV 已导出');
  }

  function importBackupFile(file) {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      showToast('文件太大，无法导入');
      return;
    }

    file.text().then(function (text) {
      const backup = Core.parseBackup(text);
      if (!backup) {
        showToast('无法识别这个备份文件');
        return;
      }
      const result = Core.mergeSessions(state.sessions, backup.sessions);
      if (!result.added) {
        showToast('没有新的记录');
        return;
      }
      state.sessions = result.sessions;
      backup.recentSubjects.forEach(function (name) {
        state.recentSubjects = Core.addRecentSubject(state.recentSubjects, name);
      });
      saveState();
      renderSubjectChoices();
      renderToday(Date.now());
      renderArchive();
      showToast('已导入 ' + result.added + ' 条记录');
    }).catch(function () {
      showToast('读取文件失败');
    });
  }

  function handleInstall() {
    if (isStandalone()) {
      showToast('已经安装到桌面了');
      return;
    }

    if (deferredInstallPrompt) {
      const promptEvent = deferredInstallPrompt;
      deferredInstallPrompt = null;
      promptEvent.prompt();
      promptEvent.userChoice.then(function (choice) {
        if (choice && choice.outcome === 'accepted') {
          showToast('正在安装');
        }
      }).catch(function () {
        /* ignore */
      });
      return;
    }

    openInstallGuide();
  }

  function bindEvents() {
    dom.setupForm.addEventListener('submit', function (event) {
      event.preventDefault();
      startSession();
    });

    dom.stopBtn.addEventListener('click', stopSession);
    dom.correctEndBtn.addEventListener('click', openCorrectEnd);

    dom.drawerTab.addEventListener('click', openDrawer);
    dom.drawerHandle.addEventListener('click', closeDrawer);
    dom.drawerScrim.addEventListener('click', closeDrawer);

    dom.todayButton.addEventListener('pointerdown', handleTodayPressStart);
    dom.todayButton.addEventListener('pointermove', handleTodayPressMove);
    dom.todayButton.addEventListener('pointerup', cancelTodayPress);
    dom.todayButton.addEventListener('pointercancel', cancelTodayPress);
    dom.todayButton.addEventListener('pointerleave', cancelTodayPress);
    dom.todayButton.addEventListener('keydown', handleTodayKeydown);
    dom.todayButton.addEventListener('contextmenu', function (event) {
      event.preventDefault();
    });

    dom.subjectLayer.addEventListener('click', function (event) {
      if (event.target.closest('[data-close-subjects]')) closeSubjectCard();
    });

    document.addEventListener('touchstart', handleSwipeStart, { passive: true });
    document.addEventListener('touchend', handleSwipeEnd, { passive: true });

    dom.correctModal.addEventListener('click', function (event) {
      if (event.target.closest('[data-close-correct]')) closeCorrectEnd();
    });
    dom.correctCancel.addEventListener('click', closeCorrectEnd);
    dom.correctSave.addEventListener('click', saveCorrectEnd);
    [dom.correctDate, dom.correctTime].forEach(function (field) {
      field.addEventListener('input', function () {
        dom.correctError.hidden = true;
      });
      field.addEventListener('change', function () {
        dom.correctError.hidden = true;
      });
    });

    dom.subject.addEventListener('input', function () {
      customSubjectOpen = true;
      clearSubjectInvalid();
      syncSubjectPicker();
      scheduleDraftSave();
    });

    dom.customSubjectBtn.addEventListener('click', function () {
      if (customSubjectOpen) {
        dom.subject.focus();
        return;
      }
      customSubjectOpen = true;
      dom.subject.value = '';
      clearSubjectInvalid();
      syncSubjectPicker();
      dom.subject.focus();
      scheduleDraftSave();
    });

    dom.content.addEventListener('input', scheduleDraftSave);

    dom.subjectChips.addEventListener('click', function (event) {
      const button = event.target.closest('button[data-subject]');
      if (!button) return;
      dom.subject.value = button.dataset.subject;
      customSubjectOpen = false;
      clearSubjectInvalid();
      syncSubjectPicker();
      scheduleDraftSave();
    });

    dom.todayList.addEventListener('click', handleRecordClick);
    dom.archiveList.addEventListener('click', handleRecordClick);
    dom.trashList.addEventListener('click', function (event) {
      const button = event.target.closest('button[data-restore-id]');
      if (!button) return;
      restoreFromTrash(button.dataset.restoreId);
    });

    dom.openTotal.addEventListener('click', openArchive);
    dom.closeArchive.addEventListener('click', closeArchive);
    dom.openManual.addEventListener('click', openManualRecord);
    dom.openManualArchive.addEventListener('click', openManualRecord);

    dom.editModal.addEventListener('click', function (event) {
      if (event.target.closest('[data-close-edit]')) closeEditor();
    });

    dom.manualModal.addEventListener('click', function (event) {
      if (event.target.closest('[data-close-manual]')) closeManualRecord();
    });

    dom.manualForm.addEventListener('submit', function (event) {
      event.preventDefault();
      saveManualRecord();
    });
    dom.manualCancel.addEventListener('click', closeManualRecord);

    [dom.manualDate, dom.manualStart, dom.manualMinutes, dom.manualSubject,
      dom.manualContent].forEach(function (field) {
      field.addEventListener('input', clearManualError);
      field.addEventListener('change', clearManualError);
    });

    dom.installModal.addEventListener('click', function (event) {
      if (event.target.closest('[data-close-install]')) closeInstallGuide();
    });

    dom.closeInstall.addEventListener('click', closeInstallGuide);
    dom.copyLink.addEventListener('click', copyCurrentLink);

    dom.editSubject.addEventListener('input', function () {
      dom.editSubjectField.classList.remove('is-invalid');
    });

    [dom.editDate, dom.editStart, dom.editMinutes].forEach(function (field) {
      field.addEventListener('input', function () {
        editTimeDirty = true;
        dom.editTimeError.hidden = true;
      });
      field.addEventListener('change', function () {
        editTimeDirty = true;
        dom.editTimeError.hidden = true;
      });
    });

    dom.saveRecord.addEventListener('click', saveEditedRecord);
    dom.deleteRecord.addEventListener('click', deleteEditedRecord);

    dom.exportBackup.addEventListener('click', exportBackup);
    dom.exportCsv.addEventListener('click', exportCsv);

    dom.importTrigger.addEventListener('click', function () {
      dom.importFile.click();
    });

    dom.importFile.addEventListener('change', function () {
      const file = dom.importFile.files && dom.importFile.files[0];
      importBackupFile(file);
      dom.importFile.value = '';
    });

    dom.installBtn.addEventListener('click', handleInstall);

    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      if (!dom.installModal.hidden) {
        closeInstallGuide();
      } else if (!dom.correctModal.hidden) {
        closeCorrectEnd();
      } else if (!dom.manualModal.hidden) {
        closeManualRecord();
      } else if (!dom.editModal.hidden) {
        closeEditor();
      } else if (!dom.subjectLayer.hidden) {
        closeSubjectCard();
      } else if (isDrawerOpen()) {
        closeDrawer();
      } else if (!dom.archivePage.hidden) {
        closeArchive();
      }
    });

    window.addEventListener('beforeinstallprompt', function (event) {
      event.preventDefault();
      deferredInstallPrompt = event;
    });

    window.addEventListener('appinstalled', function () {
      deferredInstallPrompt = null;
      dom.installBtn.hidden = true;
      if (!dom.installModal.hidden) closeInstallGuide();
      showToast('已安装到桌面');
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) renderAll();
    });

    window.addEventListener('pageshow', function (event) {
      if (event.persisted) renderAll();
    });

    window.addEventListener('beforeunload', function () {
      if (!state.running) writeDraft();
    });
  }

  function startTicker() {
    window.setInterval(function () {
      const now = Date.now();
      if (state.running) {
        updateRunningText(now);
        const todayKey = Core.dateKey(now);
        dom.todayTotal.textContent = Core.formatDuration(
          Core.liveTotalForDate(state.sessions, state.running, todayKey, now)
        );
        dom.weekTotal.textContent = Core.formatDuration(
          Core.weeklySeconds(state.sessions, state.running, now)
        );
        if (todayKey !== lastSeenDate) {
          lastSeenDate = todayKey;
          renderAll();
        }
      } else {
        const todayKey = Core.dateKey(now);
        if (todayKey !== lastSeenDate) {
          lastSeenDate = todayKey;
          renderAll();
        }
      }
    }, 250);
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () {
        /* 离线缓存失败不影响使用 */
      });
    });
  }

  function init() {
    bindEvents();
    restoreDraft();
    renderAll();
    startTicker();
    registerServiceWorker();

    if (isStandalone()) {
      dom.installBtn.hidden = true;
    }

    if (canShareBackup()) {
      dom.exportBackup.textContent = '分享备份';
      dom.exportCsv.textContent = '分享 CSV';
    }

    if (loadFailed) {
      showToast('本机记录读取失败，已从空记录开始');
    }
  }

  init();
})();
