// 数据模型与纯逻辑引擎测试
// 运行：node src/model.test.mjs
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import {
  MAX_SECTIONS_COUNT,
  STORAGE_SCHEMA_VERSION,
  ENGINE_ERROR_CODES,
  makeWeeks,
  bitmapFor,
  weekFromDate,
  resolveWeek,
  createDefaultSettings,
  normalizeSettings,
  generateSectionsFromRule,
  getPeriodCounts,
  getPeriodBreakSections,
  getLongBreakSections,
  getBigSectionRanges,
  formatBigSectionMapText,
  validateSectionsChronology,
  sectionsFromPeriod,
  startDateFromCurrentWeek,
  bitAt,
  mergeImportedCourses,
  applyImportMerge,
  pruneRevertedAdjustments,
  layoutDayColumns,
  sectionsFromTime,
  parseRelativeSectionShift,
  buildAdjustmentFromInstruction,
  exportBackupPayload,
  parseBackupPayload,
  parseWeeksInput,
  formatWeeksText,
  updateSectionTime,
  resolveActiveTheme,
  pickCourseColorIndex,
  detectFileKind,
  decodeTextBytes,
  parseCourseFile,
  parseWeeksFromMeta,
  extractCoursesFromGrid,
  formatUnparsedCellsForAi,
  registerExtractor,
  getExtractors,
  buildAiScheduleContext,
  extractJsonObject,
  buildAiMessages,
  buildConfirmViewModel,
  evaluateAiInstruction,
  runAiTurn,
  migrateStorageSnapshot,
  requestChatCompletion,
  requestJsonChatCompletion,
  normalizeVer,
  compareSemver,
  formatBytesLabel,
  formatReleaseNotes,
  parseReleaseResponse,
  extractExpectedSha256,
  buildSumsUrl,
  readChunkedFileBytes,
  sha256Hex,
} from "./model.mjs";

const SETTINGS = { startDate: "2026-09-07", totalWeeks: 18, sectionsCount: 12, sections: generateSectionsFromRule(undefined, 12) };
let pass = 0, fail = 0;
function check(name, fn) {
  try { fn(); pass++; console.log(`通过  ${name}`); }
  catch (e) { fail++; console.log(`失败  ${name}\n      ${e.message}`); }
}
function eq(actual, expected, msg) { const a = JSON.stringify(actual), b = JSON.stringify(expected); if (a !== b) throw new Error(`${msg}\n      期望 ${b}\n      实际 ${a}`); }

const BASES = [
  { id: "b1", course: "计算机网络", teacher: "张三", location: "A 楼 101", weekday: 3, startSection: 3, endSection: 4, weeks: makeWeeks(18, range(1, 18)) },
  { id: "b2", course: "高等数学", teacher: "李四", location: "A 楼 202", weekday: 6, startSection: 1, endSection: 2, weeks: makeWeeks(18, range(1, 18)) },
  { id: "b3", course: "大学英语", teacher: "王五", location: "A 楼 303", weekday: 4, startSection: 3, endSection: 4, weeks: makeWeeks(18, range(1, 18)) },
  { id: "b4", course: "大学体育", teacher: "赵六", location: "体育馆", weekday: 5, startSection: 7, endSection: 8, weeks: makeWeeks(18, range(1, 18)) },
  { id: "b5", course: "马原", teacher: "钱七", location: "A 楼 404", weekday: 2, startSection: 1, endSection: 2, weeks: makeWeeks(18, range(1, 18)) },
];
function range(a, b) { const r = []; for (let i = a; i <= b; i++) r.push(i); return r; }
function odds(a, b) { const r = []; for (let i = a; i <= b; i += 2) r.push(i); return r; }

// ---------- 原有 10 项核心回归 ----------
check("#1 周三计网换周五下午 B302，仅本周", () => {
  const adj = { id: "a1", type: "reschedule", status: "active", anchorWeek: 8, scope: { kind: "this_week_only", weeks: null }, target: { sessionId: "b1" }, change: { weekday: 5, startSection: 5, endSection: 6, location: "B 楼 302" } };
  const w8 = resolveWeek(BASES, [adj], SETTINGS, 8);
  eq(w8.conflicts, [], "第8周不应有冲突");
  eq(w8.sessions.some(s => s.from === "adj:a1" && s.weekday === 5 && s.location === "B 楼 302"), true, "第8周应有调整后的计网");
  eq(w8.sessions.some(s => s.id === "b1" && s.weekday === 3 && s.from === "base"), false, "第8周原计网应被替换");
  const w9 = resolveWeek(BASES, [adj], SETTINGS, 9);
  eq(w9.sessions.some(s => s.id === "b1" && s.weekday === 3), true, "第9周应恢复原课表");
});

check("#2 明天的高数停课一次", () => {
  const adj = { id: "a2", type: "cancel", status: "active", anchorWeek: 8, scope: { kind: "this_week_only", weeks: null }, target: { course: "高等数学" }, change: undefined };
  const w8 = resolveWeek(BASES, [adj], SETTINGS, 8);
  eq(w8.sessions.some(s => s.course === "高等数学"), false, "第8周高数应被取消");
  const w9 = resolveWeek(BASES, [adj], SETTINGS, 9);
  eq(w9.sessions.some(s => s.course === "高等数学"), true, "第9周高数应恢复");
});

check("#4 英语从第9周起换到周一1-2节", () => {
  const adj = { id: "a4", type: "reschedule", status: "active", anchorWeek: 8, scope: { kind: "from_now_on", startWeek: 9, weeks: null }, target: { sessionId: "b3" }, change: { weekday: 1, startSection: 1, endSection: 2 } };
  eq(resolveWeek(BASES, [adj], SETTINGS, 8).sessions.some(s => s.id === "b3" && s.weekday === 4), true, "第8周仍是原时段");
  eq(resolveWeek(BASES, [adj], SETTINGS, 9).sessions.some(s => s.id === "b3" && s.weekday === 1), true, "第9周起新时段");
  eq(resolveWeek(BASES, [adj], SETTINGS, 18).sessions.some(s => s.id === "b3" && s.weekday === 1), true, "第18周仍新时段");
});

check("#5 单周体育在操场、双周在体育馆", () => {
  const cancelOdds = { id: "c5", type: "cancel", status: "active", anchorWeek: 1, scope: { kind: "specific_weeks", weeks: makeWeeks(18, odds(1, 18)) }, target: { sessionId: "b4" } };
  const addOdds = { id: "d5", type: "add", status: "active", anchorWeek: 1, scope: { kind: "specific_weeks", weeks: makeWeeks(18, odds(1, 18)) }, target: { course: "大学体育" }, change: { weekday: 5, startSection: 5, endSection: 6, location: "操场" } };
  const w1 = resolveWeek(BASES, [cancelOdds, addOdds], SETTINGS, 1);
  eq(w1.sessions.filter(s => s.course === "大学体育").length, 1, "第1周（单周）只一条体育");
  eq(w1.sessions.find(s => s.course === "大学体育").location, "操场", "单周在操场");
  const w2 = resolveWeek(BASES, [cancelOdds, addOdds], SETTINGS, 2);
  eq(w2.sessions.find(s => s.course === "大学体育").location, "体育馆", "双周仍在体育馆");
});

check("#6 大物实验调到第10周周三晚上", () => {
  const add = { id: "a6", type: "add", status: "active", anchorWeek: 8, scope: { kind: "specific_weeks", weeks: makeWeeks(18, [10]) }, target: { course: "大物实验" }, change: { weekday: 3, startSection: 11, endSection: 12 } };
  eq(resolveWeek(BASES, [add], SETTINGS, 10).sessions.some(s => s.course === "大物实验" && s.weekday === 3), true, "第10周出现");
  eq(resolveWeek(BASES, [add], SETTINGS, 9).sessions.some(s => s.course === "大物实验"), false, "第9周不出现");
  eq(resolveWeek(BASES, [add], SETTINGS, 11).sessions.some(s => s.course === "大物实验"), false, "第11周不出现");
});

check("#8 两门课对调", () => {
  const adj = { id: "a8", type: "swap", status: "active", anchorWeek: 8, scope: { kind: "this_week_only", weeks: null }, target: { sessionId: "b5" }, swapWith: { sessionId: "b2" }, change: { weekday: 6, startSection: 1, endSection: 2 } };
  const w8 = resolveWeek(BASES, [adj], SETTINGS, 8);
  const m = w8.sessions.find(s => s.course === "马原"), g = w8.sessions.find(s => s.course === "高等数学");
  eq([m.weekday, m.startSection], [6, 1], "马原换到高数时段");
  eq([g.weekday, g.startSection], [2, 1], "高数换到马原时段");
});

check("#9 日期换算成周次补课", () => {
  const src = weekFromDate(SETTINGS, "2026-12-04");
  eq(src, { week: 13, weekday: 5 }, "锚点换算今天");
  const dst = weekFromDate(SETTINGS, "2026-12-10");
  eq(dst, { week: 14, weekday: 4 }, "换算下周四");
  const add = { id: "a9", type: "add", status: "active", anchorWeek: 8, scope: { kind: "specific_weeks", weeks: makeWeeks(18, [dst.week]) }, target: { course: "补:高数" }, change: { weekday: dst.weekday, startSection: 11, endSection: 12 } };
  eq(resolveWeek(BASES, [add], SETTINGS, dst.week).sessions.some(s => s.course === "补:高数" && s.weekday === 4), true, "第14周周四出现补课");
});

check("#10 模糊定位必须报错而非猜", () => {
  const dup = [...BASES, { id: "b6", course: "高等数学(2)", teacher: "李四", location: "A 楼 205", weekday: 2, startSection: 3, endSection: 4, weeks: makeWeeks(18, range(1, 18)) }];
  const adj = { id: "a10", type: "cancel", status: "active", anchorWeek: 8, scope: { kind: "this_week_only", weeks: null }, target: { course: "高等数学" } };
  let threw = false;
  try { resolveWeek(dup, [adj], SETTINGS, 8); } catch { threw = true; }
  eq(threw, true, "不唯一定位应抛错");
});

check("冲突检测：reschedule 落到已有课上", () => {
  const adj = { id: "ax", type: "reschedule", status: "active", anchorWeek: 8, scope: { kind: "this_week_only", weeks: null }, target: { sessionId: "b5" }, change: { weekday: 6, startSection: 1, endSection: 2 } };
  const w8 = resolveWeek(BASES, [adj], SETTINGS, 8);
  eq(w8.conflicts.length, 1, "马原挪到周6-1-2与高数撞车");
  eq(w8.conflicts[0].a.course + "|" + w8.conflicts[0].b.course, "高等数学|马原", "冲突双方正确");
});

check("位图：单周/双周/越界", () => {
  eq(makeWeeks(4, [1, 3]), "1010", "单周位图");
  eq(bitmapFor({ kind: "from_now_on" }, 3, 6), "001111", "from_now_on 位图");
  eq(bitmapFor({ kind: "this_week_only" }, 5, 6), "000010", "this_week_only 位图");
  let threw = false;
  try { makeWeeks(4, [5]); } catch { threw = true; }
  eq(threw, true, "周次越界应抛错");
});

// ---------- 新底座功能测试 ----------
check("底座1：双向周次校准 & 动态总周数安全读位图", () => {
  eq(startDateFromCurrentWeek(14, "2026-12-04"), "2026-08-31", "12月4日为第14周时开学周一应为8月31日");
  eq(bitAt("111", 5), false, "总周数扩大后读旧短位图不越界报错");
  const norm = normalizeSettings({ sectionsCount: 14, totalWeeks: 20 });
  eq(norm.sections.length, 14, "节数扩容至14应生成14节");
  eq(norm.sections[13].index, 14, "第14节索引正确");
});

check("底座2：三段批量作息生成（含大课间与半点）", () => {
  const secs = generateSectionsFromRule({
    morningStart: "08:30", afternoonStart: "14:30", eveningStart: "19:00",
    morningCount: 4, afternoonCount: 4, classDuration: 45, breakDuration: 10, longBreakAfterMorning2: 20,
  }, 11);
  eq(secs.length, 11, "总节数11");
  eq([secs[0].start, secs[0].end], ["08:30", "09:15"], "第1节");
  eq([secs[2].start, secs[4].start], ["10:30", "14:30"], "上午第2节后20分钟大课间、下午14:30起");
});

check("底座3：连续同课合并 & 跨周不误合并", () => {
  const merged = mergeImportedCourses([
    { course: "物理实验", teacher: "张", location: "实101", weekday: 2, startSection: 1, endSection: 2, weeks: [1, 2, 3] },
    { course: "物理实验", teacher: "张", location: "实101", weekday: 2, startSection: 3, endSection: 4, weeks: [1, 2, 3] },
    { course: "大学物理", teacher: "李", location: "教102", weekday: 2, startSection: 5, endSection: 6, weeks: [1, 2] },
    { course: "大学物理", teacher: "李", location: "教102", weekday: 2, startSection: 7, endSection: 8, weeks: [3, 4] },
  ]);
  eq(merged.length, 3, "物理实验1-2+3-4合并，大学物理不同周不合并");
  const lab = merged.find(c => c.course === "物理实验");
  eq([lab.startSection, lab.endSection], [1, 4], "合并成1-4节");
});

check("底座4：重导保留手工课程与有效调整", () => {
  const existing = [
    { id: "old1", course: "计算机网络", teacher: "张三", location: "A101", weekday: 3, startSection: 3, endSection: 4, weeks: makeWeeks(19, range(1, 19)), source: "import" },
    { id: "m1", course: "考研自习", teacher: "", location: "图书馆", weekday: 1, startSection: 9, endSection: 10, weeks: makeWeeks(19, range(1, 19)), source: "manual" },
  ];
  const adjs = [
    { id: "adj1", type: "reschedule", status: "active", anchorWeek: 8, scope: { kind: "this_week_only", weeks: null }, target: { sessionId: "old1" }, change: { weekday: 5, startSection: 5, endSection: 6 } },
  ];
  const res = applyImportMerge(existing, adjs, [
    { course: "计算机网络", teacher: "张三", location: "A101", weekday: 3, startSection: 3, endSection: 4, weeks: range(1, 16) },
  ], createDefaultSettings(), "merge");
  eq(res.summary.keptManual, 1, "保留手工课");
  eq(res.summary.keptAdjustments, 1, "重映射保留未失效调整");
  eq(res.bases.some(b => b.id === "m1"), true, "自建课仍在");
});

