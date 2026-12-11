# mf-log

A tiny static page that forwards the browser to the **MF Log** iPhone Shortcut, which logs one food in MacroFactor through MacroFactor's official "Log by JSON" Shortcuts action.

It exists because some chat apps won't open `shortcuts://` links. An `https://` link opens normally, and this page hands off to the Shortcut.

## Usage

Preferred (payload in the URL fragment):

```
https://aviduya.github.io/mf-log/mf#d=<url-encoded JSON>
```

Also supported (payload in the query string):

```
https://aviduya.github.io/mf-log/mf?d=<url-encoded JSON>
```

`d` is one URL-encoded JSON food object (or array). The page validates it, then sends the browser to:

```
shortcuts://run-shortcut?name=MF%20Log&input=text&text=<url-encoded JSON>
```

If the automatic hand-off doesn't happen (for example, iOS only opens custom URL schemes after a tap in some cases), the page shows an **Open in Shortcuts** button. The button's link is updated to the payload from the latest link.

Each tap is handed off once. After the Shortcut opens, Safari often keeps this tab. A later link that only changes `#d=` can reuse that tab without reloading, or restore it from the back-forward cache, which used to launch the previous food again. The page reads the fragment on `hashchange`, on `pageshow` (including a back-forward cache restore), and when the tab becomes visible again. Those extra events for the same tap do not launch the Shortcut a second time.

Errors shown on the page:

- `No food payload.` — no `d` in the fragment or the query.
- `Payload is too long.` — decoded `d` is longer than 4000 characters.
- `Payload isn't valid JSON.` — `d` isn't valid JSON, or is a string, number, boolean, or null.

## Privacy

- Everything runs in the browser. This code does no logging, sets no cookies, stores nothing, and loads no external resources or analytics.
- GitHub's CDN may log request URLs, including query strings. URL fragments (`#...`) are never sent to the server, which is why the `#d=` form is preferred.
- The page clears `d` from the address bar and history entry with `history.replaceState` before redirecting. The entry is left on the `mf.html` URL for this same file (`https://aviduya.github.io/mf-log/mf.html`, no payload) so the next `/mf#d=...` link is a new page load instead of a fragment change on the tab Safari kept open.
- A Content-Security-Policy meta tag limits the page to its own script, and `Referrer-Policy: no-referrer` stops the URL from being passed on as a referrer.
- The repository is public, but it contains only this static code, no data.

## Tests

```
node --test
```

`test/mf.browser.test.js` drives headless Chrome through the real page (fragment change, back-forward `pageshow`, and a second full `/mf#d=` load). It skips itself when Chrome is not installed.
