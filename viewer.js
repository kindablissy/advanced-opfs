const state = {
  entries: [],
  selectedPath: "",
  expanded: new Set(),
  loading: false,
  autoRefreshing: false,
  sqliteDb: null,
  sqliteContext: null,
};

let sqlJsPromise = null;

const els = {
  originLabel: document.getElementById("originLabel"),
  searchInput: document.getElementById("searchInput"),
  opfsActions: document.getElementById("opfsActions"),
  newFileButton: document.getElementById("newFileButton"),
  newFolderButton: document.getElementById("newFolderButton"),
  uploadFileButton: document.getElementById("uploadFileButton"),
  downloadFileButton: document.getElementById("downloadFileButton"),
  uploadFileInput: document.getElementById("uploadFileInput"),
  deletePathButton: document.getElementById("deletePathButton"),
  tree: document.getElementById("tree"),
  previewTitle: document.getElementById("previewTitle"),
  previewMeta: document.getElementById("previewMeta"),
  previewBody: document.getElementById("previewBody"),
  statusBar: document.getElementById("statusBar"),
};

els.searchInput.addEventListener("input", renderTree);
document.addEventListener("keydown", handleGlobalKeyDown);
els.newFileButton.addEventListener("click", createOpfsFile);
els.newFolderButton.addEventListener("click", createOpfsFolder);
els.uploadFileButton.addEventListener("click", () => els.uploadFileInput.click());
els.downloadFileButton.addEventListener("click", downloadSelectedOpfsFile);
els.uploadFileInput.addEventListener("change", uploadOpfsFile);
els.deletePathButton.addEventListener("click", deleteSelectedOpfsPath);
setIconButton(els.newFileButton, "file-plus", "New File");
setIconButton(els.newFolderButton, "folder-plus", "New Folder");
setIconButton(els.uploadFileButton, "upload", "Add File");
setIconButton(els.downloadFileButton, "download", "Download");
setIconButton(els.deletePathButton, "trash", "Delete");

refresh();
setInterval(autoRefreshEntries, 2000);

async function refresh() {
  setLoading(true);
  setStatus("Reading OPFS...");
  try {
    const [origin, entries] = await Promise.all([
      runInInspectedPage(pageGetOrigin),
      runInInspectedPage(pageListOpfs),
    ]);

    state.entries = entries;
    state.expanded = new Set(entries.filter((entry) => entry.kind === "directory").map((entry) => entry.path));
    state.selectedPath = "";

    els.originLabel.textContent = origin || "Unknown origin";
    renderTree();
    renderEmptyPreview(entries.length ? "Select a file from OPFS." : "No OPFS files found for this origin.");
    setStatus(entries.length ? `${entries.length} item${entries.length === 1 ? "" : "s"} loaded` : "OPFS is empty");
  } catch (error) {
    renderError(error);
    setStatus(error.message);
  } finally {
    setLoading(false);
  }
}

async function autoRefreshEntries() {
  if (state.loading || state.autoRefreshing) {
    return;
  }

  state.autoRefreshing = true;
  try {
    const [origin, entries] = await Promise.all([
      runInInspectedPage(pageGetOrigin),
      runInInspectedPage(pageListOpfs),
    ]);

    els.originLabel.textContent = origin || "Unknown origin";
    if (entrySignature(entries) === entrySignature(state.entries)) {
      return;
    }

    const selectedStillExists = entries.some((entry) => entry.path === state.selectedPath);
    state.entries = entries;
    for (const entry of entries) {
      if (entry.kind === "directory" && !state.expanded.has(entry.path)) {
        state.expanded.add(entry.path);
      }
    }

    if (!selectedStillExists) {
      state.selectedPath = "";
      closeSqliteDb();
      renderEmptyPreview(entries.length ? "Select a file from OPFS." : "No OPFS files found for this origin.");
    }

    renderTree();
    setStatus(`OPFS filenames refreshed - ${entries.length} item${entries.length === 1 ? "" : "s"}`);
  } catch (error) {
    setStatus(`Auto refresh failed: ${error.message}`);
  } finally {
    state.autoRefreshing = false;
  }
}

function entrySignature(entries) {
  return entries.map((entry) => `${entry.kind}:${entry.path}:${entry.size ?? ""}:${entry.modified ?? ""}`).join("\n");
}

async function openFile(entry) {
  state.selectedPath = entry.path;
  renderTree();
  setLoading(true);
  setStatus(`Reading ${entry.path}...`);
  setPreviewHeader(entry.name, `${entry.path} - ${formatBytes(entry.size)} - ${entry.category}`);
  els.previewBody.className = "preview-body empty-state";
  els.previewBody.textContent = "Loading preview...";

  try {
    const result = await runInInspectedPage(pageReadFile, [entry.path]);
    await renderPreview(result);
    setStatus(`Loaded ${entry.path}`);
  } catch (error) {
    renderError(error);
    setStatus(error.message);
  } finally {
    setLoading(false);
  }
}

function renderTree() {
  const visible = currentVisibleEntries();
  const source = state.entries;

  els.tree.replaceChildren();

  if (!visible.length) {
    const empty = document.createElement("div");
    empty.className = "tree-empty";
    empty.textContent = source.length ? "No files match the filter." : "No OPFS files found.";
    els.tree.append(empty);
    return;
  }

  for (const entry of visible) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = `tree-row ${entry.kind}${entry.path === state.selectedPath ? " selected" : ""}`;
    row.style.paddingLeft = `${10 + entry.depth * 14}px`;
    row.title = entry.path;

    const icon = document.createElement("span");
    icon.className = "tree-icon";
    icon.textContent = getIcon(entry);

    const name = document.createElement("span");
    name.className = "tree-name";
    name.textContent = entry.name;

    const badge = document.createElement("span");
    badge.className = "tree-badge";
    badge.textContent = entry.kind === "file" ? formatBytes(entry.size) : "";

    row.append(icon, name, badge);
    row.addEventListener("click", () => {
      state.selectedPath = entry.path;
      activateTreeEntry(entry);
    });
    els.tree.append(row);
  }
}

function currentVisibleEntries() {
  const query = els.searchInput.value.trim().toLowerCase();
  const source = state.entries;
  return query ? source.filter((entry) => entry.path.toLowerCase().includes(query)) : visibleEntries();
}

function visibleEntries() {
  const source = state.entries;
  return source.filter((entry) => {
    if (entry.depth === 0) {
      return true;
    }

    const parts = entry.path.split("/");
    parts.pop();
    let parent = "";
    for (const part of parts) {
      parent = parent ? `${parent}/${part}` : part;
      if (!state.expanded.has(parent)) {
        return false;
      }
    }
    return true;
  });
}

