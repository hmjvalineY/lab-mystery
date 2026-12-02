// 迷思概念手冊（Markdown）的解析與格式檢查。
// 條目格式：
//   #### GF-01　C 過度類化型　（可接 ★ 說明）
//   ✗ 錯誤想法
//   **為什麼會有這個迷思**
//   ……
//   **正確概念**
//   ✓ ……
//   **本案**：……

const TYPE_NAMES = {
  A: "直覺經驗型",
  B: "字面聯想型",
  C: "過度類化型",
  D: "相似概念干擾型",
  E: "因果方向型",
  F: "判斷依據錯置型",
  G: "單一因果型",
  H: "目的論型",
};
const CODES = Object.keys(TYPE_NAMES);
const ENTRY_RE = /^####\s+(GF-\d{2})[\s　]+([A-H])\s*(\S+?型)/;

/** 解析手冊，回傳 { entries: Map(id → {id, code, typeName, topic, body}), problems: string[] } */
export function parseHandbook(text) {
  const problems = [];
  const entries = new Map();
  const lines = text.split(/\r?\n/);
  let topic = null;
  let cur = null;
  const close = () => {
    if (cur) {
      cur.body = cur.lines.join("\n");
      cur.title = (cur.body.match(/^✗\s*(.+)$/m)?.[1] ?? "").trim();
      delete cur.lines;
      checkEntry(cur, problems);
    }
    cur = null;
  };
  for (const line of lines) {
    if (/^#{2,3}\s/.test(line)) {
      close();
      const m = line.match(/^###\s+(\d+\.\s*.+)$/);
      topic = m ? m[1].trim() : line.startsWith("## ") ? null : topic;
      continue;
    }
    if (line.startsWith("#### ")) {
      close();
      const m = line.match(ENTRY_RE);
      if (!m) {
        problems.push(`條目標題格式不對：${line}`);
        continue;
      }
      const [, id, code, typeName] = m;
      if (entries.has(id)) problems.push(`編號重複：${id}`);
      if (TYPE_NAMES[code] !== typeName) problems.push(`${id} 的類型「${code} ${typeName}」和代碼表不符（應為 ${TYPE_NAMES[code]}）`);
      if (!topic) problems.push(`${id} 不在任何主題（### n. …）底下`);
      cur = { id, code, typeName, topic, lines: [] };
      entries.set(id, cur);
      continue;
    }
    if (cur) cur.lines.push(line);
  }
  close();

  // 編號要從 01 連號
  const ids = [...entries.keys()].map((id) => Number(id.slice(3))).sort((a, b) => a - b);
  const gap = ids.findIndex((n, i) => n !== i + 1);
  if (gap >= 0) {
    const pad = (n) => `GF-${String(n).padStart(2, "0")}`;
    problems.push(`編號不連續：預期 ${pad(gap + 1)}，實際 ${pad(ids[gap])}`);
  }

  checkTables(text, entries, problems);
  checkRefs(text, entries, problems);
  return { entries, problems };
}

function checkEntry(e, problems) {
  const need = [
    [/^✗\s*\S/m, "✗ 錯誤想法"],
    [/^\*\*為什麼會有這個迷思\*\*\s*$/m, "**為什麼會有這個迷思**"],
    [/^\*\*正確概念\*\*\s*$/m, "**正確概念**"],
    [/^✓\s*\S/m, "✓ 正確概念內容"],
    [/^\*\*本案\*\*：\S/m, "**本案**：…"],
  ];
  for (const [re, label] of need) {
    if (!re.test(e.body)) problems.push(`${e.id} 缺少「${label}」`);
  }
}

function section(text, startRe) {
  const lines = text.split(/\r?\n/);
  const s = lines.findIndex((l) => startRe.test(l));
  if (s < 0) return null;
  let e = lines.findIndex((l, i) => i > s && /^##\s/.test(l));
  if (e < 0) e = lines.length;
  return lines.slice(s + 1, e);
}

function tableRows(lines) {
  return lines
    .filter((l) => l.trim().startsWith("|") && !/^\|\s*:?-{2,}/.test(l.trim()))
    .slice(1) // 表頭
    .map((l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((s) => s.trim()));
}

/** 類型條數表、各主題分布表要和實際條目一致。 */
function checkTables(text, entries, problems) {
  const all = [...entries.values()];
  const count = (pred) => all.filter(pred).length;

  const typeSec = section(text, /^##\s+一、/);
  if (!typeSec) problems.push("找不到「一、迷思概念的類型」");
  else {
    for (const row of tableRows(typeSec)) {
      const [code, , , n] = row;
      if (CODES.includes(code)) {
        const actual = count((e) => e.code === code);
        if (Number(n || 0) !== actual) problems.push(`類型表：${code} 寫 ${n || 0} 條，實際 ${actual} 條`);
      } else if (row[1] === "合計" || code === "合計") {
        const total = Number(row[3]);
        if (total !== all.length) problems.push(`類型表：合計寫 ${total} 條，實際 ${all.length} 條`);
      }
    }
  }

  const distSec = section(text, /^##\s+二、/);
  if (!distSec) problems.push("找不到「二、各主題迷思類型分布」");
  else {
    const topics = new Set(all.map((e) => e.topic));
    const seen = new Set();
    for (const row of tableRows(distSec)) {
      const name = row[0];
      const nums = row.slice(1).map((x) => Number(x || 0));
      const isTotal = name === "合計";
      const pick = isTotal ? () => true : (e) => e.topic === name;
      if (!isTotal) {
        if (!topics.has(name)) {
          problems.push(`分布表：主題「${name}」在內文找不到`);
          continue;
        }
        seen.add(name);
      }
      CODES.forEach((code, i) => {
        const actual = count((e) => pick(e) && e.code === code);
        if (nums[i] !== actual) problems.push(`分布表：「${name}」的 ${code} 寫 ${nums[i]}，實際 ${actual}`);
      });
      const actualTotal = count(pick);
      if (nums[CODES.length] !== actualTotal) problems.push(`分布表：「${name}」合計寫 ${nums[CODES.length]}，實際 ${actualTotal}`);
    }
    for (const t of topics) if (!seen.has(t)) problems.push(`分布表漏了主題「${t}」`);
  }
}

/** 手冊內文提到的 GF 編號都要存在。 */
function checkRefs(text, entries, problems) {
  for (const m of text.matchAll(/GF-\d{2}/g)) {
    if (!entries.has(m[0])) {
      problems.push(`內文引用了不存在的編號 ${m[0]}`);
    }
  }
}

/** 遞迴找出物件中所有 misconception／misconceptions 欄位引用的編號。 */
export function collectMisconceptionRefs(obj, path = "") {
  const out = [];
  if (Array.isArray(obj)) obj.forEach((v, i) => out.push(...collectMisconceptionRefs(v, `${path}[${i}]`)));
  else if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      const p = path ? `${path}.${k}` : k;
      if (k === "misconception" || k === "misconceptions") {
        for (const id of [v].flat()) out.push({ id, path: p });
      } else out.push(...collectMisconceptionRefs(v, p));
    }
  }
  return out;
}
