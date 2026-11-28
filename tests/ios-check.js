'use strict';

/* 开发用：连接 9222 端口的 Chrome，模拟 iPhone Safari / 微信 / Chrome 检查安装引导。 */

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const PORT = 9222;
const APP_URL = process.env.APP_URL || 'http://127.0.0.1:4173/';
const SHOTS = path.join(__dirname, '..', 'shots');

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 ' +
  '(KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const IPHONE_WECHAT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 ' +
  '(KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.50(0x1800322f) NetType/WIFI Language/zh_CN';
const IPHONE_CHROME =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 ' +
  '(KHTML, like Gecko) CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1';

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
      throw new Error(result.exceptionDetails.text || '页面脚本执行失败');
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
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const targets = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((res) => res.json());
      const page = targets.find((item) => item.type === 'page' && item.url.startsWith(APP_URL));
      if (page) return page;
    } catch (_) {
      /* 等待 Chrome */
    }
    await sleep(200);
  }
  throw new Error('没有找到 Chrome 调试目标');
}

async function main() {
  const target = await findTarget();
  const client = new Client(target.webSocketDebuggerUrl);
  await client.open();

  try {
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    // 真机 iOS 没有 beforeinstallprompt，这里屏蔽桌面 Chrome 的安装事件以模拟 Safari
    await client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `window.addEventListener('beforeinstallprompt', function (event) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }, true);`
    });
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
      screenWidth: 390,
      screenHeight: 844
    });

    async function loadWith(ua) {
      await client.send('Emulation.setUserAgentOverride', {
        userAgent: ua,
        platform: 'iPhone',
        acceptLanguage: 'zh-CN,zh;q=0.9'
      });
      await client.send('Page.reload', { ignoreCache: false });
      await sleep(300);
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const ready = await client.evaluate(`(() => {
          return Boolean(window.StudyCore) &&
            document.querySelector('#todayDate') &&
            document.querySelector('#todayDate').textContent.length > 0 &&
            document.styleSheets.length > 0;
        })()`);
        if (ready) break;
        await sleep(250);
      }
      assert.equal(await client.evaluate(`window.innerWidth`), 390);
    }

    await loadWith(IPHONE_SAFARI);
    const safari = await client.evaluate(`(() => ({
      installLabel: document.querySelector('#installBtn').textContent,
      installVisible: !document.querySelector('#installBtn').hidden,
      scrollWidth: document.documentElement.scrollWidth
    }))()`);
    console.log('iPhone Safari：', JSON.stringify(safari));
    assert.equal(safari.installLabel, '添加到主屏幕');
    assert.equal(safari.installVisible, true);
    assert.equal(safari.scrollWidth, 390);

    await client.evaluate(`document.querySelector('#installBtn').click()`);
    await sleep(250);
    const safariGuide = await client.evaluate(`(() => ({
      modal: !document.querySelector('#installModal').hidden,
      iosGuide: !document.querySelector('#installGuideIos').hidden,
      genericGuide: !document.querySelector('#installGuideGeneric').hidden,
      browserNote: document.querySelector('#installBrowserNote').hidden
        ? '' : document.querySelector('#installBrowserNote').textContent,
      copyButton: document.querySelector('#copyLink').textContent,
      scrollWidth: document.documentElement.scrollWidth
    }))()`);
    console.log('Safari 安装引导：', JSON.stringify(safariGuide));
    assert.equal(safariGuide.modal, true);
    assert.equal(safariGuide.iosGuide, true);
    assert.equal(safariGuide.genericGuide, false);
    assert.equal(safariGuide.browserNote, '');
    assert.equal(safariGuide.copyButton, '复制当前网址');
    assert.equal(safariGuide.scrollWidth, 390);
    await client.screenshot('e2e-ios-install.png');
    await client.evaluate(`document.querySelector('#closeInstall').click()`);
    await sleep(150);

    await loadWith(IPHONE_WECHAT);
    await client.evaluate(`document.querySelector('#installBtn').click()`);
    await sleep(200);
    const wechatGuide = await client.evaluate(`(() => ({
      note: document.querySelector('#installBrowserNote').hidden
        ? '' : document.querySelector('#installBrowserNote').textContent,
      iosGuide: !document.querySelector('#installGuideIos').hidden
    }))()`);
    console.log('微信内打开：', JSON.stringify(wechatGuide));
    assert.equal(wechatGuide.iosGuide, true);
    assert.match(wechatGuide.note, /微信/);
    assert.match(wechatGuide.note, /Safari/);
    await client.evaluate(`document.querySelector('#closeInstall').click()`);

    await loadWith(IPHONE_CHROME);
    await client.evaluate(`document.querySelector('#installBtn').click()`);
    await sleep(200);
    const chromeGuide = await client.evaluate(`(() => ({
      note: document.querySelector('#installBrowserNote').hidden
        ? '' : document.querySelector('#installBrowserNote').textContent
    }))()`);
    console.log('iPhone Chrome：', JSON.stringify(chromeGuide));
    assert.match(chromeGuide.note, /不是 Safari/);

    console.log('\niOS 安装引导检查全部通过，截图已保存。');
  } finally {
    try {
      await client.send('Browser.close');
    } catch (_) {
      /* already closed */
    }
    client.close();
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
