/**
 * app.js
 * ──────
 * Main controller. Wires Auth → Scanner → UI together.
 * Handles all button events.
 */

(async () => {

  // ── init ─────────────────────────────────────────────────────────
  await Auth.init();
  bindEvents();

  // Try silent sign-in first (SSO / cached token)
  const silentToken = await Auth.trySilent();
  if (silentToken) {
    await onSignedIn(silentToken);
  } else {
    UI.showView("signin");
  }

  // ── event bindings ────────────────────────────────────────────────
  function bindEvents() {
    // Sign in
    document.getElementById("btn-signin").addEventListener("click", async () => {
      try {
        document.getElementById("btn-signin").disabled = true;
        document.getElementById("btn-signin").textContent = "Signing in…";
        const token = await Auth.signInWithPopup();
        await onSignedIn(token);
      } catch (e) {
        document.getElementById("btn-signin").disabled = false;
        document.getElementById("btn-signin").innerHTML =
          `<img src="https://learn.microsoft.com/en-us/azure/active-directory/develop/media/howto-add-branding-in-apps/ms-symbollockup_mssymbol_19.svg" class="ms-logo" />
           Sign in with Microsoft`;
        UI.toast("Sign-in failed: " + e.message, "error");
      }
    });

    // Sign out
    document.getElementById("btn-signout").addEventListener("click", async () => {
      await Auth.signOut();
      UI.showView("signin");
      document.getElementById("user-info").classList.add("hidden");
      document.getElementById("btn-signout").classList.add("hidden");
      document.getElementById("stats-row").classList.add("hidden");
      resetPhasePanel();
    });

    // Scan scope — show folder picker only when "folder" selected
    document.querySelectorAll("input[name='scope']").forEach(radio => {
      radio.addEventListener("change", () => {
        const folderRow = document.getElementById("folder-picker-row");
        if (radio.value === "folder" && radio.checked) {
          folderRow.classList.remove("hidden");
        } else {
          folderRow.classList.add("hidden");
        }
      });
    });

    // Start scan
    document.getElementById("btn-scan").addEventListener("click", startScan);

    // Stop scan
    document.getElementById("btn-stop").addEventListener("click", () => {
      Scanner.stop();
      document.getElementById("btn-stop").classList.add("hidden");
      document.getElementById("btn-scan").classList.remove("hidden");
      UI.toast("Scan stopped.", "info");
    });

    // Filter input
    document.getElementById("filter-input").addEventListener("input", () => {
      UI.applyFilter();
    });

    // Export CSV
    document.getElementById("btn-export-csv").addEventListener("click", () => {
      if (window._lastResults) {
        UI.exportCSV(window._lastResults);
        UI.toast("CSV exported.", "success");
      }
    });

    // Deselect all
    document.getElementById("btn-deselect-all").addEventListener("click", () => {
      UI.clearChecked();
      document.querySelectorAll(".file-check").forEach(cb => cb.checked = false);
      document.querySelectorAll(".file-row").forEach(r => r.classList.remove("checked"));
    });

    // Delete selected
    document.getElementById("btn-delete-selected").addEventListener("click", () => {
      const ids = UI.getCheckedIds();
      if (ids.length === 0) return;

      // calculate total size of selected files
      let totalSize = 0;
      for (const group of (window._lastResults || [])) {
        for (const file of group.files) {
          if (ids.includes(file.id)) totalSize += file.size;
        }
      }

      UI.showDeleteModal(ids.length, Scanner.fmtSize(totalSize), () => {
        deleteFiles(ids);
      });
    });
  }

  // ── signed in ─────────────────────────────────────────────────────
  async function onSignedIn(token) {
    try {
      const [me, driveInfo] = await Promise.all([
        Graph.getMe(token),
        Graph.getDriveInfo(token),
      ]);
      const used  = driveInfo?.quota?.used  || 0;
      const total = driveInfo?.quota?.total || 0;
      UI.setUserInfo(me.displayName || me.userPrincipalName, used, total);
    } catch (_) {
      UI.setUserInfo("OneDrive User", 0, 0);
    }
    UI.showView("scan");
  }

  // ── scan ──────────────────────────────────────────────────────────
  function startScan() {
    const scope = document.querySelector("input[name='scope']:checked")?.value || "all";

    document.getElementById("btn-scan").classList.add("hidden");
    document.getElementById("btn-stop").classList.remove("hidden");
    document.getElementById("btn-export-csv").classList.add("hidden");
    resetPhasePanel();
    window._lastResults = null;

    Scanner.scan(scope, {
      onPhaseProgress(phase, pct, msg) {
        // mark previous phases done, current active
        for (let p = 1; p <= 3; p++) {
          if (p < phase)      UI.setPhase(p, "done");
          else if (p === phase) UI.setPhase(p, "active", pct, msg);
        }
      },

      onPhaseDone(phase, data) {
        if (phase === 1) {
          UI.setPhase(1, "done", 100,
            `${data.totalFiles.toLocaleString()} files collected`,
            `${data.totalCandidates.toLocaleString()} candidates`);

          // Show candidate count placeholder in results
          document.getElementById("results-empty").textContent =
            `Found ${data.totalCandidates.toLocaleString()} candidate files ` +
            `in ${data.sizeGroups.size.toLocaleString()} size groups. ` +
            `Grouping by hash now…`;
          document.getElementById("results-empty").classList.remove("hidden");
        }

        if (phase === 2) {
          const { groups, wasted } = data;
          window._lastResults = groups;

          const totalFiles = groups.reduce((s, g) => s + g.count, 0);
          UI.setPhase(2, "done", 100,
            `${groups.length.toLocaleString()} duplicate groups`,
            `${Scanner.fmtSize(wasted)} wasted`);
          UI.setStats(
            groups.length.toLocaleString(),
            totalFiles.toLocaleString(),
            Scanner.fmtSize(wasted),
          );
          UI.renderResults(groups, "Phase 2");

          UI.toast(
            `Phase 2 done — ${groups.length} duplicate groups found. ` +
            `Deep analysis running in background…`,
            "info", 5000
          );
        }

        if (phase === 3) {
          const { groups, wasted } = data;
          window._lastResults = groups;

          const totalFiles = groups.reduce((s, g) => s + g.count, 0);
          const arcCount   = groups.reduce((s, g) =>
            s + g.files.filter(f => f.noHash).length, 0);

          UI.setPhase(3, "done", 100, "Deep analysis complete",
            arcCount > 0 ? `${arcCount} name-match entries` : "");
          UI.setStats(
            groups.length.toLocaleString(),
            totalFiles.toLocaleString(),
            Scanner.fmtSize(wasted),
          );
          UI.renderResults(groups, "Final");

          document.getElementById("btn-stop").classList.add("hidden");
          document.getElementById("btn-scan").classList.remove("hidden");

          UI.toast(
            `All done — ${groups.length} groups, ${Scanner.fmtSize(wasted)} wasted space.`,
            "success", 6000
          );
        }
      },

      onError(msg) {
        UI.toast(msg, "error", 8000);
        document.getElementById("btn-stop").classList.add("hidden");
        document.getElementById("btn-scan").classList.remove("hidden");
      },
    });
  }

  // ── delete ────────────────────────────────────────────────────────
  async function deleteFiles(ids) {
    UI.toast(`Deleting ${ids.length} file(s)…`, "info", 30000);

    const { deleted, failed } = await Graph.batchDelete(ids);

    // Remove successfully deleted items from UI
    const deletedIds = ids.filter(id => !failed.includes(id));
    UI.removeFromResults(deletedIds);
    UI.clearChecked();

    // Recompute stats from remaining results
    if (window._lastResults) {
      window._lastResults = window._lastResults
        .map(g => ({
          ...g,
          files: g.files.filter(f => !deletedIds.includes(f.id)),
        }))
        .filter(g => g.files.length > 1);

      const totalFiles  = window._lastResults.reduce((s, g) => s + g.count, 0);
      const totalWasted = window._lastResults.reduce((s, g) => s + g.wasted, 0);
      UI.setStats(
        window._lastResults.length.toLocaleString(),
        totalFiles.toLocaleString(),
        Scanner.fmtSize(totalWasted),
      );
    }

    if (failed.length === 0) {
      UI.toast(`✔ Deleted ${deleted} file(s). Moved to OneDrive Recycle Bin.`,
               "success", 5000);
    } else {
      UI.toast(`Deleted ${deleted}, failed ${failed.length}. Check your permissions.`,
               "error", 7000);
    }
  }

  // ── reset phase panel ─────────────────────────────────────────────
  function resetPhasePanel() {
    for (let p = 1; p <= 3; p++) {
      UI.setPhase(p, "pending", 0, "Waiting…", "");
    }
    document.getElementById("results-list").innerHTML = "";
    document.getElementById("results-empty").textContent =
      "Start a scan to find duplicate files.";
    document.getElementById("results-empty").classList.remove("hidden");
    document.getElementById("filter-bar").classList.add("hidden");
    document.getElementById("stats-row").classList.add("hidden");
    document.getElementById("btn-export-csv").classList.add("hidden");
  }

})();
