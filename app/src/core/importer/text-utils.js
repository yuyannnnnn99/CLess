// 导入解析共用文本与元数据辅助函数（供内置插件与社区插件共用）
import { MAX_SECTIONS_COUNT, MAX_TOTAL_WEEKS } from "../constants.js";

export const DAY_PATTERNS = [
  /^(?:星期一|周一|礼拜一|Monday|Mon\.?)$/i,
  /^(?:星期二|周二|礼拜二|Tuesday|Tues?\.?)$/i,
  /^(?:星期三|周三|礼拜三|Wednesday|Wed\.?)$/i,
  /^(?:星期四|周四|礼拜四|Thursday|Thurs?\.?)$/i,
  /^(?:星期五|周五|礼拜五|Friday|Fri\.?)$/i,
  /^(?:星期六|周六|礼拜六|Saturday|Sat\.?)$/i,
  /^(?:星期日|星期天|周日|周天|礼拜日|礼拜天|Sunday|Sun\.?)$/i,
];

export const DAY_INCLUDE_TOKENS = [
  ["星期一", "周一", "礼拜一", "Monday"],
  ["星期二", "周二", "礼拜二", "Tuesday"],
  ["星期三", "周三", "礼拜三", "Wednesday"],
  ["星期四", "周四", "礼拜四", "Thursday"],
  ["星期五", "周五", "礼拜五", "Friday"],
  ["星期六", "周六", "礼拜六", "Saturday"],
  ["星期日", "星期天", "周日", "周天", "礼拜日", "礼拜天", "Sunday"],
];

