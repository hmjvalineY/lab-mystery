// 各案件的情境設定（給 tools/generate-cases.mjs 用）。改這裡之後執行 npm run generate 重新產生。
// 欄位說明見 tools/generate-cases.mjs 開頭。第一案（case01）是手寫的，不在這裡。

export const VARIANTS = [
  // ---------- A 類：親子鑑定（血型、系譜、電泳） ----------
  { id: "case02", no: 2, type: "A", title: "月子中心的停電夜", setting: "postnatal", fams: ["王", "張"], kids: 2, trait: "hemophilia", blood: "exclude", xlinked: "support", lure: "husband", seed: 202 },
  { id: "case03", no: 3, type: "A", title: "保溫箱的手環", setting: "nicu", fams: ["李", "吳"], kids: 2, trait: "g6pd", blood: "indistinguishable", xlinked: "tie", lure: "none", seed: 303 },
  { id: "case04", no: 4, type: "A", title: "跨年夜的手寫標籤", setting: "newyear", fams: ["黃", "劉"], kids: 2, trait: "g6pd", blood: "exclude", xlinked: "support", lure: "none", seed: 404 },
  { id: "case05", no: 5, type: "A", title: "誤響的火警警報", setting: "firedrill", fams: ["蔡", "楊"], kids: 2, trait: "hemophilia", blood: "indistinguishable", xlinked: "support", lure: "husband", seed: 505 },
  { id: "case06", no: 6, type: "A", title: "夜市走失的孩子", setting: "nightmarket", fams: ["許", "鄭"], kids: 1, kidName: "小宇", trait: "colorblind", blood: "indistinguishable", xlinked: "support", lure: "husband", seed: 606 },
  { id: "case07", no: 7, type: "A", title: "火車站的連假", setting: "station", fams: ["謝", "郭"], kids: 1, kidName: "阿哲", trait: "hemophilia", blood: "exclude", xlinked: "tie", lure: "husband", seed: 707 },
  { id: "case08", no: 8, type: "A", title: "換系統的那個週末", setting: "system", fams: ["洪", "曾"], kids: 2, trait: "hemophilia", blood: "exclude", xlinked: "tie", lure: "husband", seed: 808 },
  { id: "case09", no: 9, type: "A", title: "遊樂園的藍色上衣", setting: "amusement", fams: ["周", "葉"], kids: 1, kidName: "小安", trait: "colorblind", blood: "exclude", xlinked: "support", lure: "none", seed: 909 },
  { id: "case10", no: 10, type: "A", title: "地震夜的嬰兒推車", setting: "quake", fams: ["蘇", "江"], kids: 2, trait: "g6pd", blood: "indistinguishable", xlinked: "support", lure: "husband", seed: 1010 },

  // ---------- B 類：母系尋親（血型、序列比對〔粒線體〕、電泳〔只有父親可比對〕） ----------
  { id: "case11", no: 11, type: "B", title: "兩位媽媽的照片", setting: "grandma", fams: ["盧", "何"], kidName: "小晴", kidSex: "F", age: 13, blood: "indistinguishable", relA: "外婆", relB: "阿姨", distractor: "father", seed: 1111 },
  { id: "case12", no: 12, type: "B", title: "回到台灣的少年", setting: "adoptee", fams: ["潘", "杜"], kidName: "阿凱", kidSex: "M", age: 16, blood: "exclude", relA: "阿姨", relB: "外婆", distractor: "cousin", seed: 1212 },
  { id: "case13", no: 13, type: "B", title: "泡水的檔案", setting: "orphan", fams: ["游", "簡"], kidName: "小芸", kidSex: "F", age: 12, blood: "indistinguishable", relA: "外婆", relB: "外婆", distractor: "cousin", seed: 1313 },
  { id: "case14", no: 14, type: "B", title: "手腕上的胎記", setting: "aunt", fams: ["賴", "魏"], kidName: "阿翔", kidSex: "M", age: 10, blood: "exclude", relA: "阿姨", relB: "阿姨", distractor: "father", seed: 1414 },
  { id: "case15", no: 15, type: "B", title: "網路上的舊照片", setting: "photo", fams: ["彭", "呂"], kidName: "小柔", kidSex: "F", age: 14, blood: "indistinguishable", relA: "外婆", relB: "阿姨", distractor: "cousin", seed: 1515 },

  // ---------- C 類：動物案件（蠅蛆發育、序列比對〔DNA 條碼〕、電泳〔個體比對〕） ----------
  { id: "case16", no: 16, type: "C", title: "林道旁的水鹿", setting: "sambar", suspects: ["阿忠", "阿財"], larva: "exclude", stage: 3, month: 11, startDay: 3, seed: 1616 },
  { id: "case17", no: 17, type: "C", title: "步道邊的長鬃山羊", setting: "serow", suspects: ["老陳", "阿旺"], larva: "indistinguishable", stage: 3, month: 12, startDay: 5, seed: 1717 },
  { id: "case18", no: 18, type: "C", title: "果園邊的穿山甲", setting: "pangolin", suspects: ["阿雄", "阿松"], larva: "exclude", stage: 2, month: 1, startDay: 8, seed: 1818 },
  { id: "case19", no: 19, type: "C", title: "獵徑上的黑熊", setting: "bear", suspects: ["阿勇", "阿福"], larva: "indistinguishable", stage: 2, month: 12, startDay: 12, seed: 1919 },
  { id: "case20", no: 20, type: "C", title: "雞舍旁的石虎", setting: "leopardcat", suspects: ["阿土", "阿坤"], larva: "exclude", stage: 3, month: 2, startDay: 2, seed: 2020 },
];
