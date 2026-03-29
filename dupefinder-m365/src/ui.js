/**
 * ui.js
 * ─────
 * All DOM rendering. Keeps app.js clean.
 * Results render incrementally — called after Phase 2 and again after Phase 3.
 */

const UI = (() => {

  // ── views ──────────────────────────────────────────────────────
  function showView(name) {
    document.getElementById("view-signin").classList.add("hidden");
    document.getElementById("view-scan").classList.add("hidden");
    if (name === "signin") {
      document.getElementById("view-signin").classList.remove("hidden");
    } else if (name === "scan") {
      document.getElementById("view-scan").classList.remove("hidden");
    }
  }

  // ── user info ─────────────────────────────────────────────────
  function setUserInfo(name, usedBytes, totalBytes) {
    document.getElementById("user-name").textContent = name;
    if (totalBytes) {
      const pct = Math.round(100 * usedBytes / totalBytes);
      document.getElementById("user-drive-size").textContent =
        `${Scanner.fmtSize(usedBytes)} / ${Scanner.fmtSize(totalBytes)} (${pct}%)`;
    }
    document.getElementById("user-info").classList.remove("hidden");
    document.getElementById("btn-signout").classList.remove("hidden");
  }

  // ── phase panel ───────────────────────────────────────────────
  function setPhase(phase, state, pct, msg, count) {
    const icon    = document.getElementById(`ph${phase}-icon`);
    const bar     = document.getElementById(`ph${phase}-bar`);
    const msgEl   = document.getElementById(`ph${phase}-msg`);
    const countEl = document.getElementById(`ph${phase}-count`);

    if (state === "pending") {
      icon.textContent = "○";
      icon.className   = "phase-icon phase-pending";
    } else if (state === "active") {
      icon.textContent = "◉";
      icon.className   = "phase-icon phase-active";
    } else if (state === "done") {
      icon.textContent = "✔";
      icon.className   = "phase-icon phase-done";
    }

    if (pct   !== undefined) bar.style.width = `${pct}%`;
    if (msg   !== undefined) msgEl.textContent = msg;
    if (count !== undefined) countEl.textContent = count;
  }

  // ── stat badges ───────────────────────────────────────────────
  function setStats(groups, files, wasted) {
    document.getElementById("stat-groups").textContent  = groups;
    document.getElementById("stat-files").textContent   = files;
    document.getElementById("stat-wasted").textContent  = wasted;
    document.getElementById("stats-row").classList.remove("hidden");
  }

  // ── results list ──────────────────────────────────────────────
  let _currentGroups = [];
  const _checkedIds  = new Set();   // item IDs that are checked

  function renderResults(groups, label = "") {
    _currentGroups = groups;
    const container = document.getElementById("results-list");
    const empty     = document.getElementById("results-empty");
    const filterBar = document.getElementById("filter-bar");
    const exportBtn = document.getElementById("btn-export-csv");

    if (!groups || groups.length === 0) {
      container.innerHTML = "";
      empty.textContent   = label
        ? `${label} complete — no duplicates found.`
        : "No duplicates found.";
      empty.classList.remove("hidden");
      filterBar.classList.add("hidden");
      return;
    }

    empty.classList.add("hidden");
    filterBar.classList.remove("hidden");
    exportBtn.classList.remove("hidden");

    const filterText = document.getElementById("filter-input").value.toLowerCase();
    const filtered   = filterText
      ? groups.filter(g => g.files.some(f =>
          f.path.toLowerCase().includes(filterText) ||
          f.name.toLowerCase().includes(filterText)))
      : groups;

    container.innerHTML = "";
    filtered.forEach((group, gi) => {
      const el = buildGroupEl(group, gi);
      container.appendChild(el);
    });

    updateBulkBar();
  }

  function buildGroupEl(group, gi) {
    const div = document.createElement("div");
    div.className = "result-group";
    div.dataset.hash = group.hash;

    // ── group header ──
    const header = document.createElement("div");
    header.className = "group-header";
    header.innerHTML = `
      <span class="group-num">Group ${gi + 1}</span>
      <span class="group-count">${group.count} files</span>
      <span class="group-size">${group.sizeStr} each</span>
      <span class="group-wasted">⚠ ${group.wastedStr} wasted</span>
      <button class="group-toggle btn-icon" data-open="true">▾</button>
    `;

    // toggle collapse
    header.querySelector(".group-toggle").addEventListener("click", (e) => {
      const btn  = e.currentTarget;
      const body = div.querySelector(".group-body");
      const open = btn.dataset.open === "true";
      btn.dataset.open      = String(!open);
      btn.textContent       = open ? "▸" : "▾";
      body.style.display    = open ? "none" : "";
    });

    // ── group body ──
    const body = document.createElement("div");
    body.className = "group-body";

    group.files.forEach((file, fi) => {
      const row = document.createElement("div");
      row.className  = "file-row";
      row.dataset.id = file.id;
      if (_checkedIds.has(file.id)) row.classList.add("checked");

      const isNewest = fi === 0;

      row.innerHTML = `
        <label class="file-check-wrap">
          <input type="checkbox" class="file-check" data-id="${file.id}"
                 data-size="${file.size}" ${_checkedIds.has(file.id) ? "checked" : ""} />
        </label>
        <div class="file-info">
          <div class="file-name">
            ${isNewest ? '<span class="newest-badge">newest</span>' : ""}
            ${escHtml(file.name)}
            ${file.noHash ? '<span class="warn-badge">no hash</span>' : ""}
          </div>
          <div class="file-path">${escHtml(file.path)}</div>
          <div class="file-meta">
            <span>📁 ${file.sizeStr}</span>
            <span>🕐 Created: ${file.created}</span>
            <span>✏ Modified: ${file.modified}</span>
          </div>
        </div>
      `;

      // checkbox handler
      row.querySelector(".file-check").addEventListener("change", (e) => {
        const id = e.target.dataset.id;
        if (e.target.checked) {
          _checkedIds.add(id);
          row.classList.add("checked");
        } else {
          _checkedIds.delete(id);
          row.classList.remove("checked");
        }
        updateBulkBar();
      });

      body.appendChild(row);
    });

    div.appendChild(header);
    div.appendChild(body);
    return div;
  }

  // ── bulk bar ─────────────────────────────────────────────────
  function updateBulkBar() {
    const bar = document.getElementById("bulk-bar");
    if (_checkedIds.size === 0) {
      bar.classList.add("hidden");
      return;
    }
    bar.classList.remove("hidden");
    document.getElementById("bulk-count").textContent =
      `${_checkedIds.size} file${_checkedIds.size > 1 ? "s" : ""} selected`;

    // calculate total selected size
    let totalSize = 0;
    for (const group of _currentGroups) {
      for (const file of group.files) {
        if (_checkedIds.has(file.id)) totalSize += file.size;
      }
    }
    document.getElementById("bulk-size").textContent =
      `(${Scanner.fmtSize(totalSize)})`;
  }

  function getCheckedIds()  { return [..._checkedIds]; }
  function clearChecked()   { _checkedIds.clear(); updateBulkBar(); }

  function removeFromResults(ids) {
    ids.forEach(id => {
      _checkedIds.delete(id);
      const row = document.querySelector(`.file-row[data-id="${id}"]`);
      if (row) {
        const group = row.closest(".result-group");
        row.remove();
        // if group now has 0 or 1 file rows, remove entire group
        const remaining = group.querySelectorAll(".file-row").length;
        if (remaining < 2) group.remove();
      }
    });
    updateBulkBar();

    // check if no groups remain
    const container = document.getElementById("results-list");
    if (container.querySelectorAll(".result-group").length === 0) {
      document.getElementById("results-empty").textContent =
        "All duplicates resolved! Your OneDrive is clean.";
      document.getElementById("results-empty").classList.remove("hidden");
    }
  }

  // ── filter ───────────────────────────────────────────────────
  function applyFilter() {
    renderResults(_currentGroups);
  }

  // ── modal ────────────────────────────────────────────────────
  function showDeleteModal(count, sizeStr, onConfirm) {
    document.getElementById("modal-body").innerHTML =
      `You are about to delete <strong>${count}</strong> file${count > 1 ? "s" : ""}
       (<strong>${sizeStr}</strong>) from your OneDrive.`;
    document.getElementById("modal-overlay").classList.remove("hidden");

    const confirmBtn = document.getElementById("modal-confirm");
    const cancelBtn  = document.getElementById("modal-cancel");

    const cleanup = () => {
      document.getElementById("modal-overlay").classList.add("hidden");
      confirmBtn.replaceWith(confirmBtn.cloneNode(true));
      cancelBtn.replaceWith(cancelBtn.cloneNode(true));
    };

    document.getElementById("modal-confirm").addEventListener("click", () => {
      cleanup();
      onConfirm();
    }, { once: true });

    document.getElementById("modal-cancel").addEventListener("click", () => {
      cleanup();
    }, { once: true });
  }

  // ── toast ─────────────────────────────────────────────────────
  let _toastTimer = null;
  function toast(msg, type = "info", duration = 3500) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.className   = `toast-${type}`;
    el.classList.remove("hidden");
    if (_toastTimer) clearTimeout(_toastTimer);
    _toastTimer = setTimeout(() => el.classList.add("hidden"), duration);
  }

  // ── CSV export ────────────────────────────────────────────────
  function exportCSV(groups) {
    const rows = [
      ["Group", "Hash", "File Name", "Path", "Size (bytes)", "Created", "Modified"],
    ];
    groups.forEach((group, i) => {
      group.files.forEach(file => {
        rows.push([
          i + 1, group.hash, file.name, file.path,
          file.size, file.createdRaw, file.modifiedRaw,
        ]);
      });
    });
    const csv     = rows.map(r => r.map(c => `"${String(c).replace(/"/g,'""')}"`).join(",")).join("\n");
    const blob    = new Blob([csv], { type: "text/csv" });
    const url     = URL.createObjectURL(blob);
    const a       = document.createElement("a");
    a.href        = url;
    a.download    = `dupefinder_results_${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ── helpers ───────────────────────────────────────────────────
  function escHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  return {
    showView, setUserInfo, setPhase, setStats,
    renderResults, applyFilter,
    getCheckedIds, clearChecked, removeFromResults,
    showDeleteModal, toast, exportCSV,
  };
})();