const CN_DAY_CHAR = { "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "日": 7, "天": 7 };
const CN_NUM = { "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8 };

export function resolveBigSectionByIndex(k, bigSectionRanges = null) {
  if (!Number.isInteger(k) || k < 1) return null;
  const custom = Array.isArray(bigSectionRanges) ? bigSectionRanges[k - 1] : null;
  if (Array.isArray(custom) && custom.length >= 2) {
    const a = Number(custom[0]), b = Number(custom[1]);
    if (Number.isInteger(a) && Number.isInteger(b) && a >= 1 && b >= a) return [a, b];
  }
  return [(k - 1) * 2 + 1, k * 2];
}

export function hasBigSectionLabel(text) {
  return /第([一二三四五六七八1-8])大节/.test(String(text || ""));
}

export function matchWeekdayCell(cell, { allowBare = false } = {}) {
  const s = String(cell || "").trim();
  if (!s || s.length > 24) return null;
  for (let i = 0; i < DAY_PATTERNS.length; i++) {
    if (DAY_PATTERNS[i].test(s)) return i + 1;
  }
  for (let i = 0; i < DAY_INCLUDE_TOKENS.length; i++) {
    if (DAY_INCLUDE_TOKENS[i].some(tok => s.includes(tok))) return i + 1;
  }
  if (allowBare) {
    if (/^[1-7]$/.test(s)) return Number(s);
    if (CN_DAY_CHAR[s]) return CN_DAY_CHAR[s];
  }
  return null;
}

export function scoreWeekdayRow(row) {
  let count = 0;
  for (const cell of row || []) if (matchWeekdayCell(cell)) count++;
  return count;
}

export function matchSectionLabel(text, bigSectionRanges = null) {
  const s = String(text || "").trim();
  if (!s) return null;
  const big = s.match(/第([一二三四五六七八1-8])大节/);
  if (big) {
    const k = CN_NUM[big[1]] || Number(big[1]);
    if (k >= 1 && k <= 8) return resolveBigSectionByIndex(k, bigSectionRanges);
  }
  const range = s.match(/第?\s*(\d{1,2})\s*[-~～,，到至]\s*(\d{1,2})\s*(?:小?节)?/);
  if (range) {
    const a = Number(range[1]), b = Number(range[2]);
    if (a >= 1 && b >= a && b <= 20) return [a, b];
  }
  const single = s.match(/第\s*(\d{1,2})\s*小?节/) || s.match(/^(?:上午|下午|晚上|晚间)?\s*(\d{1,2})$/);
  if (single) {
    const n = Number(single[1]);
    if (n >= 1 && n <= 20) return [n, n];
  }
  return null;
}

export function parseRowSectionAnchor(leftCells, bigSectionRanges = null) {
  const cells = (leftCells || []).map(x => String(x || "").trim()).filter(Boolean);
  if (!cells.length) return null;
  for (let i = cells.length - 1; i >= 0; i--) {
    const hit = matchSectionLabel(cells[i], bigSectionRanges);
    if (hit) return hit;
  }
  return matchSectionLabel(cells.join(" "), bigSectionRanges);
}

const WEEK_EXPR = "(?:\\d+\\s*-\\s*\\d+|\\d+)(?:\\s*[,，、]\\s*(?:\\d+\\s*-\\s*\\d+|\\d+))*";

export function expandWeekNumbers(expr, odd, even, totalWeeks = MAX_TOTAL_WEEKS) {
  const weeks = [];
  for (const seg of String(expr || "").split(/[,，、;；]/)) {
    const t = seg.trim();
    const mm = t.match(/^(\d+)\s*-\s*(\d+)$/);
    if (mm) {
      const a = Number(mm[1]), b = Math.min(Number(mm[2]), totalWeeks);
      for (let i = a; i <= b; i++) {
        if (odd && i % 2 === 0) continue;
        if (even && i % 2 === 1) continue;
        if (i >= 1) weeks.push(i);
      }
    } else if (/^\d+$/.test(t)) {
      const n = Number(t);
      if (n >= 1 && n <= totalWeeks) weeks.push(n);
    }
  }
  return [...new Set(weeks)].sort((a, b) => a - b);
}

export function parseWeeksFromMeta(text, totalWeeks = MAX_TOTAL_WEEKS, { allowBareNumbers = false } = {}) {
  let s = String(text || "");
  const all = [];

  // 1) 正方大括号 {第1-16周|单周}：先单独提取并剥离
  const braceRe = new RegExp(`\\{(?:第)?(${WEEK_EXPR})([^}]*)\\}`, "g");
  s = s.replace(braceRe, (full, expr, tail) => {
    const segOdd = /单/.test(tail);
    const segEven = /双/.test(tail);
    all.push(...expandWeekNumbers(expr, segOdd, segEven, totalWeeks));
    return " ";
  });

  // 2) 通用带「周」标记（兼容分号/逗号分隔及单双周混写）
  const weekRe = new RegExp(`(${WEEK_EXPR})([^0-9\\n;；,，]{0,8}周(?:\\s*[（(\\[]?(?:单|双)周?[)）\\]])?)`, "g");
  for (const m of s.matchAll(weekRe)) {
    const after = s.slice(m.index + m[0].length);
    if (/^\s*小?节/.test(after)) continue;
    const segOdd = /单/.test(m[2]);
    const segEven = /双/.test(m[2]);
    all.push(...expandWeekNumbers(m[1], segOdd, segEven, totalWeeks));
  }

  // 3) 带单/双标记但省略「周」字的分段（如 1-8(单), 10-16(双)）
  const parityNoWeekRe = new RegExp(`(${WEEK_EXPR})\\s*[（(\\[]?(单|双)周?[)）\\]]?`, "g");
  for (const m of s.matchAll(parityNoWeekRe)) {
    const after = s.slice(m.index + m[0].length);
    if (/^\s*小?节/.test(after)) continue;
    all.push(...expandWeekNumbers(m[1], m[2] === "单", m[2] === "双", totalWeeks));
  }

  // 4) 方括号显式含「周」（如 [1-16周]），避免误吃班号 [1]/[2]
  const bracketRe = new RegExp(`\\[(${WEEK_EXPR})\\s*周([^\\]]*)\\](?!\\s*小?节)`, "g");
  for (const m of s.matchAll(bracketRe)) {
    all.push(...expandWeekNumbers(m[1], /单/.test(m[2]), /双/.test(m[2]), totalWeeks));
  }

  if (all.length > 0) return [...new Set(all)].sort((a, b) => a - b);

  // 5) 专用「周次」列允许纯数字区间（如清单明细表直接写 "1-16" 或 "1-8,10-14"）
  if (allowBareNumbers) {
    for (const seg of String(text || "").split(/[,，、;；]+/)) {
      const t = seg.trim();
      if (!t) continue;
      const odd = /单/.test(t);
      const even = /双/.test(t);
      const clean = t.replace(/[第周()（）\[\]\s单双]/g, "");
      if (/^\d+(?:-\d+)?$/.test(clean)) {
        all.push(...expandWeekNumbers(clean, odd, even, totalWeeks));
      }
    }
    if (all.length > 0) return [...new Set(all)].sort((a, b) => a - b);
  }

  // 6) 纯“单周”/“双周”无具体数字保底
  if (/单周/.test(text || "")) return expandWeekNumbers(`1-${Math.min(totalWeeks, 16)}`, true, false, totalWeeks);
  if (/双周/.test(text || "")) return expandWeekNumbers(`1-${Math.min(totalWeeks, 16)}`, false, true, totalWeeks);
  return [];
}

export function parseSectionsFromMeta(text, { allowBareNumbers = false, bigSectionRanges = null } = {}) {
  const s = String(text || "").trim();
  if (!s) return null;

  const big = s.match(/第([一二三四五六七八1-8])大节/);
  if (big) {
    const k = CN_NUM[big[1]] || Number(big[1]);
    if (k >= 1 && k <= 8) return resolveBigSectionByIndex(k, bigSectionRanges);
  }

  const patterns = [
    /\[([^\]]*小?节)\]/g,
    /[（(]([^()（）]*小?节)[)）]/g,
    /(?:星期[一二三四五六日天]|周[一二三四五六日天])?第\s*(\d+(?:\s*[-~～,，]\s*\d+)*)\s*小?节/g,
    /(\d{1,2}\s*[-~～,，]\s*\d{1,2}(?:\s*[-~～,，]\s*\d{1,2})*)\s*小?节/g,
  ];
  for (const re of patterns) {
    for (const m of s.matchAll(re)) {
      const nums = [...(m[1] || m[0]).matchAll(/\d+/g)].map(x => Number(x[0])).filter(n => n >= 1 && n <= 20);
      if (nums.length >= 1) return [Math.min(...nums), Math.max(...nums)];
    }
  }

  if (allowBareNumbers) {
    const stripped = s.replace(/[第小节()（）\[\]\s]/g, "");
    if (/^\d{1,2}(?:[-~～,，]\d{1,2})*$/.test(stripped)) {
      const nums = [...stripped.matchAll(/\d+/g)].map(x => Number(x[0])).filter(n => n >= 1 && n <= 20);
      if (nums.length >= 1) return [Math.min(...nums), Math.max(...nums)];
    }
  }
  return null;
}

export function hasWeekOrMetaLine(line) {
  const s = String(line || "").trim();
  if (!s) return false;
  if (/\[周\]|\(周\)|（周）/.test(s)) return true;
  if (/\{第?[\d,\-、]+周/.test(s)) return true;
  if (/\d+(?:\s*[-,，]\s*\d+)*\s*周/.test(s)) return true;
  if (/\d+\s*-\s*\d+\s*[（(]?(?:单|双)[)）]?/.test(s)) return true;
  if (/(?:单周|双周)/.test(s) && /节|周/.test(s)) return true;
  return false;
}

export function cleanCourseTitle(name) {
  return String(name || "")
    .replace(/^[★◇●•·\s]+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function isPureTagLine(line) {
  return /^\([^)]*\d[^)]*\)$/.test(line) && !/[,、]/.test(line);
}

export function looksLikeLocation(line) {
  return /楼|室|馆|场|区|机房|实验室|中心|广场|[A-Za-z]-?\d{2,}|\d{3,4}/.test(line);
}

export function isNoiseCell(text) {
  const s = String(text || "").trim();
  if (!s || s.length <= 1) return true;
  if (/^(?:备注|说明|注|打印日期|打印时间|制表|学院|班级|学号|姓名|专业|课表|午休|晚休|课间|无|空|待定|未排课)[：:：\s]?/.test(s)) return true;
  if (/^[-=*─━_\s/\\|]+$/.test(s)) return true;
  return false;
}

export function maxSectionWarning(maxRawSection) {
  if (maxRawSection > MAX_SECTIONS_COUNT) {
    return `课表包含第 ${maxRawSection} 节，超过当前支持上限 ${MAX_SECTIONS_COUNT} 节，超限节次已按第 ${MAX_SECTIONS_COUNT} 节处理，请核对`;
  }
  return "";
}
