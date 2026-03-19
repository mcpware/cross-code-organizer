/**
 * app.js — V4 Hybrid Layout for Claude Code Organizer.
 *
 * Three-panel layout:
 *  - LEFT SIDEBAR: scope list + search + filter pills
 *  - CENTER: full nested tree (scope → category → items)
 *  - RIGHT: detail panel with breadcrumbs
 *
 * Clicking a sidebar scope scrolls to it in the tree view.
 * All original functionality preserved: drag-and-drop, search,
 * filter, expand/collapse, detail panel, modals, bulk operations.
 */

// ── State ────────────────────────────────────────────────────────────

let data = null;         // { scopes, items, counts }
let activeFilters = new Set(); // empty = show all
let selectedItem = null; // currently selected item object
let pendingDrag = null;  // { item, fromScopeId, toScopeId, revertFn }
let pendingDelete = null; // item to delete
let draggingItem = null; // item currently being dragged
let expandState = { scopes: new Set(), cats: new Set() }; // track expanded sections
let bulkSelected = new Set(); // paths of selected items for bulk ops

// ── Category config ──────────────────────────────────────────────────

const CATEGORIES = {
  config:  { icon: "\u2699\uFE0F", label: "CONFIG",      group: null },
  memory:  { icon: "\uD83E\uDDE0", label: "MEMORIES",    group: "memory" },
  skill:   { icon: "\u26A1", label: "SKILLS",      group: "skill" },
  mcp:     { icon: "\uD83D\uDD0C", label: "MCP SERVERS", group: "mcp" },
  hook:    { icon: "\uD83E\uDE9D", label: "HOOKS",       group: null },
  plugin:  { icon: "\uD83E\uDDE9", label: "PLUGINS",     group: null },
  plan:    { icon: "\uD83D\uDCD0", label: "PLANS",       group: null },
};

const ITEM_ICONS = {
  memory: "\uD83E\uDDE0", skill: "\u26A1", mcp: "\uD83D\uDD0C", config: "\u2699\uFE0F",
  hook: "\uD83E\uDE9D", plugin: "\uD83E\uDDE9", plan: "\uD83D\uDCD0",
};

const SCOPE_ICONS = { global: "\uD83C\uDF10", workspace: "\uD83D\uDCC2", project: "\uD83D\uDCC2" };

// ── Init ─────────────────────────────────────────────────────────────

async function init() {
  data = await fetchJson("/api/scan");
  document.getElementById("loading").style.display = "none";

  renderPills();
  renderSidebar();
  renderTree();
  setupSearch();
  setupDetailPanel();
  setupModals();
  setupBulkBar();
  setupScopeDropZones();
  setupExpandToggle();
}

async function fetchJson(url) {
  const res = await fetch(url);
  return res.json();
}

// ── Pills (filter tabs in sidebar) ───────────────────────────────────

function renderPills() {
  const el = document.getElementById("pills");
  const pills = [
    { key: "all", label: "All", count: data.counts.total },
    { key: "memory", label: "\uD83E\uDDE0", count: data.counts.memory || 0 },
    { key: "skill", label: "\u26A1", count: data.counts.skill || 0 },
    { key: "mcp", label: "\uD83D\uDD0C", count: data.counts.mcp || 0 },
    { key: "config", label: "\u2699\uFE0F", count: data.counts.config || 0 },
    { key: "hook", label: "\uD83E\uDE9D", count: data.counts.hook || 0 },
    { key: "plugin", label: "\uD83E\uDDE9", count: data.counts.plugin || 0 },
    { key: "plan", label: "\uD83D\uDCD0", count: data.counts.plan || 0 },
  ];

  const allActive = activeFilters.size === 0;

  el.innerHTML = pills.map(p => {
    const isActive = p.key === "all" ? allActive : activeFilters.has(p.key);
    return `<span class="pill${isActive ? ' active' : ''}" data-filter="${p.key}">${p.label} <b>${p.count}</b></span>`;
  }).join("");

  el.querySelectorAll(".pill").forEach(pill => {
    pill.addEventListener("click", () => {
      const key = pill.dataset.filter;
      if (key === "all") {
        activeFilters.clear();
      } else {
        if (activeFilters.has(key)) activeFilters.delete(key);
        else activeFilters.add(key);
      }
      const allNow = activeFilters.size === 0;
      el.querySelectorAll(".pill").forEach(p => {
        const k = p.dataset.filter;
        p.classList.toggle("active", k === "all" ? allNow : activeFilters.has(k));
      });
      applyFilter();
    });
  });
}

function applyFilter() {
  const hasFilter = activeFilters.size > 0;
  document.querySelectorAll(".cat-hdr").forEach(hdr => {
    const cat = hdr.dataset.cat;
    const show = !hasFilter || activeFilters.has(cat);
    hdr.style.display = show ? "" : "none";
    const body = hdr.nextElementSibling;
    if (body) body.style.display = show ? "" : "none";
  });
}

// ── Sidebar rendering ────────────────────────────────────────────────

