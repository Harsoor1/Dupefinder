# DupeFinder Pro — M365 Web App

> Duplicate file scanner that runs **inside OneDrive** as a Microsoft 365 App.
> Uses Microsoft Graph's pre-computed file hashes — no file downloads, instant results.
> Published via AppSource so users install with one click and sign in automatically.

---

## How the seamless login works

```
User opens OneDrive → finds DupeFinder Pro in Apps
         ↓
Microsoft passes an identity token automatically
         ↓
MSAL.js exchanges it silently for a Graph API token
         ↓
Scan starts — user never sees a login screen
```

If running outside of M365 (e.g. a direct link), a one-time Microsoft popup
appears — after that it's silent on every subsequent visit.

---

## File structure

```
dupefinder-m365/
├── index.html          Main app — runs as the M365 tab
├── privacy.html        Required for AppSource submission
├── manifest.json       M365 App manifest — submitted to AppSource
├── src/
│   ├── config.js       Azure Client ID + Graph settings  ← edit this
│   ├── auth.js         MSAL.js SSO + silent token flow
│   ├── graph.js        Microsoft Graph API wrapper
│   ├── scanner.js      Three-phase duplicate detection engine
│   ├── ui.js           DOM rendering, results, modals
│   └── app.js          Main controller
└── assets/
    ├── icon-color-192.png    Required by manifest
    └── icon-outline-32.png   Required by manifest
```

---

## Step 1 — Azure App Registration (5 minutes)

