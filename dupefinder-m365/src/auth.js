/**
 * auth.js
 * ───────
 * Handles Microsoft authentication via MSAL.js.
 * Uses Teams SSO first, falls back to popup if not inside Teams/M365.
 *
 * Flow:
 *  1. Try Teams SSO (silent — zero prompts if inside OneDrive/M365)
 *  2. Try silent token from MSAL cache (zero prompts if previously signed in)
 *  3. Fall back to popup login (one-time, user signs in with Microsoft)
 */

const Auth = (() => {
  let _msalApp  = null;
  let _account  = null;
  let _inTeams  = false;

  // ── init ──────────────────────────────────────────────────────────
  async function init() {
    // detect if running inside Teams / M365 shell
    try {
      await microsoftTeams.app.initialize();
      _inTeams = true;
    } catch (_) {
      _inTeams = false;
    }

    _msalApp = new msal.PublicClientApplication({
      auth: {
        clientId:    CONFIG.CLIENT_ID,
        authority:   CONFIG.AUTHORITY,
        redirectUri: CONFIG.REDIRECT_URI,
      },
      cache: {
        cacheLocation:       "localStorage",
        storeAuthStateInCookie: false,
      },
      system: {
        loggerOptions: {
          logLevel: msal.LogLevel.Warning,
          loggerCallback: (level, msg) => console.warn("[MSAL]", msg),
        },
      },
    });

    // handle redirect response (if popup was blocked and fell back to redirect)
    await _msalApp.handleRedirectPromise();
  }

  // ── silent sign-in (SSO) ──────────────────────────────────────────
  async function trySilent() {
    // 1. Try Teams SSO — completely invisible inside M365
    if (_inTeams) {
      try {
        const ssoToken = await microsoftTeams.authentication.getAuthToken();
        if (ssoToken) {
          // Exchange Teams SSO token for Graph token via OBO flow
          const result = await _msalApp.acquireTokenSilent({
            scopes:  CONFIG.SCOPES,
            account: _msalApp.getAllAccounts()[0],
          });
          if (result) {
            _account = result.account;
            return result.accessToken;
          }
        }
      } catch (_) { /* fall through */ }
    }

    // 2. Try MSAL cache — silent, no prompt
    const accounts = _msalApp.getAllAccounts();
    if (accounts.length > 0) {
      try {
        const result = await _msalApp.acquireTokenSilent({
          scopes:  CONFIG.SCOPES,
          account: accounts[0],
        });
        _account = result.account;
        return result.accessToken;
      } catch (_) { /* fall through to popup */ }
    }

    return null;
  }

  // ── popup sign-in (one-time) ──────────────────────────────────────
  async function signInWithPopup() {
    const result = await _msalApp.loginPopup({
      scopes: CONFIG.SCOPES,
      prompt: "select_account",
    });
    _account = result.account;

    // acquire Graph token
    const tokenResult = await _msalApp.acquireTokenSilent({
      scopes:  CONFIG.SCOPES,
      account: _account,
    });
    return tokenResult.accessToken;
  }

  // ── get a fresh token (auto-refresh) ─────────────────────────────
  async function getToken() {
    if (!_account) return null;
    try {
      const result = await _msalApp.acquireTokenSilent({
        scopes:  CONFIG.SCOPES,
        account: _account,
      });
      return result.accessToken;
    } catch (_) {
      // token expired and silent refresh failed — re-prompt
      const result = await _msalApp.acquireTokenPopup({
        scopes:  CONFIG.SCOPES,
        account: _account,
      });
      return result.accessToken;
    }
  }

  // ── sign out ──────────────────────────────────────────────────────
  async function signOut() {
    if (_account) {
      await _msalApp.logoutPopup({ account: _account });
      _account = null;
    }
  }

  function getAccount() { return _account; }
  function isSignedIn()  { return !!_account; }

  return { init, trySilent, signInWithPopup, getToken, signOut,
           getAccount, isSignedIn };
})();
