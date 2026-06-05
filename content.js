(() => {
  if (window.__OPFS_VIEWER_CONTENT__) {
    return;
  }
  window.__OPFS_VIEWER_CONTENT__ = true;

  const state = {
    open: false,
    mounted: false,
    enabled: false,
    corner: localStorage.getItem("opfsViewerCorner") || "bottom-right",
    panelRect: readPanelRect(),
  };

  const button = document.createElement("button");
  button.type = "button";
  button.id = "opfs-viewer-float-button";
  button.title = "Open OPFS viewer";
  button.setAttribute("aria-label", "Open OPFS viewer");
  button.innerHTML = `
    <span class="opfs-viewer-button-glow"></span>
    <span class="opfs-viewer-button-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" focusable="false">
        <path d="M4 6.5 12 3l8 3.5v10L12 21l-8-4.5Z"/>
        <path d="M4 6.5 12 11l8-4.5"/>
        <path d="M12 11v10"/>
        <path d="M8 8.8v5.1l4 2.2 4-2.2V8.8"/>
      </svg>
    </span>
  `;

  const panel = document.createElement("div");
  panel.id = "opfs-viewer-page-panel";
  panel.hidden = true;

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.id = "opfs-viewer-close-button";
  closeButton.title = "Close OPFS viewer";
  closeButton.setAttribute("aria-label", "Close OPFS viewer");
  closeButton.innerHTML = `
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M18 6 6 18M6 6l12 12"/>
    </svg>
  `;

  const dragHandle = document.createElement("div");
  dragHandle.id = "opfs-viewer-drag-handle";

  const frame = document.createElement("iframe");
  frame.src = chrome.runtime.getURL("viewer.html?page=1");
  frame.title = "OPFS Viewer";

  const resizeHandles = ["n", "s", "e", "w", "ne", "nw", "se", "sw"].map((direction) => {
    const handle = document.createElement("div");
    handle.className = `opfs-viewer-resize-handle opfs-viewer-resize-${direction}`;
    handle.dataset.direction = direction;
    return handle;
  });

  panel.append(frame, dragHandle, closeButton, ...resizeHandles);

  const style = document.createElement("style");
  style.textContent = `
    #opfs-viewer-float-button {
      position: fixed;
      z-index: 2147483647;
      width: 50px;
      height: 50px;
      border: 0;
      border-radius: 18px;
      background:
        radial-gradient(circle at 30% 20%, rgb(255 255 255 / 0.55), transparent 28px),
        linear-gradient(145deg, #0b6bcb, #06a88f);
      color: #fff;
      box-shadow: 0 14px 34px rgb(0 0 0 / 0.26), inset 0 1px 0 rgb(255 255 255 / 0.38);
      cursor: grab;
      user-select: none;
      display: grid;
      place-items: center;
      overflow: hidden;
      transform: translateZ(0);
      transition: transform 160ms ease, box-shadow 160ms ease, border-radius 160ms ease;
      animation: opfsViewerFloatIn 420ms cubic-bezier(.2,.8,.2,1);
    }
    #opfs-viewer-float-button:hover {
      transform: translateY(-2px) scale(1.04);
      border-radius: 20px;
      box-shadow: 0 20px 42px rgb(0 0 0 / 0.3), inset 0 1px 0 rgb(255 255 255 / 0.42);
    }
    #opfs-viewer-float-button[hidden] {
      display: none;
    }
    #opfs-viewer-float-button:active {
      cursor: grabbing;
      transform: scale(0.98);
    }
    .opfs-viewer-button-glow {
      position: absolute;
      inset: -22px;
      background: conic-gradient(from 120deg, transparent, rgb(255 255 255 / 0.34), transparent 34%);
      animation: opfsViewerSpin 4s linear infinite;
    }
    .opfs-viewer-button-icon {
      position: relative;
      width: 28px;
      height: 28px;
      display: grid;
      place-items: center;
      border-radius: 11px;
      background: rgb(255 255 255 / 0.14);
      box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.2);
    }
    .opfs-viewer-button-icon svg {
      width: 20px;
      height: 20px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.9;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    #opfs-viewer-page-panel {
      position: fixed;
      z-index: 2147483646;
      background: #fff;
      border: 1px solid rgb(15 23 42 / 0.2);
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 24px 80px rgb(0 0 0 / 0.32);
      min-width: 420px;
      min-height: 300px;
      animation: opfsViewerPanelIn 180ms ease-out;
    }
    #opfs-viewer-page-panel iframe {
      width: 100%;
      height: 100%;
      border: 0;
      display: block;
      background: #fff;
    }
    #opfs-viewer-drag-handle {
      position: absolute;
      top: 0;
      left: 42px;
      right: 0;
      height: 18px;
      cursor: move;
      z-index: 2;
      background: #00000000;
    }
    #opfs-viewer-close-button {
      position: absolute;
      z-index: 3;
      right: 8px;
      top: 8px;
      width: 26px;
      height: 26px;
      border: 0;
      border-radius: 50%;
      display: grid;
      place-items: center;
      background: #ff5f57;
      color: #6b0704;
      cursor: pointer;
      padding: 0;
      box-shadow: 0 4px 12px rgb(0 0 0 / 0.18);
    }
    #opfs-viewer-close-button svg {
      width: 14px;
      height: 14px;
      fill: none;
      stroke: currentColor;
      stroke-width: 2.4;
      stroke-linecap: round;
    }
    .opfs-viewer-resize-handle {
      position: absolute;
      z-index: 4;
    }
    .opfs-viewer-resize-n,
    .opfs-viewer-resize-s {
      left: 10px;
      right: 10px;
      height: 8px;
      cursor: ns-resize;
    }
    .opfs-viewer-resize-n { top: -2px; }
    .opfs-viewer-resize-s { bottom: -2px; }
    .opfs-viewer-resize-e,
    .opfs-viewer-resize-w {
      top: 10px;
      bottom: 10px;
      width: 8px;
      cursor: ew-resize;
    }
    .opfs-viewer-resize-e { right: -2px; }
    .opfs-viewer-resize-w { left: -2px; }
    .opfs-viewer-resize-ne,
    .opfs-viewer-resize-nw,
    .opfs-viewer-resize-se,
    .opfs-viewer-resize-sw {
      width: 14px;
      height: 14px;
    }
    .opfs-viewer-resize-ne {
      top: -2px;
      right: -2px;
      cursor: nesw-resize;
    }
    .opfs-viewer-resize-nw {
      top: -2px;
      left: -2px;
      cursor: nwse-resize;
    }
    .opfs-viewer-resize-se {
      right: -2px;
      bottom: -2px;
      cursor: nwse-resize;
    }
    .opfs-viewer-resize-sw {
      left: -2px;
      bottom: -2px;
      cursor: nesw-resize;
    }
    @keyframes opfsViewerSpin {
      to { transform: rotate(360deg); }
    }
    @keyframes opfsViewerFloatIn {
      from { opacity: 0; transform: translateY(10px) scale(0.88); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes opfsViewerPanelIn {
      from { opacity: 0; transform: translateY(8px) scale(0.985); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
  `;

  function mount() {
    if (state.mounted) {
      return;
    }
    state.mounted = true;
    document.documentElement.append(style, panel, button);
    placeButton();
  }

  function unmount() {
    if (!state.mounted) {
      return;
    }
    closePanel();
    button.remove();
    panel.remove();
    style.remove();
    state.mounted = false;
  }

  function placeButton() {
    const margin = 18;
    button.style.top = "";
    button.style.right = "";
    button.style.bottom = "";
    button.style.left = "";

    if (state.corner.includes("top")) button.style.top = `${margin}px`;
    if (state.corner.includes("bottom")) button.style.bottom = `${margin}px`;
    if (state.corner.includes("left")) button.style.left = `${margin}px`;
    if (state.corner.includes("right")) button.style.right = `${margin}px`;
  }

  function snapToNearestCorner(x, y) {
    const horizontal = x < window.innerWidth / 2 ? "left" : "right";
    const vertical = y < window.innerHeight / 2 ? "top" : "bottom";
    state.corner = `${vertical}-${horizontal}`;
    localStorage.setItem("opfsViewerCorner", state.corner);
    placeButton();
    if (state.open) {
      layoutPanel();
    }
  }

  function layoutPanel() {
    const rect = clampPanelRect(state.panelRect || defaultPanelRect());
    state.panelRect = rect;
    panel.style.left = `${rect.left}px`;
    panel.style.top = `${rect.top}px`;
    panel.style.width = `${rect.width}px`;
    panel.style.height = `${rect.height}px`;
    localStorage.setItem("opfsViewerPanelRect", JSON.stringify(rect));
  }

  function openPanel() {
    state.open = true;
    panel.hidden = false;
    button.hidden = true;
    layoutPanel();
  }

  function closePanel() {
    state.open = false;
    panel.hidden = true;
    button.hidden = false;
  }

  let dragging = false;
  let dragStarted = false;
  let startX = 0;
  let startY = 0;

  button.addEventListener("pointerdown", (event) => {
    dragging = true;
    dragStarted = false;
    startX = event.clientX;
    startY = event.clientY;
    button.setPointerCapture(event.pointerId);
  });

  button.addEventListener("pointermove", (event) => {
    if (!dragging) return;
    const deltaX = event.clientX - startX;
    const deltaY = event.clientY - startY;
    if (Math.hypot(deltaX, deltaY) < 6) return;
    dragStarted = true;
    button.style.left = `${Math.max(8, Math.min(window.innerWidth - button.offsetWidth - 8, event.clientX - button.offsetWidth / 2))}px`;
    button.style.top = `${Math.max(8, Math.min(window.innerHeight - button.offsetHeight - 8, event.clientY - button.offsetHeight / 2))}px`;
    button.style.right = "";
    button.style.bottom = "";
  });

  button.addEventListener("pointerup", (event) => {
    if (!dragging) return;
    dragging = false;
    button.releasePointerCapture(event.pointerId);
    if (dragStarted) {
      snapToNearestCorner(event.clientX, event.clientY);
      return;
    }
    if (state.open) {
      closePanel();
    } else {
      openPanel();
    }
  });

  closeButton.addEventListener("click", closePanel);

  let panelDragging = false;
  let panelDragStart = null;

  dragHandle.addEventListener("pointerdown", (event) => {
    if (event.target === closeButton || closeButton.contains(event.target)) {
      return;
    }
    panelDragging = true;
    frame.style.pointerEvents = "none";
    panelDragStart = {
      x: event.clientX,
      y: event.clientY,
      rect: { ...state.panelRect },
    };
    dragHandle.setPointerCapture(event.pointerId);
  });

  dragHandle.addEventListener("pointermove", (event) => {
    if (!panelDragging || !panelDragStart) return;
    state.panelRect = clampPanelRect({
      ...panelDragStart.rect,
      left: panelDragStart.rect.left + event.clientX - panelDragStart.x,
      top: panelDragStart.rect.top + event.clientY - panelDragStart.y,
    });
    layoutPanel();
  });

  dragHandle.addEventListener("pointerup", (event) => {
    if (!panelDragging) return;
    panelDragging = false;
    frame.style.pointerEvents = "";
    dragHandle.releasePointerCapture(event.pointerId);
  });

  dragHandle.addEventListener("pointercancel", () => {
    panelDragging = false;
    frame.style.pointerEvents = "";
  });

  let resizing = false;
  let resizeStart = null;

  for (const resizeHandle of resizeHandles) {
    resizeHandle.addEventListener("pointerdown", (event) => {
      resizing = true;
      frame.style.pointerEvents = "none";
      resizeStart = {
        x: event.clientX,
        y: event.clientY,
        rect: { ...state.panelRect },
        direction: resizeHandle.dataset.direction,
      };
      resizeHandle.setPointerCapture(event.pointerId);
      event.preventDefault();
    });

    resizeHandle.addEventListener("pointermove", (event) => {
      if (!resizing || !resizeStart) return;
      state.panelRect = resizePanelRect(resizeStart, event.clientX, event.clientY);
      layoutPanel();
    });

    resizeHandle.addEventListener("pointerup", (event) => {
      if (!resizing) return;
      resizing = false;
      frame.style.pointerEvents = "";
      resizeHandle.releasePointerCapture(event.pointerId);
    });

    resizeHandle.addEventListener("pointercancel", () => {
      resizing = false;
      frame.style.pointerEvents = "";
    });
  }

  window.addEventListener("resize", () => {
    if (!state.mounted) return;
    placeButton();
    if (state.open) layoutPanel();
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== "OPFS_VIEWER_SETTING_CHANGED") {
      return;
    }
    setEnabled(Boolean(message.enabled));
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") {
      return;
    }
    const key = storageKeyForLocation();
    if (!key || !changes[key]) {
      return;
    }
    setEnabled(Boolean(changes[key].newValue));
  });

  function setEnabled(enabled) {
    state.enabled = enabled;
    if (enabled) {
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", mount, { once: true });
      } else {
        mount();
      }
    } else {
      unmount();
    }
  }

  async function initSetting() {
    const key = storageKeyForLocation();
    if (!key) {
      return;
    }
    const stored = await chrome.storage.local.get(key);
    setEnabled(Boolean(stored[key]));
  }

  function storageKeyForLocation() {
    if (!["http:", "https:"].includes(location.protocol)) {
      return "";
    }
    const host = location.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".localhost")) {
      return "opfsViewer:localhost";
    }
    return `opfsViewer:${location.origin}`;
  }

  function defaultPanelRect() {
    const width = Math.min(860, Math.max(520, Math.round(window.innerWidth * 0.62)));
    const height = Math.min(620, Math.max(360, Math.round(window.innerHeight * 0.62)));
    return {
      width,
      height,
      left: Math.max(14, window.innerWidth - width - 24),
      top: Math.max(14, window.innerHeight - height - 24),
    };
  }

  function readPanelRect() {
    try {
      const parsed = JSON.parse(localStorage.getItem("opfsViewerPanelRect") || "null");
      if (parsed && Number.isFinite(parsed.left) && Number.isFinite(parsed.top)) {
        return parsed;
      }
    } catch {}
    return null;
  }

  function clampPanelRect(rect) {
    const minWidth = Math.min(420, Math.max(320, window.innerWidth - 28));
    const minHeight = Math.min(300, Math.max(240, window.innerHeight - 28));
    const width = Math.min(Math.max(rect.width, minWidth), Math.max(minWidth, window.innerWidth - 28));
    const height = Math.min(Math.max(rect.height, minHeight), Math.max(minHeight, window.innerHeight - 28));
    const left = Math.min(Math.max(14, rect.left), Math.max(14, window.innerWidth - width - 14));
    const top = Math.min(Math.max(14, rect.top), Math.max(14, window.innerHeight - height - 14));
    return { left, top, width, height };
  }

  function resizePanelRect(start, x, y) {
    const direction = start.direction || "";
    const deltaX = x - start.x;
    const deltaY = y - start.y;
    const rect = { ...start.rect };

    if (direction.includes("e")) {
      rect.width = start.rect.width + deltaX;
    }
    if (direction.includes("s")) {
      rect.height = start.rect.height + deltaY;
    }
    if (direction.includes("w")) {
      rect.left = start.rect.left + deltaX;
      rect.width = start.rect.width - deltaX;
    }
    if (direction.includes("n")) {
      rect.top = start.rect.top + deltaY;
      rect.height = start.rect.height - deltaY;
    }

    return clampPanelRect(rect);
  }

  initSetting();
})();
