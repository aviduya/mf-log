'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var http = require('node:http');
var os = require('node:os');
var path = require('node:path');
var childProcess = require('node:child_process');

var APPLE = '{"food":"Apple","grams":100}';
var BANANA = '{"food":"Banana","grams":80}';
var CHERRY = '{"food":"Cherry","grams":40}';

function shortcut(raw) {
  return 'shortcuts://run-shortcut?name=MF%20Log&input=text&text=' + encodeURIComponent(raw);
}

function hashFor(raw) {
  return '#d=' + encodeURIComponent(raw);
}

function findChrome() {
  var candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/local/bin/google-chrome'
  ];
  for (var i = 0; i < candidates.length; i++) {
    if (candidates[i] && fs.existsSync(candidates[i])) return candidates[i];
  }
  return null;
}

function startServer(root) {
  var server = http.createServer(function (req, res) {
    var url = new URL(req.url, 'http://127.0.0.1');
    var file = null;
    if (url.pathname === '/mf' || url.pathname === '/mf.html') file = 'mf.html';
    else if (url.pathname === '/mf.js') file = 'mf.js';
    if (!file) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    var body = fs.readFileSync(path.join(root, file));
    var type = file.slice(-3) === '.js' ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8';
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-store'
    });
    res.end(body);
  });
  return new Promise(function (resolve) {
    server.listen(0, '127.0.0.1', function () {
      resolve({
        server: server,
        port: server.address().port,
        close: function () {
          return new Promise(function (done) { server.close(done); });
        }
      });
    });
  });
}

function waitForChromePort(chrome) {
  return new Promise(function (resolve, reject) {
    var buf = '';
    var settled = false;
    var timer = setTimeout(function () {
      if (settled) return;
      settled = true;
      reject(new Error('Chrome did not open DevTools.\n' + buf));
    }, 15000);
    function onExit(code) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error('Chrome exited ' + code + '\n' + buf));
    }
    function onData(chunk) {
      buf += chunk.toString();
      var match = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (!match || settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.stdout.removeListener('data', onData);
      chrome.stderr.removeListener('data', onData);
      chrome.removeListener('exit', onExit);
      resolve(match[1]);
    }
    chrome.stdout.on('data', onData);
    chrome.stderr.on('data', onData);
    chrome.on('exit', onExit);
  });
}

function cdpConnect(wsUrl) {
  var ws = new WebSocket(wsUrl);
  var nextId = 0;
  var pending = new Map();
  var listeners = [];
  var api = {
    send: function (method, params, sessionId) {
      var id = ++nextId;
      return new Promise(function (resolve, reject) {
        pending.set(id, { resolve: resolve, reject: reject });
        var payload = { id: id, method: method, params: params || {} };
        if (sessionId) payload.sessionId = sessionId;
        ws.send(JSON.stringify(payload));
      });
    },
    on: function (fn) { listeners.push(fn); },
    close: function () { ws.close(); }
  };
  return new Promise(function (resolve, reject) {
    var timer = setTimeout(function () {
      reject(new Error('DevTools socket did not open'));
    }, 10000);
    ws.addEventListener('open', function () {
      clearTimeout(timer);
      resolve(api);
    });
    ws.addEventListener('error', function (err) {
      clearTimeout(timer);
      reject(err.error || err);
    });
    ws.addEventListener('message', function (ev) {
      var msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        var waiter = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) waiter.reject(new Error(JSON.stringify(msg.error)));
        else waiter.resolve(msg.result);
        return;
      }
      for (var i = 0; i < listeners.length; i++) listeners[i](msg);
    });
  });
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

async function evaluate(client, sessionId, expression) {
  var result = await client.send('Runtime.evaluate', {
    expression: expression,
    returnByValue: true,
    awaitPromise: true
  }, sessionId);
  if (result.exceptionDetails) {
    throw new Error('evaluate failed: ' + JSON.stringify(result.exceptionDetails));
  }
  return result.result.value;
}

