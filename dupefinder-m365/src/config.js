/**
 * config.js
 * ─────────
 * Replace CLIENT_ID with your Azure App Registration Client ID.
 * Everything else can stay as-is for a personal OneDrive app.
 *
 * How to get CLIENT_ID:
 *   1. portal.azure.com → Azure Active Directory → App registrations
 *   2. New registration → Name: "DupeFinder Pro"
 *      Supported account types: "Accounts in any organizational directory
 *      and personal Microsoft accounts"
 *      Redirect URI: Single-page application → https://YOUR-HOSTED-URL.com/index.html
 *   3. Copy the "Application (client) ID"
 */

const CONFIG = {
  // ── Azure App Registration ──────────────────────────────────────────
  CLIENT_ID: "YOUR-AZURE-CLIENT-ID-HERE",  // ← paste your client ID here

  // ── Auth ──────────────────────────────────────────────────────────
  AUTHORITY: "https://login.microsoftonline.com/consumers",
  REDIRECT_URI: window.location.origin + "/index.html",

  // ── Graph API scopes ───────────────────────────────────────────────
  // Files.Read    = list and read file metadata (hashes, timestamps, paths)
  // Files.ReadWrite = needed only for deletion
  SCOPES: [
    "Files.ReadWrite",
    "User.Read",
    "offline_access",
  ],

  // ── Graph API ─────────────────────────────────────────────────────
  GRAPH_BASE: "https://graph.microsoft.com/v1.0",

  // How many files to fetch per page (max 1000 for Graph delta)
  PAGE_SIZE: 1000,

  // Min file size to consider (bytes) — skip near-zero files
  MIN_FILE_SIZE: 100,
};