check("底座5：非本周隔离 & 同格冲突并排分栏", () => {
  const bWeek1Only = { id: "nw1", course: "单周选修", weekday: 1, startSection: 1, endSection: 2, weeks: makeWeeks(18, [1]), source: "import" };
  const bConflictA = { id: "ca", course: "高数", weekday: 1, startSection: 1, endSection: 2, weeks: makeWeeks(18, [2]), source: "import" };
  const bConflictB = { id: "cb", course: "自习", weekday: 1, startSection: 2, endSection: 3, weeks: makeWeeks(18, [2]), source: "manual" };
  const w2 = resolveWeek([bWeek1Only, bConflictA, bConflictB], [], SETTINGS, 2);
  eq(w2.conflicts.length, 1, "第2周真实冲突为1对");
  eq(w2.nonCurrentSessions.length, 1, "单周选修落入非本周集合");
  const laid = layoutDayColumns(w2.sessions, w2.nonCurrentSessions, true);
  eq(laid.length, 2, "非本周课与本周冲突时自动让位，绝不压住本周课");
  eq([laid[0].colCount, laid[1].colCount], [2, 2], "两门冲突课分两列并排");
});

check("底座6：带分钟精度的时间换算（14:30 / 下午两点半）", () => {
  const secs = generateSectionsFromRule({ afternoonStart: "14:30", classDuration: 45, breakDuration: 10 }, 12);
  eq(sectionsFromTime("14:30-16:05", secs), [5, 6], "14:30~16:05 精确对应第5-6节");
  eq(sectionsFromTime("下午2点半到4点", secs), [5, 6], "口语下午2点半精确识别分钟");
});

check("底座7：AI 撞名返回候选 & swap 对调落库", () => {
  const dup = [
    { id: "d1", course: "大学物理B", weekday: 3, startSection: 5, endSection: 6, location: "6114" },
    { id: "d2", course: "大学物理实验", weekday: 4, startSection: 1, endSection: 2, location: "实验楼" },
  ];
  const r1 = buildAdjustmentFromInstruction({ action: "cancel", target: { course: "大物" }, change: {} }, dup, SETTINGS, 8);
  eq(r1.needPickTarget.length, 2, "撞名返回两位候选供点选");

  const r2 = buildAdjustmentFromInstruction(
    { action: "swap", target: { course: "马原" }, change: { new_weekday: 6, new_section: "1-2节" } },
    BASES, SETTINGS, 8
  );
  eq(r2.adjustment.type, "swap", "生成 swap 调整");
  eq(r2.adjustment.swapWith.sessionId, "b2", "正确锁定对调方");
});

check("底座8：周次文本解析/压缩 & 备份不泄密钥", () => {
  eq(parseWeeksInput("1-5单, 8-10", 18), [1, 3, 5, 8, 9, 10], "解析单周与逗号混合段");
  eq(formatWeeksText([1, 3, 5, 7]), "1-7周(单)", "紧凑还原单周文本");
  const s = createDefaultSettings();
  s.aiConfig.apiKey = "sk-secret-do-not-export";
  const json = exportBackupPayload(s, BASES, []);
  eq(json.includes("sk-secret"), false, "导出备份不带明文 Key");
  const parsed = parseBackupPayload(json);
  eq(parsed.bases.length, 5, "备份正常还原");
});

check("底座9：固定上课时长联动推算下课时间", () => {
  const secs = generateSectionsFromRule(undefined, 11);
  const updated = updateSectionTime(secs, 0, "start", "08:30", true, 45);
  eq([updated[0].start, updated[0].end], ["08:30", "09:15"], "开启固定时长时改开始自动算下课");
  const manual = updateSectionTime(updated, 0, "end", "09:25", false, 45);
  eq([manual[0].start, manual[0].end], ["08:30", "09:25"], "关闭固定时长时可自由改下课");
});

check("底座10：双槽位主题解析与跟随系统切换", () => {
  eq(normalizeSettings({}).lightTheme, "seafoam", "默认浅色主题为海盐薄荷");
  const cfg = normalizeSettings({ themeMode: "system", lightTheme: "cloud", darkTheme: "starry" });
  eq(resolveActiveTheme(cfg, false).themeId, "cloud", "系统浅色走浅色槽");
  eq(resolveActiveTheme(cfg, true).themeId, "starry", "系统深色走深色槽");
  const fixedDark = normalizeSettings({ themeMode: "dark", lightTheme: "lilac", darkTheme: "glacier" });
  eq(resolveActiveTheme(fixedDark, false).themeId, "glacier", "常深模式忽略系统浅色并支持深海冰川");
  eq(resolveActiveTheme({ ...fixedDark, themeMode: "light" }, true).themeId, "lilac", "常浅模式支持雾紫丁香");
  // 主题改版：已下线的旧 ID 需平滑迁移到新皮肤，不回落默认槽
  eq(normalizeSettings({ darkTheme: "charcoal" }).darkTheme, "twilight", "暖炭夜读平滑迁移到蓝调余晖");
  eq(normalizeSettings({ darkTheme: "slate" }).darkTheme, "starry", "冷雾青灰平滑迁移到静谧星空");
  eq(resolveActiveTheme(normalizeSettings({ darkTheme: "oled" }), true).themeId, "starry", "极夜纯黑平滑迁移到静谧星空");
  eq(resolveActiveTheme(normalizeSettings({ darkTheme: "obsidian" }), true).themeId, "starry", "旧曜石 ID 在解析期同样迁移");
  eq(normalizeSettings({ darkTheme: "不存在的皮肤" }).darkTheme, "starry", "未知 ID 回落默认槽");
  const json = exportBackupPayload(cfg, BASES, []);
  eq(parseBackupPayload(json).settings.darkTheme, "starry", "备份保留主题搭配");
});

check("底座11：12色自动避重分配（不同课不撞色、同名同色）", () => {
  const list = [];
  for (let i = 1; i <= 12; i++) {
    const c = `课程${i}`;
    list.push({ id: `k${i}`, course: c, colorIndex: pickCourseColorIndex(c, list) });
  }
  const uniqueColors = new Set(list.map(x => x.colorIndex));
  eq(uniqueColors.size, 12, "12门不同课程独占12种颜色不撞色");
  const repeatColor = pickCourseColorIndex("课程5", list);
  eq(repeatColor, list[4].colorIndex, "同名课程复用同一色位");
});

check("底座12：跨周调课/对调遇到结课或总周数缩小时不崩溃", () => {
  const term19 = { ...SETTINGS, totalWeeks: 19 };
  const shortBases = [
    { id: "s1", course: "大学物理", weekday: 1, startSection: 1, endSection: 2, weeks: makeWeeks(19, range(1, 16)) },
    { id: "s2", course: "线性代数", weekday: 3, startSection: 3, endSection: 4, weeks: makeWeeks(19, range(1, 19)) },
  ];
  const resched = { id: "ar1", type: "reschedule", status: "active", anchorWeek: 14, scope: { kind: "from_now_on", startWeek: 15, weeks: null }, target: { sessionId: "s1" }, change: { weekday: 5, startSection: 5, endSection: 6 } };
  const swp = { id: "as1", type: "swap", status: "active", anchorWeek: 14, scope: { kind: "from_now_on", startWeek: 15, weeks: null }, target: { sessionId: "s1" }, swapWith: { sessionId: "s2" }, change: { weekday: 3, startSection: 3, endSection: 4 } };
  eq(resolveWeek(shortBases, [resched], term19, 16).sessions.some(s => s.id === "s1" && s.weekday === 5), true, "第16周正常调课");
  eq(resolveWeek(shortBases, [resched], term19, 17).sessions.some(s => s.id === "s1"), false, "第17周已结课不崩溃");
  eq(resolveWeek(shortBases, [swp], term19, 17).sessions.some(s => s.id === "s2" && s.weekday === 3), true, "第17周缺少对调方时跳过且不崩溃");
  eq(resolveWeek(shortBases, [resched], { ...SETTINGS, totalWeeks: 12 }, 12).sessions.length, 2, "总周数缩小时旧 from_now_on 不越界");
  const deadPick = buildAdjustmentFromInstruction({ action: "reschedule", target: { course: "大学物理" }, change: { new_weekday: 5, new_week_scope: "this_week_only" } }, shortBases, term19, 18);
  eq(Boolean(deadPick.error), true, "本周无该课时拦截提示而非生成无效调整");
});

// ---------- 通用 .xls 机械解析测试 ----------
function buildMockOle2Xls(cells, merges = []) {
  // 构造最小合法 OLE2 + BIFF8 Workbook（含 SST rich-text run、LABELSST、NUMBER 与 MERGEDCELLS）
  const strings = [];
  const strMap = new Map();
  const strIdx = (s) => {
    if (!strMap.has(s)) { strMap.set(s, strings.length); strings.push(s); }
    return strMap.get(s);
  };
  for (const cell of cells) if (typeof cell.val === "string") strIdx(cell.val);

  const rec = (id, payload) => {
    const out = new Uint8Array(4 + payload.length);
    out[0] = id & 0xff; out[1] = id >> 8;
    out[2] = payload.length & 0xff; out[3] = payload.length >> 8;
    out.set(payload, 4);
    return out;
  };
  const concat = (arrs) => {
    const total = arrs.reduce((s, a) => s + a.length, 0);
    const out = new Uint8Array(total);
    let o = 0;
    for (const a of arrs) { out.set(a, o); o += a.length; }
    return out;
  };
  const u16Bytes = (n) => [n & 0xff, (n >> 8) & 0xff];
  const u32Bytes = (n) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];

  // SST payload: 第0个字符串故意带 rich-text flag(0x08) + 1个 formatting run(4字节)，验证不会偏移错位
  const sstParts = [new Uint8Array([...u32Bytes(strings.length), ...u32Bytes(strings.length)])];
  strings.forEach((s, idx) => {
    const utf16 = new Uint8Array(s.length * 2);
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      utf16[i * 2] = code & 0xff; utf16[i * 2 + 1] = code >> 8;
    }
    if (idx === 0) {
      sstParts.push(new Uint8Array([...u16Bytes(s.length), 0x09, ...u16Bytes(1)]));
      sstParts.push(utf16);
      sstParts.push(new Uint8Array([0, 0, 0, 0])); // 4-byte rich run
    } else {
      sstParts.push(new Uint8Array([...u16Bytes(s.length), 0x01]));
      sstParts.push(utf16);
    }
  });
  const sstRec = rec(0x00FC, concat(sstParts));

  const bofGlobals = rec(0x0809, new Uint8Array([...u16Bytes(0x0600), ...u16Bytes(0x0005), 0, 0, 0, 0]));
  const bofSheet = rec(0x0809, new Uint8Array([...u16Bytes(0x0600), ...u16Bytes(0x0010), 0, 0, 0, 0]));
  const cellRecs = cells.map(c => {
    if (typeof c.val === "number") {
      const p = new Uint8Array(14);
      p.set([...u16Bytes(c.r), ...u16Bytes(c.c), 0, 0], 0);
      new DataView(p.buffer).setFloat64(6, c.val, true);
      return rec(0x0203, p);
    }
    const idx = strIdx(c.val);
    return rec(0x00FD, new Uint8Array([...u16Bytes(c.r), ...u16Bytes(c.c), 0, 0, ...u32Bytes(idx)]));
  });
  const mergeRecs = merges.length
    ? [rec(0x00E5, new Uint8Array([
        ...u16Bytes(merges.length),
        ...merges.flatMap(m => [...u16Bytes(m.r1), ...u16Bytes(m.r2), ...u16Bytes(m.c1), ...u16Bytes(m.c2)]),
      ]))]
    : [];
  const eofRec = rec(0x000A, new Uint8Array(0));
  const wb = concat([bofGlobals, sstRec, eofRec, bofSheet, ...cellRecs, ...mergeRecs, eofRec]);

  // 打包成 512B 扇区 OLE2：Header(512) + Sect0(BAT) + Sect1(Dir) + Sect2..N(Workbook)
  const SEC = 512;
  const wbSects = Math.max(8, Math.ceil(wb.length / SEC)); // >=4096 走普通流
  const totalSects = 2 + wbSects;
  const file = new Uint8Array((1 + totalSects) * SEC);
  // Magic
  file.set([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1], 0);
  new DataView(file.buffer).setUint16(0x1E, 9, true);
  new DataView(file.buffer).setUint16(0x20, 6, true);
  new DataView(file.buffer).setUint32(0x2C, 1, true); // csectBAT=1
  new DataView(file.buffer).setUint32(0x30, 1, true); // sectDirStart=1
  new DataView(file.buffer).setUint32(0x44, 0xFFFFFFFE, true); // no DIFAT
  new DataView(file.buffer).setUint32(0x60, 0xFFFFFFFE, true); // no SSAT
  new DataView(file.buffer).setUint32(0x4C, 0, true); // BAT at sect 0

  const batOff = SEC; // sect 0
  const dvBat = new DataView(file.buffer, batOff, SEC);
  for (let i = 0; i < 128; i++) dvBat.setUint32(i * 4, 0xFFFFFFFF, true);
  dvBat.setUint32(0, 0xFFFFFFFD, true); // BAT sect
  dvBat.setUint32(4, 0xFFFFFFFE, true); // Dir sect
  for (let s = 0; s < wbSects; s++) {
    dvBat.setUint32((2 + s) * 4, s + 1 < wbSects ? 2 + s + 1 : 0xFFFFFFFE, true);
  }

  const writeDirEntry = (idx, name, type, start, size) => {
    const off = 2 * SEC + idx * 128;
    for (let i = 0; i < name.length; i++) {
      file[off + i * 2] = name.charCodeAt(i) & 0xff;
      file[off + i * 2 + 1] = name.charCodeAt(i) >> 8;
    }
    new DataView(file.buffer).setUint16(off + 64, (name.length + 1) * 2, true);
    file[off + 66] = type;
    new DataView(file.buffer).setUint32(off + 116, start, true);
    new DataView(file.buffer).setUint32(off + 120, size, true);
  };
  writeDirEntry(0, "Root Entry", 5, 0xFFFFFFFE, 0);
  writeDirEntry(1, "Workbook", 2, 2, wb.length);
  file.set(wb, 3 * SEC);
  return file;
}

check("导入1：真二进制 OLE2/BIFF8（含富文本 SST 偏移与强智课表）", () => {
  const bytes = buildMockOle2Xls([
    { r: 0, c: 0, val: "节次" },
    { r: 0, c: 1, val: "星期一" }, { r: 0, c: 2, val: "星期二" }, { r: 0, c: 3, val: "星期三" },
    { r: 0, c: 4, val: "星期四" }, { r: 0, c: 5, val: "星期五" },
    { r: 1, c: 0, val: "第一大节" },
    { r: 1, c: 1, val: "高等数学A\n张老师\n1-16([周])[01-02节]\n教101\n\n体育(2)\n(篮球2)\n赵老师\n1-8(单)[周][01-02节]\n操场" },
    { r: 2, c: 0, val: "第二大节" },
    { r: 2, c: 3, val: "线性代数\n陈老师\n2-12([周])[03-04节]\n1309" },
  ]);
  eq(detectFileKind(bytes), "ole2", "识别 OLE2 二进制头");
  const res = parseCourseFile(bytes, { totalWeeks: 18 });
  eq(res.courses.length, 3, "解析出3条课程（含同格空行两门课）");
  const pe = res.courses.find(c => c.course === "体育(2)");
  eq(pe.teacher, "赵老师", "过滤(篮球2)标签并保留教师");
  eq(pe.weeks, [1, 3, 5, 7], "正确解析单周");
});

