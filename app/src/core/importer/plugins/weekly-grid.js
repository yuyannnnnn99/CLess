// 内置插件 1：标准周课表二维网格提取器（周一~周日列 × 节次行，覆盖强智/正方/青果/通用网格）
import { MAX_SECTIONS_COUNT, MAX_TOTAL_WEEKS } from "../../constants.js";
import { mergeImportedCourses } from "../../engine.js";
import {
  matchWeekdayCell,
  parseRowSectionAnchor,
  hasBigSectionLabel,
  parseWeeksFromMeta,
  parseSectionsFromMeta,
  hasWeekOrMetaLine,
  cleanCourseTitle,
  isPureTagLine,
  looksLikeLocation,
  isNoiseCell,
} from "../text-utils.js";

function splitCellIntoBlocks(cell) {
  const raw = String(cell || "").replace(/\r\n?/g, "\n").trim();
  if (!raw || raw.length <= 2) return [];
  const coarse = raw
    .split(/\n\s*\n+|\n[-=*─━]{3,}\n|[◇★]+/)
    .map(s => s.trim())
    .filter(s => s.length > 2);

  const out = [];
  for (const block of coarse) {
    const lines = block.split("\n").map(s => s.trim()).filter(Boolean);
    const metaIndices = [];
    for (let i = 0; i < lines.length; i++) {
      if (hasWeekOrMetaLine(lines[i])) metaIndices.push(i);
    }
    if (metaIndices.length <= 1) {
      out.push(block);
      continue;
    }
    const firstOffset = metaIndices[0];
    let start = 0;
    for (let k = 1; k < metaIndices.length; k++) {
      const prevMeta = metaIndices[k - 1];
      const curMeta = metaIndices[k];
      let splitAt = curMeta;
      if (firstOffset >= 2 && curMeta - prevMeta >= 3 && curMeta - 2 > prevMeta + 1 && !looksLikeLocation(lines[curMeta - 2])) {
        splitAt = curMeta - 2;
      } else if (curMeta - prevMeta >= 2) {
        splitAt = curMeta - 1;
      }
      if (splitAt > start) {
        out.push(lines.slice(start, splitAt).join("\n"));
        start = splitAt;
      }
    }
    if (start < lines.length) out.push(lines.slice(start).join("\n"));
  }
  return out;
}

function parseBlockToCourse(block, weekday, fallbackSec, totalWeeks, bigSectionRanges = null) {
  const lines = block.split("\n").map(s => s.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  if (/^备注[：:]/.test(lines[0])) return null;

  // 支持单行斜杠分隔：课程/教师/1-16周/地点
  if (lines.length === 1 && lines[0].includes("/")) {
    const parts = lines[0].split("/").map(s => s.trim()).filter(Boolean);
    if (parts.length >= 2 && hasWeekOrMetaLine(lines[0])) {
      const weeks = parseWeeksFromMeta(lines[0], totalWeeks);
      const sec = parseSectionsFromMeta(lines[0], { bigSectionRanges }) || fallbackSec;
      if (weeks.length && sec) {
        return {
          course: cleanCourseTitle(parts[0]),
          teacher: parts[1] && !hasWeekOrMetaLine(parts[1]) ? parts[1] : "",
          location: parts.find(p => p !== parts[0] && !hasWeekOrMetaLine(p) && looksLikeLocation(p)) || "",
          weekday,
          startSection: sec[0],
          endSection: sec[1],
          weeks,
          note: "",
        };
      }
    }
  }

  const metaIdx = lines.findIndex(l => hasWeekOrMetaLine(l));
  if (metaIdx < 0) return null;

  const meta = lines[metaIdx];
  let name = "";
  let midLines = [];
  if (metaIdx === 0) {
    const stripped = cleanCourseTitle(
      meta
        .replace(/\{[^}]*\}|\[[^\]]*\]|（[^）]*）|\([^)]*\)/g, " ")
        .replace(/(?:星期[一二三四五六日天]|周[一二三四五六日天])?第?\s*\d+(?:\s*[-,，、]\s*\d+)*\s*[周节]/g, " ")
    );
    if (!stripped || /^(?:备注|说明|打印日期)/.test(stripped)) return null;
    name = stripped;
  } else {
    name = cleanCourseTitle(lines[0]);
    if (!name || /^(?:备注|说明|打印日期)/.test(name)) return null;
    midLines = lines.slice(1, metaIdx).filter(l => !isPureTagLine(l));
  }
  const afterLines = lines.slice(metaIdx + 1);

  let teacher = midLines.join(",");
  let location = "";
  if (afterLines.length >= 2 && !teacher) {
    if (!looksLikeLocation(afterLines[0])) {
      teacher = afterLines[0];
      location = afterLines.slice(1).join(" ");
    } else if (!looksLikeLocation(afterLines[1])) {
      location = afterLines[0];
      teacher = afterLines[1];
    } else {
      location = afterLines.join(" ");
    }
  } else {
    location = afterLines.join(" ");
  }

  const sec = parseSectionsFromMeta(block, { bigSectionRanges }) || fallbackSec;
  const weeks = parseWeeksFromMeta(meta, totalWeeks);
  if (!sec || weeks.length === 0) return null;

  return {
    course: name,
    teacher: teacher.trim(),
    location: location.trim(),
    weekday,
    startSection: sec[0],
    endSection: sec[1],
    weeks,
    note: "",
  };
}

