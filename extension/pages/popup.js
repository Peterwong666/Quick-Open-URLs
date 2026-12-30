// Popup logic: trigger generation on the active tab and show last-run status.

const statusEl = document.getElementById("status");

function formatStatus(status) {
  if (status.state === "running") {
    return `正在生成：${status.done}/${status.total}`;
  }
  if (status.finishedAt == null) {
    return "尚未运行";
  }
  const time = new Date(status.finishedAt).toLocaleTimeString();
  const notes = [];
  if (status.noImage?.length) {
    notes.push(`无图 ${status.noImage.length} 个`);
  }
  if (status.failures.length) {
    notes.push(`失败 ${status.failures.length} 个`);
  }
  const suffix = notes.length ? `，${notes.join("，")}` : "";
  return `上次完成：${time}（${status.done}/${status.total}${suffix}）`;
}

chrome.runtime.sendMessage({ type: "GET_STATUS" }).then((status) => {
  statusEl.textContent = formatStatus(status);
});

document.getElementById("run").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "RUN_ACTIVE" });
  window.close();
});

document.getElementById("inline").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "INLINE_ACTIVE" });
  window.close();
});

document.getElementById("options").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});