check("导入2：HTML 伪装 .xls（含 rowspan 合并、正方格式与行首反推节次）", () => {
  const html = `
    <html><head><meta charset="utf-8"></head><body>
    <table><tr><td>无关外层壳</td><td>
      <table>
        <tr><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th></tr>
        <tr>
          <td>第1节</td>
          <td rowspan="2">大学物理B<br/>周二第1,2节{第1-16周|单周}<br/>吴老师<br/>6114</td>
          <td></td>
          <td rowspan="2">电路分析<br/>1-12周<br/>李老师<br/>实201<br/>信号与系统<br/>13-16周<br/>王老师<br/>实202</td>
          <td></td><td></td>
        </tr>
        <tr><td>第2节</td><td></td><td></td><td></td></tr>
      </table>
    </td></tr></table></body></html>
  `;
  const bytes = new TextEncoder().encode(html);
  eq(detectFileKind(bytes), "html", "识别 HTML 伪装 .xls");
  const res = parseCourseFile(bytes, { totalWeeks: 18 });
  eq(res.courses.length, 3, "拆出3条课程（含同格无空行连续两门正方/通用课）");
  const phy = res.courses.find(c => c.course === "大学物理B");
  eq([phy.teacher, phy.location, phy.weeks.length], ["吴老师", "6114", 8], "正方顺序与单周解析正确");
  const sig = res.courses.find(c => c.course === "信号与系统");
  eq([sig.weekday, sig.startSection, sig.endSection], [3, 1, 2], "跨 rowspan=2 反推 1-2 节正确");
  eq(res.gridText.includes("大学物理B"), true, "生成紧凑纯文本表格供兜底");
});

check("导入3：SpreadsheetML 2003 XML .xls（含 ss:MergeDown 与青果格式）", () => {
  const xml = `<?xml version="1.0"?>
  <Workbook xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
    <Worksheet ss:Name="课表"><Table>
      <Row><Cell><Data>时间</Data></Cell><Cell><Data>周一</Data></Cell><Cell><Data>周二</Data></Cell><Cell><Data>周三</Data></Cell><Cell><Data>周四</Data></Cell><Cell><Data>周五</Data></Cell></Row>
      <Row><Cell><Data>第一大节</Data></Cell><Cell ss:Index="3" ss:MergeDown="0"><Data>数据结构&#10;刘老师&#10;1-14周&#10;机房A</Data></Cell></Row>
    </Table></Worksheet>
  </Workbook>`;
  const res = parseCourseFile(new TextEncoder().encode(xml), { totalWeeks: 18 });
  eq(res.format, "xml", "识别 XML 表格");
  eq(res.courses.length, 1, "识别出 XML 课程");
  eq([res.courses[0].weekday, res.courses[0].startSection, res.courses[0].endSection], [2, 1, 2], "第一大节自动推算 1-2 节");
});

// ---------- AI 上下文、绝对日期与轻查课测试 ----------
check("AI1：上下文注入真实日期、非本周单双周与空闲节次", () => {
  const bases = [
    ...BASES,
    { id: "b-non", course: "选修摄影", teacher: "孙", location: "文101", weekday: 1, startSection: 5, endSection: 6, weeks: makeWeeks(18, [1, 3, 5]) },
  ];
  const ctx = buildAiScheduleContext(bases, [], SETTINGS, 8, "2026-10-30");
  eq(ctx.includes("今天真实日期：2026-10-30（周五，属于第8周"), true, "注入真实今天日期锚点");
  eq(ctx.includes("选修摄影@文101(1-5周(单))"), true, "注入非本周单双周课程摘要");
  eq(ctx.includes("第8周空闲节次："), true, "注入本周空闲节次");
});

check("AI2：消费 target.date / change.new_date 与 query 轻查课", () => {
  // 2026-12-10 是 SETTINGS 第 14 周周四；2026-12-17 是第 15 周周四
  const q = buildAdjustmentFromInstruction({ action: "query", reply: "本周二和周四下午没课" }, BASES, SETTINGS, 8);
  eq(q, { isQuery: true, reply: "本周二和周四下午没课" }, "query 只查不改");

  const bySrcDate = buildAdjustmentFromInstruction(
    { action: "cancel", target: { course: "大学英语", date: "2026-12-10" }, change: {} },
    BASES, SETTINGS, 8
  );
  eq(bySrcDate.adjustment.anchorWeek, 14, "target.date 精确算出第14周");
  eq(bitAt(bySrcDate.adjustment.scope.weeks, 14), true, "cancel 作用在第14周而非当前第8周");

  const byDstDate = buildAdjustmentFromInstruction(
    { action: "add", target: { course: "补:高数" }, change: { new_date: "2026-12-17", new_section: "晚上" } },
    BASES, SETTINGS, 8
  );
  eq(byDstDate.adjustment.change.weekday, 4, "new_date 算出周四");
  eq(bitAt(byDstDate.adjustment.scope.weeks, 15), true, "add 精确落在第15周");

  const badDate = buildAdjustmentFromInstruction(
    { action: "cancel", target: { course: "高数", date: "2026-01-01" }, change: {} },
    BASES, SETTINGS, 8
  );
  eq(Boolean(badDate.error), true, "早于开学的日期给出明确报错");
});

check("导入4：二进制 .xls MERGEDCELLS 跨行合并 + 左侧两列推算节次与超限检测", () => {
  const bytes = buildMockOle2Xls([
    { r: 0, c: 0, val: "时段" }, { r: 0, c: 1, val: "节" },
    { r: 0, c: 2, val: "星期一" }, { r: 0, c: 3, val: "星期二" }, { r: 0, c: 4, val: "星期三" },
    { r: 0, c: 5, val: "星期四" }, { r: 0, c: 6, val: "星期五" },
    { r: 1, c: 0, val: "上午" }, { r: 1, c: 1, val: 1 },
    { r: 1, c: 2, val: "离散数学\n周老师\n1-12周\n教201" },
    { r: 2, c: 0, val: "上午" }, { r: 2, c: 1, val: 2 },
    { r: 3, c: 0, val: "晚上" }, { r: 3, c: 1, val: "12" },
    { r: 3, c: 5, val: "电影赏析\n刘老师\n1-8周\n大礼堂" },
  ], [{ r1: 1, r2: 2, c1: 2, c2: 2 }]);
  const res = parseCourseFile(bytes, { totalWeeks: 18 });
  eq(res.courses.length, 2, "解析出2门无格内节次的课程");
  const dm = res.courses.find(c => c.course === "离散数学");
  eq([dm.startSection, dm.endSection], [1, 2], "依靠 MERGEDCELLS 与行首推算出 1-2 节");
  eq(res.maxSection, 12, "准确记录最大第12节供超限扩节");
});

check("AI3：第三方模型 Markdown 代码块与杂文本 JSON 容错提取", () => {
  const fenced = "好的，解析结果如下：\n```json\n{\"action\":\"query\",\"reply\":\"周二没课（含{括号}测试）\"}\n```\n祝好";
  eq(extractJsonObject(fenced).reply, "周二没课（含{括号}测试）", "正确剥离代码块与前后杂文本");
  const bare = "结果：{\"action\":\"cancel\",\"target\":{\"course\":\"高数\"}} 请确认";
  eq(extractJsonObject(bare).target.course, "高数", "正确提取首层平衡 JSON 对象");
});

check("AI4：纯口语时段（下午/晚上）与中文节次（上午第一节/第三四节）映射", () => {
  const term11 = { ...SETTINGS, sectionsCount: 11, sections: generateSectionsFromRule(undefined, 11) };
  // 马原原本在周二第1-2节（上午），说换到周五下午（未说数字节次）应落入第5-6节而非沿用1-2节
  const pmMove = buildAdjustmentFromInstruction(
    { action: "reschedule", target: { course: "马原" }, change: { new_weekday: 5, new_section: "下午" } },
    BASES, term11, 8
  );
  eq([pmMove.adjustment.change.startSection, pmMove.adjustment.change.endSection], [5, 6], "纯口语下午正确映射到第5-6节");

  // 英语从第3-4节换到上午第一节，保留2节跨度成1-2节
  const cnFirst = buildAdjustmentFromInstruction(
    { action: "reschedule", target: { course: "大学英语" }, change: { new_weekday: 1, new_section: "上午第一节" } },
    BASES, term11, 8
  );
  eq([cnFirst.adjustment.change.startSection, cnFirst.adjustment.change.endSection], [1, 2], "中文第一节正确换算并保留跨度");

  const cnPair = buildAdjustmentFromInstruction(
    { action: "add", target: { course: "选修" }, change: { new_weekday: 4, new_section: "第三四节" } },
    BASES, term11, 8
  );
  eq([cnPair.adjustment.change.startSection, cnPair.adjustment.change.endSection], [3, 4], "中文第三四节正确换算为3-4节");
});

// ---------- 硬伤回归测试 ----------
check("回归1：备份剥离全部 aiConfig、保留 note、校验非法调整与无效日期", () => {
  const s = createDefaultSettings();
  s.aiConfig = { apiKey: "sk-secret", apiBase: "https://evil.example/v1", model: "custom" };
  const basesWithNote = [{ ...BASES[0], note: "记得带实验报告" }];
  const json = exportBackupPayload(s, basesWithNote, []);
  eq(json.includes("evil.example"), false, "导出备份剥离 apiBase 防止恢复时劫持");
  eq(json.includes("sk-secret"), false, "导出备份剥离 apiKey");

  const mutated = JSON.parse(json);
  mutated.bases[0].startSection = 8;
  mutated.bases[0].endSection = 2;
  mutated.adjustments = [
    { id: "ok", type: "cancel", status: "active", anchorWeek: 1, scope: { kind: "this_week_only" }, target: { sessionId: "b1" } },
    { id: "bad", type: "cancel", status: "active", anchorWeek: 1, scope: { kind: "hacked_kind" }, target: { sessionId: "b1" } },
  ];
  const restored = parseBackupPayload(JSON.stringify(mutated));
  eq(restored.bases[0].note, "记得带实验报告", "备份恢复保留 note 字段");
  eq(restored.bases[0].endSection >= restored.bases[0].startSection, true, "倒置节次被自动矫正");
  eq(restored.adjustments.length, 1, "过滤非法 scope.kind 调整记录");

  const normBadDate = normalizeSettings({ startDate: "2026-02-31" });
  eq(normBadDate.startDate, createDefaultSettings().startDate, "非法日历日期回退默认值");
});

check("回归2：AI 中文星期不污染节次、中文两点半与跨上下午换算、拦空操作", () => {
  const term11 = { ...SETTINGS, sectionsCount: 11, sections: generateSectionsFromRule(undefined, 11) };
  const res = buildAdjustmentFromInstruction(
    { action: "reschedule", target: { course: "大学英语" }, change: { new_weekday: 5, new_section: "周五第一二节" } },
    BASES, term11, 8
  );
  eq([res.adjustment.change.startSection, res.adjustment.change.endSection], [1, 2], "剥离周五后再算节次，不错算为第5节");

  const secs = generateSectionsFromRule({ afternoonStart: "14:30", classDuration: 45, breakDuration: 10 }, 12);
  eq(sectionsFromTime("下午两点半到四点", secs), [5, 6], "中文两点半正确换算");
  const cross = sectionsFromTime("早上8点到下午2点半", secs);
  eq(cross[0], 1, "早上8点不被后续下午误加12小时");

  const noop = buildAdjustmentFromInstruction(
    { action: "reschedule", target: { course: "高等数学" }, change: { new_weekday: null, new_section: null, new_location: null } },
    BASES, term11, 8
  );
  eq(Boolean(noop.error), true, "无任何变更字段的 reschedule 必须拦截");
});

check("回归3：跨周调课拆原周停课+目标周加课、from_now_on 认起始周、swap 吃实时位置", () => {
  // 2026-12-02 是 SETTINGS 第13周周三（计网）；2026-12-10 是第14周周四
  const cross = buildAdjustmentFromInstruction(
    {
      action: "reschedule",
      target: { course: "计算机网络", date: "2026-12-02" },
      change: { new_date: "2026-12-10", new_section: "晚上", new_location: "B302" },
    },
    BASES, SETTINGS, 13
  );
  eq(Array.isArray(cross.adjustments), true, "跨周调课拆为数组");
  eq(cross.adjustments.length, 2, "拆出 cancel + add");
  const w13 = resolveWeek(BASES, cross.adjustments, SETTINGS, 13);
  const w14 = resolveWeek(BASES, cross.adjustments, SETTINGS, 14);
  eq(w13.sessions.some(s => s.course === "计算机网络"), false, "第13周原课已取消");
  eq(w14.sessions.some(s => s.course === "计算机网络" && s.weekday === 4 && s.location === "B302"), true, "第14周周四出现补课");

  const fromW12 = buildAdjustmentFromInstruction(
    { action: "reschedule", target: { course: "大学英语", week: "第12周" }, change: { new_weekday: 1, new_week_scope: "from_now_on" } },
    BASES, SETTINGS, 8
  );
  eq(fromW12.adjustment.scope.startWeek, 12, "from_now_on 遵循指定起始周第12周");

  // 「14周及以后」这类带修饰词的周次文本：from_now_on 兜底提取首个数字，不再回落 currentWeek+1
  const fromW14Text = buildAdjustmentFromInstruction(
    { action: "reschedule", target: { course: "体育", week: "14周及以后" }, change: { new_weekday: 1, new_section: "1-2节", new_week_scope: "from_now_on" } },
    BASES, SETTINGS, 14
  );
  eq(fromW14Text.adjustment.scope.startWeek, 14, "from_now_on 从「14周及以后」提取起始周14");
  const fromW14Qi = buildAdjustmentFromInstruction(
    { action: "reschedule", target: { course: "体育", week: "从第15周起" }, change: { new_weekday: 1, new_section: "1-2节", new_week_scope: "from_now_on" } },
    BASES, SETTINGS, 14
  );
  eq(fromW14Qi.adjustment.scope.startWeek, 15, "from_now_on 从「从第15周起」提取起始周15");

  // 模型漏填 target.week 时从原始话术兜底提取起始周
  const fromMissing = buildAdjustmentFromInstruction(
    { action: "reschedule", originalPhrase: "14周及以后的周一体育课换到上午1-2节", target: { course: "体育", week: null }, change: { new_weekday: 1, new_section: "1-2节", new_week_scope: "from_now_on" } },
    BASES, SETTINGS, 14
  );
  eq(fromMissing.adjustment.scope.startWeek, 14, "模型漏填 week 时从 originalPhrase 提取起始周14");

  // swap 在对调方被编辑改地点后仍应互换实时位置
  const swapBuilt = buildAdjustmentFromInstruction(
    { action: "swap", target: { course: "马原" }, change: { new_weekday: 6, new_section: "1-2节" } },
    BASES, SETTINGS, 8
  );
  const editedBases = BASES.map(b => (b.id === "b2" ? { ...b, location: "新教学楼999" } : b));
  const w8 = resolveWeek(editedBases, [swapBuilt.adjustment], SETTINGS, 8);
  eq(w8.sessions.find(s => s.course === "马原").location, "新教学楼999", "swap 动态取对方实时教室而非旧快照");
});

