# Old address → MisiKu (redirect site)

The app moved from `misi-intern.netlify.app` to **`misiku-app.netlify.app`**.
The folder `redirect-site/` is a tiny site to publish on the **old** address so that:

- old links, bookmarks and e-mail links open MisiKu (the page, `?today=` and `#tab` are kept);
- people who used the app **without an account** are not redirected straight away. Their data is stored in the browser under the old address, so they get a page with **Download backup** and **Go to MisiKu** buttons and three short steps (BM + EN) to restore it in MisiKu (Tetapan → Pulih sandaran);
- people with an account go straight to MisiKu (their data is in the cloud);
- the old installed app's offline copy (service worker + cache) is removed, so Home Screen apps stop showing the old version;
- nobody else can take the free `misi-intern` name and pretend to be your app.

## Publish it (about 2 minutes)

1. Log in at **app.netlify.com** (stay logged in, or the site is deleted after an hour).
2. **Add new site** → **Deploy manually**, then drag the `redirect-site` folder (or `redirect-site.zip`) onto the page.
3. On the new site: **Site configuration** → **Change site name** → `misi-intern` → **Save**.
4. Test: open `https://misi-intern.netlify.app/`. It should jump to MisiKu.

Files:

| File | Does |
|---|---|
| `index.html` | redirect, or the backup page for device-only users |
| `_redirects` | every other old path → the same path on MisiKu (301) |
| `sw.js` | removes the old offline app from installed phones |
| `_headers` | makes browsers always check for the newest page and `sw.js` |

If the new address ever changes again, replace `misiku-app.netlify.app` in `index.html` and `_redirects`.
