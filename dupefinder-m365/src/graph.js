/**
 * graph.js
 * ────────
 * Thin wrapper around Microsoft Graph API calls.
 * All file metadata fetched here — no file content ever downloaded.
 *
 * Key insight: Microsoft pre-computes SHA1 + QuickXorHash for every file
 * stored in OneDrive. We use those hashes directly — no hashing needed.
 */

const Graph = (() => {

  // ── raw fetch helper ─────────────────────────────────────────────
  async function _get(url, token) {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: { message: res.statusText } }));
      throw new Error(err?.error?.message || `Graph error ${res.status}`);
    }
    return res.json();
  }

  async function _delete(url, token) {
    const res = await fetch(url, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    // 204 No Content = success
    if (res.status !== 204 && !res.ok) {
      throw new Error(`Delete failed: ${res.status} ${res.statusText}`);
    }
    return true;
  }

  // ── get signed-in user profile ────────────────────────────────────
  async function getMe(token) {
    return _get(`${CONFIG.GRAPH_BASE}/me?$select=displayName,userPrincipalName`, token);
  }

  // ── get drive quota ───────────────────────────────────────────────
  async function getDriveInfo(token) {
    return _get(`${CONFIG.GRAPH_BASE}/me/drive?$select=quota`, token);
  }

  // ── list ALL files using delta query (most efficient Graph pattern) ─
  /**
   * The delta endpoint returns ALL items in the drive with a continuation
   * token for incremental sync later. We use $select to fetch only the
   * fields we need — minimises data transfer.
   *
   * Fields we request:
   *   id              — for deletion
   *   name            — file name display
   *   size            — to skip tiny files and show wasted space
   *   file            — contains hashes { sha1Hash, quickXorHash }
   *   parentReference — folder path
   *   createdDateTime
   *   lastModifiedDateTime
   *   deleted         — skip deleted items in delta response
   *
   * Yields one page at a time via async generator so scanner can
   * update progress after each page without blocking.
   */
  async function* listAllFiles(token, folderPath = null) {
    const fields = [
      "id", "name", "size", "file",
      "parentReference", "createdDateTime",
      "lastModifiedDateTime", "deleted",
    ].join(",");

    // Choose endpoint based on scope
    let url;
    if (folderPath) {
      // specific folder — use children endpoint
      const encoded = encodeURIComponent(folderPath);
      url = `${CONFIG.GRAPH_BASE}/me/drive/root:${encoded}:/delta`
          + `?$select=${fields}&$top=${CONFIG.PAGE_SIZE}`;
    } else {
      // entire drive — delta from root
      url = `${CONFIG.GRAPH_BASE}/me/drive/root/delta`
          + `?$select=${fields}&$top=${CONFIG.PAGE_SIZE}`;
    }

    let pageCount = 0;
    while (url) {
      const t = await Auth.getToken();   // auto-refresh token between pages
      const data = await _get(url, t);
      pageCount++;

      // yield the current page of items
      yield { items: data.value || [], pageCount };

      // follow @odata.nextLink if more pages
      url = data["@odata.nextLink"] || null;
    }
  }

  // ── delete a file (moves to Recycle Bin, recoverable for 30 days) ──
  async function deleteFile(itemId, token) {
    const url = `${CONFIG.GRAPH_BASE}/me/drive/items/${itemId}`;
    return _delete(url, token);
  }

  // ── batch delete (Graph JSON batching — up to 20 per request) ──────
  async function batchDelete(itemIds) {
    const chunks = [];
    for (let i = 0; i < itemIds.length; i += 20) {
      chunks.push(itemIds.slice(i, i + 20));
    }

    let deleted = 0;
    let failed  = [];

    for (const chunk of chunks) {
      const token = await Auth.getToken();
      const requests = chunk.map((id, idx) => ({
        id:     String(idx + 1),
        method: "DELETE",
        url:    `/me/drive/items/${id}`,
      }));

      try {
        const res = await fetch(`${CONFIG.GRAPH_BASE}/$batch`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ requests }),
        });
        const data = await res.json();
        for (const r of data.responses || []) {
          if (r.status === 204) {
            deleted++;
          } else {
            failed.push(chunk[parseInt(r.id) - 1]);
          }
        }
      } catch (e) {
        failed.push(...chunk);
      }
    }

    return { deleted, failed };
  }

  return { getMe, getDriveInfo, listAllFiles, deleteFile, batchDelete };
})();