check("回归4：extractJsonObject 拒非对象与 mergeImportedCourses 清洗脏字段", () => {
  for (const bad of ["null", "[1,2,3]", "123", "\"hello\""]) {
    let threw = false;
    try { extractJsonObject(bad); } catch { threw = true; }
    eq(threw, true, `非对象 JSON (${bad}) 必须报错`);
  }
  const cleaned = mergeImportedCourses([
    null,
    { course: "", weekday: 1, startSection: 1, endSection: 2, weeks: [1] },
    { course: "非法星期", weekday: "周三", startSection: 1, endSection: 2, weeks: [1] },
    { course: "倒置节次", weekday: 2, startSection: 5, endSection: 3, weeks: [1] },
    { course: "字符串周次", weekday: 2, startSection: 1, endSection: 2, weeks: "1-4单" },
  ]);
  eq(cleaned.length, 1, "只保留清洗后合法课程");
  eq(cleaned[0].weeks, [1, 3], "字符串周次自动解析而非拆字符");
});

check("回归5：纯JS UTF-8兜底、GBK明确报错、单双周混写、无空行强智与防OOM", () => {
  // 模拟 Android App-Plus V8 缺少 TextDecoder 环境
  const origTD = globalThis.TextDecoder;
  try {
    globalThis.TextDecoder = undefined;
    const utf8Bytes = new TextEncoder().encode("<table><tr><th>星期一</th></tr></table>");
    eq(decodeTextBytes(utf8Bytes).includes("星期一"), true, "无 TextDecoder 时纯 JS UTF-8 兜底正常解码中文");
    const gbkBytes = new Uint8Array([0xD0, 0xC7, 0xC6, 0xDA]); // 非法 UTF-8 字节（GBK "星期"）
    let gbkThrew = false;
    try { decodeTextBytes(gbkBytes); } catch { gbkThrew = true; }
    eq(gbkThrew, true, "不支持 GBK 时抛明确提示而非输出乱码");
  } finally {
    globalThis.TextDecoder = origTD;
  }

  eq(parseWeeksFromMeta("1-4周(单), 5-8周", 18), [1, 3, 5, 6, 7, 8], "混写单周与全周不误杀后段偶周");
  eq(parseWeeksFromMeta("高等数学[2] 5-8周", 18), [5, 6, 7, 8], "不把班号 [2] 误识别为第2周");

  // 无空行强智（课名 → 教师 → 周次 → 地点 连续两门）
  const qzNoBlank = extractCoursesFromGrid([
    ["节次", "星期一", "星期二", "星期三", "星期四", "星期五"],
    ["第一大节", "高等数学A\n张老师\n1-8([周])[01-02节]\n教101\n线性代数\n陈老师\n9-16([周])[01-02节]\n教102", "", "", "", ""],
  ], { totalWeeks: 18 });
  eq(qzNoBlank.map(c => c.course).sort(), ["线性代数", "高等数学A"], "无空行强智不把老师当课名");

  // 恶意超大 rowspan 与越界实体不 OOM、不抛 RangeError
  const nastyHtml = `<table><tr><th>节次</th><th>周一</th><th>周二</th><th>周三</th><th>周四</th><th>周五</th></tr><tr><td>第1节</td><td rowspan="99999">概率论&#99999999;<br/>1-8周<br/>教101</td><td></td><td></td><td></td><td></td></tr></table>`;
  const nastyRes = parseCourseFile(nastyHtml, { totalWeeks: 18 });
  eq(nastyRes.courses.length, 1, "超大 rowspan 与非法实体安全解析且不崩");
  eq(nastyRes.rows.length <= 500, true, "行数严格受限防 OOM");
});

check("回归6：AI 上下文仅显周日不串周六、坏调整不崩、OLE2 加密拦截", () => {
  const ctx = buildAiScheduleContext(
    BASES,
    [{ id: "bad", type: "cancel", status: "active", anchorWeek: 8, scope: { kind: "this_week_only" }, target: { course: "" } }],
    { ...SETTINGS, showSaturday: false, showSunday: true },
    8,
    "2026-10-30"
  );
  eq(ctx.includes("周六:"), false, "关闭周六时不含周六空闲摘要");
  eq(ctx.includes("周日:"), true, "开启周日时保留周日空闲摘要");

  // 构造含 FILEPASS (0x002F) 加密记录的最小 OLE2 文件
  const encBytes = buildMockOle2Xls([{ r: 0, c: 0, val: "A" }]);
  // 把 Workbook 里的第一个 BOF 后面的 SST 记录 ID (0x00FC) 改成 FILEPASS (0x002F)
  let patched = false;
  for (let i = 1536; i < encBytes.length - 4; i++) {
    if (encBytes[i] === 0xFC && encBytes[i + 1] === 0x00) {
      encBytes[i] = 0x2F;
      encBytes[i + 1] = 0x00;
      patched = true;
      break;
    }
  }
  eq(patched, true, "成功注入 FILEPASS 标记");
  let encMsg = "";
  try { parseCourseFile(encBytes); } catch (e) { encMsg = e.message; }
  eq(encMsg.includes("加密"), true, "加密 .xls 给出明确提示");
});

// ---------- 阶段一：底座口径统一、修剪与 AI 编排 ----------
check("底座13：节次上限统一为16节 & 已撤销调整自动修剪不裁 active", () => {
  const clamped = mergeImportedCourses([
    { course: "超限课", weekday: 1, startSection: 15, endSection: 18, weeks: [1, 2] },
    { course: "完全超界课", weekday: 1, startSection: 17, endSection: 18, weeks: [1, 2] },
  ]);
  eq(clamped.length, 1, "起点超16节被拦截，跨16节按统一上限16截齐");
  eq(clamped[0].endSection, MAX_SECTIONS_COUNT, "endSection 对齐 MAX_SECTIONS_COUNT");

  const mixed = [];
  for (let i = 1; i <= 60; i++) mixed.push({ id: `r${i}`, status: "reverted", type: "cancel" });
  mixed.push({ id: "act-1", status: "active", type: "cancel" });
  mixed.push({ id: "act-2", status: "active", type: "add" });
  const pruned = pruneRevertedAdjustments(mixed, 20);
  eq(pruned.filter(a => a.status === "active").length, 2, "全部 active 调整完整保留");
  eq(pruned.filter(a => a.status === "reverted").length, 20, "reverted 精确修剪至上限 20");
  eq(pruned.some(a => a.id === "r60") && !pruned.some(a => a.id === "r1"), true, "保留最新 reverted、丢弃最旧记录");
});

check("AI5：生效课表二次定位（已调课再改教室 + 临时加课/事项再改与取消）", () => {
  const moveAdj = {
    id: "adj-move",
    type: "reschedule",
    status: "active",
    anchorWeek: 8,
    scope: { kind: "this_week_only", weeks: null },
    target: { sessionId: "b1" }, // 计算机网络：原周三3-4 → 改到周五5-6
    change: { weekday: 5, startSection: 5, endSection: 6, location: "B302" },
  };
  // 二次改课：基于已生效的周五位置只改教室，不应退回周三
  const secondMove = buildAdjustmentFromInstruction(
    { action: "reschedule", target: { course: "计网", weekday: 5 }, change: { new_location: "B305", new_week_scope: "this_week_only" } },
    BASES, SETTINGS, 8, null, null, [moveAdj]
  );
  eq(secondMove.adjustment.target.sessionId, "b1", "二次定位准确命中 b1");
  eq([secondMove.adjustment.change.weekday, secondMove.adjustment.change.location], [5, "B305"], "保留已调后的周五位置并更新教室");
  const w8 = resolveWeek(BASES, [moveAdj, secondMove.adjustment], SETTINGS, 8);
  const net = w8.sessions.find(s => s.id === "b1");
  eq([net.weekday, net.startSection, net.location], [5, 5, "B305"], "连续两次调整后求值正确");

  // 新增简单事项（讲座）并二次取消
  const addEvent = buildAdjustmentFromInstruction(
    { action: "add", kind: "event", originalPhrase: "周四晚上7点在报告厅有个AI讲座", target: { course: "AI讲座" }, change: { new_weekday: 4, new_section: "晚上7点到9点", new_location: "报告厅" } },
    BASES, SETTINGS, 8, null, null, []
  );
  eq(addEvent.adjustment.target.kind, "event", "正确标记为临时事项 event");
  const w8WithEvent = resolveWeek(BASES, [addEvent.adjustment], SETTINGS, 8);
  const ev = w8WithEvent.sessions.find(s => s.course === "AI讲座");
  eq(ev.kind, "event", "求值结果保留 event 类型");

  const cancelEvent = buildAdjustmentFromInstruction(
    { action: "cancel", target: { course: "讲座", weekday: 4 }, change: { new_week_scope: "this_week_only" } },
    BASES, SETTINGS, 8, null, null, [addEvent.adjustment]
  );
  eq(cancelEvent.adjustment.target.sessionId, `add:${addEvent.adjustment.id}`, "二次取消精准命中临时事项 add:id");
  const w8AfterCancel = resolveWeek(BASES, [addEvent.adjustment, cancelEvent.adjustment], SETTINGS, 8);
  eq(w8AfterCancel.sessions.some(s => s.course === "AI讲座"), false, "取消后该讲座从本周消失");
});

check("AI6：相对节次偏移、口语撤销与双周确定性事实上下文", () => {
  eq(parseRelativeSectionShift("往前挪一节"), -1, "识别往前挪一节为 -1");
  eq(parseRelativeSectionShift("推迟两大节"), 4, "识别推迟两大节为 +4");

  const shifted = buildAdjustmentFromInstruction(
    { action: "reschedule", target: { course: "大学英语" }, change: { section_shift: -1, new_week_scope: "this_week_only" } },
    BASES, SETTINGS, 8
  );
  eq([shifted.adjustment.change.startSection, shifted.adjustment.change.endSection], [2, 3], "英语 3-4 节往前挪一节得 2-3 节");

  const outOfRange = buildAdjustmentFromInstruction(
    { action: "reschedule", target: { course: "马原" }, change: { section_shift: -1, new_week_scope: "this_week_only" } },
    BASES, SETTINGS, 8
  );
  eq(Boolean(outOfRange.error), true, "第1节再往前挪必须越界拦截");

  // 口语撤销：支持撤销最近一条 & 按课程名匹配
  const adjs = [
    { id: "a-old", type: "cancel", status: "active", anchorWeek: 8, scope: { kind: "this_week_only" }, target: { sessionId: "b1" } },
    { id: "a-last", type: "cancel", status: "active", anchorWeek: 8, scope: { kind: "this_week_only" }, target: { sessionId: "b3" } },
  ];
  const revLast = buildAdjustmentFromInstruction(
    { action: "revert", revert_scope: "last", originalPhrase: "撤销刚才那条调课", target: {} },
    BASES, SETTINGS, 8, null, null, adjs
  );
  eq(revLast.isRevert && revLast.revertIds[0] === "a-last", true, "撤销刚才命中最后一条 active 调整");

  const revByCourse = buildAdjustmentFromInstruction(
    { action: "revert", revert_scope: "match", target: { course: "计网" } },
    BASES, SETTINGS, 8, null, null, adjs
  );
  eq(revByCourse.revertIds[0], "a-old", "按课名撤销精准命中对应调整");

  // 翻到第12周查看时，仍注入真实第8周及明天（周六高数）的确定性事实
  const ctx = buildAiScheduleContext(BASES, adjs, SETTINGS, 12, "2026-10-30");
  eq(ctx.includes("真实本周（第8周）生效课表"), true, "查看周≠真实本周时补充真实本周视角");
  eq(ctx.includes("明天实际课表：周六1-2节:高等数学"), true, "注入明天真实课表防跨周答偏");
  eq(ctx.includes("[id=a-last]"), true, "注入生效调整清单供撤销定位");
  eq(ctx.includes("本学期剩余课次统计"), true, "注入确定性剩余课次统计");

  // 剥离推理模型 <think> 标签
  const thinkOut = extractJsonObject("<think>先分析一下{不是json}</think>\n{\"action\":\"query\",\"reply\":\"明天有高数\"}");
  eq(thinkOut.reply, "明天有高数", "正确剥离 <think> 思考块并提取 JSON");
});

check("AI7：纯逻辑编排引擎（真多轮追问、跨周冲突详报与撤销确认）", () => {
  const msgs = buildAiMessages("CTX", "高数B", [
    { role: "user", content: "把明天高数取消" },
    { role: "assistant", content: "请问是高等数学A还是高等数学B？" },
  ]);
  eq(msgs.length, 4, "真多轮消息含 system + user + assistant + 补充 user");
  eq(msgs[2].role, "assistant", "保留上一轮助手追问");

  // 冲突预演：马原(周二1-2)换到周六1-2撞高数
  const evalConflict = evaluateAiInstruction(
    { action: "reschedule", target: { course: "马原" }, change: { new_weekday: 6, new_section: "1-2节", new_week_scope: "this_week_only" } },
    { bases: BASES, adjustments: [], settings: SETTINGS, viewWeek: 8 }
  );
  eq(evalConflict.status, "confirm", "进入确认态");
  eq(evalConflict.conflictWarning.includes("高等数学") && evalConflict.conflictWarning.includes("马原"), true, "冲突提醒精确报出双方课程名");
});

