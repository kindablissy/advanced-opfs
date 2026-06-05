const els = {
  toggle: document.getElementById("enabledToggle"),
  originLabel: document.getElementById("originLabel"),
  statusText: document.getElementById("statusText"),
};

let activeTab = null;
let storageKey = "";

init();

async function init() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tabs[0] || null;

  if (!activeTab || !activeTab.url) {
    setUnavailable("No active page.");
    return;
  }

  const keyInfo = keyForUrl(activeTab.url);
  if (!keyInfo) {
    setUnavailable("This page cannot use the floating viewer.");
    return;
  }

  storageKey = keyInfo.key;
  els.originLabel.textContent = keyInfo.label;

  const stored = await chrome.storage.local.get(storageKey);
  const enabled = Boolean(stored[storageKey]);
  els.toggle.checked = enabled;
  updateStatus(enabled);

  els.toggle.addEventListener("change", onToggle);
}

async function onToggle() {
  const enabled = els.toggle.checked;
  await chrome.storage.local.set({ [storageKey]: enabled });
  updateStatus(enabled);

  if (activeTab && activeTab.id) {
    chrome.tabs.sendMessage(activeTab.id, {
      type: "OPFS_VIEWER_SETTING_CHANGED",
      enabled,
    }).catch(() => {});
  }
}

function setUnavailable(message) {
  els.toggle.disabled = true;
  els.originLabel.textContent = "Unavailable";
  els.statusText.textContent = message;
}

function updateStatus(enabled) {
  els.statusText.textContent = enabled
    ? "Floating button is enabled for this origin."
    : "Floating button is disabled for this origin.";
}

function keyForUrl(url) {
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      return null;
    }

    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".localhost")) {
      return {
        key: "opfsViewer:localhost",
        label: "localhost",
      };
    }

    return {
      key: `opfsViewer:${parsed.origin}`,
      label: parsed.origin,
    };
  } catch {
    return null;
  }
}
