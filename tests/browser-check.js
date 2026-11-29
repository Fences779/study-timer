'use strict';

/*
 * 开发用浏览器检查：需要先以 --remote-debugging-port=9222 启动 Chrome。
 * 用法见 README；会在 shots/ 下生成手机尺寸截图。
 */

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const PORT = 9222;
const APP_URL = process.env.APP_URL || 'http://127.0.0.1:4173/';
const SHOTS = path.join(__dirname, '..', 'shots');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class Client {
  constructor(url) {
    this.url = url;
    this.nextId = 0;
    this.pending = new Map();
    this.socket = null;
  }

  open() {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(this.url);
      this.socket = socket;
      socket.addEventListener('open', () => resolve());
      socket.addEventListener('error', (event) => reject(event.error || new Error('WebSocket error')));
      socket.addEventListener('message', (event) => {
        const message = JSON.parse(event.data);
        if (message.id && this.pending.has(message.id)) {
          const entry = this.pending.get(message.id);
          this.pending.delete(message.id);
          if (message.error) entry.reject(new Error(message.error.message));
          else entry.resolve(message.result);
        }
      });
    });
  }

  send(method, params = {}) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true
    });
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails.exception && result.exceptionDetails.exception.description;
      throw new Error(detail || result.exceptionDetails.text || '页面脚本执行失败');
    }
    return result.result.value;
  }

  async screenshot(name) {
    const result = await this.send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: false
    });
    fs.mkdirSync(SHOTS, { recursive: true });
    fs.writeFileSync(path.join(SHOTS, name), Buffer.from(result.data, 'base64'));
  }

  close() {
    if (this.socket) this.socket.close();
  }
}

async function findTarget() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await response.json();
      const page = targets.find((item) => item.type === 'page' && item.url.startsWith(APP_URL));
      if (page) return page;
    } catch (_) {
      /* Chrome 还没启动好 */
    }
    await sleep(200);
  }
  throw new Error('没有找到 Chrome 调试目标，请确认浏览器已启动');
}

