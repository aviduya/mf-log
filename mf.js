(function () {
  'use strict';

  var MAX_LEN = 4000;
  var SHORTCUT_PREFIX = 'shortcuts://run-shortcut?name=MF%20Log&input=text&text=';

  // Read the payload: fragment (#d=...) first, then query (?d=...).
  // Fragments are never sent to the server; query strings may be logged by the CDN.
  function readPayload(hash, search) {
    var h = hash || '';
    if (h.charAt(0) === '#') {
      h = h.slice(1);
    }
    var fromHash = new URLSearchParams(h).get('d');
    if (fromHash !== null) {
      return fromHash;
    }
    return new URLSearchParams(search || '').get('d');
  }

  // Validate and build the shortcuts:// URL. Returns {url} or {error}.
  function buildShortcutUrl(raw) {
    if (raw === null || raw === '') {
      return { error: 'No food payload.' };
    }
    if (raw.length > MAX_LEN) {
      return { error: 'Payload is too long.' };
    }
    var parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return { error: "Payload isn't valid JSON." };
    }
    if (parsed === null || typeof parsed !== 'object') {
      return { error: "Payload isn't valid JSON." };
    }
    return { url: SHORTCUT_PREFIX + encodeURIComponent(raw) };
  }

  function run() {
    var msg = document.getElementById('msg');
    var open = document.getElementById('open');
    var raw = readPayload(location.hash, location.search);
    var result = buildShortcutUrl(raw);
    if (result.error) {
      msg.textContent = result.error;
      return;
    }
    open.setAttribute('href', result.url);
    open.hidden = false;
    // Drop the payload from the address bar and this history entry.
    try {
      history.replaceState(null, '', location.pathname);
    } catch (e) {
      // Ignore: some browsers restrict replaceState; the redirect still works.
    }
    location.href = result.url;
  }

  if (typeof document !== 'undefined') {
    run();
  }

  // Exported for Node tests only; harmless in the browser.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { readPayload: readPayload, buildShortcutUrl: buildShortcutUrl };
  }
})();