function toggleDirectory(path) {
  if (state.expanded.has(path)) {
    state.expanded.delete(path);
  } else {
    state.expanded.add(path);
  }
  renderTree();
}

function handleGlobalKeyDown(event) {
  if (event.defaultPrevented || state.loading || isEditableTarget(event.target)) {
    return;
  }

  if (event.key === "ArrowDown") {
    event.preventDefault();
    moveTreeSelection(1);
    return;
  }

  if (event.key === "ArrowUp") {
    event.preventDefault();
    moveTreeSelection(-1);
    return;
  }

  if (event.key === "Enter") {
    const entry = selectedTreeEntry();
    if (!entry) return;
    event.preventDefault();
    activateTreeEntry(entry);
    return;
  }

  if ((event.key === "Delete" || event.key === "Backspace") && selectedOpfsEntry()) {
    event.preventDefault();
    deleteSelectedOpfsPath();
  }
}

function isEditableTarget(target) {
  if (!(target instanceof Element)) {
    return false;
  }
  return Boolean(target.closest("input, textarea, select, [contenteditable='true'], .modal-overlay"));
}

function moveTreeSelection(direction) {
  const visible = currentVisibleEntries();
  if (!visible.length) {
    return;
  }

  const currentIndex = visible.findIndex((entry) => entry.path === state.selectedPath);
  const nextIndex = currentIndex === -1
    ? direction > 0 ? 0 : visible.length - 1
    : Math.max(0, Math.min(visible.length - 1, currentIndex + direction));
  state.selectedPath = visible[nextIndex].path;
  renderTree();
  scrollSelectedTreeRowIntoView();
}

function selectedTreeEntry() {
  return currentVisibleEntries().find((entry) => entry.path === state.selectedPath) || null;
}

function activateTreeEntry(entry) {
  if (entry.kind === "directory") {
    toggleDirectory(entry.path);
    return;
  }
  openFile(entry);
}

function scrollSelectedTreeRowIntoView() {
  const selected = els.tree.querySelector(".tree-row.selected");
  if (selected) {
    selected.scrollIntoView({ block: "nearest" });
  }
}

function setIconButton(button, iconName, label, showText = false) {
  button.title = label;
  button.setAttribute("aria-label", label);
  button.classList.add("action-button");
  button.classList.toggle("icon-button", !showText);
  button.replaceChildren(iconSvg(iconName));
  if (showText) {
    const text = document.createElement("span");
    text.className = "button-text";
    text.textContent = label;
    button.append(text);
  }
}

