(() => {
  if (window.__OPFS_VIEWER_PAGE_BRIDGE__) {
    return;
  }
  window.__OPFS_VIEWER_PAGE_BRIDGE__ = true;

  window.addEventListener("message", async (event) => {
    const message = event.data;
    if (!message || message.type !== "OPFS_VIEWER_RUN" || !message.id || !message.fnSource) {
      return;
    }

    try {
      const fn = (0, eval)(`(${message.fnSource})`);
      const value = await fn(...(message.args || []));
      event.source?.postMessage({
        type: "OPFS_VIEWER_RESULT",
        id: message.id,
        ok: true,
        value,
      }, "*");
    } catch (error) {
      event.source?.postMessage({
        type: "OPFS_VIEWER_RESULT",
        id: message.id,
        ok: false,
        error: error && (error.stack || error.message || String(error)),
      }, "*");
    }
  });
})();
