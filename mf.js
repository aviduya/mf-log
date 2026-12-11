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

  // Links are /mf#d=... After a handoff, leave the history entry on /mf.html
  // (this same file, no payload). The next /mf#d=... link is then a different
  // URL, so Safari has to load it instead of reusing this document.
  function parkedPath(pathname) {
    var path = pathname || '';
    if (path.length >= 5 && path.slice(-5).toLowerCase() === '.html') {
      return path;
    }
    return path + '.html';
  }

  function createBridge(win) {
    // Decoded payload we already handed to Shortcuts for this document.
    var lastDelivered = null;
    // True once that payload is no longer in the URL. A later hashchange
    // that brings a payload back is a new tap, even if the JSON matches.
    var urlCleared = false;

    function showError(message) {
      var msg = win.document.getElementById('msg');
      var open = win.document.getElementById('open');
      if (msg) {
        msg.textContent = message;
      }
      // Drop any previous shortcut link so a failed new payload can't
      // still open the food we logged last time.
      if (open) {
        open.hidden = true;
        open.removeAttribute('href');
      }
    }

    function handoff(opts) {
      var reportEmpty = !!(opts && opts.reportEmpty);
      var force = !!(opts && opts.force);
      var raw = readPayload(win.location.hash, win.location.search);

      if (raw === null || raw === '') {
        if (lastDelivered !== null) {
          urlCleared = true;
        } else if (reportEmpty) {
          showError(buildShortcutUrl(raw).error);
        }
        return;
      }

      // pageshow, focus, and visibility all run for one tap. Don't launch
      // the shortcut again for the payload we just handed off.
      if (raw === lastDelivered && !force) {
        return;
      }

      var result = buildShortcutUrl(raw);
      if (result.error) {
        showError(result.error);
        return;
      }

      var msg = win.document.getElementById('msg');
      var open = win.document.getElementById('open');
      if (msg) {
        msg.textContent = '';
      }
      if (open) {
        open.setAttribute('href', result.url);
        open.hidden = false;
      }

      // Set this before replaceState or location.href, both of which can
      // re-enter via pageshow/hashchange/focus on some browsers.
      lastDelivered = raw;
      urlCleared = false;
      try {
        win.history.replaceState(null, '', parkedPath(win.location.pathname));
      } catch (e) {
        // Some browsers restrict replaceState; the redirect still works.
      }
      if (!readPayload(win.location.hash, win.location.search)) {
        urlCleared = true;
      }
      try {
        win.location.href = result.url;
      } catch (e2) {
        // Leave the button in place when the custom scheme is blocked.
      }
    }

    function onHashChange() {
      var raw = readPayload(win.location.hash, win.location.search);
      if (raw === null || raw === '') {
        return;
      }
      // force only after the previous payload was stripped, or when the
      // fragment actually changed. A second hashchange for the hash we
      // just consumed must not launch twice.
      if (raw !== lastDelivered || urlCleared) {
        handoff({ force: true });
      }
    }

    // Initial pageshow (persisted false) runs after the load-time handoff
    // has cleared the URL. Back-forward cache restores also fire pageshow;
    // older iOS builds report persisted false, so don't require the flag.
    function onPageShow() {
      handoff();
    }

    function onVisible() {
      var state = win.document.visibilityState;
      if (state && state !== 'visible') {
        return;
      }
      handoff();
    }

    function start() {
      win.addEventListener('hashchange', onHashChange);
      win.addEventListener('pageshow', onPageShow);
      win.addEventListener('focus', onVisible);
      win.addEventListener('resume', onVisible);
      win.document.addEventListener('visibilitychange', onVisible);
      handoff({ reportEmpty: true });
    }

    return { start: start };
  }

  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    createBridge(window).start();
  }

  // Exported for Node tests only; harmless in the browser.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      readPayload: readPayload,
      buildShortcutUrl: buildShortcutUrl,
      createBridge: createBridge
    };
  }
})();