function renderSidebar() {
  const el = document.getElementById("sidebarTree");
  if (!el) return;

  function countScopeItems(scope) {
    let count = data.items.filter(i => i.scopeId === scope.id).length;
    const children = data.scopes.filter(s => s.parentId === scope.id);
    for (const child of children) {
      count += countScopeItems(child);
    }
    return count;
  }

  let html = "";

  function renderScopeEntry(scope, depth) {
    const icon = SCOPE_ICONS[scope.type] || "\uD83D\uDCC2";
    const count = countScopeItems(scope);
    const childClass = depth > 0 ? " sn-child" : "";

    // Tag badge (only for workspace/project at root level)
    let tagHtml = "";
    if (depth === 0 && scope.type !== "global") {
      const bgVar = scope.type === "workspace" ? "var(--tag-workspace-bg)" : "var(--tag-project-bg)";
      const label = scope.type === "workspace" ? "ws" : "proj";
      tagHtml = `<span class="sn-tag" style="background:${bgVar}">${label}</span>`;
    }

    html += `<div class="sn${childClass}" data-scope-id="${esc(scope.id)}">`;
    html += `<span class="sn-ico">${icon}</span>`;
    html += `<span class="sn-nm">${esc(scope.name)}</span>`;
    html += tagHtml;
    html += `<span class="sn-cnt">${count}</span>`;
    html += `</div>`;

    const children = data.scopes.filter(s => s.parentId === scope.id);
    for (const child of children) {
      renderScopeEntry(child, depth + 1);
    }
  }

  const rootScopes = data.scopes.filter(s => s.parentId === null);
  for (const scope of rootScopes) {
    renderScopeEntry(scope, 0);
  }
  el.innerHTML = html;

  // Click handler: scroll to scope in tree view
  el.querySelectorAll(".sn").forEach(entry => {
    entry.addEventListener("click", () => {
      const scopeId = entry.dataset.scopeId;

      // Update active state in sidebar
      el.querySelectorAll(".sn").forEach(s => s.classList.remove("active"));
      entry.classList.add("active");

      // Find scope header in tree and scroll to it
      const scopeHdr = document.querySelector(`.scope-hdr[data-scope-id="${scopeId}"]`);
      if (scopeHdr) {
        // Expand if collapsed
        const body = scopeHdr.nextElementSibling;
        const tog = scopeHdr.querySelector(".scope-tog");
        if (body && body.classList.contains("c")) {
          body.classList.remove("c");
          tog?.classList.remove("c");
        }
        scopeHdr.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  });
}

function updateSidebarActive(scopeId) {
  const el = document.getElementById("sidebarTree");
  if (!el) return;
  el.querySelectorAll(".sn").forEach(s => {
    s.classList.toggle("active", s.dataset.scopeId === scopeId);
  });
}

// ── Tree rendering ───────────────────────────────────────────────────

function renderTree() {
  const treeEl = document.getElementById("tree");
  const rootScopes = data.scopes.filter(s => s.parentId === null);

  let html = "";
  for (const scope of rootScopes) {
    html += renderScope(scope, 0);
  }

  treeEl.innerHTML = html;
  initSortable();
}

function renderScope(scope, depth) {
  const items = data.items.filter(i => i.scopeId === scope.id);
  const childScopes = data.scopes.filter(s => s.parentId === scope.id);
  const totalCount = items.length + childScopes.reduce((sum, cs) =>
    sum + data.items.filter(i => i.scopeId === cs.id).length, 0
  );

  const icon = SCOPE_ICONS[scope.type] || "\uD83D\uDCC2";
  const tagClass = `tag-${scope.type}`;

  // Build inheritance pills
  let inheritHtml = "";
  if (scope.parentId) {
    const chain = getScopeChain(scope);
    if (chain.length > 0) {
      const pills = chain.map(s =>
        `<span class="inherit-pill">${SCOPE_ICONS[s.type] || "\uD83D\uDCC2"} ${esc(s.name)}</span>`
      ).join(" ");
      inheritHtml = `<span class="scope-inherit" title="Inherits from ${chain.map(s => s.name).join(' \u2192 ')}"><span class="inherit-arrow">\u21B3</span> ${pills}</span>`;
    }
  }

  // Group items by category
  const categories = {};
  for (const item of items) {
    (categories[item.category] ??= []).push(item);
  }

  // Sort memory items
  if (categories.memory) {
    const subTypeOrder = { project: 0, reference: 1, user: 2, feedback: 3 };
    categories.memory.sort((a, b) => {
      const oa = subTypeOrder[a.subType] ?? 2;
      const ob = subTypeOrder[b.subType] ?? 2;
      if (oa !== ob) return oa - ob;
      return a.name.localeCompare(b.name);
    });
  }

  const subInfo = childScopes.length > 0 ? `${childScopes.length} sub-projects` : "";

  let html = `
    <div class="scope-block">
      <div class="scope-hdr" data-scope-id="${esc(scope.id)}">
        <span class="scope-tog">\u25BC</span>
        <span class="scope-ico">${icon}</span>
        <span class="scope-nm">${esc(scope.name)}</span>
        <span class="scope-tag ${tagClass}">${esc(scope.tag)}</span>
        ${inheritHtml}
        <span class="scope-info">${esc(subInfo)}</span>
        <span class="scope-cnt">${totalCount}</span>
      </div>
      <div class="scope-body">`;

  // Render each category
  for (const [cat, catItems] of Object.entries(categories)) {
    const catConfig = CATEGORIES[cat] || { icon: "\uD83D\uDCC4", label: cat.toUpperCase(), group: null };

    if (cat === "skill") {
      const bundled = {};
      const unbundled = [];
      for (const item of catItems) {
        if (item.bundle) {
          (bundled[item.bundle] ??= []).push(item);
        } else {
          unbundled.push(item);
        }
      }

      html += `
        <div class="cat-hdr" data-cat="${esc(cat)}">
          <span class="cat-tog">\u25BC</span>
          <span class="cat-ico">${catConfig.icon}</span>
          <span class="cat-nm">${catConfig.label}</span>
          <span class="cat-cnt">${catItems.length}</span>
        </div>
        <div class="cat-body" data-cat="${esc(cat)}">`;

      for (const [source, bundleItems] of Object.entries(bundled)) {
        const bundleName = source.split("/").pop();
        html += `
          <div class="bundle-hdr" data-bundle="${esc(source)}">
            <span class="bundle-tog">\u25BC</span>
            <span class="bundle-ico">\uD83D\uDCE6</span>
            <span class="bundle-nm">${esc(bundleName)}</span>
            <span class="bundle-src">${esc(source)}</span>
            <span class="bundle-cnt">${bundleItems.length}</span>
          </div>
          <div class="bundle-body" data-bundle="${esc(source)}">
            <div class="sortable-zone" data-scope="${esc(scope.id)}" data-group="${catConfig.group || 'none'}">
              ${bundleItems.map(item => renderItem(item)).join("")}
            </div>
          </div>`;
      }

      if (unbundled.length > 0) {
        html += `
          <div class="sortable-zone" data-scope="${esc(scope.id)}" data-group="${catConfig.group || 'none'}">
            ${unbundled.map(item => renderItem(item)).join("")}
          </div>`;
      }

      html += `</div>`;
    } else {
      html += `
        <div class="cat-hdr" data-cat="${esc(cat)}">
          <span class="cat-tog">\u25BC</span>
          <span class="cat-ico">${catConfig.icon}</span>
          <span class="cat-nm">${catConfig.label}</span>
          <span class="cat-cnt">${catItems.length}</span>
        </div>
        <div class="cat-body" data-cat="${esc(cat)}">
          <div class="sortable-zone" data-scope="${esc(scope.id)}" data-group="${catConfig.group || 'none'}">
            ${catItems.map(item => renderItem(item)).join("")}
          </div>
        </div>`;
    }
  }

  // Render child scopes
  if (childScopes.length > 0) {
    html += `<div class="child-scopes">`;
    for (const child of childScopes) {
      html += renderScope(child, depth + 1);
    }
    html += `</div>`;
  }

  html += `</div></div>`;
  return html;
}

function renderItem(item) {
  const icon = ITEM_ICONS[item.category] || "\uD83D\uDCC4";
  const locked = item.locked ? " locked" : "";
  const badgeClass = `b-${item.subType || item.category}`;
  const checked = bulkSelected.has(item.path) ? " checked" : "";

  const checkbox = item.locked ? "" : `<input type="checkbox" class="row-chk" data-path="${esc(item.path)}"${checked}>`;

  const actions = item.locked ? "" : `
    <span class="row-acts">
      <button class="rbtn" data-action="move">Move</button>
      <button class="rbtn" data-action="open">Open</button>
      <button class="rbtn rbtn-danger" data-action="delete">Del</button>
    </span>`;

  return `
    <div class="item-row${locked}" data-path="${esc(item.path)}" data-category="${item.category}">
      ${checkbox}
      <span class="row-ico">${icon}</span>
      <span class="row-name">${esc(item.name)}</span>
      <span class="row-badge ${badgeClass}">${esc(item.subType || item.category)}</span>
      <span class="row-desc">${esc(item.description)}</span>
      <span class="row-meta">${esc(item.size)}${item.fileCount ? ` \u00B7 ${item.fileCount} files` : ""}</span>
      ${actions}
    </div>`;
}

function getScopeChain(scope) {
  const chain = [];
  let current = scope;
  while (current.parentId) {
    const parent = data.scopes.find(s => s.id === current.parentId);
    if (!parent) break;
    chain.unshift(parent);
    current = parent;
  }
  return chain;
}

function esc(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ── SortableJS init ──────────────────────────────────────────────────

function saveExpandState() {
  expandState.scopes.clear();
  expandState.cats.clear();
  document.querySelectorAll(".scope-hdr").forEach(hdr => {
    const body = hdr.nextElementSibling;
    if (body && !body.classList.contains("c")) {
      expandState.scopes.add(hdr.dataset.scopeId);
    }
  });
  document.querySelectorAll(".cat-hdr").forEach(hdr => {
    const body = hdr.nextElementSibling;
    const scopeId = hdr.closest(".scope-block")?.querySelector(".scope-hdr")?.dataset.scopeId || "";
    const catKey = `${scopeId}::${hdr.dataset.cat}`;
    if (body && !body.classList.contains("c")) {
      expandState.cats.add(catKey);
    }
  });
  document.querySelectorAll(".bundle-hdr").forEach(hdr => {
    const body = hdr.nextElementSibling;
    const scopeId = hdr.closest(".scope-block")?.querySelector(".scope-hdr")?.dataset.scopeId || "";
    const bundleKey = `${scopeId}::bundle::${hdr.dataset.bundle}`;
    if (body && !body.classList.contains("c")) {
      expandState.cats.add(bundleKey);
    }
  });
}

function restoreExpandState() {
  const hasSavedState = expandState.scopes.size > 0 || expandState.cats.size > 0;
  document.querySelectorAll(".scope-hdr").forEach(hdr => {
    const body = hdr.nextElementSibling;
    const tog = hdr.querySelector(".scope-tog");
    if (hasSavedState && !expandState.scopes.has(hdr.dataset.scopeId)) {
      body?.classList.add("c");
      tog?.classList.add("c");
    }
  });

  document.querySelectorAll(".cat-hdr").forEach(hdr => {
    const body = hdr.nextElementSibling;
    const tog = hdr.querySelector(".cat-tog");
    const scopeId = hdr.closest(".scope-block")?.querySelector(".scope-hdr")?.dataset.scopeId || "";
    const catKey = `${scopeId}::${hdr.dataset.cat}`;

    if (expandState.cats.has(catKey)) {
      body?.classList.remove("c");
      tog?.classList.remove("c");
    } else {
      body?.classList.add("c");
      tog?.classList.add("c");
    }
  });
}

function initSortable() {
  document.querySelectorAll(".sortable-zone").forEach(el => {
    const group = el.dataset.group;
    if (!group || group === "none") return;

    Sortable.create(el, {
      group,
      animation: 150,
      ghostClass: "sortable-ghost",
      chosenClass: "sortable-chosen",
      draggable: ".item-row:not(.locked)",
      fallbackOnBody: true,
      scroll: document.querySelector(".tree-area"),
      scrollSensitivity: 100,
      scrollSpeed: 15,
      bubbleScroll: true,
      onStart(evt) {
        const itemPath = evt.item.dataset.path;
        draggingItem = data.items.find(i => i.path === itemPath);
      },
      onEnd(evt) {
        draggingItem = null;
        document.querySelectorAll(".scope-block.drop-target").forEach(b => b.classList.remove("drop-target"));

        if (evt.from === evt.to) return;

        const itemEl = evt.item;
        const itemPath = itemEl.dataset.path;
        const item = data.items.find(i => i.path === itemPath);
        if (!item) return;

        const fromScopeId = evt.from.dataset.scope;
        const toScopeId = evt.to.dataset.scope;
        const fromScope = data.scopes.find(s => s.id === fromScopeId);
        const toScope = data.scopes.find(s => s.id === toScopeId);

        const oldParent = evt.from;
        const oldIndex = evt.oldIndex;
        const revertFn = () => {
          if (oldIndex >= oldParent.children.length) oldParent.appendChild(itemEl);
          else oldParent.insertBefore(itemEl, oldParent.children[oldIndex]);
        };

        pendingDrag = { item, fromScopeId, toScopeId, revertFn };
        showDragConfirm(item, fromScope, toScope);
      }
    });
  });

  // Scope header toggle
  document.querySelectorAll(".scope-hdr").forEach(hdr => {
    hdr.addEventListener("click", () => {
      const body = hdr.nextElementSibling;
      const tog = hdr.querySelector(".scope-tog");
      body.classList.toggle("c");
      tog.classList.toggle("c");
    });
  });

  // Category toggle — restore state or default collapsed
  restoreExpandState();

  document.querySelectorAll(".cat-hdr").forEach(hdr => {
    hdr.addEventListener("click", () => {
      const body = hdr.nextElementSibling;
      const tog = hdr.querySelector(".cat-tog");
      body.classList.toggle("c");
      tog.classList.toggle("c");
    });
  });

  // Bundle toggle — default collapsed
  document.querySelectorAll(".bundle-hdr").forEach(hdr => {
    const body = hdr.nextElementSibling;
    const tog = hdr.querySelector(".bundle-tog");
    const scopeId = hdr.closest(".scope-block")?.querySelector(".scope-hdr")?.dataset.scopeId || "";
    const bundleKey = `${scopeId}::bundle::${hdr.dataset.bundle}`;
    if (!expandState.cats.has(bundleKey)) {
      body?.classList.add("c");
      tog?.classList.add("c");
    }
    hdr.addEventListener("click", (e) => {
      e.stopPropagation();
      body.classList.toggle("c");
      tog.classList.toggle("c");
    });
  });

  // Item click → detail panel
  document.querySelectorAll(".item-row").forEach(row => {
    row.addEventListener("click", (e) => {
      if (e.target.closest(".rbtn") || e.target.closest(".row-chk")) return;
      const path = row.dataset.path;
      const item = data.items.find(i => i.path === path);
      if (item) showDetail(item, row);
    });
  });

  // Item action buttons
  document.querySelectorAll(".rbtn").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const row = btn.closest(".item-row");
      const path = row.dataset.path;
      const item = data.items.find(i => i.path === path);
      if (!item) return;

      if (btn.dataset.action === "move") {
        selectedItem = item;
        openMoveModal(item);
      } else if (btn.dataset.action === "open") {
        window.open(`vscode://file${item.path}`, "_blank");
      } else if (btn.dataset.action === "delete") {
        openDeleteModal(item);
      }
    });
  });

  // Checkbox handlers for bulk select
  document.querySelectorAll(".row-chk").forEach(chk => {
    chk.addEventListener("change", (e) => {
      e.stopPropagation();
      const path = chk.dataset.path;
      if (chk.checked) bulkSelected.add(path);
      else bulkSelected.delete(path);
      updateBulkBar();
    });
    chk.addEventListener("click", (e) => e.stopPropagation());
  });
}

