// 讀取案件資料。
// 打包成單一 HTML 時，案件資料會直接寫在頁面裡（globalThis.__CASE__），離線雙擊就能開；
// 開發時（npm run dev）則從 cases/case01/case.json 讀取。

/** 法官的作答情境（教師選單用）；打包時內嵌為 globalThis.__SCENARIOS__。 */
export async function loadScenarios() {
  if (globalThis.__SCENARIOS__) return globalThis.__SCENARIOS__;
  const res = await fetch("../cases/case01/judge-scenarios.json", { cache: "no-store" });
  if (!res.ok) throw new Error(`讀不到作答情境（${res.status}）`);
  return res.json();
}

export async function loadCase() {
  if (globalThis.__CASE__) return globalThis.__CASE__;
  const res = await fetch("../cases/case01/case.json", { cache: "no-store" });
  if (!res.ok) throw new Error(`讀不到案件資料（${res.status}）`);
  return res.json();
}