function locateWeekdayHeader(rows) {
  for (let r = 0; r < Math.min(rows.length, 25); r++) {
    const colDay = [];
    let count = 0;
    for (let c = 0; c < rows[r].length; c++) {
      const hit = matchWeekdayCell(rows[r][c]);
      colDay[c] = hit ?? null;
      if (hit) count++;
    }
    if (count >= 5) return { headRow: r, colDay };
  }
  return null;
}

export function extractWeeklyGridDetail(rows, { totalWeeks = MAX_TOTAL_WEEKS, rowSpans = null, bigSectionRanges = null } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { courses: [], unparsedCells: [], warnings: [], maxRawSection: 0, usedBigSection: false };
  }
  const header = locateWeekdayHeader(rows);
  if (!header) return { courses: [], unparsedCells: [], warnings: [], maxRawSection: 0, usedBigSection: false };

  const { headRow, colDay } = header;
  const firstDayCol = colDay.findIndex(Boolean);
  const rowAnchors = [];
  let usedBigSection = false;
  for (let r = headRow + 1; r < rows.length; r++) {
    const leftCells = rows[r].slice(0, Math.max(1, firstDayCol));
    if (leftCells.some(c => hasBigSectionLabel(c))) usedBigSection = true;
    rowAnchors[r] = parseRowSectionAnchor(leftCells, bigSectionRanges);
  }

  const rawCourses = [];
  const unparsedCells = [];
  let maxRawSection = 0;

  for (let r = headRow + 1; r < rows.length; r++) {
    // 跳过整行以「备注/说明/打印」开头的表尾行
    const leftText = rows[r].slice(0, Math.max(1, firstDayCol)).join(" ").trim();
    if (/^(?:备注|说明|注|打印日期|打印时间|未排课)[：:：\s]?/.test(leftText)) continue;

    for (let c = 0; c < rows[r].length; c++) {
      const weekday = colDay[c];
      if (!weekday) continue;
      const cellText = String(rows[r][c] || "").trim();
      if (!cellText || isNoiseCell(cellText)) continue;

      const span = Math.max(1, Number(rowSpans?.[r]?.[c] || 1));
      let fallbackSec = rowAnchors[r] || null;
      if (fallbackSec && span > 1) {
        const endRow = Math.min(rows.length - 1, r + span - 1);
        const endAnchor = rowAnchors[endRow];
        if (endAnchor) fallbackSec = [fallbackSec[0], Math.max(fallbackSec[1], endAnchor[1])];
        else if (fallbackSec[0] === fallbackSec[1]) {
          const effectiveSpan = Math.max(1, endRow - r + 1);
          fallbackSec = [fallbackSec[0], Math.min(20, fallbackSec[0] + effectiveSpan - 1)];
        }
      }

      const blocks = splitCellIntoBlocks(cellText);
      const failedBlocks = [];
      for (const block of blocks) {
        if (isNoiseCell(block)) continue;
        if (hasBigSectionLabel(block)) usedBigSection = true;
        const cour = parseBlockToCourse(block, weekday, fallbackSec, totalWeeks, bigSectionRanges);
        if (cour) {
          if (cour.endSection > maxRawSection) maxRawSection = cour.endSection;
          rawCourses.push(cour);
        } else {
          failedBlocks.push(block);
        }
      }

      if (failedBlocks.length > 0) {
        unparsedCells.push({
          row: r,
          col: c,
          weekday,
          sectionHint: fallbackSec ? `${fallbackSec[0]}-${fallbackSec[1]}节` : (leftText || ""),
          rowSpan: span,
          text: failedBlocks.join("\n---\n"),
        });
      }
    }
  }

  const courses = mergeImportedCourses(rawCourses, { maxSection: MAX_SECTIONS_COUNT });
  return { courses, unparsedCells, warnings: [], maxRawSection, usedBigSection };
}

export const weeklyGridPlugin = {
  id: "weekly-grid",
  name: "标准周课表网格",
  priority: 100,
  match(doc) {
    if (!doc?.rows?.length) return 0;
    return locateWeekdayHeader(doc.rows) ? 100 : 0;
  },
  extract(doc, ctx = {}) {
    return extractWeeklyGridDetail(doc.rows, {
      totalWeeks: ctx.totalWeeks ?? MAX_TOTAL_WEEKS,
      rowSpans: doc.rowSpans || null,
      bigSectionRanges: ctx.bigSectionRanges || null,
    });
  },
};
