'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var bridge = require('../mf.js');

var APPLE = '{"food":"Apple","grams":100}';
var BANANA = '{"food":"Banana","grams":80}';
var ORIGIN = 'https://aviduya.github.io';

function shortcut(raw) {
  return 'shortcuts://run-shortcut?name=MF%20Log&input=text&text=' + encodeURIComponent(raw);
}

function hashFor(raw) {
  return '#d=' + encodeURIComponent(raw);
}

function createFakeWindow(href) {
  var current = new URL(href);
  var navigations = [];
  var replacements = [];
  var listeners = Object.create(null);
  var open = {
    hidden: true,
    href: '',
    setAttribute: function (name, value) {
      if (name === 'href') this.href = String(value);
    },
    removeAttribute: function (name) {
      if (name === 'href') this.href = '';
    }
  };
  var msg = { textContent: '' };

  function add(target, type, fn) {
    var key = target + ':' + type;
    if (!listeners[key]) listeners[key] = [];
    listeners[key].push(fn);
  }

  function emit(target, type, event) {
    var list = listeners[target + ':' + type] || [];
    for (var i = 0; i < list.length; i++) {
      list[i].call(win, event || {});
    }
  }

  var loc = {};
  Object.defineProperties(loc, {
    hash: { get: function () { return current.hash; } },
    search: { get: function () { return current.search; } },
    pathname: { get: function () { return current.pathname; } },
    href: {
      get: function () { return current.href; },
      set: function (value) {
        var next = String(value);
        // External scheme: Safari keeps this document and opens the app.
        if (next.indexOf('shortcuts:') === 0) {
          navigations.push(next);
          return;
        }
        current = new URL(next, current);
      }
    }
  });

  var win = {
    location: loc,
    document: {
      visibilityState: 'visible',
      getElementById: function (id) {
        if (id === 'msg') return msg;
        if (id === 'open') return open;
        return null;
      },
      addEventListener: function (type, fn) { add('document', type, fn); }
    },
    history: {
      replaceState: function (_state, _title, next) {
        current = new URL(next, current);
        replacements.push(current.href);
      }
    },
    addEventListener: function (type, fn) { add('window', type, fn); },
    navigations: navigations,
    replacements: replacements,
    open: open,
    msg: msg,
    emit: emit,
    setHref: function (next) { current = new URL(next); }
  };
  return win;
}

function startAt(href) {
  var win = createFakeWindow(href);
  bridge.createBridge(win).start();
  return win;
}

function page(raw) {
  return ORIGIN + '/mf-log/mf' + hashFor(raw);
}

test('readPayload prefers the fragment and falls back to the query', function () {
  assert.equal(bridge.readPayload(hashFor(APPLE), ''), APPLE);
  assert.equal(bridge.readPayload('', '?d=' + encodeURIComponent(APPLE)), APPLE);
  assert.equal(
    bridge.readPayload(hashFor(APPLE), '?d=' + encodeURIComponent(BANANA)),
    APPLE
  );
  assert.equal(bridge.readPayload('#x=1', '?d=' + encodeURIComponent(BANANA)), BANANA);
  assert.equal(bridge.readPayload('', ''), null);
  assert.equal(bridge.readPayload('#d=', ''), '');
});

test('buildShortcutUrl keeps the previous validation rules', function () {
  assert.deepEqual(bridge.buildShortcutUrl(null), { error: 'No food payload.' });
  assert.deepEqual(bridge.buildShortcutUrl(''), { error: 'No food payload.' });
  assert.equal(bridge.buildShortcutUrl(APPLE).url, shortcut(APPLE));
  assert.equal(bridge.buildShortcutUrl('[1,2]').url, shortcut('[1,2]'));
  assert.deepEqual(bridge.buildShortcutUrl('['), { error: "Payload isn't valid JSON." });
  assert.deepEqual(bridge.buildShortcutUrl('null'), { error: "Payload isn't valid JSON." });
  assert.deepEqual(bridge.buildShortcutUrl('1'), { error: "Payload isn't valid JSON." });
  assert.deepEqual(bridge.buildShortcutUrl('"hi"'), { error: "Payload isn't valid JSON." });
  assert.deepEqual(bridge.buildShortcutUrl('true'), { error: "Payload isn't valid JSON." });
  assert.equal(bridge.buildShortcutUrl(new Array(4000).fill('a').join('')).error, "Payload isn't valid JSON.");
  assert.equal(bridge.buildShortcutUrl(new Array(4001).fill('a').join('')).error, 'Payload is too long.');
});