function iconSvg(name) {
  const paths = {
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 15h10l1-15"/><path d="M10 11v6M14 11v6"/>',
    refresh: '<path d="M20 6v5h-5"/><path d="M4 18v-5h5"/><path d="M19 11a7 7 0 0 0-12-4l-3 3"/><path d="M5 13a7 7 0 0 0 12 4l3-3"/>',
    save: '<path d="M5 3h12l2 2v16H5Z"/><path d="M8 3v6h8V3"/><path d="M8 21v-7h8v7"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    upload: '<path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M5 20h14"/>',
    download: '<path d="M12 4v12"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/>',
    "file-plus": '<path d="M14 2H6v20h12V6Z"/><path d="M14 2v4h4"/><path d="M12 11v6M9 14h6"/>',
    "folder-plus": '<path d="M3 6h7l2 2h9v11H3Z"/><path d="M12 11v6M9 14h6"/>',
  };
  const wrapper = document.createElement("span");
  wrapper.className = "button-icon";
  wrapper.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths[name] || paths.plus}</svg>`;
  return wrapper;
}

async function createOpfsFile() {
  const base = selectedOpfsDirectory();
  const name = window.prompt("New OPFS file path", base ? `${base}/untitled.txt` : "untitled.txt");
  if (!name) return;

  try {
    await runInInspectedPage(pageCreateOpfsFile, [name, ""]);
    await refreshOpfsAfterMutation(name);
    setStatus(`Created ${name}`);
  } catch (error) {
    setStatus("Create file failed");
    window.alert(error.message || String(error));
  }
}

async function createOpfsFolder() {
  const base = selectedOpfsDirectory();
  const name = window.prompt("New OPFS folder path", base ? `${base}/new-folder` : "new-folder");
  if (!name) return;

  try {
    await runInInspectedPage(pageCreateOpfsDirectory, [name]);
    state.expanded.add(name);
    await refreshOpfsAfterMutation(name);
    setStatus(`Created folder ${name}`);
  } catch (error) {
    setStatus("Create folder failed");
    window.alert(error.message || String(error));
  }
}

async function uploadOpfsFile() {
  const file = els.uploadFileInput.files && els.uploadFileInput.files[0];
  els.uploadFileInput.value = "";
  if (!file) return;

  const base = selectedOpfsDirectory();
  const target = window.prompt("Add file to OPFS path", base ? `${base}/${file.name}` : file.name);
  if (!target) return;

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    await runInInspectedPage(pageWriteFile, [target, bytesToBase64(bytes)]);
    await refreshOpfsAfterMutation(target);
    setStatus(`Added ${target}`);
  } catch (error) {
    setStatus("Add file failed");
    window.alert(error.message || String(error));
  }
}

async function downloadSelectedOpfsFile() {
  const entry = selectedOpfsEntry();
  if (!entry) {
    window.alert("Select a file first.");
    return;
  }
  if (entry.kind !== "file") {
    window.alert("Folder download is not supported.");
    return;
  }

  try {
    setStatus(`Preparing ${entry.path}...`);
    const result = await runInInspectedPage(pageReadFileAsDataUrl, [entry.path]);
    const link = document.createElement("a");
    link.href = result.dataUrl;
    link.download = entry.name;
    document.body.append(link);
    link.click();
    link.remove();
    setStatus(`Downloaded ${entry.path}`);
  } catch (error) {
    setStatus("Download failed");
    window.alert(error.message || String(error));
  }
}

async function deleteSelectedOpfsPath() {
  const entry = selectedOpfsEntry();
  if (!entry) {
    window.alert("Select a file or folder first.");
    return;
  }

  if (!window.confirm(`Delete ${entry.path}?${entry.kind === "directory" ? " This deletes the folder recursively." : ""}`)) {
    return;
  }

  try {
    await runInInspectedPage(pageDeleteOpfsPath, [entry.path, entry.kind]);
    state.selectedPath = "";
    closeSqliteDb();
    await refreshOpfsAfterMutation("");
    renderEmptyPreview("Select a file from OPFS.");
    setStatus(`Deleted ${entry.path}`);
  } catch (error) {
    setStatus("Delete failed");
    window.alert(error.message || String(error));
  }
}

async function refreshOpfsAfterMutation(path) {
  const entries = await runInInspectedPage(pageListOpfs);
  state.entries = entries;
  state.selectedPath = path;
  for (const entry of entries) {
    if (entry.kind === "directory") {
      state.expanded.add(entry.path);
    }
  }
  renderTree();
}

function selectedOpfsEntry() {
  return state.entries.find((entry) => entry.path === state.selectedPath) || null;
}

function selectedOpfsDirectory() {
  const entry = selectedOpfsEntry();
  if (!entry) return "";
  if (entry.kind === "directory") return entry.path;
  const parts = entry.path.split("/");
  parts.pop();
  return parts.join("/");
}

async function renderPreview(result) {
  const { file, preview } = result;
  if (preview.category !== "sqlite") {
    closeSqliteDb();
  }

  setPreviewHeader(file.name, `${file.path} - ${formatBytes(file.size)} - ${preview.category}`);
  els.previewBody.className = "preview-body";
  els.previewBody.replaceChildren();

  const inlineHeader = document.createElement("div");
  inlineHeader.className = "inline-preview-header";
  inlineHeader.textContent = `${file.path} - ${formatBytes(file.size)} - ${preview.category}`;
  els.previewBody.append(inlineHeader);

  if (preview.warning) {
    const warning = document.createElement("p");
    warning.className = "error";
    warning.textContent = preview.warning;
    els.previewBody.append(warning);
  }

  if (preview.category === "image") {
    renderImage(preview);
    return;
  }

  if (preview.category === "markdown") {
    renderMarkdown(preview.text);
    return;
  }

  if (preview.category === "sqlite") {
    await renderSqlite(preview, file);
    return;
  }

  if (preview.category === "text") {
    renderText(preview.text);
    return;
  }

  renderEmptyPreview("This file type is not supported for preview.");
}

function renderImage(preview) {
  const wrap = document.createElement("div");
  wrap.className = "image-preview";
  const img = document.createElement("img");
  img.src = preview.dataUrl;
  img.alt = "Image preview";
  wrap.append(img);
  els.previewBody.append(wrap);
}

function renderText(text) {
  const pre = document.createElement("pre");
  pre.className = "text-preview";
  pre.textContent = text || "";
  els.previewBody.append(pre);
}

function renderMarkdown(text) {
  const article = document.createElement("article");
  article.className = "markdown-preview";
  article.innerHTML = markdownToHtml(text || "");
  els.previewBody.append(article);
}

async function renderSqlite(preview, file) {
  closeSqliteDb();

  els.previewBody.className = "preview-body empty-state";
  els.previewBody.textContent = "Opening SQLite database...";

  const SQL = await loadSqlJs();
  const db = new SQL.Database(dataUrlToBytes(preview.dataUrl));
  state.sqliteDb = db;
  state.sqliteContext = {
    db,
    filePath: file.path,
  };

  const sqlite = readSqliteInfo(db);
  const defaultQuery = defaultSqliteQuery(db);

  els.previewBody.className = "preview-body sqlite-preview";
  els.previewBody.replaceChildren();

  const workbench = document.createElement("div");
  workbench.className = "sqlite-workbench";

  if (preview.warning) {
    const warning = document.createElement("p");
    warning.className = "sqlite-notice error";
    warning.textContent = preview.warning;
    workbench.append(warning);
  }

  const shell = document.createElement("div");
  shell.className = "sqlite-shell";

  const objectPanel = document.createElement("aside");
  objectPanel.className = "sqlite-object-panel";
  const objectHeader = document.createElement("div");
  objectHeader.className = "sqlite-object-header";
  const objectTitle = document.createElement("h3");
  objectTitle.textContent = "Tables";
  const objectMeta = document.createElement("span");
  objectMeta.textContent = `${sqlite.tables.length} table${sqlite.tables.length === 1 ? "" : "s"}`;
  objectHeader.append(objectTitle, objectMeta);
  objectPanel.append(objectHeader);

  const objectList = document.createElement("div");
  objectList.className = "sqlite-object-list";
  objectPanel.append(objectList);

  const main = document.createElement("section");
  main.className = "sqlite-main";

  const queryHeader = document.createElement("div");
  queryHeader.className = "sqlite-query-header";
  const queryTitle = document.createElement("h3");
  queryTitle.textContent = "SQL";
  const queryMeta = document.createElement("span");
  queryMeta.textContent = `${file.path} - ${formatBytes(file.size)}`;
  queryHeader.append(queryTitle, queryMeta);

  const query = document.createElement("textarea");
  query.className = "sqlite-query";
  query.spellcheck = false;
  query.value = defaultQuery;

  const actions = document.createElement("div");
  actions.className = "sqlite-actions";
  const runButton = document.createElement("button");
  runButton.type = "button";
  runButton.className = "primary-button";
  runButton.textContent = "Execute SQL";
  const queryStatus = document.createElement("span");
  queryStatus.className = "empty-state";
  actions.append(runButton, queryStatus);

  const queryResult = document.createElement("div");
  queryResult.className = "sqlite-result";
  const execute = () => runSqliteQuery(db, query.value, queryResult, queryStatus);
  runButton.addEventListener("click", execute);
  query.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      execute();
    }
  });

  const dbDetails = document.createElement("details");
  dbDetails.className = "sqlite-db-details";
  const summary = document.createElement("summary");
  summary.textContent = "Database metadata";
  dbDetails.append(summary, renderSqliteMeta(sqlite));

  main.append(queryHeader, query, actions, queryResult, dbDetails);
  shell.append(objectPanel, main);
  workbench.append(shell);
  els.previewBody.append(workbench);

  renderSqliteObjects(sqlite, objectList, query, queryResult, queryStatus, db, file.path);
  runSqliteQuery(db, defaultQuery, queryResult, queryStatus);
}

function renderSqliteObjects(sqlite, container, query, queryResult, queryStatus, db, filePath) {
  container.replaceChildren();

  if (!sqlite.tables.length) {
    container.append(textNode("No user tables found."));
    return;
  }

  for (const tableInfo of sqlite.tables) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sqlite-object-row";
    button.title = tableInfo.sql || tableInfo.name;

    const name = document.createElement("span");
    name.className = "sqlite-object-name";
    name.textContent = tableInfo.name;

    const meta = document.createElement("span");
    meta.className = "sqlite-object-meta";
    meta.textContent = `${tableInfo.type} - ${tableInfo.columns.length} col${tableInfo.columns.length === 1 ? "" : "s"}`;

    button.append(name, meta);
    button.addEventListener("click", () => {
      query.value = `SELECT * FROM ${quoteSqlIdentifier(tableInfo.name)} LIMIT 100;`;
      renderCrudTable(db, tableInfo, queryResult, queryStatus, filePath);
    });
    container.append(button);
  }
}

function renderCrudTable(db, tableInfo, container, status, filePath) {
  container.replaceChildren();
  container.classList.add("crud-mode");
  status.textContent = `${tableInfo.name} loaded`;

  const wrap = document.createElement("div");
  wrap.className = "crud-view";

  const toolbar = document.createElement("div");
  toolbar.className = "crud-toolbar";

  const title = document.createElement("strong");
  title.textContent = tableInfo.name;

  const addButton = document.createElement("button");
  addButton.type = "button";
  setIconButton(addButton, "plus", "Add Row", true);
  addButton.disabled = tableInfo.type !== "table";

  const refreshButton = document.createElement("button");
  refreshButton.type = "button";
  setIconButton(refreshButton, "refresh", "Refresh Rows", true);

  const hint = document.createElement("span");
  hint.className = "empty-state";
  hint.textContent = tableInfo.type === "table" ? "Edits are written back to OPFS." : "Views are read-only.";

  toolbar.append(title, addButton, refreshButton, hint);
  wrap.append(toolbar);

  const grid = document.createElement("div");
  grid.className = "crud-grid";
  wrap.append(grid);
  container.append(wrap);

  addButton.addEventListener("click", () => {
    openRowForm({
      mode: "add",
      tableInfo,
      onSubmit: async (values) => {
        await insertCrudRow(db, tableInfo, values);
        await persistSqliteDatabase(db, filePath, status);
        renderCrudTable(db, tableInfo, container, status, filePath);
      },
    });
  });

  refreshButton.addEventListener("click", () => renderCrudTable(db, tableInfo, container, status, filePath));

  renderCrudGrid(db, tableInfo, grid, container, status, filePath);
}

function renderCrudGrid(db, tableInfo, grid, container, status, filePath) {
  grid.replaceChildren();

  const rows = readCrudRows(db, tableInfo);
  if (!rows.columns.length) {
    grid.append(textNode("No rows or columns found."));
    return;
  }

  const table = document.createElement("table");
  table.className = "result-table crud-table";

  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  if (tableInfo.type === "table") {
    const actions = document.createElement("th");
    actions.textContent = "Actions";
    headerRow.append(actions);
  }
  for (const column of rows.columns) {
    const th = document.createElement("th");
    th.textContent = column;
    headerRow.append(th);
  }
  thead.append(headerRow);
  table.append(thead);

  const tbody = document.createElement("tbody");
  for (const row of rows.rows) {
    const tr = document.createElement("tr");
    if (tableInfo.type === "table") {
      const actions = document.createElement("td");
      actions.className = "crud-actions-cell";

      const editButton = document.createElement("button");
      editButton.type = "button";
      editButton.className = "icon-button";
      setIconButton(editButton, "edit", "Edit");

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "icon-button danger-button";
      setIconButton(deleteButton, "trash", "Delete");

      const identity = getRowIdentity(row, tableInfo);
      editButton.disabled = !identity;
      deleteButton.disabled = !identity;

      editButton.addEventListener("click", () => {
        openRowForm({
          mode: "edit",
          tableInfo,
          row,
          onSubmit: async (values) => {
            await updateCrudRow(db, tableInfo, row, values);
            await persistSqliteDatabase(db, filePath, status);
            renderCrudTable(db, tableInfo, container, status, filePath);
          },
        });
      });

      deleteButton.addEventListener("click", async () => {
        if (!window.confirm(`Delete row from ${tableInfo.name}?`)) {
          return;
        }
        try {
          await deleteCrudRow(db, tableInfo, row);
          await persistSqliteDatabase(db, filePath, status);
          renderCrudTable(db, tableInfo, container, status, filePath);
        } catch (error) {
          status.textContent = "Delete failed";
          window.alert(error.message || String(error));
        }
      });

      actions.append(editButton, deleteButton);
      tr.append(actions);
    }

    for (const column of rows.columns) {
      const td = document.createElement("td");
      td.textContent = formatSqlValue(row[column]);
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(tbody);
  grid.append(table);

  if (rows.rows.length >= 100) {
    const note = document.createElement("p");
    note.className = "empty-state";
    note.textContent = "Showing first 100 rows.";
    grid.append(note);
  }
}

function readCrudRows(db, tableInfo) {
  const rowidAlias = "__opfs_viewer_rowid__";
  let result;
  let hasRowid = false;

  try {
    result = db.exec(`SELECT rowid AS ${quoteSqlIdentifier(rowidAlias)}, * FROM ${quoteSqlIdentifier(tableInfo.name)} LIMIT 100`);
    hasRowid = Boolean(result[0]);
  } catch {
    result = db.exec(`SELECT * FROM ${quoteSqlIdentifier(tableInfo.name)} LIMIT 100`);
  }

  if (!result[0]) {
    return {
      columns: tableInfo.columns.map((column) => column.name),
      rows: [],
    };
  }

  const columns = result[0].columns.filter((column) => column !== rowidAlias);
  const rows = result[0].values.map((values) => {
    const row = {};
    result[0].columns.forEach((column, index) => {
      row[column] = values[index];
    });
    if (!hasRowid) {
      delete row[rowidAlias];
    }
    return row;
  });

  return { columns, rows };
}

function openRowForm({ mode, tableInfo, row = {}, onSubmit }) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";

  const modal = document.createElement("form");
  modal.className = "row-modal";

  const title = document.createElement("h3");
  title.textContent = `${mode === "add" ? "Add" : "Edit"} ${tableInfo.name}`;
  modal.append(title);

  const fields = [];
  for (const column of tableInfo.columns) {
    const value = row[column.name];
    const isBlob = value instanceof Uint8Array;

    const field = document.createElement("label");
    field.className = "row-field";

    const name = document.createElement("span");
    name.textContent = `${column.name}${column.pk ? " PK" : ""}`;

    const input = document.createElement("input");
    input.type = "text";
    input.value = isBlob ? "[blob]" : value == null ? "" : String(value);
    input.disabled = isBlob;

    const nullLabel = document.createElement("label");
    nullLabel.className = "null-toggle";
    const nullInput = document.createElement("input");
    nullInput.type = "checkbox";
    nullInput.checked = value == null && mode === "edit";
    nullInput.disabled = Boolean(column.notnull) || isBlob;
    const nullText = document.createElement("span");
    nullText.textContent = "NULL";
    nullLabel.append(nullInput, nullText);

    field.append(name, input, nullLabel);
    modal.append(field);
    fields.push({ column, input, nullInput, originalValue: value, isBlob });
  }

  const actions = document.createElement("div");
  actions.className = "modal-actions";

  const save = document.createElement("button");
  save.type = "submit";
  save.className = "primary-button";
  setIconButton(save, "save", mode === "add" ? "Insert Row" : "Save Row", true);

  const cancel = document.createElement("button");
  cancel.type = "button";
  setIconButton(cancel, "x", "Cancel", true);
  cancel.addEventListener("click", () => overlay.remove());

  actions.append(save, cancel);
  modal.append(actions);
  overlay.append(modal);
  document.body.append(overlay);

  modal.addEventListener("submit", async (event) => {
    event.preventDefault();
    save.disabled = true;
    try {
      const values = readRowFormValues(fields, mode);
      await onSubmit(values);
      overlay.remove();
    } catch (error) {
      save.disabled = false;
      window.alert(error.message || String(error));
    }
  });
}

function readRowFormValues(fields, mode) {
  const values = {};
  const included = new Set();

  for (const field of fields) {
    if (field.isBlob) {
      if (mode === "edit") {
        values[field.column.name] = field.originalValue;
        included.add(field.column.name);
      }
      continue;
    }

    if (field.nullInput.checked) {
      values[field.column.name] = null;
      included.add(field.column.name);
      continue;
    }

    const raw = field.input.value;
    if (mode === "add" && raw === "" && field.column.pk && /INT/i.test(String(field.column.type || ""))) {
      continue;
    }

    values[field.column.name] = coerceSqlInput(raw, field.column.type);
    included.add(field.column.name);
  }

  return { values, included };
}

function coerceSqlInput(value, type) {
  const affinity = String(type || "").toUpperCase();
  if (/INT/.test(affinity)) {
    const parsed = value === "" ? null : Number.parseInt(value, 10);
    if (Number.isNaN(parsed)) {
      throw new Error(`Invalid integer value: ${value}`);
    }
    return parsed;
  }
  if (/REAL|FLOA|DOUB|NUM|DEC/.test(affinity)) {
    const parsed = value === "" ? null : Number(value);
    if (Number.isNaN(parsed)) {
      throw new Error(`Invalid numeric value: ${value}`);
    }
    return parsed;
  }
  return value;
}

async function insertCrudRow(db, tableInfo, form) {
  const columns = tableInfo.columns.filter((column) => form.included.has(column.name));
  if (!columns.length) {
    db.run(`INSERT INTO ${quoteSqlIdentifier(tableInfo.name)} DEFAULT VALUES`);
    return;
  }

  db.run(
    `INSERT INTO ${quoteSqlIdentifier(tableInfo.name)} (${columns.map((column) => quoteSqlIdentifier(column.name)).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
    columns.map((column) => form.values[column.name])
  );
}