async function main() {
  const target = await findTarget();
  const client = new Client(target.webSocketDebuggerUrl);
  await client.open();

  try {
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
      screenWidth: 390,
      screenHeight: 844
    });

    async function waitForApp(timeoutMs = 20000) {
      const startedAt = Date.now();
      while (Date.now() - startedAt < timeoutMs) {
        const ready = await client.evaluate(`(() => {
          return document.readyState === 'complete' &&
            document.styleSheets.length > 0 &&
            Boolean(document.querySelector('#setupForm')) &&
            getComputedStyle(document.body).margin === '0px';
        })()`);
        if (ready) return;
        await sleep(300);
      }
      throw new Error('页面样式加载超时');
    }

    await waitForApp();
    await client.evaluate(`localStorage.clear()`);
    await client.send('Page.navigate', { url: APP_URL });
    await waitForApp();

    const layout = await client.evaluate(`(() => {
      const rect = (selector) => {
        const node = document.querySelector(selector);
        if (!node) return null;
        const box = node.getBoundingClientRect();
        return { x: box.x, width: box.width, right: box.right, top: box.y, height: box.height };
      };
      const overflows = Array.from(document.querySelectorAll('body *'))
        .filter((node) => {
          const style = getComputedStyle(node);
          if (style.position === 'fixed' || style.display === 'none') return false;
          return node.getBoundingClientRect().right > window.innerWidth + 1;
        })
        .slice(0, 8)
        .map((node) => (node.id ? '#' + node.id : node.className || node.tagName));
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        app: rect('.app'),
        card: rect('.timer-card'),
        clock: rect('.clock'),
        todayButton: rect('#todayButton'),
        dockTotal: rect('#openTotal'),
        drawerTab: rect('#drawerTab'),
        todayTotal: rect('#todayTotal'),
        todayTotalText: document.querySelector('#todayTotal').textContent,
        weekTotalText: document.querySelector('#weekTotal').textContent,
        title: document.querySelector('h1').textContent,
        clockText: document.querySelector('#clock').textContent,
        allTimeText: document.querySelector('#allTimeTotal').textContent,
        allTimeMeta: document.querySelector('#allTimeMeta').textContent,
        drawerOpen: document.querySelector('#todayDrawer').classList.contains('is-open'),
        customSubjectHidden: document.querySelector('#customSubjectWrap').hidden,
        selectedChips: document.querySelectorAll('.chip.is-selected').length,
        chipTexts: Array.from(document.querySelectorAll('.chip')).map((node) => node.textContent),
        contentOpen: document.querySelector('#contentPanel').open,
        contentPlaceholder: document.querySelector('#content').placeholder,
        summaryText: document.querySelector('.content-panel summary').textContent,
        startBeforeContent: Boolean(
          document.querySelector('#startBtn').compareDocumentPosition(
            document.querySelector('#contentPanel')
          ) & Node.DOCUMENT_POSITION_FOLLOWING
        ),
        overflows
      };
    })()`);

    console.log('布局：', JSON.stringify(layout));
    assert.equal(layout.innerWidth, 390);
    assert.equal(layout.scrollWidth, 390, '页面不能出现横向滚动');
    assert.ok(layout.drawerTab && layout.drawerTab.right <= 390, '今日记录入口应在屏幕内');
    assert.ok(layout.dockTotal && layout.dockTotal.x < 100, '全部记录应在左下角');
    assert.ok(layout.todayTotal && layout.todayTotal.right <= 390, '今日累计应在屏幕内');
    assert.ok(layout.card.right <= 390, '计时卡片应在屏幕内');
    assert.equal(layout.todayTotalText, '0 分钟');
    assert.equal(layout.weekTotalText, '0 分钟');
    assert.match(layout.title, /^2026年/);
    assert.notEqual(layout.title, '学习计时');
    assert.equal(layout.clockText, '00:00');
    assert.equal(layout.allTimeText, '0 分钟');
    assert.equal(layout.allTimeMeta, '0 天 · 0 段');
    assert.equal(layout.drawerOpen, false);
    assert.equal(layout.customSubjectHidden, true);
    assert.equal(layout.selectedChips, 0);
    assert.deepEqual(layout.chipTexts, ['数学', '英语', '语文', '物理', '化学', '生物']);
    assert.equal(layout.contentOpen, false);
    assert.equal(layout.contentPlaceholder, '');
    assert.equal(layout.summaryText, '学习内容');
    assert.equal(layout.startBeforeContent, true);

    const manifest = await client.send('Page.getAppManifest');
    console.log('PWA manifest：', JSON.stringify({
      url: manifest.url,
      errors: manifest.errors,
      hasData: Boolean(manifest.data)
    }));
    assert.deepEqual(manifest.errors, []);

    await client.screenshot('e2e-home.png');

    const picker = await client.evaluate(`(() => {
      document.querySelector('#customSubjectBtn').click();
      const opened = !document.querySelector('#customSubjectWrap').hidden;
      const math = Array.from(document.querySelectorAll('#subjectChips .chip')).find(
        (chip) => chip.dataset.subject === '数学'
      );
      math.click();
      return {
        opened,
        closedAfterPreset: document.querySelector('#customSubjectWrap').hidden,
        selected: document.querySelectorAll('.chip.is-selected').length
      };
    })()`);
    console.log('学科选择：', JSON.stringify(picker));
    assert.equal(picker.opened, true);
    assert.equal(picker.closedAfterPreset, true);
    assert.equal(picker.selected, 1);

    const started = await client.evaluate(`(() => {
      document.querySelector('.content-panel summary').click();
      const panelOpened = document.querySelector('#contentPanel').open;
      const subjectChip = Array.from(document.querySelectorAll('#subjectChips .chip')).find(
        (chip) => chip.dataset.subject === '数学'
      );
      subjectChip.click();
      const content = document.querySelector('#content');
      content.value = '高数 3.2 洛必达法则 + 10 道题';
      content.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#startBtn').click();
      return {
        panelOpened,
        runningClass: document.body.classList.contains('is-running'),
        formHidden: document.querySelector('#setupForm').hidden,
        stopVisible: !document.querySelector('#stopBtn').hidden,
        stored: Boolean(JSON.parse(localStorage.getItem('study-timer.v1')).running)
      };
    })()`);

    console.log('开始计时：', JSON.stringify(started));
    assert.deepEqual(started, {
      panelOpened: true,
      runningClass: true,
      formHidden: true,
      stopVisible: true,
      stored: true
    });

    await sleep(4000);
    const running = await client.evaluate(`(() => {
      const state = JSON.parse(localStorage.getItem('study-timer.v1'));
      return {
        clock: document.querySelector('#clock').textContent,
        runningSubject: document.querySelector('#runningSubject').textContent,
        runningContent: document.querySelector('#runningContent').textContent,
        todayTotal: document.querySelector('#todayTotal').textContent,
        start: state.running.start
      };
    })()`);

    console.log('计时中：', JSON.stringify(running));
    assert.match(running.clock, /^\d{2}:\d{2}$/);
    assert.ok(Number(running.clock.slice(-2)) >= 2, '计时应该在走');
    assert.equal(running.runningSubject, '数学');
    assert.match(running.runningContent, /洛必达/);
    await client.screenshot('e2e-running.png');

    await client.evaluate(`document.querySelector('#stopBtn').click()`);
    await sleep(400);

    const stopped = await client.evaluate(`(() => {
      const state = JSON.parse(localStorage.getItem('study-timer.v1'));
      return {
        sessionCount: state.sessions.length,
        running: state.running,
        duration: state.sessions[0] && state.sessions[0].durationSec,
        subject: state.sessions[0] && state.sessions[0].subject,
        todayRecords: document.querySelectorAll('#todayList .record').length,
        todayTotal: document.querySelector('#todayTotal').textContent,
        clock: document.querySelector('#clock').textContent,
        subjectValue: document.querySelector('#subject').value,
        contentOpen: document.querySelector('#contentPanel').open
      };
    })()`);

    console.log('结束计时：', JSON.stringify(stopped));
    assert.equal(stopped.sessionCount, 1);
    assert.equal(stopped.running, null);
    assert.ok(stopped.duration >= 2);
    assert.equal(stopped.subject, '数学');
    assert.equal(stopped.todayRecords, 1);
    assert.notEqual(stopped.todayTotal, '0 分钟');
    assert.equal(stopped.clock, '00:00');
    assert.equal(stopped.subjectValue, '数学');
    assert.equal(stopped.contentOpen, false);
    await client.screenshot('e2e-recorded.png');

    await client.evaluate(`(() => {
      const target = document.querySelector('.app');
      const start = new Touch({ identifier: 1, target, clientX: 195, clientY: 700 });
      const end = new Touch({ identifier: 1, target, clientX: 195, clientY: 500 });
      target.dispatchEvent(new TouchEvent('touchstart', {
        bubbles: true, cancelable: true, touches: [start], targetTouches: [start], changedTouches: [start]
      }));
      target.dispatchEvent(new TouchEvent('touchend', {
        bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [end]
      }));
    })()`);
    await sleep(480);
    const drawer = await client.evaluate(`(() => ({
      open: document.querySelector('#todayDrawer').classList.contains('is-open'),
      records: document.querySelectorAll('#todayList .record').length,
      count: document.querySelector('#todayCount').textContent,
      ariaHidden: document.querySelector('#todayDrawer').getAttribute('aria-hidden')
    }))()`);
    console.log('今日记录抽屉：', JSON.stringify(drawer));
    assert.equal(drawer.open, true);
    assert.equal(drawer.records, 1);
    assert.equal(drawer.count, '1 段');
    assert.equal(drawer.ariaHidden, 'false');
    await client.screenshot('e2e-drawer.png');
    await client.evaluate(`document.querySelector('#drawerHandle').click()`);
    await sleep(380);

    await client.evaluate(`document.querySelector('#openTotal').click()`);
    await sleep(300);

    const archive = await client.evaluate(`(() => ({
      visible: !document.querySelector('#archivePage').hidden,
      stats: document.querySelector('#archiveStats').textContent,
      records: document.querySelectorAll('#archiveList .record').length,
      month: document.querySelector('#archiveList .month-head') && document.querySelector('#archiveList .month-head').textContent,
      scrollWidth: document.documentElement.scrollWidth
    }))()`);

    console.log('归档：', JSON.stringify(archive));
    assert.equal(archive.visible, true);
    assert.match(archive.stats, /1 段/);
    assert.equal(archive.records, 1);
    assert.match(archive.month, /2026年11月/);
    assert.equal(archive.scrollWidth, 390);
    await client.screenshot('e2e-archive.png');

    await client.evaluate(`document.querySelector('#archiveList .record-btn').click()`);
    await sleep(300);
    assert.equal(await client.evaluate(`document.querySelector('#editModal').hidden`), false);
    await client.screenshot('e2e-edit.png');

    const edited = await client.evaluate(`(() => {
      const input = document.querySelector('#editSubject');
      input.value = '高数';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const content = document.querySelector('#editContent');
      content.value = '第三章 洛必达法则，完成 10 道练习';

      const start = new Date(Date.now() - 90 * 60 * 1000);
      document.querySelector('#editTimePanel').open = true;
      document.querySelector('#editDate').value = StudyCore.dateKey(start);
      document.querySelector('#editStart').value = StudyCore.formatTimeOfDay(start);
      const minutes = document.querySelector('#editMinutes');
      minutes.value = '30';
      minutes.dispatchEvent(new Event('input', { bubbles: true }));

      document.querySelector('#saveRecord').click();
      const state = JSON.parse(localStorage.getItem('study-timer.v1'));
      return {
        modalHidden: document.querySelector('#editModal').hidden,
        subject: state.sessions[0].subject,
        content: state.sessions[0].content,
        duration: state.sessions[0].durationSec,
        date: state.sessions[0].date,
        weekTotal: document.querySelector('#weekTotal').textContent,
        auditVisible: !document.querySelector('#auditSection').hidden,
        auditText: document.querySelector('#auditList').textContent,
        archiveText: document.querySelector('#archiveList').textContent
      };
    })()`);

    console.log('编辑：', JSON.stringify(edited));
    assert.equal(edited.modalHidden, true);
    assert.equal(edited.subject, '高数');
    assert.match(edited.content, /10 道练习/);
    assert.equal(edited.duration, 1800);
    assert.equal(edited.weekTotal, '30 分钟');
    assert.equal(edited.auditVisible, true);
    assert.match(edited.auditText, /原/);
    assert.match(edited.auditText, /改/);
    assert.match(edited.auditText, /30 分钟/);
    assert.match(edited.archiveText, /高数/);
    assert.match(edited.archiveText, /30 分钟/);

    await client.evaluate(`document.querySelector('#closeArchive').click()`);
    await sleep(150);
    await client.send('Page.reload', { ignoreCache: false });
    await waitForApp();

    const reloaded = await client.evaluate(`(() => ({
      records: document.querySelectorAll('#todayList .record').length,
      subject: document.querySelector('#todayList .record-subject').textContent,
      todayTotal: document.querySelector('#todayTotal').textContent,
      weekTotal: document.querySelector('#weekTotal').textContent,
      width: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth
    }))()`);

    console.log('刷新后：', JSON.stringify(reloaded));
    assert.equal(reloaded.records, 1);
    assert.equal(reloaded.subject, '高数');
    assert.notEqual(reloaded.todayTotal, '0 分钟');
    assert.equal(reloaded.weekTotal, '30 分钟');
    assert.equal(reloaded.scrollWidth, 390);
    await client.screenshot('e2e-reload.png');

    await client.evaluate(`(() => {
      const button = document.querySelector('#todayButton');
      button.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true, button: 0, pointerId: 1, clientX: 120, clientY: 130
      }));
    })()`);
    await sleep(650);
    const subjectCard = await client.evaluate(`(() => ({
      visible: !document.querySelector('#subjectLayer').hidden,
      rows: document.querySelectorAll('#subjectList .subject-legend-row').length,
      segments: document.querySelectorAll('#subjectRingSegments circle').length,
      text: document.querySelector('#subjectList').textContent,
      ringTotal: document.querySelector('#subjectRingTotal').textContent,
      countLabel: document.querySelector('#subjectCardTotal').textContent
    }))()`);
    console.log('学科分布：', JSON.stringify(subjectCard));
    assert.equal(subjectCard.visible, true);
    assert.equal(subjectCard.rows, 1);
    assert.equal(subjectCard.segments, 1);
    assert.match(subjectCard.text, /高数/);
    assert.match(subjectCard.text, /30 分钟/);
    assert.equal(subjectCard.ringTotal, '30 分钟');
    assert.equal(subjectCard.countLabel, '1 个学科');
    await client.screenshot('e2e-subjects.png');
    await client.evaluate(`document.querySelector('.subject-scrim').click()`);
    await sleep(250);
    assert.equal(
      await client.evaluate(`document.querySelector('#subjectLayer').hidden`),
      true
    );

    await client.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: 'light' }]
    });
    await sleep(250);
    await client.screenshot('e2e-light.png');

    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 320,
      height: 720,
      deviceScaleFactor: 2,
      mobile: true,
      screenWidth: 320,
      screenHeight: 720
    });
    await sleep(250);
    const narrow = await client.evaluate(`(() => ({
      width: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      clock: document.querySelector('#clock').getBoundingClientRect().toJSON(),
      card: document.querySelector('.timer-card').getBoundingClientRect().toJSON(),
      overflow: Array.from(document.querySelectorAll('body *')).filter((node) => {
        const style = getComputedStyle(node);
        if (style.position === 'fixed' || style.display === 'none') return false;
        return node.getBoundingClientRect().right > window.innerWidth + 1;
      }).map((node) => node.id || node.className || node.tagName)
    }))()`);

    console.log('320px 窄屏：', JSON.stringify(narrow));
    assert.equal(narrow.width, 320);
    assert.equal(narrow.scrollWidth, 320);
    assert.deepEqual(narrow.overflow, []);
    await client.screenshot('e2e-320.png');

    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
      screenWidth: 390,
      screenHeight: 844
    });
    await client.send('Network.enable');
    const swReady = await client.evaluate(`Promise.race([
      navigator.serviceWorker.ready.then(() => true),
      new Promise((resolve) => setTimeout(() => resolve(false), 4000))
    ])`);
    const registrations = await client.evaluate(`navigator.serviceWorker.getRegistrations()
      .then((items) => items.map((item) => ({
        scope: item.scope,
        active: item.active && item.active.state,
        waiting: item.waiting && item.waiting.state,
        installing: item.installing && item.installing.state
      })))`);
    let controlled = await client.evaluate(
      `navigator.serviceWorker.controller ? true : false`
    );
    console.log('Service Worker：', JSON.stringify({ swReady, registrations, controlled }));

    if (!controlled) {
      await client.send('Page.reload', { ignoreCache: false });
      await waitForApp();
      controlled = await client.evaluate(
        `navigator.serviceWorker.controller ? true : false`
      );
      console.log('第二次刷新后 Service Worker 控制：', controlled);
    }
    assert.equal(controlled, true, 'Service Worker 应已接管页面');
    await client.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0
    });
    await client.send('Page.reload', { ignoreCache: false });
    await waitForApp();
    await sleep(300);

    await client.screenshot('e2e-offline.png');
    const offline = await client.evaluate(`(() => {
      const subject = document.querySelector('#todayList .record-subject');
      return {
        title: document.title,
        readyState: document.readyState,
        controlled: Boolean(navigator.serviceWorker.controller),
        records: document.querySelectorAll('#todayList .record').length,
        subject: subject ? subject.textContent : null,
        body: document.body ? document.body.innerText.slice(0, 300) : null
      };
    })()`);

    console.log('离线刷新：', JSON.stringify(offline));
    assert.equal(offline.records, 1);
    assert.equal(offline.subject, '高数');
    await client.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1
    });

    await client.evaluate(`document.querySelector('#openManual').click()`);
    await sleep(250);
    const manualOpened = await client.evaluate(`(() => ({
      open: !document.querySelector('#manualModal').hidden,
      date: document.querySelector('#manualDate').value,
      time: document.querySelector('#manualStart').value,
      minutes: document.querySelector('#manualMinutes').value,
      errorHidden: document.querySelector('#manualError').hidden
    }))()`);
    console.log('打开补记：', JSON.stringify(manualOpened));
    assert.equal(manualOpened.open, true);
    assert.match(manualOpened.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(manualOpened.time, /^\d{2}:\d{2}$/);
    assert.equal(manualOpened.minutes, '30');
    assert.equal(manualOpened.errorHidden, true);
    await client.screenshot('e2e-manual.png');

    const manualSaved = await client.evaluate(`(() => {
      const start = new Date(Date.now() - 10 * 60 * 1000);
      document.querySelector('#manualDate').value = StudyCore.dateKey(start);
      document.querySelector('#manualStart').value = StudyCore.formatTimeOfDay(start);
      document.querySelector('#manualMinutes').value = '5';
      document.querySelector('#manualSubject').value = '语文';
      document.querySelector('#manualContent').value = '补记：古诗背诵';
      document.querySelector('#manualSave').click();
      const state = JSON.parse(localStorage.getItem('study-timer.v1'));
      return {
        modalHidden: document.querySelector('#manualModal').hidden,
        sessions: state.sessions.length,
        subjects: state.sessions.map((item) => item.subject),
        records: document.querySelectorAll('#todayList .record').length,
        todayTotal: document.querySelector('#todayTotal').textContent
      };
    })()`);
    await sleep(300);

    console.log('补记结果：', JSON.stringify(manualSaved));
    assert.equal(manualSaved.modalHidden, true);
    assert.equal(manualSaved.sessions, 2);
    assert.ok(manualSaved.subjects.includes('语文'));
    assert.equal(manualSaved.records, 2);
    assert.notEqual(manualSaved.todayTotal, '0 分钟');
    await client.screenshot('e2e-manual-saved.png');

    await client.evaluate(`window.confirm = function () { return true; }`);
    const manualDeleteClicked = await client.evaluate(`(() => {
      const row = Array.from(document.querySelectorAll('#todayList .record')).find(
        (item) => item.querySelector('.record-subject').textContent === '语文'
      );
      if (!row) return false;
      row.querySelector('.record-delete').click();
      return true;
    })()`);
    await sleep(350);
    const afterManualDelete = await client.evaluate(`(() => {
      const state = JSON.parse(localStorage.getItem('study-timer.v1'));
      return {
        sessions: state.sessions.length,
        records: document.querySelectorAll('#todayList .record').length,
        todayTotal: document.querySelector('#todayTotal').textContent
      };
    })()`);
    console.log('删除补记：', JSON.stringify({ manualDeleteClicked, ...afterManualDelete }));
    assert.equal(manualDeleteClicked, true);
    assert.equal(afterManualDelete.sessions, 1);
    assert.equal(afterManualDelete.records, 1);
    assert.notEqual(afterManualDelete.todayTotal, '0 分钟');

    const undoClicked = await client.evaluate(`(() => {
      const button = document.querySelector('#toastAction');
      if (!button || button.hidden) return false;
      button.click();
      return true;
    })()`);
    await sleep(350);
    const afterUndo = await client.evaluate(`(() => {
      const state = JSON.parse(localStorage.getItem('study-timer.v1'));
      return {
        sessions: state.sessions.length,
        records: document.querySelectorAll('#todayList .record').length
      };
    })()`);
    console.log('撤销删除：', JSON.stringify({ undoClicked, ...afterUndo }));
    assert.equal(undoClicked, true);
    assert.equal(afterUndo.sessions, 2);
    assert.equal(afterUndo.records, 2);

    const manualDeleteAgain = await client.evaluate(`(() => {
      const row = Array.from(document.querySelectorAll('#todayList .record')).find(
        (item) => item.querySelector('.record-subject').textContent === '语文'
      );
      if (!row) return false;
      row.querySelector('.record-delete').click();
      return true;
    })()`);
    await sleep(350);
    assert.equal(manualDeleteAgain, true);

    const remainingDeleteClicked = await client.evaluate(`(() => {
      const button = document.querySelector('#todayList .record-delete');
      if (!button) return false;
      button.click();
      return true;
    })()`);
    await sleep(350);
    const afterAllDelete = await client.evaluate(`(() => {
      const state = JSON.parse(localStorage.getItem('study-timer.v1'));
      return {
        sessions: state.sessions.length,
        records: document.querySelectorAll('#todayList .record').length,
        todayTotal: document.querySelector('#todayTotal').textContent
      };
    })()`);
    console.log('删除记录：', JSON.stringify({ remainingDeleteClicked, ...afterAllDelete }));
    assert.equal(remainingDeleteClicked, true);
    assert.equal(afterAllDelete.sessions, 0);
    assert.equal(afterAllDelete.records, 0);
    assert.equal(afterAllDelete.todayTotal, '0 分钟');
    await client.screenshot('e2e-deleted.png');

    await client.evaluate(`document.querySelector('#openTotal').click()`);
    await sleep(300);
    const trashBeforeRestore = await client.evaluate(`(() => ({
      visible: !document.querySelector('#trashSection').hidden,
      count: document.querySelectorAll('#trashList .trash-item').length
    }))()`);
    console.log('最近删除：', JSON.stringify(trashBeforeRestore));
    assert.equal(trashBeforeRestore.visible, true);
    assert.equal(trashBeforeRestore.count, 2);

    await client.evaluate(`document.querySelector('#trashSection').open = true`);
    await sleep(150);
    await client.screenshot('e2e-trash.png');

    const restoreClicked = await client.evaluate(`(() => {
      const button = document.querySelector('#trashList .restore-btn');
      if (!button) return false;
      button.click();
      return true;
    })()`);
    await sleep(350);
    const afterRestore = await client.evaluate(`(() => {
      const state = JSON.parse(localStorage.getItem('study-timer.v1'));
      return {
        sessions: state.sessions.length,
        trashCount: document.querySelectorAll('#trashList .trash-item').length
      };
    })()`);
    console.log('恢复删除：', JSON.stringify({ restoreClicked, ...afterRestore }));
    assert.equal(restoreClicked, true);
    assert.equal(afterRestore.sessions, 1);
    assert.equal(afterRestore.trashCount, 1);

    await client.evaluate(`document.querySelector('#closeArchive').click()`);
    await sleep(150);

    const noContentStarted = await client.evaluate(`(() => {
      document.querySelector('#subject').value = '数学';
      document.querySelector('#subject').dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#content').value = '';
      document.querySelector('#content').dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#startBtn').click();
      return {
        running: document.body.classList.contains('is-running'),
        contentHidden: document.querySelector('#runningContent').hidden
      };
    })()`);
    assert.deepEqual(noContentStarted, { running: true, contentHidden: true });
    await sleep(1800);
    await client.evaluate(`document.querySelector('#stopBtn').click()`);
    await sleep(350);

    const noContentRecord = await client.evaluate(`(() => {
      const row = Array.from(document.querySelectorAll('#todayList .record')).find(
        (item) => item.querySelector('.record-subject').textContent === '数学'
      );
      return {
        found: Boolean(row),
        hasContent: row ? Boolean(row.querySelector('.record-content')) : null,
        placeholderVisible: document.body.innerText.includes('未填写具体内容')
      };
    })()`);
    console.log('无内容记录：', JSON.stringify(noContentRecord));
    assert.equal(noContentRecord.found, true);
    assert.equal(noContentRecord.hasContent, false);
    assert.equal(noContentRecord.placeholderVisible, false);
    await client.screenshot('e2e-no-content.png');

    await client.evaluate(`(() => {
      const state = JSON.parse(localStorage.getItem('study-timer.v1'));
      state.running = {
        id: 'test-long-running',
        subject: '英语',
        content: '',
        start: Date.now() - 4 * 60 * 60 * 1000
      };
      localStorage.setItem('study-timer.v1', JSON.stringify(state));
    })()`);
    await client.send('Page.reload', { ignoreCache: false });
    await waitForApp();
    await sleep(400);

    const longRunning = await client.evaluate(`(() => ({
      running: document.body.classList.contains('is-running'),
      clock: document.querySelector('#clock').textContent,
      correctVisible: !document.querySelector('#correctEndBtn').hidden
    }))()`);
    console.log('长时间计时：', JSON.stringify(longRunning));
    assert.equal(longRunning.running, true);
    assert.match(longRunning.clock, /^\d+:\d{2}:\d{2}$/);
    assert.equal(longRunning.correctVisible, true);

    await client.evaluate(`document.querySelector('#correctEndBtn').click()`);
    await sleep(250);
    const correctOpened = await client.evaluate(`(() => ({
      open: !document.querySelector('#correctModal').hidden,
      meta: document.querySelector('#correctMeta').textContent,
      date: document.querySelector('#correctDate').value,
      time: document.querySelector('#correctTime').value
    }))()`);
    console.log('修正结束：', JSON.stringify(correctOpened));
    assert.equal(correctOpened.open, true);
    assert.match(correctOpened.meta, /开始于/);
    assert.match(correctOpened.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(correctOpened.time, /^\d{2}:\d{2}$/);
    await client.screenshot('e2e-correct.png');

    const corrected = await client.evaluate(`(() => {
      const end = new Date(Date.now() - 2 * 60 * 60 * 1000);
      document.querySelector('#correctDate').value = StudyCore.dateKey(end);
      document.querySelector('#correctTime').value = StudyCore.formatTimeOfDay(end);
      document.querySelector('#correctSave').click();
      const state = JSON.parse(localStorage.getItem('study-timer.v1'));
      const english = state.sessions.filter((item) => item.subject === '英语');
      return {
        modalHidden: document.querySelector('#correctModal').hidden,
        running: state.running,
        englishCount: english.length,
        englishSeconds: english.reduce((sum, item) => sum + item.durationSec, 0),
        allTime: document.querySelector('#allTimeTotal').textContent
      };
    })()`);
    await sleep(350);

    console.log('修正结果：', JSON.stringify(corrected));
    assert.equal(corrected.modalHidden, true);
    assert.equal(corrected.running, null);
    assert.ok(corrected.englishCount >= 1);
    assert.ok(Math.abs(corrected.englishSeconds - 7200) <= 60);
    assert.notEqual(corrected.allTime, '0 分钟');
    await client.screenshot('e2e-corrected.png');

    console.log('\n浏览器检查全部通过，截图已保存到 shots/。');
  } finally {
    try {
      await client.send('Browser.close');
    } catch (_) {
      /* 浏览器可能已经关闭 */
    }
    client.close();
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