test('the page CSP and script source stay as they are', function () {
  var html = fs.readFileSync(path.join(__dirname, '..', 'mf.html'), 'utf8');
  assert.match(
    html,
    /Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"/
  );
  assert.match(html, /<script src="mf\.js"><\/script>/);
  assert.equal((html.match(/<script/g) || []).length, 1);
});

test('first fragment load hands the payload off once and parks off /mf', function () {
  var win = startAt(page(APPLE));
  assert.deepEqual(win.navigations, [shortcut(APPLE)]);
  assert.equal(win.open.hidden, false);
  assert.equal(win.open.href, shortcut(APPLE));
  assert.equal(win.msg.textContent, '');
  assert.equal(win.replacements.length, 1);
  var parked = new URL(win.replacements[0]);
  assert.equal(parked.pathname, '/mf-log/mf.html');
  assert.equal(parked.search, '');
  assert.equal(parked.hash, '');
  assert.equal(parked.href.indexOf('Apple'), -1);
  assert.equal(win.location.hash, '');
  assert.equal(win.location.search, '');
});

test('query fallback hands off once and does not leave d in the URL', function () {
  var win = startAt(ORIGIN + '/mf-log/mf?d=' + encodeURIComponent(APPLE));
  assert.deepEqual(win.navigations, [shortcut(APPLE)]);
  var parked = new URL(win.replacements[0]);
  assert.equal(parked.pathname, '/mf-log/mf.html');
  assert.equal(parked.search, '');
  assert.equal(parked.hash, '');
});

test('a missing payload shows the error and does not redirect', function () {
  var win = startAt(ORIGIN + '/mf-log/mf');
  assert.deepEqual(win.navigations, []);
  assert.equal(win.msg.textContent, 'No food payload.');
  assert.equal(win.open.hidden, true);
  assert.equal(win.open.href, '');
  assert.equal(win.replacements.length, 0);
});

test('hashchange to a new payload launches that payload, not the previous one', function () {
  var win = startAt(page(APPLE));
  win.setHref(ORIGIN + '/mf-log/mf.html' + hashFor(BANANA));
  win.emit('window', 'hashchange', {});
  assert.deepEqual(win.navigations, [shortcut(APPLE), shortcut(BANANA)]);
  assert.equal(win.open.href, shortcut(BANANA));
  var parked = new URL(win.replacements[win.replacements.length - 1]);
  assert.equal(parked.pathname, '/mf-log/mf.html');
  assert.equal(parked.hash, '');
  assert.equal(parked.href.indexOf('Banana'), -1);
});

test('one new tap that also fires pageshow, focus, visibility, and resume launches once', function () {
  var win = startAt(page(APPLE));
  win.setHref(ORIGIN + '/mf-log/mf.html' + hashFor(BANANA));
  win.emit('window', 'hashchange', {});
  win.emit('window', 'pageshow', { persisted: true });
  win.emit('window', 'pageshow', { persisted: false });
  win.emit('window', 'focus', {});
  win.emit('window', 'resume', {});
  win.emit('document', 'visibilitychange', {});
  win.emit('window', 'hashchange', {});
  assert.deepEqual(win.navigations, [shortcut(APPLE), shortcut(BANANA)]);
});

test('bfcache restore with a new hash and no hashchange launches the new payload once', function () {
  var win = startAt(page(APPLE));
  assert.equal(win.open.href, shortcut(APPLE));
  win.setHref(ORIGIN + '/mf-log/mf.html' + hashFor(BANANA));
  win.emit('window', 'pageshow', { persisted: true });
  win.emit('window', 'pageshow', { persisted: true });
  win.emit('window', 'focus', {});
  win.emit('document', 'visibilitychange', {});
  assert.deepEqual(win.navigations, [shortcut(APPLE), shortcut(BANANA)]);
  assert.equal(win.open.href, shortcut(BANANA));
});

