/**
 * app.js — Frontend logic for Claude Code Organizer (V3 Slack-style layout).
 *
 * V3 architecture:
 *   Sidebar (260px) — scope tree navigation with categories
 *   Main content — flat item list for the selected scope
 *   Detail panel (340px) — item detail with breadcrumb trail
 *
 * Fetches data from /api/scan, renders sidebar scope tree,
 * handles click-to-select-scope, search, filter, detail panel,
 * drag-and-drop (SortableJS), bulk operations.
 */

// ── State ────────────────────────────────────────────────────────────

let data = null;         // { scopes, items, counts }
let activeFilters = new Set(); // empty = show all
let selectedItem = null; // currently selected item object
let activeScope = null;  // currently selected scope object (sidebar)
let pendingDrag = null;  // { item, fromScopeId, toScopeId, revertFn }
let pendingDelete = null;
let draggingItem = null;
let bulkSelected = new Set(); // paths of selected items
let collapsedScopes = new Set(); // scope IDs that are collapsed in sidebar
let collapsedCats = new Set(); // category keys collapsed in content

// ── Category config ──────────────────────────────────────────────────

const CATEGORIES = {
  config:  { icon: "\u2699\uFE0F", label: "CONFIG",      group: null },
  memory:  { icon: "\uD83E\uDDE0", label: "MEMORIES",    group: "memory" },
  skill:   { icon: "\u26A1",       label: "SKILLS",      group: "skill" },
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

  // Default: select the first scope
  if (data.scopes.length > 0) {
    const roots = data.scopes.filter(s => s.parentId === null);
    activeScope = roots[0] || data.scopes[0];
  }

  renderPills();
  renderSidebar();
  renderContentHeader();
  renderItemList();
  setupSearch();
  setupDetailPanel();
  setupModals();
  setupBulkBar();
}

async function fetchJson(url) {
  const res = await fetch(url);
  return res.json();
}

// ── Pills (filter tabs) ─────────────────────────────────────────────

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

  el.innerHTML = pills
    .filter(p => p.count > 0 || p.key === "all")
    .map(p => {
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
      // Update pill active states
      const allNow = activeFilters.size === 0;
      el.querySelectorAll(".pill").forEach(p => {
        const k = p.dataset.filter;
        p.classList.toggle("active", k === "all" ? allNow : activeFilters.has(k));
      });
      // Re-render items (filters affect what shows in content area)
      renderItemList();
      // Also update sidebar counts
      renderSidebar();
    });
  });
}

// ── Sidebar — scope tree navigation ─────────────────────────────────

function renderSidebar() {
  const el = document.getElementById("sidebarTree");
  const rootScopes = data.scopes.filter(s => s.parentId === null);

  let html = "";
  for (const scope of rootScopes) {
    html += renderSidebarScope(scope, 0);
  }

  el.innerHTML = html;
  attachSidebarEvents();
}

function getScopeItemCount(scope) {
  // Count items in this scope (respecting active filters)
  let items = data.items.filter(i => i.scopeId === scope.id);
  if (activeFilters.size > 0) {
    items = items.filter(i => activeFilters.has(i.category));
  }
  return items.length;
}

function getScopeTotalCount(scope) {
  // Count this scope + all descendant scopes
  let total = getScopeItemCount(scope);
  const children = data.scopes.filter(s => s.parentId === scope.id);
  for (const child of children) {
    total += getScopeTotalCount(child);
  }
  return total;
}

