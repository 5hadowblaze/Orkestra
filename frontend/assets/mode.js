// The server default can differ from the model selected for a particular run.
const modeBar = $("modeBar");
const modeMessages = {
  scripted: ["Scripted mode", "Agents use prewritten replies. Code still checks the records."],
  preview: ["Local preview", "Agent activity and results are simulated."],
  unknown: ["Mode unknown", "Couldn’t verify the agent mode."]
};

function showAgentMode(model) {
  let mode = model === "scripted" || model === "live" ? model : "unknown";
  if (preview) mode = "preview";
  if (mode === "live") {
    delete modeBar.dataset.mode;
    return;
  }
  if (modeBar.dataset.mode === mode) return;
  modeBar.dataset.mode = mode;
  [$("modeTitle").textContent, $("modeDetail").textContent] = modeMessages[mode];
}

new ResizeObserver(() => {
  document.documentElement.style.setProperty("--mode-height", modeBar.offsetHeight + "px");
}).observe(modeBar);

if (preview) {
  showAgentMode("preview");
} else {
  getJSON("/api/status").then(status => {
    if (run === null) showAgentMode(status.model);
  }).catch(() => {
    if (run === null) showAgentMode("unknown");
  });
}