// ── Bulk operations ─────────────────────────────────────────────────

function updateBulkBar() {
  const bar = document.getElementById("bulkBar");
  if (bulkSelected.size === 0) {
    bar.classList.add("hidden");
    return;
  }
  bar.classList.remove("hidden");
  document.getElementById("bulkCount").textContent = `${bulkSelected.size} selected`;
}

function setupBulkBar() {
  document.getElementById("bulkClear").addEventListener("click", () => {
    bulkSelected.clear();
    document.querySelectorAll(".row-chk").forEach(c => c.checked = false);
    updateBulkBar();
  });

  document.getElementById("bulkDelete").addEventListener("click", async () => {
    if (bulkSelected.size === 0) return;
    const count = bulkSelected.size;
    const paths = [...bulkSelected];
    if (!confirm(`Delete ${count} item(s)? This cannot be undone.`)) return;
    let ok = 0, fail = 0;
    for (const p of paths) {
      const result = await doDelete(p, true);
      if (result.ok) ok++;
      else fail++;
    }
    bulkSelected.clear();
    await refreshUI();
    toast(`Deleted ${ok} item(s)${fail ? `, ${fail} failed` : ""}`);
  });

  document.getElementById("bulkMove").addEventListener("click", async () => {
    if (bulkSelected.size === 0) return;
    const paths = [...bulkSelected];
    const items = paths.map(p => data.items.find(i => i.path === p)).filter(Boolean);
    const cats = new Set(items.map(i => i.category));
    if (cats.size > 1) {
      return toast("Cannot bulk-move items of different types", true);
    }
    openBulkMoveModal(items);
  });
}