test('headless Chrome: a new fragment or full /mf load launches that payload once', { timeout: 60000 }, async function (t) {
  var chromePath = findChrome();
  if (!chromePath) {
    t.skip('Chrome is not installed');
    return;
  }
  if (typeof WebSocket !== 'function') {
    t.skip('This Node has no global WebSocket');
    return;
  }

  var root = path.join(__dirname, '..');
  var web = await startServer(root);
  var profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-chrome-'));
  var chrome = childProcess.spawn(chromePath, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profile,
    'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  var client;
  t.after(async function () {
    if (client) {
      try { client.close(); } catch (e) { /* already closed */ }
    }
    if (chrome.exitCode === null) {
      chrome.kill('SIGKILL');
      await new Promise(function (resolve) {
        chrome.once('exit', resolve);
        setTimeout(resolve, 2000);
      });
    }
    await web.close();
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch (e) { /* profile cleanup is best-effort */ }
  });

  var browserWs = await waitForChromePort(chrome);
  client = await cdpConnect(browserWs);
  var created = await client.send('Target.createTarget', { url: 'about:blank' });
  var attached = await client.send('Target.attachToTarget', {
    targetId: created.targetId,
    flatten: true
  });
  var sessionId = attached.sessionId;

  await client.send('Page.enable', {}, sessionId);
  await client.send('Runtime.enable', {}, sessionId);

  // location.href = shortcuts:// is a real navigation. Headless Chrome has no
  // Shortcut to open, and Location.prototype.href is not patchable here, so
  // record the navigation Chrome was asked to start.
  var navs = [];
  client.on(function (msg) {
    if (!msg || msg.sessionId !== sessionId) return;
    if (msg.method !== 'Page.frameRequestedNavigation') return;
    var url = msg.params && msg.params.url;
    if (url && String(url).indexOf('shortcuts:') === 0) navs.push(String(url));
  });

  var pageStateExpression = [
    '({',
    '  href: location.href,',
    '  hash: location.hash,',
    '  pathname: location.pathname,',
    '  button: (function () {',
    '    var el = document.getElementById("open");',
    '    return el ? { hidden: el.hidden, href: el.getAttribute("href") } : null;',
    '  })(),',
    '  msg: (document.getElementById("msg") || {}).textContent || ""',
    '})'
  ].join('\n');

  async function settle() {
    var state = null;
    var start = Date.now();
    var lastError = null;
    while (Date.now() - start < 5000) {
      try {
        state = await evaluate(client, sessionId, pageStateExpression);
        if (state && state.pathname === '/mf.html' && state.hash === '' && state.button) return state;
      } catch (e) {
        lastError = e;
      }
      await sleep(50);
    }
    throw new Error('page did not settle: ' + (state ? JSON.stringify(state) : lastError));
  }

  async function openFood(raw) {
    var before = navs.length;
    var expected = shortcut(raw);
    await client.send('Page.navigate', {
      url: 'http://127.0.0.1:' + web.port + '/mf' + hashFor(raw)
    }, sessionId);
    var start = Date.now();
    while (Date.now() - start < 10000) {
      if (navs.length === before + 1 && navs[before] === expected) {
        var state = await settle();
        state.navs = navs.slice(before, before + 1);
        return state;
      }
      await sleep(50);
    }
    throw new Error('timed out waiting for ' + raw + ' navs=' + JSON.stringify(navs));
  }

  var first = await openFood(APPLE);
  assert.deepEqual(first.navs, [shortcut(APPLE)]);
  assert.equal(first.pathname, '/mf.html');
  assert.equal(first.hash, '');
  assert.equal(first.href.indexOf('Apple'), -1);
  assert.equal(first.href.indexOf('d='), -1);
  assert.equal(first.button.hidden, false);
  assert.equal(first.button.href, shortcut(APPLE));
  assert.equal(first.msg, '');

  // Same document, fragment only: Safari's reuse path. Wait long enough
  // for pageshow/focus/visibility echoes to land.
  await evaluate(client, sessionId, 'location.hash = ' + JSON.stringify(hashFor(BANANA)));
  var bananaStart = Date.now();
  while (navs.length < 2 && Date.now() - bananaStart < 5000) await sleep(50);
  await sleep(400);
  var second = await settle();
  assert.deepEqual(navs, [shortcut(APPLE), shortcut(BANANA)]);
  assert.equal(second.hash, '');
  assert.equal(second.pathname, '/mf.html');
  assert.equal(second.href.indexOf('Banana'), -1);
  assert.equal(second.button.href, shortcut(BANANA));

  // Back-forward cache style: hash updated, hashchange not fired.
  await evaluate(client, sessionId, [
    'history.replaceState(null, "", ' + JSON.stringify('/mf.html' + hashFor(CHERRY)) + ');',
    'window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));',
    'window.dispatchEvent(new Event("focus"));',
    'document.dispatchEvent(new Event("visibilitychange"));',
    'window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false }));'
  ].join('\n'));
  var cherryStart = Date.now();
  while (navs.length < 3 && Date.now() - cherryStart < 5000) await sleep(50);
  await sleep(300);
  assert.deepEqual(navs, [shortcut(APPLE), shortcut(BANANA), shortcut(CHERRY)]);

  // Restoring the payload we just handed off must not launch it again.
  await evaluate(client, sessionId, [
    'history.replaceState(null, "", ' + JSON.stringify('/mf.html' + hashFor(CHERRY)) + ');',
    'window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));',
    'window.dispatchEvent(new Event("focus"));',
    'document.dispatchEvent(new Event("visibilitychange"));'
  ].join('\n'));
  await sleep(300);
  assert.deepEqual(navs.slice(), [shortcut(APPLE), shortcut(BANANA), shortcut(CHERRY)]);

  // A brand-new /mf#d= load, as the parked /mf.html entry forces.
  var fifth = await openFood(BANANA);
  assert.deepEqual(fifth.navs, [shortcut(BANANA)]);
  assert.equal(fifth.pathname, '/mf.html');
  assert.equal(fifth.hash, '');
  assert.equal(fifth.button.href, shortcut(BANANA));
  await sleep(400);
  assert.deepEqual(navs.slice(navs.length - 1), [shortcut(BANANA)]);
  assert.equal(navs.length, 4);
});