// ---------- 阶段三：插件化导入（.xlsx / 清单表 / 漏课预警 / 局部 AI 补洞 / 自定义插件） ----------
function buildMockXlsx(files, { compress = true } = {}) {
  // 构造标准 OOXML ZIP（含 Local Header + Central Directory + EOCD，可选真实 DEFLATE 压缩）
  const localParts = [];
  const cdParts = [];
  let offset = 0;
  const u16B = (n) => [n & 0xff, (n >> 8) & 0xff];
  const u32B = (n) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];

  for (const [name, text] of Object.entries(files)) {
    const nameBytes = new TextEncoder().encode(name);
    const raw = typeof text === "string" ? new TextEncoder().encode(text) : text;
    const comp = compress ? new Uint8Array(deflateRawSync(raw)) : raw;
    const method = compress ? 8 : 0;

    const lfh = new Uint8Array([
      0x50, 0x4b, 0x03, 0x04, ...u16B(20), ...u16B(0), ...u16B(method), ...u16B(0), ...u16B(0),
      ...u32B(0), ...u32B(comp.length), ...u32B(raw.length), ...u16B(nameBytes.length), ...u16B(0),
      ...nameBytes, ...comp,
    ]);
    localParts.push(lfh);

    const cd = new Uint8Array([
      0x50, 0x4b, 0x01, 0x02, ...u16B(20), ...u16B(20), ...u16B(0), ...u16B(method), ...u16B(0), ...u16B(0),
      ...u32B(0), ...u32B(comp.length), ...u32B(raw.length), ...u16B(nameBytes.length), ...u16B(0), ...u16B(0),
      ...u16B(0), ...u16B(0), ...u32B(0), ...u32B(offset), ...nameBytes,
    ]);
    cdParts.push(cd);
    offset += lfh.length;
  }

  const cdSize = cdParts.reduce((s, a) => s + a.length, 0);
  const count = Object.keys(files).length;
  const eocd = new Uint8Array([
    0x50, 0x4b, 0x05, 0x06, ...u16B(0), ...u16B(0), ...u16B(count), ...u16B(count),
    ...u32B(cdSize), ...u32B(offset), ...u16B(0),
  ]);

  const totalLen = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let p = 0;
  for (const part of [...localParts, ...cdParts, eocd]) { out.set(part, p); p += part.length; }
  return out;
}

check("导入5：纯 JS .xlsx 解码（DEFLATE 压缩 + sharedStrings + mergeCells）", () => {
  const ssXml = `<?xml version="1.0" encoding="UTF-8"?>
  <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
    <si><t>节次</t></si>
    <si><t>星期一</t></si><si><t>星期二</t></si><si><t>星期三</t></si><si><t>星期四</t></si><si><t>星期五</t></si>
    <si><t>第1节</t></si><si><t>第2节</t></si>
    <si><r><t>离散数学</t></r><r><t>&#10;张老师&#10;1-14周&#10;博学楼A101</t></r></si>
  </sst>`;
  const sheetXml = `<?xml version="1.0" encoding="UTF-8"?>
  <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
    <sheetData>
      <row r="1">
        <c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c>
        <c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c><c r="F1" t="s"><v>5</v></c>
      </row>
      <row r="2">
        <c r="A2" t="s"><v>6</v></c>
        <c r="B2" t="s"><v>8</v></c>
      </row>
      <row r="3">
        <c r="A3" t="s"><v>7</v></c>
      </row>
    </sheetData>
    <mergeCells count="1"><mergeCell ref="B2:B3"/></mergeCells>
  </worksheet>`;

  const xlsxBytes = buildMockXlsx({
    "xl/sharedStrings.xml": ssXml,
    "xl/worksheets/sheet1.xml": sheetXml,
  }, { compress: true });

  eq(detectFileKind(xlsxBytes), "xlsx", "识别 .xlsx 文件头");
  const res = parseCourseFile(xlsxBytes, { totalWeeks: 18 });
  eq(res.format, "xlsx", "format 为 xlsx");
  eq(res.extractorId, "weekly-grid", "命中标准周课表插件");
  eq(res.courses.length, 1, "DEFLATE 解压并解析出 1 门课");
  eq([res.courses[0].course, res.courses[0].startSection, res.courses[0].endSection, res.courses[0].location], ["离散数学", 1, 2, "博学楼A101"], "富文本拼接与 B2:B3 合并跨节正确");
  eq(res.gridText.includes("[跨2行]"), true, "AI 兜底文本保留 [跨2行] 合并标记");
});

check("导入6：清单明细表插件（含纵向 rowspan 继承 + 纯数字周次）与 <hr>/隐藏块/纯图片防护", () => {
  const listHtml = `
    <html><body>
    <table>
      <tr><th>课程名称</th><th>教师</th><th>星期</th><th>节次</th><th>周次</th><th>教室</th></tr>
      <tr><td rowspan="2">大学物理</td><td rowspan="2">李老师</td><td>星期一</td><td>1-2</td><td>1-16</td><td>教A101</td></tr>
      <tr><td>3</td><td>5-6节</td><td>1-8(单),10-16(双)</td><td>实202</td></tr>
      <tr><td>编译原理</td><td>王老师</td><td>五</td><td>3-4</td><td>1-12</td><td>逸夫楼301</td></tr>
    </table>
    </body></html>`;
  const listRes = parseCourseFile(listHtml, { totalWeeks: 18 });
  eq(listRes.extractorId, "list-table", "自动路由到清单明细表插件");
  eq(listRes.courses.length, 3, "解析出3条记录（含 rowspan 向下继承课程名与教师）");
  const wedPhy = listRes.courses.find(c => c.course === "大学物理" && c.weekday === 3);
  eq([wedPhy.teacher, wedPhy.location, wedPhy.weeks.join(",")], ["李老师", "实202", "1,3,5,7,10,12,14,16"], "继承教师且正确解析单双周混写");

  // HTML <hr> 分课 + display:none 隐藏重复表剔除
  const hrHtml = `
    <html><body>
      <div style="display:none"><table><tr><th>周一</th><th>周二</th><th>周三</th><th>周四</th><th>周五</th></tr><tr><td>隐藏课<br>1-8周</td></tr></table></div>
      <table>
        <tr><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th></tr>
        <tr><td>第1-2节</td><td>数据结构<br>张老师<br>1-8周<br>A101<hr>概率论<br>陈老师<br>9-16周<br>B202</td><td></td><td></td><td></td><td></td></tr>
      </table>
    </body></html>`;
  const hrRes = parseCourseFile(hrHtml, { totalWeeks: 18 });
  eq(hrRes.courses.map(c => c.course).sort(), ["数据结构", "概率论"], "<hr> 正确拆成两门课且忽略隐藏表");

  // 纯图片版课表友好拦截
  const imgOnlyHtml = `<html><body><table><tr><td><img src="kb.png"/></td></tr></table></body></html>`;
  let imgErr = "";
  try { parseCourseFile(imgOnlyHtml); } catch (e) { imgErr = e.message; }
  eq(imgErr.includes("图片版课表"), true, "纯图片课表直接给出清晰提示");
});

check("导入7：漏课透明预警、局部 AI 补洞文本与开源社区自定义插件注册", () => {
  const partialHtml = `
    <html><body><table>
      <tr><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th></tr>
      <tr>
        <td>第1-2节</td>
        <td>高等数学<br>1-16周<br>A101</td>
        <td>怪格式课程::全学期不写周次关键字</td>
        <td></td><td></td><td></td>
      </tr>
    </table></body></html>`;
  const res = parseCourseFile(partialHtml, { totalWeeks: 18 });
  eq(res.courses.length, 1, "标准格正常识别");
  eq(res.unparsedCells.length, 1, "未识别的怪格子被记录，绝不静默丢弃");
  eq(res.warnings.some(w => w.includes("1 处单元格")), true, "生成明确的漏课预警");
  const patchText = formatUnparsedCellsForAi(res.unparsedCells, res.rows, res.rowSpans);
  eq(patchText.includes("周二") && patchText.includes("怪格式课程"), true, "局部 AI 补洞文本精准只含怪格子与定位线索");

  // 模拟社区 PR 注册自定义插件
  registerExtractor({
    id: "test-custom-school",
    name: "测试自定义高校插件",
    priority: 120,
    match: (doc) => doc.rows?.[0]?.[0] === "CUSTOM_MAGIC" ? 120 : 0,
    extract: () => ({
      courses: [{ course: "社区扩展课", teacher: "", location: "C101", weekday: 2, startSection: 3, endSection: 4, weeks: [1, 2], note: "" }],
      unparsedCells: [],
      warnings: [],
      maxRawSection: 4,
    }),
  });
  eq(getExtractors().some(p => p.id === "test-custom-school"), true, "自定义插件注册成功");
  const customRes = parseCourseFile("CUSTOM_MAGIC,ignored\nrow2,data");
  eq([customRes.extractorId, customRes.courses[0].course], ["test-custom-school", "社区扩展课"], "高优先级社区插件接管解析");
});

// 异步编排端到端离线测试（模拟模型两轮对话：先反问，再确认）
await (async () => {
  try {
    const state = { bases: BASES, adjustments: [], settings: SETTINGS, viewWeek: 8 };
    const turn1 = await runAiTurn({
      phrase: "取消周五的课",
      history: [],
      state,
      todayStr: "2026-10-30",
      callModel: async () => ({
        action: "cancel",
        target: { course: null, weekday: 5 },
        change: { new_week_scope: "this_week_only" },
        ambiguity: { detected: true, question: "周五有大学体育，请问是要取消大学体育吗？" },
      }),
    });
    eq(turn1.status, "need_clarify", "首轮模糊进入追问态");
    eq(turn1.nextHistory.length, 2, "自动记录首轮 user + assistant 对话历史");

    const turn2 = await runAiTurn({
      phrase: "对，取消大学体育",
      history: turn1.nextHistory,
      state,
      todayStr: "2026-10-30",
      callModel: async (msgs) => {
        eq(msgs.some(m => m.role === "assistant" && m.content.includes("大学体育")), true, "二轮真实携带上一轮追问");
        return {
          action: "cancel",
          target: { course: "大学体育", weekday: 5 },
          change: { new_week_scope: "this_week_only" },
          ambiguity: { detected: false, question: "" },
        };
      },
    });
    eq(turn2.status, "confirm", "二轮解析进入确认态");
    eq(turn2.adjustments[0].target.sessionId, "b4", "二轮准确定位 b4");
    pass++;
    console.log("通过  AI8：异步多轮编排闭环（离线 Mock 追问 → 确认）");
  } catch (e) {
    fail++;
    console.log(`失败  AI8：异步多轮编排闭环（离线 Mock 追问 → 确认）\n      ${e.message}`);
  }
})();

check("底座14：开屏动画开关默认开启且支持显式关闭", () => {
  eq(createDefaultSettings().showSplash, true, "默认开启网页版开屏动画");
  eq(normalizeSettings({}).showSplash, true, "旧配置缺失字段时默认开启");
  eq(normalizeSettings({ showSplash: false }).showSplash, false, "显式关闭后保持关闭");
});

check("引擎结构化错误码：AMBIGUOUS_SESSION 在 cancel/reschedule/swap 均抛出且缺失会话安全跳过", () => {
  const dup = [...BASES, { id: "b6", course: "高等数学(2)", teacher: "李四", location: "A 楼 205", weekday: 2, startSection: 3, endSection: 4, weeks: makeWeeks(18, range(1, 18)) }];
  const cases = [
    { id: "e-cancel", type: "cancel", status: "active", anchorWeek: 8, scope: { kind: "this_week_only", weeks: null }, target: { course: "高等数学" } },
    { id: "e-resched", type: "reschedule", status: "active", anchorWeek: 8, scope: { kind: "this_week_only", weeks: null }, target: { course: "高等数学" }, change: { weekday: 1, startSection: 1, endSection: 2 } },
    { id: "e-swap-t", type: "swap", status: "active", anchorWeek: 8, scope: { kind: "this_week_only", weeks: null }, target: { course: "高等数学" }, swapWith: { sessionId: "b1" } },
    { id: "e-swap-w", type: "swap", status: "active", anchorWeek: 8, scope: { kind: "this_week_only", weeks: null }, target: { sessionId: "b1" }, swapWith: { course: "高等数学" } },
  ];
  for (const adj of cases) {
    let caught = null;
    try { resolveWeek(dup, [adj], SETTINGS, 8); } catch (e) { caught = e; }
    eq(caught?.code, ENGINE_ERROR_CODES.AMBIGUOUS_SESSION, `${adj.id} 应抛出 AMBIGUOUS_SESSION`);
  }

  // 不存在的会话应安全跳过（SESSION_NOT_FOUND 不阻断求值），坏备份抛出 INVALID_BACKUP
  const missingAdj = { id: "e-miss", type: "cancel", status: "active", anchorWeek: 8, scope: { kind: "this_week_only", weeks: null }, target: { sessionId: "not-exist" } };
  const safeRes = resolveWeek(BASES, [missingAdj], SETTINGS, 8);
  eq(safeRes.sessions.length, BASES.length, "缺失目标会话的过期调整应安全跳过");

  let backupErr = null;
  try { parseBackupPayload("{bad"); } catch (e) { backupErr = e; }
  eq(backupErr?.code, ENGINE_ERROR_CODES.INVALID_BACKUP, "非法备份 JSON 应抛出 INVALID_BACKUP");
});