1. Go to [portal.azure.com](https://portal.azure.com) and sign in with your developer account.

2. Navigate to: **Azure Active Directory → App registrations → New registration**

3. Fill in:
   - **Name:** `DupeFinder Pro`
   - **Supported account types:** `Accounts in any organizational directory and personal Microsoft accounts (e.g. Skype, Xbox)`
   - **Redirect URI:** Select `Single-page application (SPA)` → enter `https://YOUR-HOSTED-URL.com/index.html`

4. Click **Register**.

5. Copy the **Application (client) ID** — paste it into `src/config.js`:
   ```js
   CLIENT_ID: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
   ```

6. Go to **API permissions → Add a permission → Microsoft Graph → Delegated:**
   - `Files.ReadWrite`
   - `User.Read`
   - `offline_access`

7. Click **Grant admin consent** (for personal accounts this auto-happens at user login).

8. Go to **Authentication → Implicit grant and hybrid flows:**
   - ✓ Enable `Access tokens`
   - ✓ Enable `ID tokens`

---

## Step 2 — Host the app (free options)

The app is pure HTML/JS — no backend needed. Host it anywhere static:

### Option A — GitHub Pages (easiest, free)
```bash
git init
git add .
git commit -m "DupeFinder Pro M365 App"
# create repo on github.com, then:
git remote add origin https://github.com/YOUR-USER/dupefinder-pro.git
git push -u origin main
# enable Pages: repo Settings → Pages → Branch: main → /root
# URL will be: https://YOUR-USER.github.io/dupefinder-pro/
```

### Option B — Azure Static Web Apps (free tier, custom domain)
```bash
npm install -g @azure/static-web-apps-cli
swa deploy . --app-name dupefinder-pro
```

### Option C — Cloudflare Pages (free, fast CDN)
```bash
# drag-and-drop the folder at pages.cloudflare.com
# or use wrangler:
npx wrangler pages deploy . --project-name dupefinder-pro
```

After hosting, update in three places:
1. `src/config.js` → `REDIRECT_URI`
2. `manifest.json` → `contentUrl`, `websiteUrl`, `validDomains`
3. Azure Portal → App registration → Authentication → Redirect URIs

---

## Step 3 — Create app icons

AppSource requires two icon files in the `assets/` folder:

| File | Size | Purpose |
|---|---|---|
| `icon-color-192.png` | 192×192px | Full colour icon shown in app listings |
| `icon-outline-32.png` | 32×32px | White transparent icon used in M365 shell |

Use any design tool (Figma, Canva, etc.). The ⊛ symbol in the brand colour `#6c63ff` works well.

---

## Step 4 — Update manifest.json

Open `manifest.json` and replace:

| Placeholder | Replace with |
|---|---|
| `YOUR-APP-GUID-HERE` | A fresh GUID — generate at [guidgenerator.com](https://guidgenerator.com) |
| `YOUR-HOSTED-URL.com` | Your actual hosted domain (e.g. `myuser.github.io/dupefinder-pro`) |
| `YOUR-AZURE-CLIENT-ID` | The Client ID from Step 1 |
| `Your Name / Company` | Your name |
| `your-email@example.com` | In privacy.html |

---

## Step 5 — Test locally before submitting

```bash
# Install a simple static server
npm install -g serve

# Serve the app
serve . -p 3000

# Open http://localhost:3000
```

Update your Azure app's Redirect URI to include `http://localhost:3000/index.html` for testing.

**Test checklist:**
- [ ] Sign-in popup appears and works
- [ ] After signing in, user name shows in top-right
- [ ] Start Scan completes Phase 1 → Phase 2 → Phase 3
- [ ] Results appear after Phase 2 without waiting for Phase 3
- [ ] Marking files and clicking Delete shows confirmation modal
- [ ] Deleted files disappear from results and appear in OneDrive Recycle Bin
- [ ] Export CSV downloads a valid file

---

## Step 6 — Package for AppSource

```bash
# Zip only the required manifest files
zip -j DupeFinderPro-AppSource.zip manifest.json assets/icon-color-192.png assets/icon-outline-32.png
```

⚠️ The zip must contain only `manifest.json` and the two icons — nothing else.

---

## Step 7 — Submit to AppSource via Partner Center

1. Go to [partner.microsoft.com/dashboard](https://partner.microsoft.com/dashboard)
2. Sign in with your **Microsoft developer account**
3. Navigate to: **Marketplace offers → New offer → Microsoft 365 app**
4. Choose: **Microsoft Teams / Microsoft 365 Apps**
5. Fill in:
   - **Offer name:** DupeFinder Pro
   - **Short description:** Find and remove duplicate files in your OneDrive
   - **Long description:** Copy from manifest.json
   - **Privacy policy URL:** `https://YOUR-HOSTED-URL.com/privacy.html`
   - **Support URL:** Your GitHub repo or email
6. Upload the `.zip` package from Step 6
7. Upload **screenshots** (1366×768px, at least 3):
   - Sign-in screen
   - Scan in progress (phase panel visible)
   - Results with duplicate groups
8. Set pricing: **Free**
9. Submit for review → **3–5 business days**

---

## How the three-phase scan works (cloud version)

```
Phase 1 — File Listing via Graph Delta API
  GET /me/drive/root/delta?$select=id,name,size,file,parentReference,...
  Pages through entire OneDrive, 1000 files per page
  Groups files by size (cheap pre-filter)
  → Fires immediately: shows candidate count in UI

Phase 2 — Hash Grouping (instant — no downloads)
  Microsoft stores sha1Hash and quickXorHash on every OneDrive file
  Group files by sha1Hash within each size group
  Confirmed duplicates = same hash
  → Fires: full results list shown, user can start deleting

Phase 3 — Deep Analysis
  Handles files with missing hashes (new/corrupted files)
  Groups same-name + same-size files as likely duplicates
  Calculates final wasted space
  → Fires: results updated silently in background
```

### Why no file downloads?

```
Traditional approach:
  Download file → compute SHA256 locally → compare
  Cost: bandwidth + time proportional to total storage

DupeFinder Pro approach:
  Fetch JSON metadata → read sha1Hash Microsoft already computed
  Cost: ~1 API call per 1000 files (a few KB of JSON)
  Speed: 100,000 file OneDrive scanned in under 2 minutes
```

---

## Graph API permissions explained

| Permission | Why it's needed | What it accesses |
|---|---|---|
| `Files.ReadWrite` | List files + delete duplicates | File metadata only during scan; file itself only on delete |
| `User.Read` | Show user name in top bar | Display name + email only |
| `offline_access` | Keep token alive during long scans | Allows token refresh without re-prompting |

**No other permissions are requested.** File content is never accessed.

---

## Local development tips

- Add `http://localhost:3000/index.html` to your Azure app's redirect URIs
- Open browser devtools → Console to see MSAL and Graph API logs
- Graph Explorer at [developer.microsoft.com/graph/graph-explorer](https://developer.microsoft.com/graph/graph-explorer) lets you test API calls manually with your own account
- For Teams/M365 testing: use the **Teams Toolkit** VS Code extension to sideload the app into your M365 developer tenant

---

## Tech stack

| Component | Technology |
|---|---|
| App type | Microsoft 365 static web app (no backend) |
| Auth | MSAL.js 2.x browser build |
| API | Microsoft Graph v1.0 delta query |
| Hashing | Microsoft pre-computed sha1Hash / quickXorHash |
| UI | Vanilla HTML + CSS + JS (no framework) |
| Hosting | GitHub Pages / Azure Static Web Apps / Cloudflare Pages |
| Distribution | Microsoft AppSource |

---

## License
MIT