async function openBulkMoveModal(items) {
  const first = items[0];
  const res = await fetchJson(`/api/destinations?path=${encodeURIComponent(first.path)}`);
  if (!res.ok) return toast(res.error, true);

  const listEl = document.getElementById("moveDestList");
  const allScopeMap = {};
  for (const s of data.scopes) allScopeMap[s.id] = s;
  for (const s of res.destinations) allScopeMap[s.id] = s;

  function getDepth(scope) {
    let depth = 0, cur = scope;
    while (cur.parentId) { depth++; cur = allScopeMap[cur.parentId] || { parentId: null }; }
    return depth;
  }

  const ordered = [];
  function addWithChildren(parentId) {
    for (const s of res.destinations) {
      if ((s.parentId || null) === parentId) { ordered.push(s); addWithChildren(s.id); }
    }
  }
  addWithChildren(null);

  listEl.innerHTML = ordered.map(scope => {
    const depth = getDepth(scope);
    const indentPx = depth > 0 ? ` style="padding-left:${depth * 28}px"` : "";
    const icon = scope.id === "global" ? "\uD83C\uDF10" : (SCOPE_ICONS[scope.type] || "\uD83D\uDCC2");
    return `<div class="dest" data-scope-id="${esc(scope.id)}"${indentPx}>
      <span class="di">${icon}</span>
      <span class="dn">${esc(scope.name)}</span>
      <span class="dp">${esc(scope.tag)}</span>
    </div>`;
  }).join("");

  let selectedDest = null;
  listEl.querySelectorAll(".dest").forEach(d => {
    d.addEventListener("click", () => {
      listEl.querySelectorAll(".dest").forEach(x => x.classList.remove("sel"));
      d.classList.add("sel");
      selectedDest = d.dataset.scopeId;
      document.getElementById("moveConfirm").disabled = false;
    });
  });

  document.getElementById("moveConfirm").disabled = true;
  document.getElementById("moveConfirm").onclick = async () => {
    if (!selectedDest) return;
    closeMoveModal();
    let ok = 0, fail = 0;
    for (const item of items) {
      const result = await doMove(item.path, selectedDest, true);
      if (result.ok) ok++;
      else fail++;
    }
    bulkSelected.clear();
    await refreshUI();
    toast(`Moved ${ok} item(s)${fail ? `, ${fail} failed` : ""}`);
  };

  document.getElementById("moveModal").classList.remove("hidden");
}