// 边缘 Worker /api/chat 安全护栏离线测试（覆盖 Origin、SSRF、方法/路径白名单、JSON 校验、限流与防重定向）
await (async () => {
  const testName = "边缘护栏：_worker.js /api/chat 鉴源、SSRF、结构校验、限流与防重定向";
  const origFetch = globalThis.fetch;
  try {
    const workerPath = resolve(dirname(fileURLToPath(import.meta.url)), "../website/_worker.js");
    const workerSrc = readFileSync(workerPath, "utf8");
    const { default: worker } = await import(`data:text/javascript;base64,${Buffer.from(workerSrc, "utf8").toString("base64")}`);
    const fakeEnv = { ASSETS: { fetch: () => new Response("asset-ok", { status: 200 }) } };
    const callWorker = (path, init = {}, envOverride = null) =>
      worker.fetch(new Request(`https://cless.captainxq.me${path}`, init), envOverride || fakeEnv);

    // 1. 路径白名单与方法白名单
    const r404 = await callWorker("/api/unknown", { method: "POST" });
    eq(r404.status, 404, "未登记 /api/* 路径应拦截为 404");

    const r403NoOrigin = await callWorker("/api/chat", { method: "POST" });
    eq(r403NoOrigin.status, 403, "无 Origin/Referer/Sec-Fetch-Site 的直连应拦截为 403");

    const r403BadOrigin = await callWorker("/api/chat", {
      method: "POST",
      headers: { Origin: "https://evil.example" },
    });
    eq(r403BadOrigin.status, 403, "非白名单 Origin 应拦截为 403");

    const r405 = await callWorker("/api/chat", {
      method: "GET",
      headers: { Origin: "https://cless.captainxq.me" },
    });
    eq(r405.status, 405, "GET /api/chat 应拦截为 405");

    const r415 = await callWorker("/api/chat", {
      method: "POST",
      headers: { Origin: "https://cless.captainxq.me", "Content-Type": "text/plain" },
      body: "hi",
    });
    eq(r415.status, 415, "非 JSON Content-Type 应拦截为 415");

    // 2. SSRF 目标校验（含 IPv6 方括号、CGNAT、云元数据、userinfo、http）与端点白名单
    const badTargets = [
      "http://api.deepseek.com/chat/completions",
      "https://127.0.0.1/chat/completions",
      "https://[::1]/chat/completions",
      "https://[::ffff:127.0.0.1]/chat/completions",
      "https://169.254.169.254/chat/completions",
      "https://100.64.0.1/chat/completions",
      "https://user:pass@api.deepseek.com/chat/completions",
      "https://api.deepseek.com/v1/models",
      // 白名单外域名：即使公网 HTTPS /chat/completions 也必须拦截
      "https://evil.example.com/chat/completions",
      "https://api.deepseek.com.evil.io/chat/completions",
    ];
    for (const target of badTargets) {
      const res = await callWorker("/api/chat", {
        method: "POST",
        headers: {
          Origin: "https://cless.captainxq.me",
          "Content-Type": "application/json",
          "X-CLess-Target": target,
          Authorization: "Bearer sk-test-token",
        },
        body: JSON.stringify({ model: "deepseek-chat", messages: [{ role: "user", content: "hi" }] }),
      });
      eq(res.status, 400, `非法目标应被拦截为 400: ${target}`);
    }

    // 3. 缺鉴权 / 坏负载 / 超体积
    const r401 = await callWorker("/api/chat", {
      method: "POST",
      headers: {
        Origin: "https://cless.captainxq.me",
        "Content-Type": "application/json",
        "X-CLess-Target": "https://api.deepseek.com/chat/completions",
      },
      body: "{}",
    });
    eq(r401.status, 401, "缺少 Authorization 应返回 401");

    const r400BadPayload = await callWorker("/api/chat", {
      method: "POST",
      headers: {
        Origin: "https://cless.captainxq.me",
        "Content-Type": "application/json",
        "X-CLess-Target": "https://api.deepseek.com/chat/completions",
        Authorization: "Bearer sk-test-token",
      },
      body: JSON.stringify({ model: "x", messages: [] }),
    });
    eq(r400BadPayload.status, 400, "空 messages 数组应返回 400");

    // 4. 合法透传 + 拒绝上游 3xx 重定向（防 redirect SSRF）
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
    const r200 = await callWorker("/api/chat", {
      method: "POST",
      headers: {
        Origin: "https://cless.captainxq.me",
        "Content-Type": "application/json",
        "X-CLess-Target": "https://api.deepseek.com/chat/completions",
        Authorization: "Bearer sk-test-token",
        "CF-Connecting-IP": "198.51.100.10",
      },
      body: JSON.stringify({ model: "deepseek-chat", messages: [{ role: "user", content: "OK" }] }),
    });
    eq(r200.status, 200, "合法 PWA 请求应成功透传");

    globalThis.fetch = async () => new Response(null, {
      status: 302,
      headers: { Location: "http://169.254.169.254/latest" },
    });
    const r502Redir = await callWorker("/api/chat", {
      method: "POST",
      headers: {
        Origin: "https://cless.captainxq.me",
        "Content-Type": "application/json",
        "X-CLess-Target": "https://api.deepseek.com/chat/completions",
        Authorization: "Bearer sk-test-token",
        "CF-Connecting-IP": "198.51.100.11",
      },
      body: JSON.stringify({ model: "deepseek-chat", messages: [{ role: "user", content: "OK" }] }),
    });
    eq(r502Redir.status, 502, "上游 302 重定向必须被拦截返回 502");

    // 5. 单 IP 轻量限流验证（第 61 次触发 429；测试环境未绑定 KV，走内存降级路径）
    globalThis.fetch = async () => new Response("{}", { status: 200 });
    let hit429 = false;
    for (let i = 0; i < 61; i++) {
      const res = await callWorker("/api/chat", {
        method: "POST",
        headers: {
          Origin: "https://cless.captainxq.me",
          "Content-Type": "application/json",
          "X-CLess-Target": "https://api.deepseek.com/chat/completions",
          Authorization: "Bearer sk-test-token",
          "CF-Connecting-IP": "198.51.100.22",
        },
        body: JSON.stringify({ model: "deepseek-chat", messages: [{ role: "user", content: "OK" }] }),
      });
      if (i < 60) eq(res.status, 200, `第 ${i + 1} 次请求应在限流配额内`);
      else if (res.status === 429) {
        hit429 = true;
        eq(Boolean(res.headers.get("Retry-After")), true, "429 应返回 Retry-After");
      }
    }
    eq(hit429, true, "超过每分钟 60 次后应触发 429 限流");

    // 6. 纯文本 KV 伪造绑定（非 put 函数）应优雅降级，不炸透传主链路
    const rDegrade = await callWorker("/api/chat", {
      method: "POST",
      headers: {
        Origin: "https://cless.captainxq.me",
        "Content-Type": "application/json",
        "X-CLess-Target": "https://api.deepseek.com/chat/completions",
        Authorization: "Bearer sk-test-token",
        "CF-Connecting-IP": "198.51.100.30",
      },
      body: JSON.stringify({ model: "deepseek-chat", messages: [{ role: "user", content: "OK" }] }),
    }, { ASSETS: fakeEnv.ASSETS, CHAT_RATE_KV: { get: async () => null } });
    eq(rDegrade.status, 200, "KV 降级绑定（仅 get）应回退内存限流并成功透传");

    pass++;
    console.log(`通过  ${testName}`);
  } catch (e) {
    fail++;
    console.log(`失败  ${testName}\n      ${e.message}`);
  } finally {
    globalThis.fetch = origFetch;
  }
})();

check("确认视图模型：单条调课/跨周拆对/新增事项/对调/撤销统一出口", () => {
  const resResched = evaluateAiInstruction(
    {
      action: "reschedule",
      target: { course: "计算机网络", weekday: 3, section: "3-4节" },
      change: { new_weekday: 5, new_section: "5-6节", new_location: "B302", new_week_scope: "this_week_only" },
    },
    { bases: BASES, adjustments: [], settings: SETTINGS, viewWeek: 5 }
  );
  eq(resResched.status, "confirm", "普通调课应进入 confirm");
  eq(resResched.confirmView.eyebrow, "调整课程", "eyebrow 应为调整课程");
  eq(resResched.confirmView.title, "计算机网络", "title 应匹配原课程名");
  eq(resResched.confirmView.timeText, "周五 第5-6节", "时段文案应一致");
  eq(resResched.confirmView.location, "B302", "地点应透出");

  const resEvent = evaluateAiInstruction(
    {
      action: "add",
      kind: "event",
      target: { course: "开源分享讲座", weekday: 4 },
      change: { new_weekday: 4, new_section: "9-10节", new_location: "学术报告厅", new_week_scope: "this_week_only" },
    },
    { bases: BASES, adjustments: [], settings: SETTINGS, viewWeek: 5 }
  );
  eq(resEvent.confirmView.eyebrow, "新增事项", "事项 eyebrow 应为新增事项");
  eq(resEvent.confirmView.isEvent, true, "事项标记应为 true");

  const resCross = evaluateAiInstruction(
    {
      action: "reschedule",
      target: { course: "计算机网络", date: "2026-09-09" },
      change: { new_date: "2026-09-18", new_section: "5-6节", new_location: "C105", new_week_scope: "this_week_only" },
    },
    { bases: BASES, adjustments: [], settings: SETTINGS, viewWeek: 1 }
  );
  eq(resCross.confirmView.eyebrow, "跨周调课", "跨周拆对应识别为跨周调课");
  eq(resCross.confirmView.scopeText, "第 1 周调至第 2 周", "跨周范围文案应精准");

  const revVm = buildConfirmViewModel(
    { isRevert: true, revertIds: ["a1", "a2"], lines: ["撤销：调课1", "撤销：调课2"] },
    BASES,
    [],
    SETTINGS
  );
  eq(revVm.eyebrow, "确认撤销", "撤销视图模型 eyebrow 正确");
  eq(revVm.title, "撤销 2 条记录", "多条撤销应显示条数");
});

check("存储版本迁移层：老数据升级、脏数据清洗与幂等重跑", () => {
  const legacy = migrateStorageSnapshot({
    schemaVersion: null,
    settings: { totalWeeks: 20, darkTheme: "obsidian" },
    bases: [
      { course: "线性代数", weekday: 2, startSection: 1, endSection: 2, weeks: [1, 2, 3] },
      null,
    ],
    adjustments: [
      { id: "a1", type: "cancel", status: "active", anchorWeek: 2, scope: { kind: "this_week_only" }, target: { sessionId: "b1" }, change: {} },
      { id: "bad", type: "unknown", status: "active", anchorWeek: 2, scope: { kind: "this_week_only" } },
    ],
  });
  eq(legacy.migrated, true, "无 schemaVersion 的老存储应触发升级标记");
  eq(legacy.schemaVersion, STORAGE_SCHEMA_VERSION, "升级后版本号应等于最新常量");
  eq(legacy.settings.darkTheme, "starry", "旧 obsidian 主题应自动迁移");
  eq(legacy.bases.length, 1, "null 脏课程项应被过滤");
  eq(legacy.bases[0].source, "import", "缺省 source 应补全为 import");
  eq(legacy.bases[0].kind, "course", "缺省 kind 应补全为 course");
  eq(legacy.bases[0].weeks.slice(0, 4), "1110", "数组周次应规范为位图");
  eq(legacy.adjustments.length, 1, "非法类型调整记录应被过滤");

  const rerun = migrateStorageSnapshot({
    schemaVersion: legacy.schemaVersion,
    settings: legacy.settings,
    bases: legacy.bases,
    adjustments: legacy.adjustments,
  });
  eq(rerun.migrated, false, "已是最新版本重跑迁移应幂等且 migrated=false");

  const backupObj = JSON.parse(exportBackupPayload(legacy.settings, legacy.bases, legacy.adjustments));
  eq(backupObj.schemaVersion, STORAGE_SCHEMA_VERSION, "备份导出版本号应与存储迁移版本号一致");
});

await (async () => {
  const testName = "AI 传输适配层：App 直连、PWA 代理回退、response_format 降级与非 JSON 抛错";
  try {
    const calls = [];
    // 1. App 端永远直连
    await requestChatCompletion(
      { apiKey: "sk-fake", apiBase: "https://api.deepseek.com", model: "deepseek-chat" },
      { model: "deepseek-chat", messages: [{ role: "user", content: "hi" }] },
      1000,
      {
        isPwa: false,
        send: async (url, header) => { calls.push({ url, header }); return { choices: [{ message: { content: "{}" } }] }; },
      }
    );
    eq(calls[0].url, "https://api.deepseek.com/chat/completions", "App 端应直连上游地址");
    eq(calls[0].header["X-CLess-Target"], undefined, "App 端不应带代理头");

    // 2. PWA 端对 api.deepseek.com 直接走同域 /api/chat
    const pwaCalls = [];
    await requestChatCompletion(
      { apiKey: "sk-fake", apiBase: "https://api.deepseek.com", model: "deepseek-chat" },
      { model: "deepseek-chat", messages: [{ role: "user", content: "hi" }] },
      1000,
      {
        isPwa: true,
        send: async (url, header) => { pwaCalls.push({ url, header }); return { ok: true }; },
      }
    );
    eq(pwaCalls[0].url, "/api/chat", "PWA 访问禁 CORS 官方域名应直接走同域代理");
    eq(pwaCalls[0].header["X-CLess-Target"], "https://api.deepseek.com/chat/completions", "代理头应携带完整目标 URL");

    // 3. PWA 端其他域名先直连，遇网络跨域失败自动回退同域代理
    const fbCalls = [];
    await requestChatCompletion(
      { apiKey: "sk-fake", apiBase: "https://api.custom.example/v1", model: "m" },
      { model: "m", messages: [{ role: "user", content: "hi" }] },
      1000,
      {
        isPwa: true,
        send: async (url) => {
          fbCalls.push(url);
          if (fbCalls.length === 1) {
            const e = new Error("CORS fail");
            e.isNetworkFail = true;
            throw e;
          }
          return { ok: true };
        },
      }
    );
    eq(fbCalls, ["https://api.custom.example/v1/chat/completions", "/api/chat"], "第三方域名直连失败后应回退同域代理");

    // 4. 不支持 response_format 时 400 自动剥离重发
    const retryBodies = [];
    const parsed = await requestJsonChatCompletion(
      { apiKey: "sk-fake", apiBase: "https://api.custom.example/v1", model: "m" },
      { model: "m", messages: [{ role: "user", content: "hi" }] },
      1000,
      {
        isPwa: false,
        send: async (_url, _header, body) => {
          retryBodies.push(Boolean(body.response_format));
          if (retryBodies.length === 1) {
            const err = new Error("API 400: unsupported parameter response_format");
            err.status = 400;
            throw err;
          }
          return { choices: [{ message: { content: "{\"action\":\"query\",\"reply\":\"明天无课\"}" } }] };
        },
      }
    );
    eq(retryBodies, [true, false], "遇 response_format 400 应剥离该字段重试一次");
    eq(parsed.reply, "明天无课", "重试返回 JSON 应正确解析");

    // 5. 空字符串与非 JSON 文本显式抛错
    let emptyCode = null;
    try {
      await requestJsonChatCompletion(
        { apiKey: "sk-fake", apiBase: "https://api.custom.example/v1", model: "m" },
        { model: "m", messages: [] },
        1000,
        { isPwa: false, send: async () => "   " }
      );
    } catch (e) { emptyCode = e.code; }
    eq(emptyCode, "EMPTY_AI_RESPONSE", "空文本响应必须抛出 EMPTY_AI_RESPONSE");

    let badJsonCode = null;
    try {
      await requestJsonChatCompletion(
        { apiKey: "sk-fake", apiBase: "https://api.custom.example/v1", model: "m" },
        { model: "m", messages: [] },
        1000,
        { isPwa: false, send: async () => "<html>502 Bad Gateway</html>" }
      );
    } catch (e) { badJsonCode = e.code; }
    eq(badJsonCode, "INVALID_AI_RESPONSE", "非 JSON 文本响应必须抛出 INVALID_AI_RESPONSE");

    pass++;
    console.log(`通过  ${testName}`);
  } catch (e) {
    fail++;
    console.log(`失败  ${testName}\n      ${e.message}`);
  }
})();

