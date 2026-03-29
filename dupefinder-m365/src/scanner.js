/**
 * scanner.js
 * ──────────
 * Three-phase duplicate detection engine for OneDrive.
 *
 * Phase 1 — List all files via Graph delta query.
 *            Group by file size (instant pre-filter, no hashing needed).
 *
 * Phase 2 — Within each size group, compare sha1Hash values that Microsoft
 *            pre-computed and stored on every OneDrive file.
 *            No file downloads. No local hashing. Instant.
 *
 * Phase 3 — Deep analysis:
 *            - Flag files with no hash (rare: very new or corrupted files)
 *            - Cross-reference by name to catch renamed duplicates
 *            - Calculate per-group wasted space
 *            - Sort groups by most wasted space first
 *
 * Callbacks:
 *   onPhaseProgress(phase, pct, msg)   — progress updates
 *   onPhaseDone(phase, results)        — called once when phase ends
 *                                        phase 1: size groups
 *                                        phase 2: confirmed hash-dupes
 *                                        phase 3: enriched final results
 *   onError(msg)                       — non-fatal errors
 */

const Scanner = (() => {
  let _stopped = false;

  function stop() { _stopped = true; }

  // ── helpers ──────────────────────────────────────────────────────
  function fmtSize(bytes) {
    if (bytes === null || bytes === undefined) return "—";
    const units = ["B","KB","MB","GB","TB"];
    let n = bytes;
    for (const u of units) {
      if (n < 1024) return `${n.toFixed(1)} ${u}`;
      n /= 1024;
    }
    return `${n.toFixed(1)} PB`;
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleDateString("en-IN", {
        year: "numeric", month: "short", day: "2-digit",
        hour: "2-digit", minute: "2-digit",
      });
    } catch (_) { return iso; }
  }

  // ── main scan ─────────────────────────────────────────────────────
  async function scan(scope, { onPhaseProgress, onPhaseDone, onError }) {
    _stopped = false;

    // ────────────────────────────────────────────────────────────────
    //  PHASE 1 — collect all files, group by size
    // ────────────────────────────────────────────────────────────────
    onPhaseProgress(1, 0, "Connecting to OneDrive…");

    const allFiles   = [];   // flat list of all DriveItems
    const sizeGroups = new Map();  // size (bytes) → [DriveItem, ...]

    const folderPath = scope === "folder"
      ? document.getElementById("folder-path")?.value?.trim() || null
      : null;

    let totalFetched = 0;
    let pageNum      = 0;

    try {
      const token = await Auth.getToken();
      for await (const { items, pageCount } of Graph.listAllFiles(token, folderPath)) {
        if (_stopped) break;
        pageNum = pageCount;

        for (const item of items) {
          // skip folders, deleted items, and files with no hash info
          if (!item.file || item.deleted) continue;
          if ((item.size || 0) < CONFIG.MIN_FILE_SIZE) continue;

          // apply scope filter
          if (scope === "photos") {
            const mime = item.file?.mimeType || "";
            if (!mime.startsWith("image/") && !mime.startsWith("video/")) continue;
          }
          if (scope === "documents") {
            const mime = item.file?.mimeType || "";
            if (!mime.includes("pdf") && !mime.includes("word") &&
                !mime.includes("sheet") && !mime.includes("presentation") &&
                !mime.includes("text/")) continue;
          }

          allFiles.push(item);
          totalFetched++;

          // group by exact byte size
          const sz = item.size;
          if (!sizeGroups.has(sz)) sizeGroups.set(sz, []);
          sizeGroups.get(sz).push(item);
        }

        onPhaseProgress(1, Math.min(90, pageNum * 8),
          `Page ${pageNum} — ${totalFetched.toLocaleString()} files listed…`);
      }
    } catch (e) {
      onError(`Phase 1 error: ${e.message}`);
      return;
    }

    onPhaseProgress(1, 100, `${totalFetched.toLocaleString()} files collected.`);

    // keep only size groups with >1 file (anything else can't be a duplicate)
    const candidates = new Map();
    for (const [sz, items] of sizeGroups) {
      if (items.length > 1) candidates.set(sz, items);
    }

    const totalCandidates = [...candidates.values()]
      .reduce((s, arr) => s + arr.length, 0);

    onPhaseDone(1, {
      sizeGroups: candidates,
      totalFiles: totalFetched,
      totalCandidates,
    });

    if (_stopped) return;

    // ────────────────────────────────────────────────────────────────
    //  PHASE 2 — group by SHA1 hash (pre-computed by Microsoft)
    // ────────────────────────────────────────────────────────────────
    onPhaseProgress(2, 0, "Grouping by file hash…");

    const hashGroups = new Map();  // sha1 → [DriveItem, ...]
    let processed = 0;

    for (const [, items] of candidates) {
      if (_stopped) break;

      for (const item of items) {
        const sha1 = item.file?.hashes?.sha1Hash
                  || item.file?.hashes?.quickXorHash
                  || null;

        if (!sha1) continue;  // no hash available (skip — Phase 3 handles these)

        if (!hashGroups.has(sha1)) hashGroups.set(sha1, []);
        hashGroups.get(sha1).push(item);
        processed++;
      }

      const pct = Math.round(100 * processed / Math.max(totalCandidates, 1));
      if (processed % 200 === 0) {
        onPhaseProgress(2, pct,
          `${processed.toLocaleString()} / ${totalCandidates.toLocaleString()} files grouped…`);
      }
    }

    // keep only confirmed duplicates (hash groups with >1 file)
    const confirmed = new Map();
    for (const [hash, items] of hashGroups) {
      if (items.length > 1) confirmed.set(hash, items);
    }

    // compute wasted space
    let totalWasted = 0;
    for (const items of confirmed.values()) {
      totalWasted += items[0].size * (items.length - 1);
    }

    onPhaseProgress(2, 100,
      `${confirmed.size.toLocaleString()} duplicate groups found.`);

    // Build display-ready result objects after Phase 2
    const p2Results = buildResults(confirmed);
    onPhaseDone(2, { groups: p2Results, wasted: totalWasted });

    if (_stopped) return;

    // ────────────────────────────────────────────────────────────────
    //  PHASE 3 — deep analysis + enrichment
    // ────────────────────────────────────────────────────────────────
    onPhaseProgress(3, 0, "Deep analysis…");

    // 3a: catch files with no hash but same name + size (renamed dupes)
    const noHashCandidates = [];
    for (const items of candidates.values()) {
      const noHash = items.filter(i =>
        !i.file?.hashes?.sha1Hash && !i.file?.hashes?.quickXorHash
      );
      if (noHash.length > 1) noHashCandidates.push(noHash);
    }

    // group no-hash files by name within same size group
    const nameGroups = new Map();
    for (const items of noHashCandidates) {
      for (const item of items) {
        const key = `${item.size}::${item.name.toLowerCase()}`;
        if (!nameGroups.has(key)) nameGroups.set(key, []);
        nameGroups.get(key).push(item);
      }
    }
    for (const [key, items] of nameGroups) {
      if (items.length > 1) {
        confirmed.set(`name::${key}`, items);
      }
    }

    onPhaseProgress(3, 40, "Calculating wasted space…");

    // 3b: final wasted space across all confirmed groups
    let finalWasted = 0;
    for (const items of confirmed.values()) {
      finalWasted += (items[0]?.size || 0) * (items.length - 1);
    }

    onPhaseProgress(3, 80, "Sorting results…");

    const finalResults = buildResults(confirmed);

    onPhaseProgress(3, 100, "Complete.");
    onPhaseDone(3, { groups: finalResults, wasted: finalWasted });
  }

  // ── build display-ready result array ─────────────────────────────
  function buildResults(hashMap) {
    const groups = [];

    for (const [hash, items] of hashMap) {
      // sort by modified date descending — newest first (most likely the "real" copy)
      const sorted = [...items].sort((a, b) =>
        new Date(b.lastModifiedDateTime) - new Date(a.lastModifiedDateTime)
      );

      const size   = sorted[0]?.size || 0;
      const wasted = size * (sorted.length - 1);

      groups.push({
        hash,
        files: sorted.map(item => ({
          id:       item.id,
          name:     item.name,
          size:     item.size,
          sizeStr:  fmtSize(item.size),
          path:     buildPath(item),
          created:  fmtDate(item.createdDateTime),
          modified: fmtDate(item.lastModifiedDateTime),
          createdRaw:  item.createdDateTime,
          modifiedRaw: item.lastModifiedDateTime,
          noHash:   !item.file?.hashes?.sha1Hash,
        })),
        wasted,
        wastedStr: fmtSize(wasted),
        sizeStr:   fmtSize(size),
        count:     sorted.length,
      });
    }

    // sort by most wasted space first
    groups.sort((a, b) => b.wasted - a.wasted);
    return groups;
  }

  function buildPath(item) {
    const parentPath = item.parentReference?.path || "";
    // strip the /drive/root: prefix for cleaner display
    const clean = parentPath.replace(/^\/drive\/root:/, "") || "/";
    return `${clean}/${item.name}`;
  }

  return { scan, stop, fmtSize, fmtDate };
})();