// ── Scope card drop zones ────────────────────────────────────────────

function setupScopeDropZones() {
  document.addEventListener("dragover", (e) => {
    if (!draggingItem) return;
    const scopeBlock = e.target.closest(".scope-block");
    document.querySelectorAll(".scope-block.drop-target").forEach(b => b.classList.remove("drop-target"));
    if (scopeBlock) {
      const hdr = scopeBlock.querySelector(":scope > .scope-hdr");
      const scopeId = hdr?.dataset.scopeId;
      if (scopeId && scopeId !== draggingItem.scopeId) {
        e.preventDefault();
        scopeBlock.classList.add("drop-target");
      }
    }
  }, true);

  document.addEventListener("drop", (e) => {
    if (!draggingItem) return;
    const scopeBlock = e.target.closest(".scope-block");
    document.querySelectorAll(".scope-block.drop-target").forEach(b => b.classList.remove("drop-target"));
    if (!scopeBlock) return;
    const hdr = scopeBlock.querySelector(":scope > .scope-hdr");
    const scopeId = hdr?.dataset.scopeId;
    if (!scopeId || scopeId === draggingItem.scopeId) return;
    if (e.target.closest(".sortable-zone")) return;
    e.preventDefault();
    e.stopPropagation();
    const item = draggingItem;
    const fromScope = data.scopes.find(s => s.id === item.scopeId);
    const toScope = data.scopes.find(s => s.id === scopeId);
    pendingDrag = { item, fromScopeId: item.scopeId, toScopeId: scopeId, revertFn: () => {} };
    showDragConfirm(item, fromScope, toScope);
    draggingItem = null;
  }, true);

  document.addEventListener("dragend", () => {
    draggingItem = null;
    document.querySelectorAll(".scope-block.drop-target").forEach(b => b.classList.remove("drop-target"));
  }, true);
}

// ── Expand/Collapse toggle ───────────────────────────────────────────

let allExpanded = false;

function setupExpandToggle() {
  const btn = document.getElementById("expandToggle");
  btn.addEventListener("click", () => {
    allExpanded = !allExpanded;
    btn.innerHTML = allExpanded
      ? '<span class="toggle-icon expanded"></span> Collapse all'
      : '<span class="toggle-icon"></span> Expand all';

    document.querySelectorAll(".scope-hdr").forEach(hdr => {
      const body = hdr.nextElementSibling;
      const tog = hdr.querySelector(".scope-tog");
      body?.classList.remove("c");
      tog?.classList.remove("c");
    });

    document.querySelectorAll(".cat-hdr").forEach(hdr => {
      const body = hdr.nextElementSibling;
      const tog = hdr.querySelector(".cat-tog");
      if (allExpanded) {
        body?.classList.remove("c");
        tog?.classList.remove("c");
      } else {
        body?.classList.add("c");
        tog?.classList.add("c");
      }
    });

    document.querySelectorAll(".bundle-hdr").forEach(hdr => {
      const body = hdr.nextElementSibling;
      const tog = hdr.querySelector(".bundle-tog");
      if (allExpanded) {
        body?.classList.remove("c");
        tog?.classList.remove("c");
      } else {
        body?.classList.add("c");
        tog?.classList.add("c");
      }
    });
  });
}

// ── Search ───────────────────────────────────────────────────────────

