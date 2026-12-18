// 插件化导入注册表与统一解析管线（开源共建接口：新增教务适配只需注册独立插件，不改主干）
import { WEEK_NAMES, MAX_SECTIONS_COUNT, MAX_TOTAL_WEEKS } from "../constants.js";
import { getBigSectionRanges } from "../time.js";
import { decodeCourseDocument } from "./decoders.js";
import { weeklyGridPlugin } from "./plugins/weekly-grid.js";
import { listTablePlugin } from "./plugins/list-table.js";
import { maxSectionWarning } from "./text-utils.js";

/**
 * 社区插件协议：
 * {
 *   id: string,           // 唯一标识，如 "school-xxx"
 *   name: string,         // 人类可读名称
 *   priority: number,     // 优先级（内置网格 100、清单表 80；特定校规建议 120）
 *   match(doc): number,   // 返回 0 表示不适用，>0 表示置信度打分
 *   extract(doc, ctx): { courses, unparsedCells, warnings, maxRawSection }
 * }
 */
const plugins = [];

export function registerExtractor(plugin) {
  if (!plugin || !plugin.id || typeof plugin.match !== "function" || typeof plugin.extract !== "function") {
    throw new Error("无效的导入提取器插件：需包含 id、match、extract");
  }
  const idx = plugins.findIndex(p => p.id === plugin.id);
  if (idx >= 0) plugins[idx] = plugin;
  else plugins.push(plugin);
  plugins.sort((a, b) => (b.priority || 0) - (a.priority || 0));
}

export function getExtractors() {
  return [...plugins];
}

// 注册默认通用内置插件
registerExtractor(weeklyGridPlugin);
registerExtractor(listTablePlugin);

// ---------- 二维网格 → 带跨行标记的紧凑纯文本（供未知怪表 AI 整理兜底） ----------
export function gridToCompactText(rows, maxChars = 12000, rowSpans = null) {
  if (!Array.isArray(rows) || rows.length === 0) return "";
  const colHasContent = [];
  for (const r of rows) {
    for (let c = 0; c < r.length; c++) {
      if (String(r[c] || "").trim()) colHasContent[c] = true;
    }
  }
  const keepCols = [];
  for (let c = 0; c < colHasContent.length; c++) if (colHasContent[c]) keepCols.push(c);

  const lines = [];
  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const r = rows[rIdx];
    const cells = keepCols.map(c => {
      const txt = String(r[c] || "").replace(/\s*\n\s*/g, " / ").trim();
      const span = Number(rowSpans?.[rIdx]?.[c] || 1);
      return txt && span > 1 ? `${txt} [跨${span}行]` : txt;
    });
    if (cells.every(x => !x)) continue;
    lines.push(cells.join(" | "));
  }
  return lines.join("\n").slice(0, maxChars);
}

// ---------- 未识别怪格子 → 轻量局部 AI 补洞文本（省 Token、不破坏已稳定课程） ----------
export function formatUnparsedCellsForAi(unparsedCells, rows = null, rowSpans = null, maxChars = 6000) {
  if (!Array.isArray(unparsedCells) || unparsedCells.length === 0) return "";
  const lines = ["以下为未能自动识别的课表单元格（附所在星期/行节次线索），请仅提取其中的课程："];
  for (let i = 0; i < unparsedCells.length; i++) {
    const cell = unparsedCells[i];
    const wd = cell.weekday ? WEEK_NAMES[cell.weekday - 1] : "未知星期";
    const sec = cell.sectionHint ? ` 行线索:${cell.sectionHint}` : "";
    const span = cell.rowSpan > 1 ? ` [跨${cell.rowSpan}行]` : "";
    const clean = String(cell.text || "").replace(/\s*\n\s*/g, " / ").trim();
    if (!clean) continue;
    lines.push(`#${i + 1} (${wd}${sec}${span}) | ${clean}`);
  }
  // 附前 2 行表头作列语义参考（如清单表）
  if (Array.isArray(rows) && rows.length > 0 && unparsedCells.some(c => !c.weekday)) {
    const headPreview = gridToCompactText(rows.slice(0, 3), 800, rowSpans ? rowSpans.slice(0, 3) : null);
    if (headPreview) lines.splice(1, 0, `表头参考：\n${headPreview}\n---`);
  }
  return lines.join("\n").slice(0, maxChars);
}

