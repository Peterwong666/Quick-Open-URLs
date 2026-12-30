// Options page logic: validate and persist all feature sections in one form.
// Limits/defaults come from the shared settings kernel; saves use
// read-merge-write so sections owned by other features (or newer versions)
// are never clobbered.

const FIELDS = LHP.SETTING_LIMITS;
const LIST_PREVIEW_FIELDS = Object.freeze([
  "linkCount",
  "imagesPerLink",
  "thumbWidth",
  "ttlMinutes",
]);
const OU_CHECKBOX_FIELDS = Object.freeze([
  "lazyLoading",
  "random",
  "reverse",
  "deduplicate",
]);

function readListPreviewFields() {
  const result = {};
  for (const field of LIST_PREVIEW_FIELDS) {
    const raw = Number(document.getElementById(field).value);
    result[field] = Number.isFinite(raw)
      ? LHP.clampNumber(raw, FIELDS[field].min, FIELDS[field].max)
      : LHP.DEFAULT_SETTINGS[field];
  }
  return result;
}

function readOpenUrlsFields() {
  const result = {};
  for (const field of OU_CHECKBOX_FIELDS) {
    result[field] = document.getElementById(`ou-${field}`).checked;
  }
  result.tabGroupId = Number(document.getElementById("ou-tabGroupId").value);
  return result;
}

function readDetailInlineFields() {
  const bounds = FIELDS.detailInlineWidth;
  const raw = Number(document.getElementById("detailInlineWidth").value);
  return {
    enabled: document.getElementById("di-enabled").checked,
    width: Number.isFinite(raw)
      ? LHP.clampNumber(raw, bounds.min, bounds.max)
      : LHP.DEFAULT_SETTINGS.detailInline.width,
  };
}

function fillForm(settings) {
  for (const field of LIST_PREVIEW_FIELDS) {
    document.getElementById(field).value = settings[field];
  }
  for (const field of OU_CHECKBOX_FIELDS) {
    document.getElementById(`ou-${field}`).checked =
      settings.openUrls[field];
  }
  document.getElementById("di-enabled").checked =
    settings.detailInline.enabled;
  document.getElementById("detailInlineWidth").value =
    settings.detailInline.width;
}

// Existing tab groups join the select dynamically; if the API is unavailable,
// the two static options (no group / new group) remain.
async function populateTabGroups(selectedGroupId) {
  const select = document.getElementById("ou-tabGroupId");
  try {
    const groups = await chrome.tabGroups.query({});
    for (const group of groups) {
      const option = document.createElement("option");
      option.value = String(group.id);
      option.textContent = group.title || `标签组 ${group.id}`;
      select.appendChild(option);
    }
  } catch (error) {
    console.warn("读取标签组失败：", error.message);
  }
  select.value = String(selectedGroupId);
}

chrome.storage.local.get("settings").then((stored) => {
  const settings = LHP.mergeSettings(stored.settings);
  fillForm(settings);
  populateTabGroups(settings.openUrls.tabGroupId);
});

document.getElementById("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const stored = await chrome.storage.local.get("settings");
  const merged = LHP.mergeSettings(stored.settings);
  const settings = {
    ...merged,
    ...readListPreviewFields(),
    openUrls: { ...merged.openUrls, ...readOpenUrlsFields() },
    detailInline: {
      ...merged.detailInline,
      ...readDetailInlineFields(),
    },
  };
  await chrome.storage.local.set({ settings });

  const saved = document.getElementById("saved");
  saved.textContent = "✓ 已保存";
  setTimeout(() => {
    saved.textContent = "";
  }, 2000);
});