test('bfcache restore that still shows the previous hash does not launch it again', function () {
  var win = startAt(page(APPLE));
  win.setHref(page(APPLE));
  win.emit('window', 'pageshow', { persisted: true });
  win.emit('window', 'pageshow', { persisted: false });
  win.emit('window', 'focus', {});
  win.emit('window', 'resume', {});
  win.emit('document', 'visibilitychange', {});
  assert.deepEqual(win.navigations, [shortcut(APPLE)]);
});

test('returning from Shortcuts with the payload already stripped does not launch again', function () {
  var win = startAt(page(APPLE));
  assert.equal(win.location.hash, '');
  win.emit('window', 'pageshow', { persisted: true });
  win.emit('window', 'focus', {});
  win.emit('window', 'resume', {});
  win.document.visibilityState = 'hidden';
  win.emit('document', 'visibilitychange', {});
  win.document.visibilityState = 'visible';
  win.emit('document', 'visibilitychange', {});
  assert.deepEqual(win.navigations, [shortcut(APPLE)]);
  assert.equal(win.msg.textContent, '');
});

test('the same food can be logged again when a new fragment navigation brings it back', function () {
  var win = startAt(page(APPLE));
  win.setHref(ORIGIN + '/mf-log/mf.html' + hashFor(APPLE));
  win.emit('window', 'hashchange', {});
  win.emit('window', 'pageshow', { persisted: true });
  win.emit('window', 'focus', {});
  assert.deepEqual(win.navigations, [shortcut(APPLE), shortcut(APPLE)]);
});

test('a replaceState that throws still does not double-launch, and a later payload does', function () {
  var win = createFakeWindow(page(APPLE));
  win.history.replaceState = function () {
    throw new Error('replaceState blocked');
  };
  bridge.createBridge(win).start();
  assert.deepEqual(win.navigations, [shortcut(APPLE)]);
  win.emit('window', 'pageshow', { persisted: true });
  win.emit('window', 'hashchange', {});
  win.emit('window', 'focus', {});
  assert.deepEqual(win.navigations, [shortcut(APPLE)]);

  win.setHref(page(BANANA));
  win.emit('window', 'hashchange', {});
  win.emit('window', 'pageshow', { persisted: true });
  win.emit('window', 'hashchange', {});
  assert.deepEqual(win.navigations, [shortcut(APPLE), shortcut(BANANA)]);
});

test('a hashchange fired synchronously by replaceState does not launch twice', function () {
  var win = createFakeWindow(page(APPLE));
  var orig = win.history.replaceState;
  win.history.replaceState = function () {
    orig.apply(win.history, arguments);
    win.emit('window', 'hashchange', {});
  };
  bridge.createBridge(win).start();
  win.emit('window', 'pageshow', { persisted: false });
  assert.deepEqual(win.navigations, [shortcut(APPLE)]);
});

test('an invalid new payload does not launch and clears the previous button link', function () {
  var win = startAt(page(APPLE));
  win.setHref(ORIGIN + '/mf-log/mf.html#d=not-json');
  win.emit('window', 'hashchange', {});
  win.emit('window', 'pageshow', { persisted: true });
  win.emit('window', 'focus', {});
  assert.deepEqual(win.navigations, [shortcut(APPLE)]);
  assert.equal(win.msg.textContent, "Payload isn't valid JSON.");
  assert.equal(win.open.hidden, true);
  assert.equal(win.open.href, '');
});

test('a load that is already on mf.html still strips the payload without moving back to /mf', function () {
  var win = startAt(ORIGIN + '/mf-log/mf.html' + hashFor(APPLE));
  assert.deepEqual(win.navigations, [shortcut(APPLE)]);
  var parked = new URL(win.replacements[0]);
  assert.equal(parked.pathname, '/mf-log/mf.html');
  assert.equal(parked.hash, '');
  assert.equal(parked.search, '');
});