function resolveBigSectionRangesFromOptions(options = {}) {
  if (Array.isArray(options?.bigSectionRanges) && options.bigSectionRanges.length > 0) {
    return options.bigSectionRanges;
  }
  if (options?.settings && typeof options.settings === "object") {
    return getBigSectionRanges(options.settings.timeRule, options.settings.sectionsCount);
  }
  if (options?.timeRule && typeof options.timeRule === "object") {
    return getBigSectionRanges(options.timeRule, options.sectionsCount);
  }
  return null;
}

// 兼容旧单函数直调入口（先网格后清单）
export function extractCoursesFromGrid(rows, options = {}) {
  const doc = { format: "grid", rows: rows || [], rowSpans: options.rowSpans || null, colSpans: null, imageCount: 0 };
  const ctx = {
    totalWeeks: options.totalWeeks ?? MAX_TOTAL_WEEKS,
    bigSectionRanges: resolveBigSectionRangesFromOptions(options),
  };
  for (const plugin of plugins) {
    if (plugin.match(doc) > 0) {
      const res = plugin.extract(doc, ctx);
      if (res.courses.length > 0) return res.courses;
    }
  }
  return [];
}

function countNonEmptyCells(rows) {
  let n = 0;
  for (const r of rows || []) for (const c of r || []) if (String(c || "").trim()) n++;
  return n;
}

// ---------- 统一文件解析主入口 ----------
export function parseCourseFile(bytesOrText, options = {}) {
  const doc = decodeCourseDocument(bytesOrText);
  const nonEmptyCount = countNonEmptyCells(doc.rows);

  // 识别纯图片版课表（如部分青果导出），直接给出清晰提示而不是空跑 AI
  if (doc.imageCount > 0 && nonEmptyCount <= 10) {
    throw new Error("检测到该文件为图片版课表，暂不支持直接识别，请在教务系统导出文字版 Excel（.xls / .xlsx）");
  }

  const bigSectionRanges = resolveBigSectionRangesFromOptions(options);
  const ctx = { totalWeeks: options.totalWeeks ?? MAX_TOTAL_WEEKS, bigSectionRanges };
  const matched = plugins
    .map(plugin => ({ plugin, score: Number(plugin.match(doc)) || 0 }))
    .filter(x => x.score > 0)
    .sort((a, b) => (b.plugin.priority || 0) - (a.plugin.priority || 0) || b.score - a.score);

  let best = {
    extractorId: null,
    extractorName: "",
    courses: [],
    unparsedCells: [],
    warnings: [...(doc.warnings || [])],
    maxRawSection: 0,
    usedBigSection: false,
  };

  for (const { plugin } of matched) {
    const out = plugin.extract(doc, ctx);
    const courses = Array.isArray(out?.courses) ? out.courses : [];
    const unparsedCells = Array.isArray(out?.unparsedCells) ? out.unparsedCells : [];
    const warnings = Array.isArray(out?.warnings) ? out.warnings : [];
    const maxRawSection = Number(out?.maxRawSection || 0);
    if (courses.length > best.courses.length || (!best.extractorId && unparsedCells.length > 0)) {
      best = {
        extractorId: plugin.id,
        extractorName: plugin.name,
        courses,
        unparsedCells,
        warnings: [...(doc.warnings || []), ...warnings],
        maxRawSection,
        usedBigSection: Boolean(out?.usedBigSection),
      };
    }
  }

  const warnings = [...best.warnings];
  const secWarn = maxSectionWarning(best.maxRawSection);
  if (secWarn) warnings.push(secWarn);
  if (best.unparsedCells.length > 0) {
    warnings.push(`有 ${best.unparsedCells.length} 处单元格未能自动识别，建议核对或用 AI 局部补齐`);
  }

  const gridText = gridToCompactText(doc.rows, 12000, doc.rowSpans);
  const maxSection = Math.max(
    0,
    ...best.courses.map(c => Number(c.endSection) || 0),
    Math.min(best.maxRawSection, MAX_SECTIONS_COUNT)
  );

  return {
    format: doc.format,
    rows: doc.rows,
    rowSpans: doc.rowSpans,
    courses: best.courses,
    gridText,
    maxSection,
    maxRawSection: best.maxRawSection,
    extractorId: best.extractorId,
    extractorName: best.extractorName,
    unparsedCells: best.unparsedCells,
    warnings,
    usedBigSection: best.usedBigSection,
  };
}