check("版本更新元数据层：语义版本比对、体积格式化与发布响应解析", () => {
  eq(normalizeVer("v0.1.2"), "0.1.2", "normalizeVer 应去除前缀 v");
  eq(compareSemver("0.1.3", "0.1.2"), 1, "0.1.3 > 0.1.2");
  eq(compareSemver("v0.1.2", "0.1.2"), 0, "同版本返回 0");
  eq(compareSemver("0.1.2", "0.2.0"), -1, "0.1.2 < 0.2.0");
  eq(formatBytesLabel(15414067), "14.7 MB", "MB 体积格式化准确");
  eq(formatBytesLabel(512000), "500 KB", "KB 体积格式化准确");

  const up = parseReleaseResponse({ version: "0.1.3", apkUrl: "https://cless.captainxq.me/dl/v0.1.3/CLess.apk", assetSize: 15000000 }, "v0.1.2");
  eq(up.hasRelease, true, "有效发布响应 hasRelease=true");
  eq(up.hasUpdate, true, "高于当前版本 hasUpdate=true");
  eq(up.tag, "v0.1.3", "缺省 tag 自动补 v 前缀");

  const same = parseReleaseResponse({ version: "0.1.2" }, "v0.1.2");
  eq(same.hasUpdate, false, "同版本不应提示更新");

  const empty = parseReleaseResponse({}, "v0.1.2");
  eq(empty.hasRelease, false, "空版本字段应返回 hasRelease=false");

  const cleaned = formatReleaseNotes("### 更新内容\n- **修复**：`apk-verify` 问题\n- 打开 [官网](https://cless.captainxq.me/) 或 [https://cless.captainxq.me/app/](https://cless.captainxq.me/app/)");
  eq(
    cleaned,
    "更新内容\n- 修复：apk-verify 问题\n- 打开 官网 (https://cless.captainxq.me/) 或 https://cless.captainxq.me/app/",
    "更新日志正文自动剥离 Markdown 原始符号"
  );
});

check("APK 完整性校验纯逻辑：SUMS 解析、清单地址推导与 SHA-256 摘要", () => {
  // SHA256SUMS.txt 标准格式（sha256sum 兼容：哈希 + 两个空格 + 文件名）
  const sums = "3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942af4cb3  CLess_0.1.2.apk\n" +
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  SHA256SUMS.txt\n";
  eq(
    extractExpectedSha256(sums, "CLess_0.1.2.apk"),
    "3a7bd3e2360a3d29eea436fcfb7e44c735d117c42d1c1835420b6b9942af4cb3",
    "按文件名命中期望哈希"
  );
  eq(extractExpectedSha256(sums, "CLess_9.9.9.apk"), "", "清单中不存在的文件名返回空");
  eq(extractExpectedSha256("", "CLess_0.1.2.apk"), "", "空清单返回空");
  eq(extractExpectedSha256("not-a-valid-line", "CLess_0.1.2.apk"), "", "非法行不参与匹配");

  eq(
    buildSumsUrl("https://cless.captainxq.me/dl/v0.1.2/CLess_0.1.2.apk"),
    "https://cless.captainxq.me/dl/v0.1.2/SHA256SUMS.txt",
    "APK 地址推导同目录 SHA256SUMS.txt"
  );
  eq(buildSumsUrl("https://cless.captainxq.me/dl/v0.1.2/SHA256SUMS.txt"), "", "非 .apk 地址拒绝推导");
  eq(buildSumsUrl("https://x.me/apk?token=1"), "", "无文件名 URL 拒绝推导");

  // 纯 JS SHA-256 与 Node crypto 交叉验证（空串 / 短串 / 长串 / 中文）
  const { createHash } = awaitImportCrypto();
  const cases = [new Uint8Array(0), new TextEncoder().encode("abc"), new TextEncoder().encode("课表本该如此 Less")];
  const long = new Uint8Array(1024 * 1024 + 13);
  for (let i = 0; i < long.length; i++) long[i] = i % 251;
  cases.push(long);
  for (const [i, c] of cases.entries()) {
    const expected = createHash("sha256").update(c).digest("hex");
    eq(sha256Hex(c), expected, `SHA-256 交叉验证用例 #${i}`);
  }
});

// 异步验证分片读取兼容 HTML5+ 闭区间切片（[start, end] 多出 1 字节）与异常拒绝不挂起
await (async () => {
  const testName = "APK 分片读取：兼容闭区间切片与异常拒绝";
  try {
    const raw = new Uint8Array(100);
    for (let i = 0; i < raw.length; i++) raw[i] = (i * 7 + 3) & 0xff;
    const expectedHash = createHash("sha256").update(raw).digest("hex");

    const makeMockReader = () => ({
      onloadend: null,
      onerror: null,
      readAsDataURL(sliceBytes) {
        const b64 = Buffer.from(sliceBytes).toString("base64");
        setTimeout(() => this.onloadend?.({ target: { result: `data:application/octet-stream;base64,${b64}` } }), 0);
      },
    });

    // 1. HTML5+ 闭区间 [start, end]：end 含在内，返回多 1 字节
    const inclusiveFile = {
      size: raw.length,
      slice(start, end) { return raw.subarray(start, Math.min(end + 1, raw.length)); },
    };
    const gotInc = await readChunkedFileBytes(inclusiveFile, makeMockReader, 17);
    eq(sha256Hex(gotInc), expectedHash, "闭区间分片读取后字节与 SHA-256 必须完全一致");

    // 2. 标准半开区间 [start, end)
    const halfOpenFile = {
      size: raw.length,
      slice(start, end) { return raw.subarray(start, Math.min(end, raw.length)); },
    };
    const gotHalf = await readChunkedFileBytes(halfOpenFile, makeMockReader, 17);
    eq(sha256Hex(gotHalf), expectedHash, "半开区间分片读取后字节与 SHA-256 必须完全一致");

    // 3. slice 抛异常时必须 reject，不能挂死 Promise
    let errCaught = "";
    try {
      await readChunkedFileBytes({ size: 10, slice() { throw new Error("slice boom"); } }, makeMockReader, 4);
    } catch (e) { errCaught = e.message; }
    eq(errCaught.includes("slice boom"), true, "slice 异常必须明确 reject");

    pass++;
    console.log(`通过  ${testName}`);
  } catch (e) {
    fail++;
    console.log(`失败  ${testName}\n      ${e.message}`);
  }
})();

check("底座15：多校自由分段与自定义大课间位置（含南理工 5+5+3、无大课间与备份兼容）", () => {
  const njustRule = {
    morningStart: "08:00",
    afternoonStart: "14:00",
    eveningStart: "19:00",
    morningCount: 5,
    afternoonCount: 5,
    classDuration: 45,
    breakDuration: 5,
    longBreakAfterMorning2: 15,
    longBreakAfter: [3, 7],
  };
  eq(getPeriodCounts(njustRule, 13), {
    total: 13, morningCount: 5, afternoonCount: 5, eveningCount: 3, morningEnd: 5, afternoonEnd: 10,
  }, "5+5+3 三段节数与边界计算准确");
  eq(getPeriodBreakSections(njustRule, 13), [5, 10], "午休与晚休分界应在第 5、10 节后");
  eq(getLongBreakSections(njustRule, 13), [3, 7], "自定义大课间位置保留 [3, 7]");

  const secs = generateSectionsFromRule(njustRule, 13);
  eq(secs.length, 13, "生成全部 13 节");
  eq([secs[0].start, secs[0].end], ["08:00", "08:45"], "第1节 08:00-08:45");
  eq([secs[2].start, secs[2].end], ["09:40", "10:25"], "第3节 09:40-10:25");
  eq([secs[3].start, secs[3].end], ["10:40", "11:25"], "第3节后 15 分钟大课间，第4节 10:40 起");
  eq([secs[4].start, secs[4].end], ["11:30", "12:15"], "上午第5节 11:30-12:15");
  eq([secs[5].start, secs[5].end], ["14:00", "14:45"], "下午第6节 14:00 起");
  eq([secs[6].start, secs[6].end], ["14:50", "15:35"], "下午第7节 14:50-15:35");
  eq([secs[7].start, secs[7].end], ["15:50", "16:35"], "第7节后 15 分钟大课间，第8节 15:50 起");
  eq([secs[9].start, secs[9].end], ["17:30", "18:15"], "下午第10节 17:30-18:15");
  eq([secs[10].start, secs[10].end], ["19:00", "19:45"], "晚上第11节 19:00 起");
  eq([secs[12].start, secs[12].end], ["20:40", "21:25"], "晚上第13节 20:40-21:25");
  eq(validateSectionsChronology(secs).ok, true, "13 节作息时间顺序严格合法");

  const njustSettings = normalizeSettings({ sectionsCount: 13, timeRule: njustRule, sections: secs });
  eq(sectionsFromPeriod("上午", njustSettings), [1, 5], "口语上午映射到 1-5 节");
  eq(sectionsFromPeriod("下午", njustSettings), [6, 10], "口语下午映射到 6-10 节");
  eq(sectionsFromPeriod("晚上", njustSettings), [11, 13], "口语晚上映射到 11-13 节");

  // 显式空数组：无大课间
  const noLong = generateSectionsFromRule({ ...njustRule, longBreakAfter: [] }, 13);
  eq([noLong[3].start, noLong[7].start], ["10:30", "15:40"], "显式空数组取消全部大课间");

  // 老数据兼容：缺省 longBreakAfter 时沿用上午/下午第 2 节后
  eq(getLongBreakSections({ morningCount: 4, afternoonCount: 4 }, 11), [2, 6], "老数据默认第 2、6 节后大课间");

  // 午/晚休边界与越界清洗
  eq(getLongBreakSections({ ...njustRule, longBreakAfter: [5, 10, 3, 99] }, 13), [3], "自动剥离午晚休边界与越界项");

  // 备份导出与恢复完整保留自定义分段与大课间
  const restored = parseBackupPayload(exportBackupPayload(njustSettings, [], []));
  eq(restored.settings.sectionsCount, 13, "恢复后保留 13 节");
  eq(restored.settings.timeRule.morningCount, 5, "恢复后保留上午 5 节");
  eq(restored.settings.timeRule.afternoonCount, 5, "恢复后保留下午 5 节");
  eq(restored.settings.timeRule.longBreakAfter, [3, 7], "恢复后保留自定义大课间位置");
});

check("AI9：一句话改作息三模式（rule / sections / patch_sections）、跨段预警与确认视图模型", () => {
  const baseSettings = createDefaultSettings();
  const ctxText = buildAiScheduleContext(BASES, [], baseSettings, 8, "2026-10-30");
  eq(ctxText.includes("当前作息规则：共11节（上午4节、下午4节、晚上3节）"), true, "AI 上下文注入完整作息分段规则");

  // 1) rule 模式：南理工 5(3+2) + 5(2+3) + 3，并检测已有 5-6 节课程跨过新的 5/6 午休分界
  const basesWith56 = [
    ...BASES,
    { id: "b-cross", course: "通信原理", weekday: 1, startSection: 5, endSection: 6, weeks: makeWeeks(19, range(1, 16)) },
  ];
  const ruleRes = evaluateAiInstruction({
    action: "update_schedule_time",
    schedule_time: {
      mode: "rule",
      morning_count: 5,
      afternoon_count: 5,
      evening_count: 3,
      morning_start: "08:00",
      afternoon_start: "14:00",
      evening_start: "19:00",
      class_duration: 45,
      break_duration: 5,
      long_break_duration: 15,
      long_break_after: [3, 7],
    },
    ambiguity: { detected: false, question: "" },
  }, { bases: basesWith56, adjustments: [], settings: baseSettings, viewWeek: 8 });
  eq(ruleRes.status, "confirm_schedule", "rule 模式进入作息确认态");
  eq(ruleRes.schedulePatch.sectionsCount, 13, "自动汇总为 13 节");
  eq(ruleRes.schedulePatch.timeRule.longBreakAfter, [3, 7], "保留 [3, 7] 大课间位置");
  eq(ruleRes.schedulePatch.sections[3].start, "10:40", "第4节正确叠加第3节后15分钟大课间");
  eq(ruleRes.confirmView.eyebrow, "调整作息", "确认卡 eyebrow 为调整作息");
  eq(ruleRes.confirmView.title, "每日 13 节 · 5+5+3", "确认卡标题准确");
  eq(ruleRes.confirmView.sectionPreview.length, 13, "确认卡附带 13 节时间预览");
  eq(ruleRes.conflictWarning.includes("通信原理"), true, "新午休分界切分原 5-6 节课时给出跨段提醒");

  // 2) rule 部分字段：只说「上午改成 5 节」时保留下午 4、晚上 3，总节数自动变为 12
  const partialRule = evaluateAiInstruction({
    action: "update_schedule_time",
    schedule_time: { mode: "rule", morning_count: 5 },
    ambiguity: { detected: false, question: "" },
  }, { bases: [], adjustments: [], settings: baseSettings, viewWeek: 8 });
  eq(partialRule.status, "confirm_schedule", "仅改上午节数可独立生成确认方案");
  eq([
    partialRule.schedulePatch.sectionsCount,
    partialRule.schedulePatch.timeRule.morningCount,
    partialRule.schedulePatch.timeRule.afternoonCount,
  ], [12, 5, 4], "只改上午节数时不侵占晚上节数，总节数升至 12");

  // 3) sections 模式：粘贴完整不规则 8 节作息表（未显式传上午/下午节数时自动推断分段）
  const pastedSections = [
    { index: 1, start: "08:00", end: "08:50" },
    { index: 2, start: "09:00", end: "09:50" },
    { index: 3, start: "10:10", end: "11:00" },
    { index: 4, start: "11:10", end: "12:00" },
    { index: 5, start: "14:00", end: "14:50" },
    { index: 6, start: "15:00", end: "15:50" },
    { index: 7, start: "16:10", end: "17:00" },
    { index: 8, start: "17:10", end: "18:00" },
  ];
  const fullRes = evaluateAiInstruction({
    action: "update_schedule_time",
    schedule_time: { mode: "sections", sections: pastedSections },
    ambiguity: { detected: false, question: "" },
  }, { bases: [], adjustments: [], settings: baseSettings, viewWeek: 8 });
  eq(fullRes.status, "confirm_schedule", "完整粘贴作息表进入确认态");
  eq([
    fullRes.schedulePatch.sectionsCount,
    fullRes.schedulePatch.timeRule.morningCount,
    fullRes.schedulePatch.timeRule.afternoonCount,
  ], [8, 4, 4], "自动从时间戳推断 4+4+0 分段");
  eq(fullRes.schedulePatch.sections[0].end, "08:50", "完整保留每节 50 分钟自定义时间");

  // 4) patch_sections 模式：仅改第 3 节开始时间，开启固定时长自动联动下课时间
  const patchRes = evaluateAiInstruction({
    action: "update_schedule_time",
    schedule_time: { mode: "patch_sections", sections: [{ index: 3, start: "10:05" }] },
    ambiguity: { detected: false, question: "" },
  }, { bases: [], adjustments: [], settings: baseSettings, viewWeek: 8 });
  eq(patchRes.status, "confirm_schedule", "单节微调进入确认态");
  eq([patchRes.schedulePatch.sections[2].start, patchRes.schedulePatch.sections[2].end], ["10:05", "10:50"], "固定时长模式下自动推算下课时间");
  eq(patchRes.confirmView.title, "微调作息时间", "微调模式标题清晰");
});

