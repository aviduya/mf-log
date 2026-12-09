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

If the automatic hand-off doesn't happen (for example, iOS only opens custom URL schemes after a tap in some cases), the page shows an **Open in Shortcuts** button.

Errors shown on the page:

- `No food payload.` — no `d` in the fragment or the query.
- `Payload is too long.` — decoded `d` is longer than 4000 characters.
- `Payload isn't valid JSON.` — `d` isn't valid JSON, or is a string, number, boolean, or null.

## Privacy

- Everything runs in the browser. This code does no logging, sets no cookies, stores nothing, and loads no external resources or analytics.
- GitHub's CDN may log request URLs, including query strings. URL fragments (`#...`) are never sent to the server, which is why the `#d=` form is preferred.
- The page clears `d` from the address bar and history entry with `history.replaceState` before redirecting.
- A Content-Security-Policy meta tag limits the page to its own script, and `Referrer-Policy: no-referrer` stops the URL from being passed on as a referrer.
- The repository is public, but it contains only this static code, no data.