function setupSearch() {
  document.getElementById("searchInput").addEventListener("input", function () {
    const q = this.value.toLowerCase();
    const btn = document.getElementById("expandToggle");

    // Auto-expand when searching
    if (q && !allExpanded) {
      allExpanded = true;
      btn.innerHTML = '<span class="toggle-icon expanded"></span> Collapse all';
      document.querySelectorAll(".scope-hdr").forEach(hdr => {
        hdr.nextElementSibling?.classList.remove("c");
        hdr.querySelector(".scope-tog")?.classList.remove("c");
      });
      document.querySelectorAll(".cat-hdr").forEach(hdr => {
        hdr.nextElementSibling?.classList.remove("c");
        hdr.querySelector(".cat-tog")?.classList.remove("c");
      });
    } else if (!q && allExpanded) {
      allExpanded = false;
      btn.innerHTML = '<span class="toggle-icon"></span> Expand all';
      document.querySelectorAll(".cat-hdr").forEach(hdr => {
        hdr.nextElementSibling?.classList.add("c");
        hdr.querySelector(".cat-tog")?.classList.add("c");
      });
    }

    // Show/hide individual item rows
    document.querySelectorAll(".item-row").forEach(row => {
      const text = row.textContent.toLowerCase();
      row.style.display = (!q || text.includes(q)) ? "" : "none";
    });

    // Hide bundle groups where all items are hidden
    document.querySelectorAll(".bundle-hdr").forEach(bundleHdr => {
      const bundleBody = bundleHdr.nextElementSibling;
      if (!bundleBody) return;
      const rows = bundleBody.querySelectorAll(".item-row");
      const anyVisible = rows.length === 0 || [...rows].some(r => r.style.display !== "none");
      bundleHdr.style.display = anyVisible ? "" : "none";
      bundleBody.style.display = anyVisible ? "" : "none";
      if (q && anyVisible) {
        bundleBody.classList.remove("c");
        bundleHdr.querySelector(".bundle-tog")?.classList.remove("c");
      }
    });

    // Hide category sections where all items are hidden
    document.querySelectorAll(".cat-hdr").forEach(catHdr => {
      const catBody = catHdr.nextElementSibling;
      if (!catBody) return;
      const rows = catBody.querySelectorAll(".item-row");
      const anyVisible = rows.length === 0 || [...rows].some(r => r.style.display !== "none");
      catHdr.style.display = anyVisible ? "" : "none";
      catBody.style.display = anyVisible ? "" : "none";
    });

    // Hide scope blocks bottom-up
    const allBlocks = [...document.querySelectorAll(".scope-block")];
    allBlocks.reverse().forEach(block => {
      const hdr = block.querySelector(":scope > .scope-hdr");
      const body = block.querySelector(":scope > .scope-body");
      if (!hdr || !body) return;
      const catHdrs = body.querySelectorAll(":scope > .cat-hdr");
      const anyCatVisible = [...catHdrs].some(ch => ch.style.display !== "none");
      const childScopes = body.querySelectorAll(":scope > .child-scopes > .scope-block");
      const anyChildVisible = [...childScopes].some(cb => cb.style.display !== "none");
      const visible = !q || anyCatVisible || anyChildVisible;
      block.style.display = visible ? "" : "none";
    });

    // Also filter sidebar scope entries
    document.querySelectorAll("#sidebarTree .sn").forEach(entry => {
      const scopeId = entry.dataset.scopeId;
      const name = entry.querySelector(".sn-nm")?.textContent.toLowerCase() || "";
      const scopeItems = data.items.filter(i => i.scopeId === scopeId);
      const hasMatch = !q || name.includes(q) || scopeItems.some(i =>
        i.name.toLowerCase().includes(q) ||
        (i.description || "").toLowerCase().includes(q) ||
        (i.subType || i.category || "").toLowerCase().includes(q)
      );
      entry.style.display = hasMatch ? "" : "none";
    });
  });
}

// ── Detail panel ─────────────────────────────────────────────────────

function setupDetailPanel() {
  document.getElementById("detailClose").addEventListener("click", closeDetail);
  document.getElementById("detailOpen").addEventListener("click", () => {
    if (selectedItem) window.open(`vscode://file${selectedItem.path}`, "_blank");
  });
  document.getElementById("detailMove").addEventListener("click", () => {
    if (selectedItem && !selectedItem.locked) openMoveModal(selectedItem);
  });
  document.getElementById("detailDelete").addEventListener("click", () => {
    if (selectedItem && !selectedItem.locked) openDeleteModal(selectedItem);
  });
}

function showDetail(item, rowEl) {
  selectedItem = item;
  const panel = document.getElementById("detailPanel");
  panel.classList.remove("hidden");

  document.getElementById("detailTitle").textContent = item.name;
  document.getElementById("detailType").innerHTML = `<span class="row-badge b-${item.subType || item.category}">${item.subType || item.category}</span>`;

  // Scope breadcrumb
  const scope = data.scopes.find(s => s.id === item.scopeId);
  document.getElementById("detailScope").textContent = scope?.name || item.scopeId;
  document.getElementById("detailDesc").textContent = item.description || "\u2014";
  document.getElementById("detailSize").textContent = item.size || "\u2014";
  document.getElementById("detailDate").textContent = item.mtime || "\u2014";
  document.getElementById("detailPath").textContent = item.path;

  // Render breadcrumb trail
  const chain = scope ? [...getScopeChain(scope), scope] : [];
  const crumbEl = document.getElementById("detailCrumb");
  crumbEl.innerHTML = chain.map((s, i) => {
    const icon = SCOPE_ICONS[s.type] || "\uD83D\uDCC2";
    const sep = i < chain.length - 1 ? '<span class="dc-sep">\u203A</span>' : '';
    return `<span class="dc-pill">${icon} ${esc(s.name)}</span>${sep}`;
  }).join("");

  // Update sidebar active state
  if (scope) updateSidebarActive(scope.id);

  // Show/hide move and delete buttons
  document.getElementById("detailMove").style.display = item.locked ? "none" : "";
  document.getElementById("detailDelete").style.display = item.locked ? "none" : "";

  // Highlight row
  document.querySelectorAll(".item-row.selected").forEach(r => r.classList.remove("selected"));
  if (rowEl) rowEl.classList.add("selected");

  loadPreview(item);
}

async function loadPreview(item) {
  const el = document.getElementById("previewContent");
  el.textContent = "Loading...";

  try {
    if (item.category === "mcp") {
      el.textContent = JSON.stringify(item.mcpConfig || {}, null, 2);
      return;
    }
    if (item.category === "hook") {
      el.textContent = item.description || "(no content)";
      return;
    }
    if (item.category === "plugin") {
      el.textContent = `Plugin directory: ${item.path}`;
      return;
    }

    let filePath = item.path;
    if (item.category === "skill") {
      filePath = item.path + "/SKILL.md";
    }

    const res = await fetchJson(`/api/file-content?path=${encodeURIComponent(filePath)}`);
    if (res.ok) {
      el.textContent = res.content;
    } else {
      el.textContent = res.error || "Cannot load preview";
    }
  } catch {
    el.textContent = "Failed to load preview";
  }
}