function renderSidebarScope(scope, depth) {
  const childScopes = data.scopes.filter(s => s.parentId === scope.id);
  const totalCount = getScopeTotalCount(scope);
  const directCount = getScopeItemCount(scope);
  const icon = SCOPE_ICONS[scope.type] || "\uD83D\uDCC2";
  const isActive = activeScope && activeScope.id === scope.id;
  const isCollapsed = collapsedScopes.has(scope.id);
  const hasChildren = childScopes.length > 0 || directCount > 0;

  // Tag badge for workspace/project
  let tagHtml = "";
  if (scope.type === "workspace") {
    tagHtml = `<span class="sn-tag" style="background:var(--tag-workspace-bg)">ws</span>`;
  } else if (scope.type === "project") {
    tagHtml = `<span class="sn-tag" style="background:var(--tag-project-bg)">proj</span>`;
  }

  // Categories under this scope
  const items = data.items.filter(i => i.scopeId === scope.id);
  const categories = {};
  for (const item of items) {
    if (activeFilters.size > 0 && !activeFilters.has(item.category)) continue;
    (categories[item.category] ??= []).push(item);
  }

  let html = `<div class="s-scope" data-scope-id="${esc(scope.id)}">`;
  html += `<div class="sn${isActive ? ' active' : ''}" data-scope-id="${esc(scope.id)}">`;
  if (hasChildren) {
    html += `<span class="sn-tog${isCollapsed ? ' collapsed' : ''}">&#x25BE;</span>`;
  } else {
    html += `<span class="sn-tog" style="visibility:hidden">&#x25BE;</span>`;
  }
  html += `<span class="sn-ico">${icon}</span>`;
  html += `<span class="sn-nm">${esc(scope.name)}</span>`;
  html += tagHtml;
  html += `<span class="sn-cnt">${totalCount}</span>`;
  html += `</div>`;

  // Collapsible body: categories + children
  html += `<div class="sn-body${isCollapsed ? ' collapsed' : ''}">`;

  // Category rows
  for (const [cat, catItems] of Object.entries(categories)) {
    const catConfig = CATEGORIES[cat] || { icon: "\uD83D\uDCC4", label: cat };
    html += `<div class="sn-cat" data-scope-id="${esc(scope.id)}" data-cat="${esc(cat)}">`;
    html += `<span class="sn-cat-ico">${catConfig.icon}</span>`;
    html += `<span class="sn-cat-nm">${catConfig.label}</span>`;
    html += `<span class="sn-cat-cnt">${catItems.length}</span>`;
    html += `</div>`;
  }

  // Child scopes
  if (childScopes.length > 0) {
    html += `<div class="sn-children">`;
    for (const child of childScopes) {
      html += renderSidebarScope(child, depth + 1);
    }
    html += `</div>`;
  }

  html += `</div>`; // sn-body
  html += `</div>`; // s-scope

  return html;
}