async function updateCrudRow(db, tableInfo, row, form) {
  const identity = getRowIdentity(row, tableInfo);
  if (!identity) {
    throw new Error("This row cannot be edited because it has no rowid or primary-key identity.");
  }

  const columns = tableInfo.columns.filter((column) => form.included.has(column.name));
  if (!columns.length) {
    return;
  }

  db.run(
    `UPDATE ${quoteSqlIdentifier(tableInfo.name)} SET ${columns.map((column) => `${quoteSqlIdentifier(column.name)} = ?`).join(", ")} WHERE ${identity.where}`,
    [...columns.map((column) => form.values[column.name]), ...identity.values]
  );
}

async function deleteCrudRow(db, tableInfo, row) {
  const identity = getRowIdentity(row, tableInfo);
  if (!identity) {
    throw new Error("This row cannot be deleted because it has no rowid or primary-key identity.");
  }

  db.run(`DELETE FROM ${quoteSqlIdentifier(tableInfo.name)} WHERE ${identity.where}`, identity.values);
}

function getRowIdentity(row, tableInfo) {
  if (Object.prototype.hasOwnProperty.call(row, "__opfs_viewer_rowid__")) {
    return {
      where: "rowid = ?",
      values: [row.__opfs_viewer_rowid__],
    };
  }

  const pkColumns = tableInfo.columns.filter((column) => column.pk).sort((a, b) => a.pk - b.pk);
  if (!pkColumns.length || pkColumns.some((column) => row[column.name] == null)) {
    return null;
  }

  return {
    where: pkColumns.map((column) => `${quoteSqlIdentifier(column.name)} = ?`).join(" AND "),
    values: pkColumns.map((column) => row[column.name]),
  };
}