function closeDetail() {
  document.getElementById("detailPanel").classList.add("hidden");
  document.querySelectorAll(".item-row.selected").forEach(r => r.classList.remove("selected"));
  selectedItem = null;
}

// ── Drag confirm ─────────────────────────────────────────────────────

function showDragConfirm(item, fromScope, toScope) {
  const catConfig = CATEGORIES[item.category] || { icon: "\uD83D\uDCC4", label: item.category };
  const badgeClass = `b-${item.subType || item.category}`;
  const fromIcon = SCOPE_ICONS[fromScope?.type] || "\uD83D\uDCC2";
  const toIcon = SCOPE_ICONS[toScope?.type] || "\uD83D\uDCC2";

  document.getElementById("dcPreview").innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px;">
      <span style="font-size:1.1rem;">${catConfig.icon}</span>
      <div>
        <div style="font-weight:700;color:var(--text-primary);font-size:0.88rem;">${esc(item.name)}</div>
        <div style="display:flex;gap:6px;align-items:center;margin-top:3px;">
          <span class="row-badge ${badgeClass}">${esc(item.subType || item.category)}</span>
        </div>
      </div>
    </div>
    <div style="display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--border-light);">
      <div style="flex:1;text-align:center;">
        <div style="font-size:0.6rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px;">From</div>
        <div style="font-size:0.82rem;font-weight:700;color:var(--danger);">${fromIcon} ${esc(fromScope?.name || "?")}</div>
        <div style="font-size:0.6rem;color:var(--text-faint);">${esc(fromScope?.tag || "")}</div>
      </div>
      <div style="font-size:1.2rem;color:var(--text-faint);">\u2192</div>
      <div style="flex:1;text-align:center;">
        <div style="font-size:0.6rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px;">To</div>
        <div style="font-size:0.82rem;font-weight:700;color:var(--success);">${toIcon} ${esc(toScope?.name || "?")}</div>
        <div style="font-size:0.6rem;color:var(--text-faint);">${esc(toScope?.tag || "")}</div>
      </div>
    </div>
  `;
  document.getElementById("dragConfirmModal").classList.remove("hidden");
}

// ── Modals ───────────────────────────────────────────────────────────

function openDeleteModal(item) {
  pendingDelete = item;
  const catConfig = CATEGORIES[item.category] || { icon: "\uD83D\uDCC4", label: item.category };
  const scope = data.scopes.find(s => s.id === item.scopeId);

  document.getElementById("deletePreview").innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
      <span style="font-size:1.1rem;">${catConfig.icon}</span>
      <div>
        <div style="font-weight:700;color:var(--text-primary);font-size:0.88rem;">${esc(item.name)}</div>
        <div style="font-size:0.65rem;color:var(--text-muted);margin-top:2px;">${esc(scope?.name || item.scopeId)} \u00B7 ${esc(item.category)}</div>
      </div>
    </div>
    <div style="font-size:0.68rem;color:var(--danger);margin-top:8px;padding-top:8px;border-top:1px solid var(--border-light);">
      ${item.category === "skill" ? "This will delete the entire skill folder and all its files." : "This will permanently delete the file."}
    </div>`;

  document.getElementById("deleteModal").classList.remove("hidden");
}

function setupModals() {
  // Drag confirm
  document.getElementById("dcCancel").addEventListener("click", () => {
    document.getElementById("dragConfirmModal").classList.add("hidden");
    if (pendingDrag?.revertFn) pendingDrag.revertFn();
    pendingDrag = null;
  });
  document.getElementById("dcConfirm").addEventListener("click", async () => {
    document.getElementById("dragConfirmModal").classList.add("hidden");
    if (pendingDrag) {
      const result = await doMove(pendingDrag.item.path, pendingDrag.toScopeId);
      if (!result.ok && pendingDrag.revertFn) pendingDrag.revertFn();
      pendingDrag = null;
    }
  });

  // Move modal
  document.getElementById("moveCancel").addEventListener("click", closeMoveModal);
  document.getElementById("moveModal").addEventListener("click", (e) => {
    if (e.target === document.getElementById("moveModal")) closeMoveModal();
  });
  document.getElementById("dragConfirmModal").addEventListener("click", (e) => {
    if (e.target === document.getElementById("dragConfirmModal")) {
      document.getElementById("dragConfirmModal").classList.add("hidden");
      if (pendingDrag?.revertFn) pendingDrag.revertFn();
      pendingDrag = null;
    }
  });

  // Delete modal
  document.getElementById("deleteCancel").addEventListener("click", () => {
    document.getElementById("deleteModal").classList.add("hidden");
    pendingDelete = null;
  });
  document.getElementById("deleteConfirm").addEventListener("click", async () => {
    document.getElementById("deleteModal").classList.add("hidden");
    if (pendingDelete) {
      await doDelete(pendingDelete.path);
      pendingDelete = null;
    }
  });
  document.getElementById("deleteModal").addEventListener("click", (e) => {
    if (e.target === document.getElementById("deleteModal")) {
      document.getElementById("deleteModal").classList.add("hidden");
      pendingDelete = null;
    }
  });
}

