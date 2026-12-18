// 内置插件 2：标准清单明细表提取器（每行一门课/一个排课时段，支持纵向合并单元格向下继承）
import { MAX_SECTIONS_COUNT, MAX_TOTAL_WEEKS } from "../../constants.js";
import { mergeImportedCourses } from "../../engine.js";
import {
  matchWeekdayCell,
  hasBigSectionLabel,
  parseWeeksFromMeta,
  parseSectionsFromMeta,
  cleanCourseTitle,
  isNoiseCell,
} from "../text-utils.js";

const HEADER_MATCHERS = {
  course: /^(?:课程名称|课程名|课程|课名|科目|科目名称|教学班名称)$/,
  weekday: /^(?:星期|周几|上课星期|上课日|星期几)$/,
  section: /^(?:节次|上课节次|节数|小节|起止节次|大节)$/,
  weeks: /^(?:周次|上课周次|教学周|起止周|周数|上课周)$/,
  time: /^(?:上课时间|时间|时间地点|排课时间|上课时间地点)$/,
  location: /^(?:教室|上课地点|地点|上课教室|场地|教室名称|教学地点)$/,
  teacher: /^(?:教师|任课教师|授课教师|老师|主讲教师|教师姓名)$/,
};

const HEADER_INCLUDES = {
  course: ["课程名", "课程名称", "课名"],
  weekday: ["星期", "周几"],
  section: ["节次", "小节"],
  weeks: ["周次", "教学周"],
  time: ["上课时间", "排课时间"],
  location: ["教室", "地点"],
  teacher: ["教师", "老师"],
};

function classifyHeaderCell(text) {
  const s = String(text || "").replace(/\s+/g, "").trim();
  if (!s || s.length > 16) return null;
  for (const [key, re] of Object.entries(HEADER_MATCHERS)) {
    if (re.test(s)) return key;
  }
  for (const [key, toks] of Object.entries(HEADER_INCLUDES)) {
    if (toks.some(t => s.includes(t))) return key;
  }
  return null;
}

function locateListHeader(rows) {
  for (let r = 0; r < Math.min(rows.length, 20); r++) {
    const cols = {};
    let hitCount = 0;
    for (let c = 0; c < rows[r].length; c++) {
      const kind = classifyHeaderCell(rows[r][c]);
      if (kind && cols[kind] === undefined) {
        cols[kind] = c;
        hitCount++;
      }
    }
    const hasCourse = cols.course !== undefined;
    const hasScheduleInfo = (cols.weekday !== undefined && cols.section !== undefined)
      || (cols.time !== undefined)
      || (cols.weekday !== undefined && cols.weeks !== undefined);
    if (hasCourse && hasScheduleInfo && hitCount >= 3) {
      return { headRow: r, cols, hitCount };
    }
  }
  return null;
}

// 构造纵向合并单元格继承表：某格为空且位于上方某格 rowspan 范围内时，向下继承该格文本
function buildInheritedGrid(rows, rowSpans) {
  const out = rows.map(row => row.map(c => String(c || "").trim()));
  if (!Array.isArray(rowSpans)) return out;
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < rows[r].length; c++) {
      const span = Math.max(1, Number(rowSpans?.[r]?.[c] || 1));
      const val = out[r][c];
      if (span > 1 && val) {
        for (let dr = 1; dr < span && r + dr < out.length; dr++) {
          if (!out[r + dr][c]) out[r + dr][c] = val;
        }
      }
    }
  }
  return out;
}

function extractWeekdayFromText(text) {
  const s = String(text || "").trim();
  if (!s) return null;
  const direct = matchWeekdayCell(s, { allowBare: true });
  if (direct) return direct;
  const m = s.match(/(?:星期|礼拜|周)([一二三四五六日天1-7])/);
  if (m) return matchWeekdayCell(m[1], { allowBare: true });
  return null;
}

export function extractListTableDetail(rows, { totalWeeks = MAX_TOTAL_WEEKS, rowSpans = null, bigSectionRanges = null } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { courses: [], unparsedCells: [], warnings: [], maxRawSection: 0, usedBigSection: false };
  }
  const header = locateListHeader(rows);
  if (!header) return { courses: [], unparsedCells: [], warnings: [], maxRawSection: 0, usedBigSection: false };

  const { headRow, cols } = header;
  const grid = buildInheritedGrid(rows, rowSpans);
  const rawCourses = [];
  const unparsedCells = [];
  let maxRawSection = 0;
  let usedBigSection = false;

  for (let r = headRow + 1; r < grid.length; r++) {
    const row = grid[r];
    if (!row || row.every(c => !c)) continue;

    const courseRaw = row[cols.course] || "";
    const course = cleanCourseTitle(courseRaw);
    if (!course || isNoiseCell(course)) continue;

    const timeText = cols.time !== undefined ? (row[cols.time] || "") : "";
    const wdText = cols.weekday !== undefined ? (row[cols.weekday] || "") : "";
    const secText = cols.section !== undefined ? (row[cols.section] || "") : "";
    const wkText = cols.weeks !== undefined ? (row[cols.weeks] || "") : "";
    const locText = cols.location !== undefined ? (row[cols.location] || "") : "";
    const teacherText = cols.teacher !== undefined ? (row[cols.teacher] || "") : "";

    // 明显未排课/待定行跳过，不误报漏课
    const combinedSched = `${wdText} ${secText} ${wkText} ${timeText}`.trim();
    if (!combinedSched || /^(?:待定|未排课|线上|自习|无|—|-)$/.test(combinedSched)) continue;

    if (hasBigSectionLabel(secText) || hasBigSectionLabel(timeText)) usedBigSection = true;
    const weekday = extractWeekdayFromText(wdText) ?? extractWeekdayFromText(timeText);
    const sec = (secText ? parseSectionsFromMeta(secText, { allowBareNumbers: true, bigSectionRanges }) : null)
      ?? (timeText ? parseSectionsFromMeta(timeText, { bigSectionRanges }) : null);
    const weeks = (wkText ? parseWeeksFromMeta(wkText, totalWeeks, { allowBareNumbers: true }) : [])
      .concat(wkText ? [] : (timeText ? parseWeeksFromMeta(timeText, totalWeeks) : []));

    if (weekday && sec && weeks.length > 0) {
      if (sec[1] > maxRawSection) maxRawSection = sec[1];
      rawCourses.push({
        course,
        teacher: teacherText,
        location: locText,
        weekday,
        startSection: sec[0],
        endSection: sec[1],
        weeks,
        note: "",
      });
    } else {
      unparsedCells.push({
        row: r,
        col: cols.course,
        weekday: weekday || null,
        sectionHint: sec ? `${sec[0]}-${sec[1]}节` : secText,
        rowSpan: 1,
        text: row.filter(Boolean).join(" | "),
      });
    }
  }

  const courses = mergeImportedCourses(rawCourses, { maxSection: MAX_SECTIONS_COUNT });
  return { courses, unparsedCells, warnings: [], maxRawSection, usedBigSection };
}

export const listTablePlugin = {
  id: "list-table",
  name: "标准清单明细表",
  priority: 80,
  match(doc) {
    if (!doc?.rows?.length) return 0;
    const hit = locateListHeader(doc.rows);
    return hit ? 80 + hit.hitCount : 0;
  },
  extract(doc, ctx = {}) {
    return extractListTableDetail(doc.rows, {
      totalWeeks: ctx.totalWeeks ?? MAX_TOTAL_WEEKS,
      rowSpans: doc.rowSpans || null,
      bigSectionRanges: ctx.bigSectionRanges || null,
    });
  },
};
