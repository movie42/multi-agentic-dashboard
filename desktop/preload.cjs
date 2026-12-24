const { contextBridge, ipcRenderer, sharedTexture } = require("electron");

const canvasesOf = (udid) => document.querySelectorAll(`canvas[data-simulator="${CSS.escape(udid)}"]`);

sharedTexture.setSharedTextureReceiver(async ({ importedSharedTexture }, udid) => {
  const frame = importedSharedTexture.getVideoFrame();
  try {
    for (const canvas of canvasesOf(udid)) {
      if (canvas.width !== frame.codedWidth || canvas.height !== frame.codedHeight) {
        canvas.width = frame.codedWidth;
        canvas.height = frame.codedHeight;
      }
      canvas.getContext("2d").drawImage(frame, 0, 0);
    }
  } finally {
    frame.close();
    importedSharedTexture.release();
  }
});

// Sandboxed preloads cannot be ES modules, hence .cjs.
contextBridge.exposeInMainWorld("agentControl", {
  notify: (payload) => ipcRenderer.send("agent-control:notify", payload),
  onOpenAgent: (callback) => {
    const listener = (_event, agentId) => callback(agentId);
    ipcRenderer.on("agent-control:open-agent", listener);
    return () => ipcRenderer.removeListener("agent-control:open-agent", listener);
  },
  simulatorScreen: {
    watch: (udid, size) => ipcRenderer.send("sia:watch-simulator", udid, size),
    // Another canvas on the page may still show it.
    unwatch: (udid) => canvasesOf(udid).length === 0 && ipcRenderer.send("sia:unwatch-simulator", udid),
  },
});