async function openMoveModal(item) {
  const res = await fetchJson(`/api/destinations?path=${encodeURIComponent(item.path)}`);
  if (!res.ok) return toast(res.error, true);

  const listEl = document.getElementById("moveDestList");
  const allScopeMap = {};
  for (const s of data.scopes) allScopeMap[s.id] = s;
  for (const s of res.destinations) allScopeMap[s.id] = s;

  function getDepth(scope) {
    let depth = 0, cur = scope;
    while (cur.parentId) { depth++; cur = allScopeMap[cur.parentId] || { parentId: null }; }
    return depth;
  }

  const currentScope = data.scopes.find(s => s.id === res.currentScopeId);
  const allScopes = currentScope
    ? [...res.destinations, { ...currentScope, isCurrent: true }]
    : res.destinations;

  allScopes.sort((a, b) => {
    const da = getDepth(a), db = getDepth(b);
    if (da !== db) return da - db;
    return a.name.localeCompare(b.name);
  });

  const ordered = [];
  function addWithChildren(parentId) {
    for (const s of allScopes) {
      if ((s.parentId || null) === parentId) { ordered.push(s); addWithChildren(s.id); }
    }
  }
  addWithChildren(null);

  listEl.innerHTML = ordered.map(scope => {
    const depth = getDepth(scope);
    const indentPx = depth > 0 ? ` style="padding-left:${depth * 28}px"` : "";
    const icon = scope.id === "global" ? "\uD83C\uDF10" : (SCOPE_ICONS[scope.type] || "\uD83D\uDCC2");
    const curClass = scope.isCurrent ? " cur" : "";
    const curLabel = scope.isCurrent ? ' <span style="font-size:0.6rem;color:var(--text-faint);margin-left:4px;">(current)</span>' : "";
    return `<div class="dest${curClass}" data-scope-id="${esc(scope.id)}"${indentPx}>
      <span class="di">${icon}</span>
      <span class="dn">${esc(scope.name)}${curLabel}</span>
      <span class="dp">${esc(scope.tag)}</span>
    </div>`;
  }).join("");

  let selectedDest = null;
  listEl.querySelectorAll(".dest").forEach(d => {
    d.addEventListener("click", () => {
      listEl.querySelectorAll(".dest").forEach(x => x.classList.remove("sel"));
      d.classList.add("sel");
      selectedDest = d.dataset.scopeId;
      document.getElementById("moveConfirm").disabled = false;
    });
  });

  document.getElementById("moveConfirm").disabled = true;
  document.getElementById("moveConfirm").onclick = async () => {
    if (!selectedDest) return;
    closeMoveModal();
    await doMove(item.path, selectedDest);
  };

  document.getElementById("moveModal").classList.remove("hidden");
}

function closeMoveModal() {
  document.getElementById("moveModal").classList.add("hidden");
}

// ── API calls ────────────────────────────────────────────────────────

async function refreshUI() {
  saveExpandState();
  data = await fetchJson("/api/scan");
  renderPills();
  renderSidebar();
  renderTree();
  closeDetail();
}

async function doMove(itemPath, toScopeId, skipRefresh = false) {
  const item = data.items.find(i => i.path === itemPath);
  const fromScopeId = item?.scopeId;

  const response = await fetch("/api/move", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ itemPath, toScopeId }),
  });
  const result = await response.json();

  if (!skipRefresh) {
    if (result.ok) {
      const undoFn = async () => {
        const undoResult = await fetch("/api/move", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ itemPath: result.to, toScopeId: fromScopeId }),
        }).then(r => r.json());
        if (undoResult.ok) { toast("Move undone"); await refreshUI(); }
        else toast(undoResult.error, true);
      };
      toast(result.message, false, undoFn);
      await refreshUI();
    } else {
      toast(result.error, true);
    }
  }

  return result;
}

async function doDelete(itemPath, skipRefresh = false) {
  const item = data.items.find(i => i.path === itemPath);
  let backupContent = null;
  let mcpBackup = null;
  if (item) {
    try {
      if (item.category === "mcp") {
        mcpBackup = { name: item.name, config: item.mcpConfig, mcpJsonPath: item.path };
      } else {
        let readPath = item.path;
        if (item.category === "skill") readPath = item.path + "/SKILL.md";
        const backup = await fetchJson(`/api/file-content?path=${encodeURIComponent(readPath)}`);
        if (backup.ok) backupContent = backup.content;
      }
    } catch { /* best effort */ }
  }

  const response = await fetch("/api/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ itemPath }),
  });
  const result = await response.json();

  if (!skipRefresh) {
    if (result.ok) {
      let undoFn = null;
      if (mcpBackup) {
        undoFn = async () => {
          const restoreResult = await fetch("/api/restore-mcp", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(mcpBackup),
          }).then(r => r.json());
          if (restoreResult.ok) { toast("Delete undone"); await refreshUI(); }
          else toast(restoreResult.error, true);
        };
      } else if (backupContent) {
        undoFn = async () => {
          const restoreResult = await fetch("/api/restore", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              filePath: item.path,
              content: backupContent,
              isDir: item.category === "skill",
            }),
          }).then(r => r.json());
          if (restoreResult.ok) { toast("Delete undone"); await refreshUI(); }
          else toast(restoreResult.error, true);
        };
      }
      toast(result.message, false, undoFn);
      await refreshUI();
    } else {
      toast(result.error, true);
    }
  }

  return result;
}

// ── Toast ────────────────────────────────────────────────────────────

let toastTimer = null;

function toast(msg, isError = false, undoFn = null) {
  const el = document.getElementById("toast");
  if (toastTimer) clearTimeout(toastTimer);

  if (undoFn) {
    document.getElementById("toastMsg").innerHTML =
      `${esc(msg)} <button class="toast-undo" id="toastUndo">Undo</button>`;
    el.className = "toast";
    document.getElementById("toastUndo").onclick = async () => {
      el.classList.add("hidden");
      await undoFn();
    };
    toastTimer = setTimeout(() => el.classList.add("hidden"), 8000);
  } else {
    document.getElementById("toastMsg").textContent = msg;
    el.className = isError ? "toast error" : "toast";
    toastTimer = setTimeout(() => el.classList.add("hidden"), 4000);
  }
}

// ── Start ────────────────────────────────────────────────────────────
init();