async function persistSqliteDatabase(db, filePath, status) {
  status.textContent = "Saving to OPFS...";
  const bytes = db.export();
  await runInInspectedPage(pageWriteFile, [filePath, bytesToBase64(bytes)]);
  status.textContent = `Saved ${formatBytes(bytes.byteLength)} to OPFS`;
  await autoRefreshEntries();
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function renderSqliteMeta(sqlite) {
  const table = document.createElement("table");
  table.className = "meta-table";
  for (const [label, value] of [
    ["Page size", sqlite.pageSize ? `${sqlite.pageSize} bytes` : "Unknown"],
    ["Pages", sqlite.pageCount ?? "Unknown"],
    ["Freelist pages", sqlite.freelistCount ?? "Unknown"],
    ["Encoding", sqlite.encoding || "Unknown"],
    ["Schema version", sqlite.schemaVersion ?? "Unknown"],
    ["User version", sqlite.userVersion ?? "Unknown"],
    ["Application ID", sqlite.applicationId ?? "Unknown"],
  ]) {
    const row = document.createElement("tr");
    const th = document.createElement("th");
    const td = document.createElement("td");
    th.textContent = label;
    td.textContent = String(value);
    row.append(th, td);
    table.append(row);
  }
  return table;
}

function closeSqliteDb() {
  if (state.sqliteDb) {
    state.sqliteDb.close();
    state.sqliteDb = null;
  }
  state.sqliteContext = null;
}

function loadSqlJs() {
  if (!window.initSqlJs) {
    throw new Error("sql.js did not load.");
  }

  if (!sqlJsPromise) {
    sqlJsPromise = window.initSqlJs({
      locateFile: (file) => chrome.runtime.getURL(`vendor/sqljs/${file}`),
    });
  }
  return sqlJsPromise;
}

function dataUrlToBytes(dataUrl) {
  const comma = dataUrl.indexOf(",");
  const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function readSqliteInfo(db) {
  const schema = queryRows(
    db,
    "SELECT type, name, tbl_name AS tableName, rootpage AS rootPage, sql FROM sqlite_schema ORDER BY type, name"
  );

  const tables = schema
    .filter((item) => (item.type === "table" || item.type === "view") && !String(item.name).startsWith("sqlite_"))
    .map((item) => ({
      ...item,
      columns: queryRows(db, `PRAGMA table_info(${quoteSqlIdentifier(item.name)})`),
    }));

  return {
    pageSize: pragmaValue(db, "page_size"),
    pageCount: pragmaValue(db, "page_count"),
    freelistCount: pragmaValue(db, "freelist_count"),
    encoding: pragmaValue(db, "encoding"),
    schemaVersion: pragmaValue(db, "schema_version"),
    userVersion: pragmaValue(db, "user_version"),
    applicationId: pragmaValue(db, "application_id"),
    schema,
    tables,
  };
}

function pragmaValue(db, name) {
  const result = db.exec(`PRAGMA ${name}`);
  return result[0] && result[0].values[0] ? result[0].values[0][0] : "";
}

function queryRows(db, sql) {
  const result = db.exec(sql);
  if (!result[0]) {
    return [];
  }

  const columns = result[0].columns;
  return result[0].values.map((values) => {
    const row = {};
    columns.forEach((column, index) => {
      row[column] = values[index];
    });
    return row;
  });
}

function defaultSqliteQuery(db) {
  const tables = queryRows(
    db,
    "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 1"
  );
  if (tables[0]) {
    return `SELECT * FROM ${quoteSqlIdentifier(tables[0].name)} LIMIT 100;`;
  }
  return "SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name;";
}

function quoteSqlIdentifier(identifier) {
  return `"${String(identifier).replace(/"/g, '""')}"`;
}

async function runSqliteQuery(db, sql, container, status) {
  container.replaceChildren();
  container.classList.remove("crud-mode");
  status.textContent = "";

  try {
    const started = performance.now();
    const results = db.exec(sql);
    const elapsed = Math.round(performance.now() - started);
    const shouldPersist = isPotentialWrite(sql) && state.sqliteContext && state.sqliteContext.db === db;

    if (!results.length) {
      status.textContent = `${db.getRowsModified()} row${db.getRowsModified() === 1 ? "" : "s"} changed in ${elapsed} ms`;
      container.append(textNode("Query completed without a result set."));
      if (shouldPersist) {
        await persistSqliteDatabase(db, state.sqliteContext.filePath, status);
      }
      return;
    }

    let totalRows = 0;
    for (const result of results) {
      totalRows += result.values.length;
      container.append(renderResultTable(result));
    }
    status.textContent = `${totalRows} row${totalRows === 1 ? "" : "s"} in ${elapsed} ms`;
    if (shouldPersist) {
      await persistSqliteDatabase(db, state.sqliteContext.filePath, status);
    }
  } catch (error) {
    status.textContent = "Query failed";
    const message = document.createElement("pre");
    message.className = "text-preview error";
    message.textContent = error.message || String(error);
    container.append(message);
  }
}

function isPotentialWrite(sql) {
  const stripped = String(sql)
    .replace(/--.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .trim()
    .toUpperCase();
  return /^(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|REPLACE|VACUUM|REINDEX|ANALYZE|PRAGMA\s+(?!TABLE_INFO|PAGE_SIZE|PAGE_COUNT|FREELIST_COUNT|ENCODING|SCHEMA_VERSION|USER_VERSION|APPLICATION_ID))/i.test(stripped);
}

function renderResultTable(result) {
  const table = document.createElement("table");
  table.className = "result-table";

  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const column of result.columns) {
    const th = document.createElement("th");
    th.textContent = column;
    headerRow.append(th);
  }
  thead.append(headerRow);
  table.append(thead);

  const tbody = document.createElement("tbody");
  const rows = result.values.slice(0, 1000);
  for (const values of rows) {
    const row = document.createElement("tr");
    for (const value of values) {
      const td = document.createElement("td");
      td.textContent = formatSqlValue(value);
      row.append(td);
    }
    tbody.append(row);
  }
  table.append(tbody);

  if (result.values.length > rows.length) {
    const caption = document.createElement("caption");
    caption.textContent = `Showing first ${rows.length} of ${result.values.length} rows`;
    table.append(caption);
  }

  return table;
}

function formatSqlValue(value) {
  if (value === null || value === undefined) {
    return "NULL";
  }
  if (value instanceof Uint8Array) {
    return `[blob ${value.byteLength} bytes]`;
  }
  return String(value);
}

function textNode(text) {
  const p = document.createElement("p");
  p.className = "empty-state";
  p.textContent = text;
  return p;
}

function renderEmptyPreview(message) {
  setPreviewHeader("No file selected", "Select a file from OPFS.");
  els.previewBody.className = "preview-body empty-state";
  els.previewBody.textContent = message;
}

function renderError(error) {
  setPreviewHeader("Unable to read OPFS", "");
  els.previewBody.className = "preview-body error";
  els.previewBody.textContent = error.message || String(error);
}

function setPreviewHeader(title, meta) {
  if (els.previewTitle) {
    els.previewTitle.textContent = title;
  }
  if (els.previewMeta) {
    els.previewMeta.textContent = meta;
  }
}

function setLoading(loading) {
  state.loading = loading;
  els.newFileButton.disabled = loading;
  els.newFolderButton.disabled = loading;
  els.uploadFileButton.disabled = loading;
  els.downloadFileButton.disabled = loading;
  els.deletePathButton.disabled = loading;
}

function setStatus(message) {
  els.statusBar.textContent = message;
}

function getIcon(entry) {
  if (entry.kind === "directory") {
    return state.expanded.has(entry.path) ? "v" : ">";
  }
  if (entry.category === "image") return "I";
  if (entry.category === "markdown") return "M";
  if (entry.category === "sqlite") return "D";
  if (entry.category === "text") return "T";
  return "F";
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let size = bytes / 1024;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size.toFixed(size >= 10 ? 1 : 2)} ${units[index]}`;
}

function markdownToHtml(markdown) {
  const safe = escapeHtml(markdown);
  const lines = safe.split(/\r?\n/);
  const html = [];
  let inCode = false;
  let inList = false;

  for (const line of lines) {
    if (line.startsWith("```")) {
      if (inList) {
        html.push("</ul>");
        inList = false;
      }
      html.push(inCode ? "</code></pre>" : "<pre><code>");
      inCode = !inCode;
      continue;
    }

    if (inCode) {
      html.push(`${line}\n`);
      continue;
    }

    const listMatch = line.match(/^\s*[-*]\s+(.+)$/);
    if (listMatch) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${inlineMarkdown(listMatch[1])}</li>`);
      continue;
    }

    if (inList) {
      html.push("</ul>");
      inList = false;
    }

    if (/^###\s+/.test(line)) {
      html.push(`<h3>${inlineMarkdown(line.replace(/^###\s+/, ""))}</h3>`);
    } else if (/^##\s+/.test(line)) {
      html.push(`<h2>${inlineMarkdown(line.replace(/^##\s+/, ""))}</h2>`);
    } else if (/^#\s+/.test(line)) {
      html.push(`<h1>${inlineMarkdown(line.replace(/^#\s+/, ""))}</h1>`);
    } else if (line.trim()) {
      html.push(`<p>${inlineMarkdown(line)}</p>`);
    } else {
      html.push("");
    }
  }

  if (inList) {
    html.push("</ul>");
  }
  if (inCode) {
    html.push("</code></pre>");
  }

  return html.join("\n");
}

function inlineMarkdown(text) {
  return text
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function inspectedEval(source) {
  return new Promise((resolve, reject) => {
    chrome.devtools.inspectedWindow.eval(source, (result, exceptionInfo) => {
      if (exceptionInfo) {
        reject(new Error(exceptionInfo.value || exceptionInfo.description || "Evaluation failed in inspected page."));
        return;
      }
      resolve(result);
    });
  });
}

async function runInInspectedPage(fn, args = []) {
  if (!hasDevtoolsBridge()) {
    return runInPageBridge(fn, args);
  }

  const id = `opfs_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  const source = `(() => {
    const id = ${JSON.stringify(id)};
    const args = ${JSON.stringify(args)};
    const fn = ${fn.toString()};
    window.__OPFS_VIEWER_TASKS__ = window.__OPFS_VIEWER_TASKS__ || Object.create(null);
    window.__OPFS_VIEWER_TASKS__[id] = { status: "pending" };
    Promise.resolve()
      .then(() => fn(...args))
      .then((value) => {
        window.__OPFS_VIEWER_TASKS__[id] = { status: "done", value };
      })
      .catch((error) => {
        window.__OPFS_VIEWER_TASKS__[id] = {
          status: "error",
          error: error && (error.stack || error.message || String(error))
        };
      });
    return id;
  })()`;

  const taskId = await inspectedEval(source);
  if (taskId !== id) {
    throw new Error("Could not start OPFS task in inspected page.");
  }

  for (;;) {
    await delay(80);
    const result = await inspectedEval(`(() => {
      const tasks = window.__OPFS_VIEWER_TASKS__;
      return tasks && tasks[${JSON.stringify(id)}] ? tasks[${JSON.stringify(id)}] : { status: "missing" };
    })()`);

    if (result.status === "done") {
      await inspectedEval(`(() => {
        if (window.__OPFS_VIEWER_TASKS__) delete window.__OPFS_VIEWER_TASKS__[${JSON.stringify(id)}];
        return true;
      })()`);
      return result.value;
    }

    if (result.status === "error") {
      throw new Error(result.error || "OPFS task failed.");
    }

    if (result.status === "missing") {
      throw new Error("OPFS task was lost. Reload the inspected page and try again.");
    }
  }
}

function hasDevtoolsBridge() {
  return Boolean(globalThis.chrome && chrome.devtools && chrome.devtools.inspectedWindow);
}

function runInPageBridge(fn, args = []) {
  if (window.parent === window) {
    return Promise.reject(new Error("OPFS page bridge is not available."));
  }

  const id = `opfs_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      window.removeEventListener("message", onMessage);
      reject(new Error("Timed out waiting for OPFS page bridge."));
    }, 30000);

    function onMessage(event) {
      const message = event.data;
      if (!message || message.type !== "OPFS_VIEWER_RESULT" || message.id !== id) {
        return;
      }

      window.clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
      if (message.ok) {
        resolve(message.value);
      } else {
        reject(new Error(message.error || "OPFS page bridge failed."));
      }
    }

    window.addEventListener("message", onMessage);
    window.parent.postMessage({
      type: "OPFS_VIEWER_RUN",
      id,
      fnSource: fn.toString(),
      args,
    }, "*");
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pageGetOrigin() {
  return location.origin;
}

async function pageListOpfs() {
  if (!navigator.storage || !navigator.storage.getDirectory) {
    throw new Error("This page does not expose the Origin Private File System API.");
  }

  const root = await navigator.storage.getDirectory();
  const entries = [];

  async function walk(directory, parentPath, depth) {
    for await (const [name, handle] of directory.entries()) {
      const path = parentPath ? `${parentPath}/${name}` : name;
      if (handle.kind === "directory") {
        entries.push({
          kind: "directory",
          name,
          path,
          depth,
        });
        await walk(handle, path, depth + 1);
      } else {
        const file = await handle.getFile();
        entries.push({
          kind: "file",
          name,
          path,
          depth,
          size: file.size,
          type: file.type || "",
          modified: file.lastModified || 0,
          category: classifyFile(name, file.type),
        });
      }
    }
  }

  await walk(root, "", 0);
  entries.sort((a, b) => {
    if (a.depth !== b.depth) {
      return a.path.localeCompare(b.path);
    }
    if (a.kind !== b.kind) {
      return a.kind === "directory" ? -1 : 1;
    }
    return a.path.localeCompare(b.path);
  });
  return entries;

  function classifyFile(name, mimeType) {
    const ext = name.split(".").pop().toLowerCase();
    if (mimeType && mimeType.startsWith("image/")) return "image";
    if (["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "svg"].includes(ext)) return "image";
    if (["md", "markdown", "mdown"].includes(ext)) return "markdown";
    if (["sqlite", "sqlite3", "db", "db3"].includes(ext)) return "sqlite";
    if (mimeType && mimeType.startsWith("text/")) return "text";
    if (["txt", "text", "log", "json", "js", "ts", "tsx", "jsx", "css", "html", "xml", "csv", "yml", "yaml"].includes(ext)) return "text";
    return "unknown";
  }
}

async function pageReadFile(path) {
  const MAX_TEXT_BYTES = 2 * 1024 * 1024;
  const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
  const MAX_SQLITE_BYTES = 40 * 1024 * 1024;

  if (!navigator.storage || !navigator.storage.getDirectory) {
    throw new Error("This page does not expose the Origin Private File System API.");
  }

  const root = await navigator.storage.getDirectory();
  const parts = path.split("/").filter(Boolean);
  let directory = root;
  for (const part of parts.slice(0, -1)) {
    directory = await directory.getDirectoryHandle(part);
  }

  const handle = await directory.getFileHandle(parts.at(-1));
  const file = await handle.getFile();
  const category = classifyFile(file.name, file.type);
  const info = {
    name: file.name,
    path,
    size: file.size,
    type: file.type || "",
    modified: file.lastModified || 0,
  };

  if (category === "image") {
    if (file.size > MAX_IMAGE_BYTES) {
      return {
        file: info,
        preview: {
          category,
          warning: `Image is ${formatBytesLocal(file.size)}. Preview is limited to ${formatBytesLocal(MAX_IMAGE_BYTES)}.`,
        },
      };
    }
    return {
      file: info,
      preview: {
        category,
        dataUrl: await readAsDataUrl(file),
      },
    };
  }

  if (category === "markdown" || category === "text") {
    const text = await file.slice(0, MAX_TEXT_BYTES).text();
    return {
      file: info,
      preview: {
        category,
        text,
        warning: file.size > MAX_TEXT_BYTES ? `Preview truncated at ${formatBytesLocal(MAX_TEXT_BYTES)}.` : "",
      },
    };
  }

  if (category === "sqlite") {
    const warning = file.size > MAX_SQLITE_BYTES ? `Large database: loading ${formatBytesLocal(file.size)} into the DevTools panel.` : "";
    return {
      file: info,
      preview: {
        category,
        dataUrl: await readAsDataUrl(file),
        warning,
      },
    };
  }

  return {
    file: info,
    preview: {
      category: "unknown",
      warning: "Unsupported file type.",
    },
  };

  function classifyFile(name, mimeType) {
    const ext = name.split(".").pop().toLowerCase();
    if (mimeType && mimeType.startsWith("image/")) return "image";
    if (["png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "svg"].includes(ext)) return "image";
    if (["md", "markdown", "mdown"].includes(ext)) return "markdown";
    if (["sqlite", "sqlite3", "db", "db3"].includes(ext)) return "sqlite";
    if (mimeType && mimeType.startsWith("text/")) return "text";
    if (["txt", "text", "log", "json", "js", "ts", "tsx", "jsx", "css", "html", "xml", "csv", "yml", "yaml"].includes(ext)) return "text";
    return "unknown";
  }

  function readAsDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  function formatBytesLocal(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    const units = ["KB", "MB", "GB"];
    let size = bytes / 1024;
    let index = 0;
    while (size >= 1024 && index < units.length - 1) {
      size /= 1024;
      index += 1;
    }
    return `${size.toFixed(size >= 10 ? 1 : 2)} ${units[index]}`;
  }

}

async function pageReadFileAsDataUrl(path) {
  if (!navigator.storage || !navigator.storage.getDirectory) {
    throw new Error("This page does not expose the Origin Private File System API.");
  }

  const root = await navigator.storage.getDirectory();
  const parts = path.split("/").filter(Boolean);
  let directory = root;
  for (const part of parts.slice(0, -1)) {
    directory = await directory.getDirectoryHandle(part);
  }

  const handle = await directory.getFileHandle(parts.at(-1));
  const file = await handle.getFile();
  return {
    name: file.name,
    size: file.size,
    type: file.type || "",
    dataUrl: await readAsDataUrl(file),
  };

  function readAsDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
}

async function pageCreateOpfsFile(path, text) {
  if (!navigator.storage || !navigator.storage.getDirectory) {
    throw new Error("This page does not expose the Origin Private File System API.");
  }

  const { directory, name } = await resolveOpfsParent(path, true);
  const handle = await directory.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  await writable.write(text || "");
  await writable.close();
  return true;

  async function resolveOpfsParent(path, createParents) {
    const parts = path.split("/").filter(Boolean);
    if (!parts.length) {
      throw new Error("Path cannot be empty.");
    }

    let directory = await navigator.storage.getDirectory();
    for (const part of parts.slice(0, -1)) {
      directory = await directory.getDirectoryHandle(part, { create: createParents });
    }
    return {
      directory,
      name: parts.at(-1),
    };
  }
}

async function pageCreateOpfsDirectory(path) {
  if (!navigator.storage || !navigator.storage.getDirectory) {
    throw new Error("This page does not expose the Origin Private File System API.");
  }

  const parts = path.split("/").filter(Boolean);
  let directory = await navigator.storage.getDirectory();
  for (const part of parts) {
    directory = await directory.getDirectoryHandle(part, { create: true });
  }
  return true;
}

async function pageDeleteOpfsPath(path, kind) {
  if (!navigator.storage || !navigator.storage.getDirectory) {
    throw new Error("This page does not expose the Origin Private File System API.");
  }

  const { directory, name } = await resolveOpfsParent(path, false);
  await directory.removeEntry(name, { recursive: kind === "directory" });
  return true;

  async function resolveOpfsParent(path, createParents) {
    const parts = path.split("/").filter(Boolean);
    if (!parts.length) {
      throw new Error("Path cannot be empty.");
    }

    let directory = await navigator.storage.getDirectory();
    for (const part of parts.slice(0, -1)) {
      directory = await directory.getDirectoryHandle(part, { create: createParents });
    }
    return {
      directory,
      name: parts.at(-1),
    };
  }
}

async function pageWriteFile(path, base64) {
  if (!navigator.storage || !navigator.storage.getDirectory) {
    throw new Error("This page does not expose the Origin Private File System API.");
  }

  const root = await navigator.storage.getDirectory();
  const parts = path.split("/").filter(Boolean);
  let directory = root;
  for (const part of parts.slice(0, -1)) {
    directory = await directory.getDirectoryHandle(part, { create: true });
  }

  const handle = await directory.getFileHandle(parts.at(-1), { create: true });
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  const writable = await handle.createWritable();
  await writable.write(bytes);
  await writable.close();

  return {
    path,
    size: bytes.byteLength,
  };
}
