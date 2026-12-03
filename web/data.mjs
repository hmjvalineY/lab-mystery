// 讀取案件資料。
// 打包成單一 HTML 時，所有案件都直接寫在頁面裡（globalThis.__CASE_INDEX__、__CASES__、__SCENARIOS__），離線雙擊就能開；
// 開發時（npm run dev）則從 cases/ 資料夾讀取。

export async function loadCaseIndex() {
  if (globalThis.__CASE_INDEX__) return globalThis.__CASE_INDEX__;
  const res = await fetch("../cases/index.json", { cache: "no-store" });
  if (!res.ok) throw new Error(`讀不到案件清單（${res.status}）`);
  return res.json();
}

function dirOf(index, id) {
  const c = index.cases.find((x) => x.id === id);
  if (!c) throw new Error(`案件清單裡沒有 ${id}`);
  return c.dir;
}

export async function loadCase(id) {
  if (globalThis.__CASES__) {
    const c = globalThis.__CASES__[id];
    if (!c) throw new Error(`這個網頁裡沒有案件 ${id}`);
    return c;
  }
  const index = await loadCaseIndex();
  const res = await fetch(`../cases/${dirOf(index, id)}/case.json`, { cache: "no-store" });
  if (!res.ok) throw new Error(`讀不到案件資料（${res.status}）`);
  return res.json();
}

/** 法官的作答情境（教師選單用）。 */
export async function loadScenarios(id) {
  if (globalThis.__SCENARIOS__) return globalThis.__SCENARIOS__[id] ?? { scenarios: [] };
  const index = await loadCaseIndex();
  const res = await fetch(`../cases/${dirOf(index, id)}/judge-scenarios.json`, { cache: "no-store" });
  if (!res.ok) return { scenarios: [] };
  return res.json();
}
