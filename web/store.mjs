// 進度與偏好設定：只存在這台裝置的瀏覽器（localStorage）。
// 私密視窗、清除網站資料時可能讀不到或寫不進去，所以每次讀寫都包 try/catch，失敗就當作沒有存檔。
// 只存組別代碼與進度，不存姓名。

const PREFIX = "lab-mystery:";

const EMPTY = () => ({ group: null, teacher: false, seen: {}, opened: [] });

export function loadProgress(caseId) {
  try {
    const raw = localStorage.getItem(PREFIX + caseId);
    if (!raw) return EMPTY();
    return { ...EMPTY(), ...JSON.parse(raw) };
  } catch {
    return EMPTY();
  }
}

export function saveProgress(caseId, progress) {
  try {
    localStorage.setItem(PREFIX + caseId, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

export function clearProgress(caseId) {
  try {
    localStorage.removeItem(PREFIX + caseId);
  } catch {
    /* 讀寫不到就算了 */
  }
}

/** 這台裝置目前的組別與案件：{ group, teacher, caseId }。各案件的進度另外存（loadProgress）。 */
export function loadSession() {
  try {
    return { group: null, teacher: false, caseId: null, ...JSON.parse(localStorage.getItem(PREFIX + "session") ?? "{}") };
  } catch {
    return { group: null, teacher: false, caseId: null };
  }
}

export function saveSession(s) {
  try {
    localStorage.setItem(PREFIX + "session", JSON.stringify(s));
  } catch {
    /* 讀寫不到就算了 */
  }
}

const DEFAULT_PREFS = { fontScale: 1, reduceMotion: false, theme: "auto" };

export function loadPrefs() {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFIX + "prefs") ?? "{}") };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(prefs) {
  try {
    localStorage.setItem(PREFIX + "prefs", JSON.stringify(prefs));
  } catch {
    /* 讀寫不到就算了 */
  }
}

/** 套用偏好設定（字級、減少動態、外觀），做法同平台的 applyPrefs。 */
export function applyPrefs(prefs) {
  const root = document.documentElement;
  root.style.setProperty("--font-scale", String(prefs.fontScale));
  root.classList.toggle("reduce-motion", !!prefs.reduceMotion);
  if (prefs.theme === "light" || prefs.theme === "dark") root.dataset.theme = prefs.theme;
  else delete root.dataset.theme;
}