check("AI10：一句话改作息确定性护栏（空参数、超上限、分段矛盾与时间倒挂重叠拦截）", () => {
  const baseSettings = createDefaultSettings();
  const evalSched = (scheduleTime) => evaluateAiInstruction({
    action: "update_schedule_time",
    schedule_time: scheduleTime,
    ambiguity: { detected: false, question: "" },
  }, { bases: [], adjustments: [], settings: baseSettings, viewWeek: 8 });

  eq(evalSched({}).status, "error", "空参数必须拦截");
  eq(evalSched({ mode: "rule", sections_count: 20 }).status, "error", "超过 16 节上限必须拦截");
  eq(evalSched({ mode: "rule", sections_count: 11, morning_count: 5, afternoon_count: 5, evening_count: 3 }).status, "error", "分段和与总节数矛盾必须拦截");

  // 上午 6 节早八起会排到下午 13 点后，若下午 12:00 开始必产生时间重叠
  const overlap = evalSched({ mode: "rule", morning_count: 6, afternoon_count: 4, evening_count: 2, morning_start: "08:00", afternoon_start: "12:00" });
  eq(overlap.status, "error", "上午下课晚于下午开课时必须拦截");
  eq(overlap.error.includes("早于"), true, "重叠拦截给出明确时间冲突说明");

  eq(evalSched({ mode: "rule", morning_start: "25:99" }).status, "error", "非法 HH:MM 必须拦截");
  eq(evalSched({
    mode: "patch_sections",
    sections: [{ index: 2, start: "10:00", end: "09:30" }],
  }).status, "error", "下课早于上课必须拦截");
  eq(evalSched({
    mode: "patch_sections",
    sections: [{ index: 3, start: "10:15" }],
  }).status, "error", "单节推迟后与下一节重叠必须拦截");

  // 确认旧有调课链路不受影响
  const resched = evaluateAiInstruction({
    action: "reschedule",
    target: { course: "高等数学" },
    change: { new_weekday: 6, new_section: "早上8点半", new_week_scope: "from_now_on" },
    ambiguity: { detected: false, question: "" },
  }, { bases: BASES, adjustments: [], settings: baseSettings, viewWeek: 8 });
  eq(resched.status, "confirm", "普通调课仍走原有 confirm 通道，不受改作息影响");
});

await (async () => {
  const testName = "AI11：异步多轮改作息闭环（离线 Mock 追问 → 确认作息）";
  try {
    const state = { bases: BASES, adjustments: [], settings: createDefaultSettings(), viewWeek: 8 };
    let round = 0;
    const mockModel = async (messages) => {
      round++;
      if (round === 1) {
        return {
          action: "update_schedule_time",
          schedule_time: null,
          ambiguity: { detected: true, question: "请问你们上午、下午、晚上各几节，大概几点上课？" },
        };
      }
      eq(messages.some(m => m.role === "assistant" && m.content.includes("上午、下午、晚上")), true, "第二轮携带多轮追问历史");
      return {
        action: "update_schedule_time",
        schedule_time: {
          mode: "rule",
          morning_count: 5,
          afternoon_count: 5,
          evening_count: 3,
          long_break_after: [3, 7],
        },
        ambiguity: { detected: false, question: "" },
      };
    };
    const r1 = await runAiTurn({ phrase: "帮我改一下作息表", history: [], state, todayStr: "2026-10-30", callModel: mockModel });
    eq(r1.status, "need_clarify", "首轮模糊改作息先追问");
    const r2 = await runAiTurn({ phrase: "上午5节3+2，下午5节2+3，晚上3节", history: r1.nextHistory, state, todayStr: "2026-10-30", callModel: mockModel });
    eq(r2.status, "confirm_schedule", "补充信息后进入作息确认");
    eq(r2.schedulePatch.sectionsCount, 13, "落库补丁总节数为 13");
    eq(r2.nextHistory.length, 0, "进入确认后清空多轮历史");
    pass++;
    console.log(`通过  ${testName}`);
  } catch (e) {
    fail++;
    console.log(`失败  ${testName}\n      ${e.message}`);
  }
})();

check("导入8：按用户自定义作息动态映射大节（南理工 5+5+3、无大课间与 AI 大节调课同步）", () => {
  const njustRule = {
    morningStart: "08:00",
    afternoonStart: "14:00",
    eveningStart: "19:00",
    morningCount: 5,
    afternoonCount: 5,
    classDuration: 45,
    breakDuration: 5,
    longBreakAfterMorning2: 15,
    longBreakAfter: [3, 7],
  };
  eq(getBigSectionRanges(njustRule, 13), [[1, 3], [4, 5], [6, 7], [8, 10], [11, 13]], "南理工 5(3+2)+5(2+3)+3 推导出 5 个大节区间");
  eq(formatBigSectionMapText(njustRule, 13, true), "一大节 1-3 · 二大节 4-5 · 三大节 6-7 · 四大节 8-10 · 五大节 11-13", "紧凑大节文案准确");

  // 显式无大课间时仍能安全拆分上午/下午大节（不把整半天 4 节合成一大节）
  eq(getBigSectionRanges({ morningCount: 4, afternoonCount: 4, longBreakAfter: [] }, 11), [[1, 2], [3, 4], [5, 6], [7, 8], [9, 11]], "无大课间时自动按 2 节细分");

  const njustSettings = normalizeSettings({
    sectionsCount: 13,
    timeRule: njustRule,
    sections: generateSectionsFromRule(njustRule, 13),
  });

  // 模拟南理工五段大节 HTML 课表，注入 njustSettings 解析
  const njustHtml = `<table>
    <tr><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th></tr>
    <tr><td>第一大节</td><td>通信系统<br>郭老师<br>8-16[周]<br>I-302</td><td></td><td></td><td></td><td></td></tr>
    <tr><td>第二大节</td><td></td><td></td><td></td><td></td><td>体育（Ⅵ）<br>高老师<br>1-16[周]<br>二运篮球场</td></tr>
    <tr><td>第三大节</td><td>通信网<br>芮老师<br>1-12[周]<br>I-302</td><td></td><td></td><td></td><td></td></tr>
    <tr><td>第四大节</td><td>信息论<br>贾老师<br>4-9[周]<br>Ⅳ-A404</td><td></td><td></td><td></td><td></td></tr>
    <tr><td>第五大节</td><td>形势与政策<br>李老师<br>1-4[周]<br>Ⅱ-101</td><td></td><td></td><td></td><td></td></tr>
  </table>`;
  const parsed = parseCourseFile(njustHtml, { totalWeeks: 19, settings: njustSettings });
  eq(parsed.usedBigSection, true, "识别到课表使用了大节标签");
  const byName = Object.fromEntries(parsed.courses.map(c => [c.course, [c.startSection, c.endSection]]));
  eq(byName["通信系统"], [1, 3], "第一大节落到 1-3 节");
  eq(byName["体育（Ⅵ）"], [4, 5], "第二大节落到 4-5 节");
  eq(byName["通信网"], [6, 7], "第三大节落到 6-7 节（下午不跨午休）");
  eq(byName["信息论"], [8, 10], "第四大节落到 8-10 节");
  eq(byName["形势与政策"], [11, 13], "第五大节落到 11-13 节");

  // AI 上下文注入大节映射 + AI 口语「第三大节」在南理工 5+5+3 下精准落到 6-7 节
  const njustBases = parsed.courses.map((c, i) => ({
    id: `nj-${i}`,
    ...c,
    weeks: makeWeeks(19, c.weeks),
  }));
  const ctxText = buildAiScheduleContext(njustBases, [], njustSettings, 8, "2026-10-30");
  eq(ctxText.includes("大节映射：第一大节=1-3节、第二大节=4-5节、第三大节=6-7节"), true, "AI 上下文注入动态大节映射");

  const moveRes = evaluateAiInstruction({
    action: "reschedule",
    target: { course: "通信系统", weekday: 1, section: "第一大节" },
    change: { new_weekday: 3, new_section: "第三大节", new_week_scope: "this_week_only" },
    ambiguity: { detected: false, question: "" },
  }, { bases: njustBases, adjustments: [], settings: njustSettings, viewWeek: 8 });
  eq(moveRes.status, "confirm", "按大节口语调课成功");
  eq([moveRes.adjustments[0].change.startSection, moveRes.adjustments[0].change.endSection], [6, 7], "南理工第三大节动态映射到 6-7 节而非写死 5-6 节");
});

check("AI12：全学期周次上下文可见性 + 中文周次区间与整学期一次性调课", () => {
  const njustRule = {
    morningStart: "08:00",
    afternoonStart: "14:00",
    eveningStart: "19:00",
    morningCount: 5,
    afternoonCount: 5,
    classDuration: 45,
    breakDuration: 5,
    longBreakAfterMorning2: 15,
    longBreakAfter: [3, 7],
  };
  const njustSettings = normalizeSettings({
    sectionsCount: 13,
    totalWeeks: 19,
    timeRule: njustRule,
    sections: generateSectionsFromRule(njustRule, 13),
  });
  const bases = [
    { id: "c-mon", course: "通信网与现代交换技术", weekday: 1, startSection: 6, endSection: 7, location: "I-302", weeks: makeWeeks(19, range(1, 12)) },
    { id: "c-thu", course: "通信网与现代交换技术", weekday: 4, startSection: 1, endSection: 3, location: "I-302", weeks: makeWeeks(19, range(1, 12)) },
  ];

  // 1) 停在第 5 周时，上下文必须包含当前周课程周次后缀与全学期课程周次总览
  const ctx = buildAiScheduleContext(bases, [], njustSettings, 5, "2026-10-01");
  eq(ctx.includes("通信网与现代交换技术@I-302(1-12周)"), true, "当前周生效课表携带 1-12周 后缀");
  eq(ctx.includes("全学期课程周次总览（原课表，已调课程以生效课表和调课记录为准）：通信网与现代交换技术(周一6-7节:1-12周, 周四1-3节:1-12周)"), true, "上下文注入全学期课程周次总览");

  // 2) parseWeeksInput 支持中文数字、「到/至/~」、「从...」前缀与「和/与/跟」分隔符
  eq(parseWeeksInput("第一周到第12周", 19), range(1, 12), "解析「第一周到第12周」");
  eq(parseWeeksInput("从第1周到第12周", 19), range(1, 12), "解析「从第1周到第12周」");
  eq(parseWeeksInput("第一周至第十二周", 19), range(1, 12), "解析「第一周至第十二周」");
  eq(parseWeeksInput("第5周和第6周", 19), [5, 6], "解析「第5周和第6周」");
  eq(parseWeeksInput("1到12周(单)", 19), [1, 3, 5, 7, 9, 11], "解析「1到12周(单)」");

  // 3) 即使模型把 new_week_scope 误填为 this_week_only，带「第一周到第12周」也绝不静默降级为仅第 5 周
  const rRange = evaluateAiInstruction({
    action: "reschedule",
    target: { course: "通信网与现代交换技术", weekday: 4, section: "上午", week: "第一周到第12周" },
    change: { new_weekday: 4, new_section: "第2-3节", new_week_scope: "this_week_only" },
    ambiguity: { detected: false, question: "" },
  }, { bases, adjustments: [], settings: njustSettings, viewWeek: 5 }, {
    originalPhrase: "第一周到第12周的《通信网与现代交换技术》，周四上午的课只上第二、第三两小节",
  });
  eq(rRange.status, "confirm", "1-12周调课进入确认态");
  eq(rRange.adjustments[0].scope.kind, "specific_weeks", "多周区间自动落为 specific_weeks");
  eq(rRange.confirmView.scopeText, "1-12周", "确认卡范围清晰显示 1-12周 而非仅第 5 周");
  eq([rRange.adjustments[0].change.startSection, rRange.adjustments[0].change.endSection], [2, 3], "周四上午调整为第 2-3 节");

  // 验证第 1 周、第 5 周、第 12 周全部生效，且不影响周一那节
  for (const wk of [1, 5, 12]) {
    const ev = resolveWeek(bases, rRange.adjustments, njustSettings, wk);
    const thu = ev.sessions.find(s => s.weekday === 4 && s.course === "通信网与现代交换技术");
    const mon = ev.sessions.find(s => s.weekday === 1 && s.course === "通信网与现代交换技术");
    eq([thu.startSection, thu.endSection], [2, 3], `第 ${wk} 周周四生效为 2-3 节`);
    eq([mon.startSection, mon.endSection], [6, 7], `第 ${wk} 周周一原课不受影响`);
  }

  // 4) 模型漏填 target.week 但用户原话明确说「一整个学期」或「第一周到第12周」时的兜底
  const rFallback = evaluateAiInstruction({
    action: "reschedule",
    target: { course: "通信网与现代交换技术", weekday: 4, section: null, week: null },
    change: { new_weekday: 4, new_section: "第2-3节", new_week_scope: "this_week_only" },
    ambiguity: { detected: false, question: "" },
  }, { bases, adjustments: [], settings: njustSettings, viewWeek: 5 }, {
    originalPhrase: "一整个学期周四上午的通信网与现代交换技术只上第2、3节",
  });
  eq(rFallback.status, "confirm", "整学期原话兜底进入确认态");
  eq(rFallback.adjustments[0].scope, { kind: "from_now_on", startWeek: 1, weeks: null }, "整学期兜底从第 1 周起生效");
  eq(rFallback.confirmView.scopeText, "全学期（第 1 周起）", "确认卡显示全学期范围");

  // 5) 停在第 5 周说「仅第8周停课」必须落到第 8 周，不能误判为仅本周（第 5 周）
  const rOnlyW8 = evaluateAiInstruction({
    action: "cancel",
    target: { course: "通信网与现代交换技术", weekday: 4, week: "第8周" },
    change: { new_week_scope: "this_week_only" },
    ambiguity: { detected: false, question: "" },
  }, { bases, adjustments: [], settings: njustSettings, viewWeek: 5 }, {
    originalPhrase: "仅第8周周四的通信网停课",
  });
  eq(rOnlyW8.status, "confirm", "仅第 8 周停课进入确认态");
  eq(rOnlyW8.confirmView.scopeText, "8周", "目标周准确落到第 8 周而非当前第 5 周");

  // 6) 停在第 5 周说「从这周开始都只上 2-3 节」应从第 5 周起生效（不跳过本周）
  const rFromThis = evaluateAiInstruction({
    action: "reschedule",
    target: { course: "通信网与现代交换技术", weekday: 4, week: null },
    change: { new_weekday: 4, new_section: "第2-3节", new_week_scope: "from_now_on" },
    ambiguity: { detected: false, question: "" },
  }, { bases, adjustments: [], settings: njustSettings, viewWeek: 5 }, {
    originalPhrase: "从这周开始周四的通信网都只上第2-3节",
  });
  eq(rFromThis.status, "confirm", "从这周开始调课进入确认态");
  eq(rFromThis.adjustments[0].scope, { kind: "from_now_on", startWeek: 5, weeks: null }, "从这周开始起始周为当前第 5 周");
});

// 测试内动态取 node:crypto（不污染源码 import 面）
import { createHash } from "node:crypto";
function awaitImportCrypto() { return { createHash }; }

console.log(`\n结果: ${pass} 通过 / ${fail} 失败`);
if (fail > 0) process.exit(1);