function attachSidebarEvents() {
  // Scope header click — select scope + toggle children
  document.querySelectorAll("#sidebarTree .sn").forEach(hdr => {
    hdr.addEventListener("click", (e) => {
      const scopeId = hdr.dataset.scopeId;
      const scope = data.scopes.find(s => s.id === scopeId);
      if (!scope) return;

      // If clicking the toggle arrow area, just toggle collapse
      const togEl = hdr.querySelector(".sn-tog");
      if (e.target === togEl || e.target.closest(".sn-tog")) {
        if (collapsedScopes.has(scopeId)) collapsedScopes.delete(scopeId);
        else collapsedScopes.add(scopeId);
        renderSidebar();
        return;
      }

      // Select this scope
      activeScope = scope;
      collapsedCats.clear();
      bulkSelected.clear();
      updateBulkBar();
      renderSidebar();
      renderContentHeader();
      renderItemList();
      // Close detail if open
      closeDetail();
    });
  });

  // Category click in sidebar — select scope and scroll to that category
  document.querySelectorAll("#sidebarTree .sn-cat").forEach(cat => {
    cat.addEventListener("click", (e) => {
      e.stopPropagation();
      const scopeId = cat.dataset.scopeId;
      const catKey = cat.dataset.cat;
      const scope = data.scopes.find(s => s.id === scopeId);
      if (!scope) return;

      activeScope = scope;
      collapsedCats.clear();
      bulkSelected.clear();
      updateBulkBar();
      renderSidebar();
      renderContentHeader();
      renderItemList();

      // Scroll to the category section
      setTimeout(() => {
        const catEl = document.querySelector(`.cat-hdr[data-cat="${catKey}"]`);
        if (catEl) catEl.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 50);
    });
  });
}

// ── Content header ───────────────────────────────────────────────────

function renderContentHeader() {
  const el = document.getElementById("contentHdr");
  if (!activeScope) {
    el.innerHTML = `<span class="content-title">Select a scope</span>`;
    return;
  }

  const tagClass = `tag-${activeScope.type}`;
  let html = `<span class="content-title">${esc(activeScope.name)}</span>`;
  html += `<span class="content-scope-tag ${tagClass}">${esc(activeScope.tag || activeScope.type)}</span>`;

  // Inheritance chain
  const chain = getScopeChain(activeScope);
  if (chain.length > 0) {
    html += `<div class="content-inherit">`;
    html += `<span class="c-inherit-arrow">\u21B3</span>`;
    html += chain.map(s =>
      `<span class="c-inherit-pill">${SCOPE_ICONS[s.type] || "\uD83D\uDCC2"} ${esc(s.name)}</span>`
    ).join("");
    html += `</div>`;
  }

  el.innerHTML = html;
}

// ── Main content — flat item list grouped by category ────────────────

function renderItemList() {
  const el = document.getElementById("itemList");
  if (!activeScope) {
    el.innerHTML = `<div style="text-align:center;padding:60px;color:var(--text-muted);">Select a scope from the sidebar</div>`;
    return;
  }

  // Get items for this scope, filtered
  let items = data.items.filter(i => i.scopeId === activeScope.id);
  if (activeFilters.size > 0) {
    items = items.filter(i => activeFilters.has(i.category));
  }

  if (items.length === 0) {
    el.innerHTML = `<div style="text-align:center;padding:60px;color:var(--text-muted);">No items in this scope${activeFilters.size > 0 ? " (with current filters)" : ""}</div>`;
    return;
  }

  // Group by category
  const categories = {};
  for (const item of items) {
    (categories[item.category] ??= []).push(item);
  }

  // Sort memory items by subType
  if (categories.memory) {
    const subTypeOrder = { project: 0, reference: 1, user: 2, feedback: 3 };
    categories.memory.sort((a, b) => {
      const oa = subTypeOrder[a.subType] ?? 2;
      const ob = subTypeOrder[b.subType] ?? 2;
      if (oa !== ob) return oa - ob;
      return a.name.localeCompare(b.name);
    });
  }

  let html = "";

  for (const [cat, catItems] of Object.entries(categories)) {
    const catConfig = CATEGORIES[cat] || { icon: "\uD83D\uDCC4", label: cat.toUpperCase(), group: null };
    const catKey = `${activeScope.id}::${cat}`;
    const isCatCollapsed = collapsedCats.has(catKey);

    html += `<div class="cat-section">`;
    html += `<div class="cat-hdr" data-cat="${esc(cat)}" data-cat-key="${esc(catKey)}">`;
    html += `<span class="cat-tog${isCatCollapsed ? ' c' : ''}">&#x25BC;</span>`;
    html += `<span class="cat-ico">${catConfig.icon}</span>`;
    html += `<span class="cat-nm">${catConfig.label}</span>`;
    html += `<span class="cat-cnt">${catItems.length}</span>`;
    html += `</div>`;

    html += `<div class="cat-body${isCatCollapsed ? ' c' : ''}" data-cat="${esc(cat)}">`;

    // Skills: group by bundle
    if (cat === "skill") {
      const bundled = {};
      const unbundled = [];
      for (const item of catItems) {
        if (item.bundle) (bundled[item.bundle] ??= []).push(item);
        else unbundled.push(item);
      }

      for (const [source, bundleItems] of Object.entries(bundled)) {
        const bundleName = source.split("/").pop();
        const bundleKey = `${activeScope.id}::bundle::${source}`;
        const isBundleCollapsed = collapsedCats.has(bundleKey);

        html += `<div class="bundle-hdr" data-bundle="${esc(source)}" data-bundle-key="${esc(bundleKey)}">`;
        html += `<span class="bundle-tog${isBundleCollapsed ? ' c' : ''}">&#x25BC;</span>`;
        html += `<span class="bundle-ico">\uD83D\uDCE6</span>`;
        html += `<span class="bundle-nm">${esc(bundleName)}</span>`;
        html += `<span class="bundle-src">${esc(source)}</span>`;
        html += `<span class="bundle-cnt">${bundleItems.length}</span>`;
        html += `</div>`;
        html += `<div class="bundle-body${isBundleCollapsed ? ' c' : ''}">`;
        html += `<div class="sortable-zone" data-scope="${esc(activeScope.id)}" data-group="${catConfig.group || 'none'}">`;
        html += bundleItems.map(item => renderItem(item)).join("");
        html += `</div></div>`;
      }

      if (unbundled.length > 0) {
        html += `<div class="sortable-zone" data-scope="${esc(activeScope.id)}" data-group="${catConfig.group || 'none'}">`;
        html += unbundled.map(item => renderItem(item)).join("");
        html += `</div>`;
      }
    } else {
      html += `<div class="sortable-zone" data-scope="${esc(activeScope.id)}" data-group="${catConfig.group || 'none'}">`;
      html += catItems.map(item => renderItem(item)).join("");
      html += `</div>`;
    }

    html += `</div>`; // cat-body
    html += `</div>`; // cat-section
  }

  el.innerHTML = html;
  attachItemListEvents();
  initSortable();
}

function renderItem(item) {
  const icon = ITEM_ICONS[item.category] || "\uD83D\uDCC4";
  const locked = item.locked ? " locked" : "";
  const badgeClass = `b-${item.subType || item.category}`;
  const checked = bulkSelected.has(item.path) ? " checked" : "";
  const isSelected = selectedItem && selectedItem.path === item.path;

  const checkbox = item.locked ? "" : `<input type="checkbox" class="row-chk" data-path="${esc(item.path)}"${checked}>`;

  const actions = item.locked ? "" : `
    <span class="row-acts">
      <button class="rbtn rbtn-move" data-action="move">Move</button>
      <button class="rbtn rbtn-open" data-action="open">Open</button>
      <button class="rbtn rbtn-danger" data-action="delete">Del</button>
    </span>`;

  return `
    <div class="item-row${locked}${isSelected ? ' selected' : ''}" data-path="${esc(item.path)}" data-category="${item.category}">
      ${checkbox}
      <span class="row-ico">${icon}</span>
      <span class="row-name">${esc(item.name)}</span>
      <span class="row-badge ${badgeClass}">${esc(item.subType || item.category)}</span>
      <span class="row-desc">${esc(item.description)}</span>
      <span class="row-meta">${esc(item.size)}${item.fileCount ? ` \u00B7 ${item.fileCount} files` : ""}</span>
      ${actions}
    </div>`;
}

function attachItemListEvents() {
  // Category toggle
  document.querySelectorAll("#itemList .cat-hdr").forEach(hdr => {
    hdr.addEventListener("click", () => {
      const catKey = hdr.dataset.catKey;
      const body = hdr.nextElementSibling;
      const tog = hdr.querySelector(".cat-tog");
      if (collapsedCats.has(catKey)) {
        collapsedCats.delete(catKey);
        body?.classList.remove("c");
        tog?.classList.remove("c");
      } else {
        collapsedCats.add(catKey);
        body?.classList.add("c");
        tog?.classList.add("c");
      }
    });
  });

  // Bundle toggle
  document.querySelectorAll("#itemList .bundle-hdr").forEach(hdr => {
    hdr.addEventListener("click", (e) => {
      e.stopPropagation();
      const bundleKey = hdr.dataset.bundleKey;
      const body = hdr.nextElementSibling;
      const tog = hdr.querySelector(".bundle-tog");
      if (collapsedCats.has(bundleKey)) {
        collapsedCats.delete(bundleKey);
        body?.classList.remove("c");
        tog?.classList.remove("c");
      } else {
        collapsedCats.add(bundleKey);
        body?.classList.add("c");
        tog?.classList.add("c");
      }
    });
  });

  // Item click → detail panel
  document.querySelectorAll("#itemList .item-row").forEach(row => {
    row.addEventListener("click", (e) => {
      if (e.target.closest(".rbtn") || e.target.closest(".row-chk")) return;
      const path = row.dataset.path;
      const item = data.items.find(i => i.path === path);
      if (item) showDetail(item, row);
    });
  });

  // Item action buttons
  document.querySelectorAll("#itemList .rbtn").forEach(btn => {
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
  document.querySelectorAll("#itemList .row-chk").forEach(chk => {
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

// ── SortableJS init ──────────────────────────────────────────────────

function initSortable() {
  document.querySelectorAll("#itemList .sortable-zone").forEach(el => {
    const group = el.dataset.group;
    if (!group || group === "none") return;

    Sortable.create(el, {
      group,
      animation: 150,
      ghostClass: "sortable-ghost",
      chosenClass: "sortable-chosen",
      draggable: ".item-row:not(.locked)",
      fallbackOnBody: true,
      scroll: document.querySelector(".main-content"),
      scrollSensitivity: 100,
      scrollSpeed: 15,
      bubbleScroll: true,
      onStart(evt) {
        const itemPath = evt.item.dataset.path;
        draggingItem = data.items.find(i => i.path === itemPath);
      },
      onEnd(evt) {
        draggingItem = null;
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
}

// ── Search ───────────────────────────────────────────────────────────

function setupSearch() {
  document.getElementById("searchInput").addEventListener("input", function () {
    const q = this.value.toLowerCase();

    // Filter items in content area
    document.querySelectorAll("#itemList .item-row").forEach(row => {
      const text = row.textContent.toLowerCase();
      row.style.display = (!q || text.includes(q)) ? "" : "none";
    });

    // Hide bundle groups where all items are hidden
    document.querySelectorAll("#itemList .bundle-hdr").forEach(bundleHdr => {
      const bundleBody = bundleHdr.nextElementSibling;
      if (!bundleBody) return;
      const rows = bundleBody.querySelectorAll(".item-row");
      const anyVisible = rows.length === 0 || [...rows].some(r => r.style.display !== "none");
      bundleHdr.style.display = anyVisible ? "" : "none";
      bundleBody.style.display = anyVisible ? "" : "none";
      // Auto-expand visible bundles when searching
      if (q && anyVisible) {
        bundleBody.classList.remove("c");
        bundleHdr.querySelector(".bundle-tog")?.classList.remove("c");
      }
    });

    // Hide category sections where all items are hidden
    document.querySelectorAll("#itemList .cat-hdr").forEach(catHdr => {
      const catBody = catHdr.nextElementSibling;
      if (!catBody) return;
      const rows = catBody.querySelectorAll(".item-row");
      const anyVisible = rows.length === 0 || [...rows].some(r => r.style.display !== "none");
      catHdr.style.display = anyVisible ? "" : "none";
      catBody.style.display = anyVisible ? "" : "none";
      // Auto-expand when searching
      if (q && anyVisible) {
        catBody.classList.remove("c");
        catHdr.querySelector(".cat-tog")?.classList.remove("c");
      }
    });

    // Also filter sidebar scope tree: highlight scopes that have matching items
    document.querySelectorAll("#sidebarTree .sn").forEach(sn => {
      if (!q) {
        sn.style.opacity = "";
        return;
      }
      const scopeId = sn.dataset.scopeId;
      const scopeItems = data.items.filter(i => i.scopeId === scopeId);
      const hasMatch = scopeItems.some(i =>
        i.name.toLowerCase().includes(q) ||
        (i.description || "").toLowerCase().includes(q)
      );
      sn.style.opacity = hasMatch ? "" : "0.4";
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

  // Title
  document.getElementById("detailTitle").textContent = item.name;

  // Type badge
  document.getElementById("detailType").innerHTML =
    `<span class="row-badge b-${item.subType || item.category}">${item.subType || item.category}</span>`;

  // Description
  document.getElementById("detailDesc").textContent = item.description || "\u2014";

  // Path
  document.getElementById("detailPath").textContent = item.path;

  // Size + Modified
  document.getElementById("detailSizeMtime").textContent =
    `${item.size || "\u2014"} \u00B7 ${item.mtime || "\u2014"}`;

  // Breadcrumb trail
  const scope = data.scopes.find(s => s.id === item.scopeId);
  const chain = scope ? [...getScopeChain(scope), scope] : [];
  const crumbEl = document.getElementById("detailCrumb");
  crumbEl.innerHTML = chain.map((s, i) => {
    const icon = SCOPE_ICONS[s.type] || "\uD83D\uDCC2";
    const sep = i < chain.length - 1 ? `<span class="dc-sep">\u203A</span>` : "";
    return `<span class="dc-pill">${icon} ${esc(s.name)}</span>${sep}`;
  }).join("");

  // Show/hide move and delete buttons for locked items
  document.getElementById("detailMove").style.display = item.locked ? "none" : "";
  document.getElementById("detailDelete").style.display = item.locked ? "none" : "";

  // Highlight row
  document.querySelectorAll(".item-row.selected").forEach(r => r.classList.remove("selected"));
  if (rowEl) rowEl.classList.add("selected");

  // Load preview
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
    if (item.category === "skill") filePath = item.path + "/SKILL.md";

    const res = await fetchJson(`/api/file-content?path=${encodeURIComponent(filePath)}`);
    el.textContent = res.ok ? res.content : (res.error || "Cannot load preview");
  } catch {
    el.textContent = "Failed to load preview";
  }
}

function closeDetail() {
  document.getElementById("detailPanel").classList.add("hidden");
  document.querySelectorAll(".item-row.selected").forEach(r => r.classList.remove("selected"));
  selectedItem = null;
}

// ── Scope chain utility ──────────────────────────────────────────────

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
        <div style="font-size:0.82rem;font-weight:600;color:#dc2626;">${fromIcon} ${esc(fromScope?.name || "?")}</div>
      </div>
      <div style="font-size:1.2rem;color:var(--text-faint);">\u2192</div>
      <div style="flex:1;text-align:center;">
        <div style="font-size:0.6rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px;">To</div>
        <div style="font-size:0.82rem;font-weight:600;color:#16a34a;">${toIcon} ${esc(toScope?.name || "?")}</div>
      </div>
    </div>`;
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
    <div style="font-size:0.68rem;color:#dc2626;margin-top:8px;padding-top:8px;border-top:1px solid var(--border-light);">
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

// ── API calls ────────────────────────────────────────────────────────

async function refreshUI() {
  data = await fetchJson("/api/scan");
  renderPills();
  renderSidebar();
  renderContentHeader();
  renderItemList();
  closeDetail();
  updateBulkBar();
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

// ── Toast with optional Undo ─────────────────────────────────────────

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
