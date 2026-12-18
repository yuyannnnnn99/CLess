// AI 指令翻译、生效课表二次定位、口语撤销、简单事项识别、全局作息校验与确定性事实计算（零框架依赖）
import {
  MIN_SECTIONS_COUNT,
  MAX_SECTIONS_COUNT,
  DEFAULT_SECTIONS_COUNT,
  WEEK_NAMES,
  VALID_ENTRY_KINDS,
} from "./constants.js";
import {
  clampInt,
  formatHHMM,
  toMinutes,
  fromMinutes,
  getPeriodCounts,
  getPeriodBreakSections,
  getLongBreakSections,
  getBigSectionRanges,
  formatBigSectionMapText,
  normalizeTimeRule,
  validateSectionsChronology,
  generateSectionsFromRule,
  makeWeeksClamped,
  bitAt,
  weeksArrayFromBitmap,
  parseWeeksInput,
  formatWeeksText,
  bitmapFor,
  effectiveWeeks,
  todayDateStr,
  addDaysToDateStr,
  weekFromDate,
  sectionsFromTime,
  sectionsFromPeriod,
  parseSectionRange,
  normalizeChineseSectionNums,
  parseRelativeSectionShift,
} from "./time.js";
import { resolveWeek } from "./engine.js";

let adjIdSeq = 0;
export function nextAdjId() {
  return `a${Date.now()}-${++adjIdSeq}`;
}

function rangeStep(start, end, step) {
  const r = [];
  for (let i = start; i <= end; i += step) r.push(i);
  return r;
}

function parseWeekdayNumber(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 7 ? n : null;
}

function normCourseName(x) {
  return String(x || "").replace(/[课\s()（）]/g, "").toLowerCase();
}

function isSubsequence(needle, hay) {
  let i = 0;
  for (const ch of hay) if (ch === needle[i]) i++;
  return i === needle.length;
}

const EVENT_HINT_RE = /(讲座|报告会?|宣讲会?|沙龙|论坛|研讨会?|会议|例会|开会|组会|小组讨论|讨论会?|答辩|面试|笔试|考试|测验|期中|期末|补考|班会|活动|聚餐|社团|排练|值班|志愿|打卡|自习|约见|预约)/;

export function inferEntryKind(ins) {
  if (VALID_ENTRY_KINDS.has(ins?.kind)) return ins.kind;
  if (VALID_ENTRY_KINDS.has(ins?.target?.kind)) return ins.target.kind;
  if (VALID_ENTRY_KINDS.has(ins?.change?.kind)) return ins.change.kind;
  const course = String(ins?.target?.course || "");
  const phrase = String(ins?.originalPhrase || "");
  if (EVENT_HINT_RE.test(course)) return "event";
  if (EVENT_HINT_RE.test(phrase) && !/(补课|加课|选修课|实验课|体育课)/.test(phrase)) return "event";
  return "course";
}

const FULL_TERM_RE = /(?:一?整个?学期|全学期|所有周次?|全部周次?)/;
const THIS_WEEK_ONLY_PHRASE_RE = /(?:仅本周|就这周|只改这周|只调这周|仅这一周|只这周)/;
const FROM_THIS_WEEK_RE = /(?:从?这周(?:开始|起|及以后|以后)|从?本周(?:开始|起|及以后|以后))/;
const PHRASE_WEEK_RANGE_RE = /第?\s*(?:\d{1,2}|[一二三四五六七八九十]+)\s*周?\s*(?:到|至|-|~|～|—|–)\s*第?\s*(?:\d{1,2}|[一二三四五六七八九十]+)\s*周(?:\s*[（(]?(?:单|双)周?[)）]?)?/;

export function scopeOfInstruction(kind, target, currentWeek, totalWeeks, originalPhrase = "") {
  const rawWk = String(target?.week || "").trim();
  const phrase = String(originalPhrase || "").trim();
  const explicitThisWeek = THIS_WEEK_ONLY_PHRASE_RE.test(phrase);

  // 若模型漏填 target.week 但原话明确说了周次区间（如「第一周到第12周」），确定性兜底抽取
  let wk = rawWk;
  if (!wk && phrase && !explicitThisWeek) {
    const mRange = phrase.match(PHRASE_WEEK_RANGE_RE);
    if (mRange) wk = mRange[0];
  }

  const parsed = wk ? parseWeeksInput(wk, totalWeeks) : [];
  const wantsFullTerm = !explicitThisWeek && (FULL_TERM_RE.test(wk) || (!wk && FULL_TERM_RE.test(phrase)));

  if (kind === "from_now_on") {
    // 若给出了明确起止多周范围（如 1-12 周）且未覆盖到学期末，按 specific_weeks 精确落库不越界
    if (parsed.length > 1 && parsed[parsed.length - 1] < totalWeeks) {
      return { kind: "specific_weeks", weeks: makeWeeksClamped(totalWeeks, parsed) };
    }
    if (wantsFullTerm) {
      return { kind: "from_now_on", startWeek: 1, weeks: null };
    }
    let startWeek;
    if (parsed.length > 0) startWeek = parsed[0];
    else if (FROM_THIS_WEEK_RE.test(wk) || FROM_THIS_WEEK_RE.test(phrase)) {
      startWeek = currentWeek;
    } else {
      const m = wk.match(/\d+/);
      startWeek = m ? Number(m[0]) : Math.min(currentWeek + 1, totalWeeks);
    }
    return { kind, startWeek: clampInt(startWeek, 1, totalWeeks, Math.min(currentWeek + 1, totalWeeks)), weeks: null };
  }

  // 即使模型误标 this_week_only，只要存在多周区间、单双周、全学期或非当前周的显式周次，绝不静默降级为仅本周
  const hasExplicitMultiOrOther = parsed.length > 1
    || (parsed.length === 1 && parsed[0] !== currentWeek)
    || /[单双]/.test(wk);
  if (kind === "specific_weeks" || (kind !== "this_week_only" && wk) || (hasExplicitMultiOrOther && !explicitThisWeek)) {
    if (parsed.length > 0) return { kind: "specific_weeks", weeks: makeWeeksClamped(totalWeeks, parsed) };
    if (wk.includes("单")) return { kind: "specific_weeks", weeks: makeWeeksClamped(totalWeeks, rangeStep(1, totalWeeks, 2)) };
    if (wk.includes("双")) return { kind: "specific_weeks", weeks: makeWeeksClamped(totalWeeks, rangeStep(2, totalWeeks, 2)) };
  }

  if (wantsFullTerm) {
    return { kind: "from_now_on", startWeek: 1, weeks: null };
  }

  return { kind: "this_week_only", weeks: null };
}

function hasCourseInScope(base, scope, anchorWeek, totalWeeks) {
  if (typeof base?.weeks !== "string") return true;
  const eff = bitmapFor(scope, anchorWeek, totalWeeks);
  for (let w = 1; w <= totalWeeks; w++) {
    if (bitAt(eff, w) && bitAt(base.weeks, w)) return true;
  }
  return false;
}

function safeResolveWeek(bases, adjustments, settings, week) {
  try {
    return resolveWeek(bases, adjustments, settings, week);
  } catch {
    try {
      return resolveWeek(bases, [], settings, week);
    } catch {
      return { sessions: [], nonCurrentSessions: [], conflicts: [] };
    }
  }
}

// 构造目标周范围内的生效课表候选池（支持在已调过/已临时加课与事项上二次定位）
export function buildEffectiveCandidates(bases, adjustments, settings, scope, anchorWeek) {
  const totalWeeks = settings?.totalWeeks || 19;
  const effBitmap = bitmapFor(scope, anchorWeek, totalWeeks);
  const targetWeeks = weeksArrayFromBitmap(effBitmap);
  const weeksToScan = targetWeeks.length > 0 ? targetWeeks : [clampInt(anchorWeek, 1, totalWeeks, 1)];

  const activeMap = new Map();
  for (const w of weeksToScan) {
    const res = safeResolveWeek(bases, adjustments, settings, w);
    for (const s of res.sessions) {
      if (!activeMap.has(s.id)) {
        activeMap.set(s.id, {
          ...s,
          activeWeeks: [w],
          inTargetScope: true,
        });
      } else {
        activeMap.get(s.id).activeWeeks.push(w);
      }
    }
  }

  // 补充未命中当前 scope 的全部课程/临时加课，用于区分「找不到课」与「目标周次无课」
  const allMap = new Map(activeMap);
  for (const b of bases || []) {
    if (!allMap.has(b.id)) {
      allMap.set(b.id, {
        ...b,
        kind: VALID_ENTRY_KINDS.has(b.kind) ? b.kind : "course",
        activeWeeks: [],
        inTargetScope: false,
      });
    }
  }
  for (const a of adjustments || []) {
    if (a?.status !== "active" || a.type !== "add") continue;
    const addId = `add:${a.id}`;
    if (!allMap.has(addId)) {
      const entryKind = VALID_ENTRY_KINDS.has(a.target?.kind)
        ? a.target.kind
        : VALID_ENTRY_KINDS.has(a.change?.kind) ? a.change.kind : "course";
      allMap.set(addId, {
        id: addId,
        adjId: a.id,
        course: a.target?.course || (entryKind === "event" ? "临时事项" : "加课"),
        teacher: a.target?.teacher || "",
        location: a.change?.location || "",
        note: a.target?.note || "",
        weekday: a.change?.weekday,
        startSection: a.change?.startSection,
        endSection: a.change?.endSection,
        weeks: effectiveWeeks(a, totalWeeks),
        source: "ai",
        kind: entryKind,
        activeWeeks: [],
        inTargetScope: false,
      });
    }
  }

  return {
    activeCandidates: [...activeMap.values()],
    allCandidates: [...allMap.values()],
  };
}

// ---------- AI 候选匹配 ----------
export function matchTargetCandidates(candidates, target, bigSectionRanges = null, settings = null) {
  const said = normCourseName(target?.course);
  const list = Array.isArray(candidates) ? candidates : [];
  let cands = [];

  if (said) {
    const subHits = list.filter(b => {
      const name = normCourseName(b.course);
      return name.includes(said) || said.includes(name);
    });
    cands = subHits.length > 0
      ? subHits
      : list.filter(b => said.length >= 2 && isSubsequence(said, normCourseName(b.course)));
    // 泛称兜底：用户说「那个讲座/临时事项/那个活动」时，若仅命中 event 类型则按类型匹配
    if (cands.length === 0 && /^(讲座|事项|临时事项|活动|会议|考试)$/.test(said)) {
      cands = list.filter(b => b.kind === "event" || String(b.id || "").startsWith("add:"));
    }
  } else if (target?.weekday || target?.section) {
    cands = [...list];
  } else {
    return [];
  }

  if (target?.weekday) {
    const byDay = cands.filter(b => b.weekday === Number(target.weekday));
    if (byDay.length > 0) cands = byDay;
  }
  if (target?.section) {
    const s0 = parseSectionRange(target.section, false, bigSectionRanges);
    if (s0) {
      const bySec = cands.filter(b => b.startSection <= s0 && s0 <= b.endSection);
      if (bySec.length > 0) cands = bySec;
    } else if (settings) {
      const period = sectionsFromPeriod(target.section, settings);
      if (period) {
        const byPeriod = cands.filter(b => b.startSection <= period[1] && period[0] <= b.endSection);
        if (byPeriod.length > 0) cands = byPeriod;
      }
    }
  }
  return cands;
}

// 匹配要口语撤销的生效调整记录
function resolveRevertTargets(ins, bases, adjustments, settings, currentWeek) {
  const actives = (adjustments || []).filter(a => a && a.status === "active");
  if (actives.length === 0) return { error: "当前没有生效中的调课或临时事项可撤销" };

  const t = ins.target || {};
  const explicitId = String(t.adjustment_id || t.adjustmentId || "").trim();
  if (explicitId) {
    const exact = actives.find(a => a.id === explicitId);
    if (exact) return { isRevert: true, revertIds: [exact.id], revertTargets: [exact] };
  }

  const phrase = String(ins.originalPhrase || "");
  const isLast = ins.revert_scope === "last"
    || (!t.course && !t.weekday && /(刚才|上一条|最近|最后|撤回|撤销)/.test(phrase));
  if (isLast && !t.course && !t.weekday) {
    const latest = actives[actives.length - 1];
    return { isRevert: true, revertIds: [latest.id], revertTargets: [latest] };
  }

  const baseById = new Map((bases || []).map(b => [b.id, b]));
  const said = normCourseName(t.course);
  const wd = parseWeekdayNumber(t.weekday);

  const labelOf = (a) => {
    const sid = a.target?.sessionId;
    if (sid && baseById.has(sid)) return baseById.get(sid);
    if (sid && String(sid).startsWith("add:")) {
      const addId = String(sid).slice(4);
      const srcAdd = (adjustments || []).find(x => x.id === addId);
      if (srcAdd) return { course: srcAdd.target?.course || "", weekday: srcAdd.change?.weekday };
    }
    return { course: a.target?.course || "", weekday: a.change?.weekday };
  };

  let matched = actives.filter(a => {
    const info = labelOf(a);
    const name = normCourseName(info.course);
    const nameOk = !said || (name && (name.includes(said) || said.includes(name) || (said.length >= 2 && isSubsequence(said, name))));
    const wdOk = !wd || info.weekday === wd || a.change?.weekday === wd;
    return nameOk && wdOk;
  });

  if (matched.length === 0) {
    return { error: `没有找到与「${t.course || "该条件"}」相关的生效调课记录` };
  }

  // 优先过滤作用于当前查看周的调整；若只剩 1 条直接命中
  const totalWeeks = settings?.totalWeeks || 19;
  const inViewWeek = matched.filter(a => bitAt(effectiveWeeks(a, totalWeeks), currentWeek));
  if (inViewWeek.length > 0 && inViewWeek.length < matched.length) matched = inViewWeek;

  // 若是同一门课的跨周调课对（cancel + add 紧邻），合并为整对撤销
  if (matched.length === 2) {
    const [a0, a1] = matched;
    if ((a0.type === "cancel" && a1.type === "add") || (a0.type === "add" && a1.type === "cancel")) {
      return { isRevert: true, revertIds: matched.map(a => a.id), revertTargets: matched };
    }
  }

  if (matched.length === 1) {
    return { isRevert: true, revertIds: [matched[0].id], revertTargets: matched };
  }

  return {
    needPickRevert: matched.map(a => ({
      id: a.id,
      type: a.type,
      course: labelOf(a).course || "调课记录",
      summary: summarizeAdjustmentBrief(a, bases, adjustments, settings),
    })),
  };
}

export function summarizeAdjustmentBrief(adj, bases, adjustments, settings) {
  const totalWeeks = settings?.totalWeeks || 19;
  const baseById = new Map((bases || []).map(b => [b.id, b]));
  const nameOf = (sid, fallback = "课程") => {
    if (!sid) return fallback;
    if (baseById.has(sid)) return baseById.get(sid).course;
    if (String(sid).startsWith("add:")) {
      const src = (adjustments || []).find(x => x.id === String(sid).slice(4));
      if (src?.target?.course) return src.target.course;
    }
    return fallback;
  };
  const scopeText = adj.scope?.kind === "from_now_on"
    ? `第${adj.scope.startWeek}周起`
    : adj.scope?.kind === "specific_weeks"
      ? (formatWeeksText(adj.scope.weeks) || `第${adj.anchorWeek}周`)
      : `第${adj.anchorWeek}周`;

  if (adj.type === "add") {
    const tag = (adj.target?.kind === "event" || adj.change?.kind === "event") ? "事项" : "加课";
    const wd = WEEK_NAMES[(adj.change?.weekday || 1) - 1] || "";
    const loc = adj.change?.location ? `@${adj.change.location}` : "";
    return `${tag}:${adj.target?.course || "新增"}(${scopeText} ${wd}${adj.change?.startSection}-${adj.change?.endSection}节${loc})`;
  }
  if (adj.type === "cancel") {
    const course = nameOf(adj.target?.sessionId, adj.target?.course || "课程");
    return `停课:${course}(${scopeText})`;
  }
  if (adj.type === "swap") {
    const aName = nameOf(adj.target?.sessionId, adj.target?.course || "课程A");
    const bName = nameOf(adj.swapWith?.sessionId, adj.swapWith?.course || "课程B");
    return `对调:${aName}↔${bName}(${scopeText})`;
  }
  const course = nameOf(adj.target?.sessionId, adj.target?.course || "课程");
  const wd = adj.change?.weekday ? WEEK_NAMES[adj.change.weekday - 1] : "";
  const sec = adj.change?.startSection ? `${adj.change.startSection}-${adj.change.endSection}节` : "";
  const loc = adj.change?.location ? `@${adj.change.location}` : "";
  return `调课:${course}→${wd}${sec}${loc}(${scopeText},共${weeksArrayFromBitmap(effectiveWeeks(adj, totalWeeks)).length}周)`;
}

// ---------- AI 指令落库转换（按动作职责拆分为独立纯函数） ----------
function resolveInstructionContext(ins, settings, currentWeek) {
  const t = { ...(ins.target || {}) };
  const c = { ...(ins.change || {}) };
  const totalWeeks = settings.totalWeeks;

  if (c.new_week_scope === "from_now_on" && !t.week && typeof ins.originalPhrase === "string") {
    const m = ins.originalPhrase.match(/(?:第?\s*(\d{1,2})\s*周)[^\d]{0,6}(?:及以后|以后|之后|往后|起|开始)/);
    if (m) t.week = m[1];
  }

  let srcDateInfo = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t.date || "")) {
    try { srcDateInfo = weekFromDate(settings, t.date); }
    catch (e) { return { error: e.message }; }
    if (!parseWeekdayNumber(t.weekday)) t.weekday = srcDateInfo.weekday;
    if (!t.week && c.new_week_scope !== "from_now_on") t.week = `第${srcDateInfo.week}周`;
  }

  let dstDateInfo = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(c.new_date || "")) {
    try { dstDateInfo = weekFromDate(settings, c.new_date); }
    catch (e) { return { error: e.message }; }
    if (!parseWeekdayNumber(c.new_weekday)) c.new_weekday = dstDateInfo.weekday;
  }

  let scope = scopeOfInstruction(c.new_week_scope, t, currentWeek, totalWeeks, ins.originalPhrase);
  if (c.new_week_scope === "from_now_on" && srcDateInfo) {
    scope = { kind: "from_now_on", startWeek: Math.min(srcDateInfo.week, totalWeeks), weeks: null };
  } else if (ins.action === "add" && dstDateInfo && (!c.new_week_scope || c.new_week_scope === "this_week_only")) {
    scope = { kind: "specific_weeks", weeks: makeWeeksClamped(totalWeeks, [dstDateInfo.week]) };
  } else if (ins.action === "add" && srcDateInfo && !dstDateInfo && (!c.new_week_scope || c.new_week_scope === "this_week_only")) {
    scope = { kind: "specific_weeks", weeks: makeWeeksClamped(totalWeeks, [srcDateInfo.week]) };
  } else if (ins.action === "reschedule" && dstDateInfo && !srcDateInfo && (!c.new_week_scope || c.new_week_scope === "this_week_only")) {
    scope = { kind: "specific_weeks", weeks: makeWeeksClamped(totalWeeks, [dstDateInfo.week]) };
  }

  const anchorWeek = srcDateInfo ? srcDateInfo.week : currentWeek;
  const newWeekday = parseWeekdayNumber(c.new_weekday) ?? (ins.action === "add" ? parseWeekdayNumber(t.weekday) : null);
  return { t, c, totalWeeks, srcDateInfo, dstDateInfo, scope, anchorWeek, newWeekday };
}

function buildAddAdjustment(ins, ctx, settings) {
  const { t, c, dstDateInfo, scope, anchorWeek, newWeekday } = ctx;
  const entryKind = inferEntryKind(ins);
  const title = String(t.course || "").trim();
  if (!title || !newWeekday) return { error: entryKind === "event" ? "新增事项缺少名称或有效星期" : "新增课程缺少课程名或有效星期" };
  const bigRanges = getBigSectionRanges(settings?.timeRule, settings?.sectionsCount);
  const sectionInput = c.new_section || t.section;
  const sec = sectionsFromTime(sectionInput, settings.sections);
  const numStart = parseSectionRange(sectionInput, false, bigRanges);
  const numEnd = parseSectionRange(sectionInput, true, bigRanges);
  const period = !sec && numStart === null ? sectionsFromPeriod(sectionInput, settings) : null;
  const s1 = clampInt(
    sec ? sec[0] : (numStart ?? period?.[0] ?? 1),
    1, settings.sectionsCount, 1
  );
  const s2 = clampInt(
    sec ? sec[1] : (numEnd ?? (period ? Math.min(period[1], s1 + 1) : Math.min(s1 + 1, settings.sectionsCount))),
    s1, settings.sectionsCount, s1
  );
  const loc = String(c.new_location || t.location || "").trim() || null;
  const note = String(c.note || t.note || "").trim();
  const targetObj = { course: title, kind: entryKind };
  if (note) targetObj.note = note;
  return {
    adjustment: {
      id: nextAdjId(),
      type: "add",
      status: "active",
      anchorWeek: dstDateInfo ? dstDateInfo.week : anchorWeek,
      scope,
      target: targetObj,
      change: { weekday: newWeekday, startSection: s1, endSection: Math.max(s1, s2), location: loc, kind: entryKind },
    },
  };
}

function resolveTargetCandidatePool(ctx, bases, adjustments, settings, pickedTargetId) {
  const { t, totalWeeks, scope, anchorWeek } = ctx;
  const hasActiveAdj = Array.isArray(adjustments) && adjustments.some(a => a && a.status === "active");
  const { activeCandidates, allCandidates } = hasActiveAdj
    ? buildEffectiveCandidates(bases, adjustments, settings, scope, anchorWeek)
    : {
        activeCandidates: (bases || []).filter(b => hasCourseInScope(b, scope, anchorWeek, totalWeeks)),
        allCandidates: bases || [],
      };

  const picked = pickedTargetId ? allCandidates.find(b => b.id === pickedTargetId) : null;
  if (picked) return { target: picked, activeCandidates, allCandidates };

  const bigRanges = getBigSectionRanges(settings?.timeRule, settings?.sectionsCount);
  const cands = matchTargetCandidates(activeCandidates, t, bigRanges, settings);
  if (cands.length === 0) {
    const anyCands = matchTargetCandidates(allCandidates, t, bigRanges, settings);
    if (anyCands.length === 0) return { error: `课表里没找到「${t.course || "该课程"}」` };
    return { error: `「${anyCands[0].course}」在目标周次内没有课` };
  }
  if (cands.length > 1) return { needPickTarget: cands };
  return { target: cands[0], activeCandidates, allCandidates };
}

function computeRescheduleSections(c, ins, target, settings) {
  const rawShift = Number(c.section_shift);
  const shift = Number.isInteger(rawShift) && rawShift !== 0
    ? rawShift
    : (parseRelativeSectionShift(c.new_section) ?? parseRelativeSectionShift(ins.originalPhrase));
  const hasNewSection = Boolean(String(c.new_section || "").trim());

  const bigRanges = getBigSectionRanges(settings?.timeRule, settings?.sectionsCount);
  const span = Math.max(0, (target.endSection || 1) - (target.startSection || 1));
  if (shift && !sectionsFromTime(c.new_section, settings.sections) && parseSectionRange(c.new_section, false, bigRanges) === null) {
    const shiftedStart = (target.startSection || 1) + shift;
    const shiftedEnd = (target.endSection || target.startSection || 1) + shift;
    if (shiftedStart < 1 || shiftedEnd > settings.sectionsCount) {
      return { error: `平移后超出每日 1-${settings.sectionsCount} 节范围，请指定具体节次` };
    }
    return { s1: shiftedStart, s2: shiftedEnd, shift, hasNewSection };
  }

  const sec = sectionsFromTime(c.new_section, settings.sections);
  const numStart = parseSectionRange(c.new_section, false, bigRanges);
  const numEnd = parseSectionRange(c.new_section, true, bigRanges);
  const period = !sec && numStart === null ? sectionsFromPeriod(c.new_section, settings) : null;
  const singleInput = sec
    ? sec[0] === sec[1]
    : (normalizeChineseSectionNums(c.new_section || "", bigRanges).match(/\d+/g)?.length === 1) || Boolean(period);
  const s1 = clampInt(sec ? sec[0] : (numStart ?? period?.[0] ?? target.startSection), 1, settings.sectionsCount, target.startSection || 1);
  const rawS2 = clampInt(sec ? sec[1] : (numEnd ?? period?.[1] ?? target.endSection), s1, settings.sectionsCount, target.endSection || s1);
  const s2 = singleInput && span > 0
    ? Math.min(period ? period[1] : settings.sectionsCount, s1 + span)
    : Math.max(s1, rawS2);
  return { s1, s2, shift, hasNewSection };
}

function buildRescheduleAdjustment(ins, target, ctx, settings) {
  const { c, totalWeeks, srcDateInfo, dstDateInfo, scope, anchorWeek, newWeekday } = ctx;
  const secRes = computeRescheduleSections(c, ins, target, settings);
  if (secRes.error) return { error: secRes.error };

  const hasNewLoc = Boolean(String(c.new_location || "").trim());
  if (newWeekday === null && !secRes.hasNewSection && !hasNewLoc && !dstDateInfo && !secRes.shift) {
    return { error: "请补充要改到的星期、节次或教室" };
  }

  // 跨周调课（源日期与目标日期不在同一周）：拆为原周 cancel + 目标周 add 两条标准原子调整
  if (srcDateInfo && dstDateInfo && srcDateInfo.week !== dstDateInfo.week && c.new_week_scope !== "from_now_on") {
    const entryKind = VALID_ENTRY_KINDS.has(target.kind) ? target.kind : "course";
    const cancelAdj = {
      id: nextAdjId(),
      type: "cancel",
      status: "active",
      anchorWeek: srcDateInfo.week,
      scope: { kind: "specific_weeks", weeks: makeWeeksClamped(totalWeeks, [srcDateInfo.week]) },
      target: { sessionId: target.id },
      change: {},
    };
    const addAdj = {
      id: nextAdjId(),
      type: "add",
      status: "active",
      anchorWeek: dstDateInfo.week,
      scope: { kind: "specific_weeks", weeks: makeWeeksClamped(totalWeeks, [dstDateInfo.week]) },
      target: { course: target.course, teacher: target.teacher || "", note: target.note || "", kind: entryKind },
      change: {
        weekday: dstDateInfo.weekday,
        startSection: secRes.s1,
        endSection: secRes.s2,
        location: c.new_location || target.location || null,
        kind: entryKind,
      },
    };
    return { adjustments: [cancelAdj, addAdj] };
  }

  return {
    adjustment: {
      id: nextAdjId(),
      type: "reschedule",
      status: "active",
      anchorWeek,
      scope,
      target: { sessionId: target.id },
      change: {
        weekday: newWeekday || target.weekday,
        startSection: secRes.s1,
        endSection: secRes.s2,
        location: c.new_location || null,
      },
    },
  };
}

function buildSwapAdjustment(target, ctx, activeCandidates, allCandidates, settings, pickedSwapId) {
  const { c, scope, anchorWeek, newWeekday } = ctx;
  let swapWith = pickedSwapId ? allCandidates.find(b => b.id === pickedSwapId) : null;
  if (!swapWith) {
    const bigRanges = getBigSectionRanges(settings?.timeRule, settings?.sectionsCount);
    const sec = sectionsFromTime(c.new_section, settings.sections);
    const s1 = sec ? sec[0] : parseSectionRange(c.new_section, false, bigRanges);
    const period = !sec && s1 === null ? sectionsFromPeriod(c.new_section, settings) : null;
    const wd = newWeekday;
    const filterSwap = (pool) => pool.filter(b =>
      b.id !== target.id &&
      (!wd || b.weekday === wd) &&
      (!s1 || (b.startSection <= s1 && s1 <= b.endSection)) &&
      (!period || (b.startSection <= period[1] && period[0] <= b.endSection))
    );
    const swapCands = filterSwap(activeCandidates);
    if (swapCands.length === 0) {
      const allSwaps = filterSwap(allCandidates);
      if (allSwaps.length === 0) return { error: "找不到要对调的另一门课程，请补充对方的星期或节次" };
      return { error: `「${allSwaps[0].course}」在目标周次内没有课，无法对调` };
    }
    if (swapCands.length > 1) return { needPickSwap: swapCands, pickedTarget: target };
    swapWith = swapCands[0];
  }
  return {
    adjustment: {
      id: nextAdjId(),
      type: "swap",
      status: "active",
      anchorWeek,
      scope,
      target: { sessionId: target.id },
      swapWith: { sessionId: swapWith.id },
      change: {},
    },
  };
}

// ---------- 全局作息时间调整解析与确定性校验（独立走 settings 通道，不混入 Adjustment） ----------
function readOptionalInt(obj, keys) {
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null && obj[k] !== "") {
      const n = Number(obj[k]);
      return { provided: true, valid: Number.isInteger(n), value: n, key: k };
    }
  }
  return { provided: false, valid: true, value: null, key: null };
}

function readOptionalTime(obj, keys) {
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== "") {
      const raw = String(obj[k]).trim();
      const formatted = formatHHMM(raw);
      return { provided: true, valid: Boolean(formatted), value: formatted, raw, key: k };
    }
  }
  return { provided: false, valid: true, value: null, raw: "", key: null };
}

function formatPeriodSpanSummary(secs, counts) {
  const parts = [];
  if (counts.morningCount > 0 && secs[counts.morningEnd - 1]) {
    parts.push(`上午 ${secs[0].start}-${secs[counts.morningEnd - 1].end}`);
  }
  if (counts.afternoonCount > 0 && secs[counts.afternoonEnd - 1]) {
    parts.push(`下午 ${secs[counts.morningEnd].start}-${secs[counts.afternoonEnd - 1].end}`);
  }
  if (counts.eveningCount > 0 && secs[secs.length - 1]) {
    parts.push(`晚 ${secs[counts.afternoonEnd].start}-${secs[secs.length - 1].end}`);
  }
  return parts.join(" · ");
}

function inferCountsFromSections(sections) {
  const total = sections.length;
  let morningCount = 0;
  let afternoonCount = 0;
  for (const sec of sections) {
    const sMin = toMinutes(sec.start);
    if (sMin < 13 * 60) {
      morningCount++;
    } else if (sMin < 18 * 60 + 20) {
      afternoonCount++;
    }
  }
  if (morningCount < 1) morningCount = Math.min(4, total);
  if (morningCount + afternoonCount > total) afternoonCount = Math.max(0, total - morningCount);
  const eveningCount = Math.max(0, total - morningCount - afternoonCount);
  return {
    total,
    morningCount,
    afternoonCount,
    eveningCount,
    morningEnd: morningCount,
    afternoonEnd: morningCount + afternoonCount,
  };
}

function resolveSegmentCounts(curCounts, scIn, mIn, aIn, eIn) {
  if (scIn.provided && (!scIn.valid || scIn.value < MIN_SECTIONS_COUNT || scIn.value > MAX_SECTIONS_COUNT)) {
    return { error: `每日总节数需在 ${MIN_SECTIONS_COUNT}–${MAX_SECTIONS_COUNT} 节之间` };
  }
  if (mIn.provided && (!mIn.valid || mIn.value < 1 || mIn.value > MAX_SECTIONS_COUNT)) {
    return { error: `上午节数需在 1–${MAX_SECTIONS_COUNT} 节之间` };
  }
  if (aIn.provided && (!aIn.valid || aIn.value < 0 || aIn.value > MAX_SECTIONS_COUNT)) {
    return { error: `下午节数需在 0–${MAX_SECTIONS_COUNT} 节之间` };
  }
  if (eIn.provided && (!eIn.valid || eIn.value < 0 || eIn.value > MAX_SECTIONS_COUNT)) {
    return { error: `晚上节数需在 0–${MAX_SECTIONS_COUNT} 节之间` };
  }

  const anyPart = mIn.provided || aIn.provided || eIn.provided;
  if (!scIn.provided && !anyPart) {
    return { counts: curCounts };
  }

  if (!scIn.provided) {
    const m = mIn.provided ? mIn.value : curCounts.morningCount;
    const a = aIn.provided ? aIn.value : curCounts.afternoonCount;
    const e = eIn.provided ? eIn.value : curCounts.eveningCount;
    const total = m + a + e;
    if (total < MIN_SECTIONS_COUNT || total > MAX_SECTIONS_COUNT) {
      return { error: `分段总计 ${total} 节，超出支持的 ${MIN_SECTIONS_COUNT}–${MAX_SECTIONS_COUNT} 节范围` };
    }
    return {
      counts: { total, morningCount: m, afternoonCount: a, eveningCount: e, morningEnd: m, afternoonEnd: m + a },
    };
  }

  const total = scIn.value;
  if (mIn.provided && aIn.provided && eIn.provided) {
    if (mIn.value + aIn.value + eIn.value !== total) {
      return { error: `上午、下午、晚上节数之和（${mIn.value + aIn.value + eIn.value}）与每日总节数（${total}）不一致` };
    }
    return {
      counts: {
        total,
        morningCount: mIn.value,
        afternoonCount: aIn.value,
        eveningCount: eIn.value,
        morningEnd: mIn.value,
        afternoonEnd: mIn.value + aIn.value,
      },
    };
  }
  if (mIn.provided && aIn.provided) {
    if (mIn.value + aIn.value > total) {
      return { error: `上午与下午节数之和（${mIn.value + aIn.value}）超过每日总节数（${total}）` };
    }
    const e = total - mIn.value - aIn.value;
    return {
      counts: { total, morningCount: mIn.value, afternoonCount: aIn.value, eveningCount: e, morningEnd: mIn.value, afternoonEnd: mIn.value + aIn.value },
    };
  }
  if (mIn.provided && eIn.provided) {
    const a = total - mIn.value - eIn.value;
    if (a < 0) return { error: `上午与晚上节数之和超过每日总节数（${total}）` };
    return {
      counts: { total, morningCount: mIn.value, afternoonCount: a, eveningCount: eIn.value, morningEnd: mIn.value, afternoonEnd: mIn.value + a },
    };
  }
  if (aIn.provided && eIn.provided) {
    const m = total - aIn.value - eIn.value;
    if (m < 1) return { error: `下午与晚上节数之和过大，上午至少需保留 1 节` };
    return {
      counts: { total, morningCount: m, afternoonCount: aIn.value, eveningCount: eIn.value, morningEnd: m, afternoonEnd: m + aIn.value },
    };
  }
  if (eIn.provided) {
    const remain = total - eIn.value;
    if (remain < 1) return { error: `晚上节数过多，上午至少需保留 1 节` };
    const m = Math.min(curCounts.morningCount, remain);
    const a = remain - m;
    return {
      counts: { total, morningCount: m, afternoonCount: a, eveningCount: eIn.value, morningEnd: m, afternoonEnd: m + a },
    };
  }
  const m = mIn.provided ? Math.min(mIn.value, total) : Math.min(curCounts.morningCount, total);
  const a = aIn.provided ? Math.min(aIn.value, total - m) : Math.min(curCounts.afternoonCount, total - m);
  const e = Math.max(0, total - m - a);
  return {
    counts: { total, morningCount: m, afternoonCount: a, eveningCount: e, morningEnd: m, afternoonEnd: m + a },
  };
}

function analyzeScheduleTimeImpact(bases, adjustments, oldSettings, nextCount, nextTimeRule) {
  const warnings = [];
  const entries = [];
  for (const b of bases || []) {
    if (b && b.startSection && b.endSection) {
      entries.push({ course: b.course || "课程", startSection: b.startSection, endSection: b.endSection });
    }
  }
  const baseById = new Map((bases || []).map(b => [b.id, b]));
  for (const a of adjustments || []) {
    if (!a || a.status !== "active") continue;
    if ((a.type === "add" || a.type === "reschedule") && a.change?.startSection && a.change?.endSection) {
      const name = a.target?.course || baseById.get(a.target?.sessionId)?.course || "课程";
      entries.push({ course: name, startSection: a.change.startSection, endSection: a.change.endSection });
    }
  }

  let maxUsed = 0;
  for (const item of entries) {
    if (item.endSection > maxUsed) maxUsed = item.endSection;
  }
  if (maxUsed > nextCount) {
    warnings.push(`课表中有课程排到第 ${maxUsed} 节，超出新的 ${nextCount} 节上限，网格会自动向下延伸`);
  }

  const oldBreaks = getPeriodBreakSections(oldSettings?.timeRule, oldSettings?.sectionsCount || DEFAULT_SECTIONS_COUNT);
  const nextBreaks = getPeriodBreakSections(nextTimeRule, nextCount);
  const breaksChanged = oldBreaks.join(",") !== nextBreaks.join(",");
  if (breaksChanged && nextBreaks.length > 0) {
    const crossedNames = [];
    const seen = new Set();
    for (const item of entries) {
      const crosses = nextBreaks.some(b => item.startSection <= b && item.endSection > b);
      if (crosses && !seen.has(item.course)) {
        seen.add(item.course);
        crossedNames.push(`「${item.course}」`);
      }
    }
    if (crossedNames.length > 0) {
      const label = crossedNames.slice(0, 3).join("、") + (crossedNames.length > 3 ? ` 等 ${crossedNames.length} 门课` : "");
      warnings.push(`调整分段后，已有课程${label}跨过午休/晚休分界，建议核对课程节次`);
    }
  }

  return warnings;
}

export function buildScheduleTimeProposal(ins, bases, adjustments, settings) {
  const st = ins?.schedule_time && typeof ins.schedule_time === "object"
    ? ins.schedule_time
    : (ins?.scheduleTime && typeof ins.scheduleTime === "object" ? ins.scheduleTime : null);
  if (!st) {
    return { error: "未识别到具体的作息调整参数，请说明上下午节数、开课时间或课间时长" };
  }

  const curCount = settings?.sectionsCount || DEFAULT_SECTIONS_COUNT;
  const curRule = normalizeTimeRule(settings?.timeRule, curCount);
  const curCounts = getPeriodCounts(curRule, curCount);
  const curSections = Array.isArray(settings?.sections) && settings.sections.length === curCount
    ? settings.sections.map((s, i) => ({ index: i + 1, start: formatHHMM(s.start) || "08:00", end: formatHHMM(s.end) || "08:45" }))
    : generateSectionsFromRule(curRule, curCount);

  const scIn = readOptionalInt(st, ["sections_count", "sectionsCount"]);
  const mIn = readOptionalInt(st, ["morning_count", "morningCount"]);
  const aIn = readOptionalInt(st, ["afternoon_count", "afternoonCount"]);
  const eIn = readOptionalInt(st, ["evening_count", "eveningCount"]);
  const mStart = readOptionalTime(st, ["morning_start", "morningStart"]);
  const aStart = readOptionalTime(st, ["afternoon_start", "afternoonStart"]);
  const eStart = readOptionalTime(st, ["evening_start", "eveningStart"]);
  const clsDur = readOptionalInt(st, ["class_duration", "classDuration"]);
  const brkDur = readOptionalInt(st, ["break_duration", "breakDuration"]);
  const longDur = readOptionalInt(st, ["long_break_duration", "longBreakDuration", "longBreakAfterMorning2"]);

  const rawLongAfter = st.long_break_after !== undefined ? st.long_break_after : st.longBreakAfter;
  const longAfterProvided = rawLongAfter !== undefined && rawLongAfter !== null;
  let parsedLongAfter = null;
  if (longAfterProvided) {
    if (!Array.isArray(rawLongAfter)) {
      return { error: "大课间位置格式无效，应为节次数字列表" };
    }
    parsedLongAfter = [];
    for (const item of rawLongAfter) {
      const n = Number(item);
      if (!Number.isInteger(n) || n < 1 || n > MAX_SECTIONS_COUNT) {
        return { error: `大课间位置包含无效节次：${item}` };
      }
      parsedLongAfter.push(n);
    }
  }

  if (mStart.provided && !mStart.valid) return { error: `上午开课时间格式无效：${mStart.raw}` };
  if (aStart.provided && !aStart.valid) return { error: `下午开课时间格式无效：${aStart.raw}` };
  if (eStart.provided && !eStart.valid) return { error: `晚上开课时间格式无效：${eStart.raw}` };
  if (clsDur.provided && (!clsDur.valid || clsDur.value < 10 || clsDur.value > 180)) {
    return { error: "每节课时长需在 10–180 分钟之间" };
  }
  if (brkDur.provided && (!brkDur.valid || brkDur.value < 0 || brkDur.value > 60)) {
    return { error: "普通课间时长需在 0–60 分钟之间" };
  }
  if (longDur.provided && (!longDur.valid || longDur.value < 0 || longDur.value > 60)) {
    return { error: "大课间时长需在 0–60 分钟之间" };
  }

  const rawSections = Array.isArray(st.sections) ? st.sections.filter(Boolean) : [];
  const rawMode = String(st.mode || "").trim().toLowerCase();
  let mode = "rule";
  if (rawSections.length > 0) {
    if (rawMode === "patch_sections") mode = "patch_sections";
    else if (rawMode === "sections") mode = "sections";
    else {
      const looksFull = rawSections.length >= MIN_SECTIONS_COUNT && (!scIn.provided || rawSections.length === scIn.value);
      mode = looksFull ? "sections" : "patch_sections";
    }
  }

  let nextCount = curCount;
  let nextCounts = curCounts;
  let nextTimeRule = curRule;
  let nextSections = [];
  const changedSections = [];

  if (mode === "sections") {
    if (rawSections.length < MIN_SECTIONS_COUNT || rawSections.length > MAX_SECTIONS_COUNT) {
      return { error: `完整作息表需包含 ${MIN_SECTIONS_COUNT}–${MAX_SECTIONS_COUNT} 节课（当前收到 ${rawSections.length} 节）` };
    }
    if (scIn.provided && scIn.valid && scIn.value !== rawSections.length) {
      return { error: `作息表共 ${rawSections.length} 节，与声明的总节数 ${scIn.value} 不一致` };
    }
    const byIndex = new Map();
    for (let i = 0; i < rawSections.length; i++) {
      const item = rawSections[i];
      const idx = item.index !== undefined && item.index !== null ? Number(item.index) : i + 1;
      if (!Number.isInteger(idx) || idx < 1 || idx > rawSections.length) {
        return { error: `作息表节次编号无效：第 ${item.index} 节` };
      }
      if (byIndex.has(idx)) return { error: `作息表包含重复的第 ${idx} 节` };
      const start = formatHHMM(item.start);
      const end = formatHHMM(item.end);
      if (!start || !end) return { error: `第 ${idx} 节起止时间格式无效（应为 HH:MM）` };
      byIndex.set(idx, { index: idx, start, end });
    }
    for (let i = 1; i <= rawSections.length; i++) {
      if (!byIndex.has(i)) return { error: `作息表缺少第 ${i} 节` };
      nextSections.push(byIndex.get(i));
    }
    const check = validateSectionsChronology(nextSections);
    if (!check.ok) return { error: check.error };

    nextCount = nextSections.length;
    const inferred = inferCountsFromSections(nextSections);
    const hasExplicitSeg = mIn.provided || aIn.provided || eIn.provided;
    if (hasExplicitSeg) {
      const resolved = resolveSegmentCounts(
        inferred,
        { provided: true, valid: true, value: nextCount },
        mIn,
        aIn,
        eIn
      );
      if (resolved.error) return { error: resolved.error };
      nextCounts = resolved.counts;
    } else {
      nextCounts = inferred;
    }

    const firstDur = toMinutes(nextSections[0].end) - toMinutes(nextSections[0].start);
    nextTimeRule = normalizeTimeRule({
      ...curRule,
      morningCount: nextCounts.morningCount,
      afternoonCount: nextCounts.afternoonCount,
      morningStart: nextSections[0].start,
      afternoonStart: nextCounts.afternoonCount > 0 ? nextSections[nextCounts.morningEnd].start : curRule.afternoonStart,
      eveningStart: nextCounts.eveningCount > 0 ? nextSections[nextCounts.afternoonEnd].start : curRule.eveningStart,
      classDuration: clsDur.provided ? clsDur.value : clampInt(firstDur, 10, 180, curRule.classDuration),
      breakDuration: brkDur.provided ? brkDur.value : curRule.breakDuration,
      longBreakAfterMorning2: longDur.provided ? longDur.value : curRule.longBreakAfterMorning2,
      longBreakAfter: longAfterProvided ? parsedLongAfter : curRule.longBreakAfter,
    }, nextCount);
  } else if (mode === "patch_sections") {
    const resolved = resolveSegmentCounts(curCounts, scIn, mIn, aIn, eIn);
    if (resolved.error) return { error: resolved.error };
    nextCounts = resolved.counts;
    nextCount = nextCounts.total;
    const baseRule = normalizeTimeRule({
      ...curRule,
      morningCount: nextCounts.morningCount,
      afternoonCount: nextCounts.afternoonCount,
      morningStart: mStart.provided ? mStart.value : curRule.morningStart,
      afternoonStart: aStart.provided ? aStart.value : curRule.afternoonStart,
      eveningStart: eStart.provided ? eStart.value : curRule.eveningStart,
      classDuration: clsDur.provided ? clsDur.value : curRule.classDuration,
      breakDuration: brkDur.provided ? brkDur.value : curRule.breakDuration,
      longBreakAfterMorning2: longDur.provided ? longDur.value : curRule.longBreakAfterMorning2,
      longBreakAfter: longAfterProvided ? parsedLongAfter : curRule.longBreakAfter,
    }, nextCount);
    const fallbackGen = generateSectionsFromRule(baseRule, nextCount);
    nextSections = Array.from({ length: nextCount }, (_, i) => (
      curSections[i] ? { ...curSections[i], index: i + 1 } : fallbackGen[i]
    ));

    for (const item of rawSections) {
      const idx = Number(item.index);
      if (!Number.isInteger(idx) || idx < 1 || idx > nextCount) {
        return { error: `第 ${item.index} 节超出每日 1–${nextCount} 节范围` };
      }
      const prev = nextSections[idx - 1];
      const hasStart = item.start !== undefined && item.start !== null && String(item.start).trim() !== "";
      const hasEnd = item.end !== undefined && item.end !== null && String(item.end).trim() !== "";
      const start = hasStart ? formatHHMM(item.start) : prev.start;
      if (hasStart && !start) return { error: `第 ${idx} 节上课时间格式无效：${item.start}` };
      let end;
      if (hasEnd) {
        end = formatHHMM(item.end);
        if (!end) return { error: `第 ${idx} 节下课时间格式无效：${item.end}` };
      } else if (hasStart && baseRule.fixedDuration) {
        end = fromMinutes(toMinutes(start) + baseRule.classDuration);
      } else {
        end = prev.end;
      }
      if (!hasStart && !hasEnd) continue;
      changedSections.push({ index: idx, before: `${prev.start}-${prev.end}`, after: `${start}-${end}` });
      nextSections[idx - 1] = { index: idx, start, end };
    }
    if (changedSections.length === 0) {
      return { error: "未识别到需要修改的节次时间" };
    }
    const check = validateSectionsChronology(nextSections);
    if (!check.ok) return { error: check.error };
    nextTimeRule = normalizeTimeRule({
      ...baseRule,
      morningStart: nextSections[0].start,
      afternoonStart: nextCounts.afternoonCount > 0 ? nextSections[nextCounts.morningEnd].start : baseRule.afternoonStart,
      eveningStart: nextCounts.eveningCount > 0 ? nextSections[nextCounts.afternoonEnd].start : baseRule.eveningStart,
    }, nextCount);
  } else {
    const hasAnyChange = scIn.provided || mIn.provided || aIn.provided || eIn.provided
      || mStart.provided || aStart.provided || eStart.provided
      || clsDur.provided || brkDur.provided || longDur.provided || longAfterProvided;
    if (!hasAnyChange) {
      return { error: "未识别到具体的作息调整参数，请说明上下午节数、开课时间或课间时长" };
    }
    const resolved = resolveSegmentCounts(curCounts, scIn, mIn, aIn, eIn);
    if (resolved.error) return { error: resolved.error };
    nextCounts = resolved.counts;
    nextCount = nextCounts.total;

    nextTimeRule = normalizeTimeRule({
      ...curRule,
      morningCount: nextCounts.morningCount,
      afternoonCount: nextCounts.afternoonCount,
      morningStart: mStart.provided ? mStart.value : curRule.morningStart,
      afternoonStart: aStart.provided ? aStart.value : curRule.afternoonStart,
      eveningStart: eStart.provided ? eStart.value : curRule.eveningStart,
      classDuration: clsDur.provided ? clsDur.value : curRule.classDuration,
      breakDuration: brkDur.provided ? brkDur.value : curRule.breakDuration,
      longBreakAfterMorning2: longDur.provided ? longDur.value : curRule.longBreakAfterMorning2,
      longBreakAfter: longAfterProvided ? parsedLongAfter : curRule.longBreakAfter,
    }, nextCount);

    nextSections = generateSectionsFromRule(nextTimeRule, nextCount);
    const check = validateSectionsChronology(nextSections);
    if (!check.ok) return { error: check.error };
  }

  const warnings = analyzeScheduleTimeImpact(bases, adjustments, settings, nextCount, nextTimeRule);
  const resolvedLongBreaks = getLongBreakSections(nextTimeRule, nextCount);
  const bigSectionSummary = formatBigSectionMapText(nextTimeRule, nextCount, true);
  return {
    isScheduleTime: true,
    schedulePatch: {
      sectionsCount: nextCount,
      timeRule: nextTimeRule,
      sections: nextSections,
    },
    schedulePreview: {
      mode,
      beforeCounts: curCounts,
      afterCounts: nextCounts,
      beforeSummary: formatPeriodSpanSummary(curSections, curCounts),
      afterSummary: formatPeriodSpanSummary(nextSections, nextCounts),
      longBreakAfter: resolvedLongBreaks,
      longBreakDuration: nextTimeRule.longBreakAfterMorning2,
      breakDuration: nextTimeRule.breakDuration,
      classDuration: nextTimeRule.classDuration,
      bigSectionSummary,
      changedSections,
    },
    warnings,
  };
}

export function buildAdjustmentFromInstruction(
  ins,
  bases,
  settings,
  currentWeek,
  pickedTargetId = null,
  pickedSwapId = null,
  adjustments = []
) {
  if (!ins || typeof ins !== "object") return { error: "指令格式无效" };
  if (ins.action === "query") {
    return { isQuery: true, reply: String(ins.reply || "").trim() || "暂未查到相关课表信息" };
  }
  if (ins.action === "update_schedule_time") {
    return buildScheduleTimeProposal(ins, bases, adjustments, settings);
  }
  if (ins.action === "revert") {
    if (pickedTargetId) {
      const hit = (adjustments || []).find(a => a && a.status === "active" && a.id === pickedTargetId);
      if (!hit) return { error: "该调课记录已撤销或不存在" };
      return { isRevert: true, revertIds: [hit.id], revertTargets: [hit] };
    }
    return resolveRevertTargets(ins, bases, adjustments, settings, currentWeek);
  }

  const ctx = resolveInstructionContext(ins, settings, currentWeek);
  if (ctx.error) return { error: ctx.error };

  if (ins.action === "add") {
    return buildAddAdjustment(ins, ctx, settings);
  }

  const targetRes = resolveTargetCandidatePool(ctx, bases, adjustments, settings, pickedTargetId);
  if (targetRes.error) return { error: targetRes.error };
  if (targetRes.needPickTarget) return { needPickTarget: targetRes.needPickTarget };

  const { target, activeCandidates, allCandidates } = targetRes;
  if (ins.action === "cancel") {
    return {
      adjustment: {
        id: nextAdjId(),
        type: "cancel",
        status: "active",
        anchorWeek: ctx.anchorWeek,
        scope: ctx.scope,
        target: { sessionId: target.id },
        change: {},
      },
    };
  }
  if (ins.action === "reschedule") {
    return buildRescheduleAdjustment(ins, target, ctx, settings);
  }
  if (ins.action === "swap") {
    return buildSwapAdjustment(target, ctx, activeCandidates, allCandidates, settings, pickedSwapId);
  }
  return { error: "不支持的指令类型" };
}

// ---------- 确定性课表事实预计算（防模型幻觉，供上下文注入与本地查课共用） ----------
export function summarizeFreeSlots(sessions, settings) {
  const count = settings?.sectionsCount || 11;
  const visibleDays = [1, 2, 3, 4, 5];
  if (settings?.showSaturday !== false) visibleDays.push(6);
  if (settings?.showSunday !== false) visibleDays.push(7);
  const busyByDay = Array.from({ length: 8 }, () => new Set());
  for (const s of sessions || []) {
    const wd = s.weekday;
    if (wd < 1 || wd > 7) continue;
    for (let k = s.startSection; k <= s.endSection; k++) busyByDay[wd].add(k);
  }
  const parts = [];
  for (const wd of visibleDays) {
    const freeSegs = [];
    let start = null;
    for (let sec = 1; sec <= count; sec++) {
      if (!busyByDay[wd].has(sec)) {
        if (start === null) start = sec;
      } else if (start !== null) {
        freeSegs.push(start === sec - 1 ? `${start}` : `${start}-${sec - 1}`);
        start = null;
      }
    }
    if (start !== null) freeSegs.push(start === count ? `${start}` : `${start}-${count}`);
    parts.push(`${WEEK_NAMES[wd - 1]}:${freeSegs.length ? freeSegs.join(",") + "节" : "满课"}`);
  }
  return parts.join("；");
}

export function computeScheduleFacts(bases, adjustments, settings, viewWeek, todayStr = todayDateStr()) {
  const totalWeeks = settings?.totalWeeks || 19;
  const todayInfo = weekFromDate(settings, todayStr, { clamp: true });
  const tomorrowStr = addDaysToDateStr(todayStr, 1);
  const tomorrowInfo = weekFromDate(settings, tomorrowStr, { clamp: true });

  const viewEval = safeResolveWeek(bases, adjustments, settings, viewWeek);
  const realWeekEval = todayInfo.week === viewWeek
    ? viewEval
    : safeResolveWeek(bases, adjustments, settings, todayInfo.week);
  const tomorrowWeekEval = tomorrowInfo.week === todayInfo.week
    ? realWeekEval
    : tomorrowInfo.week === viewWeek
      ? viewEval
      : safeResolveWeek(bases, adjustments, settings, tomorrowInfo.week);

  const todaySessions = todayInfo.inTerm
    ? realWeekEval.sessions.filter(s => s.weekday === todayInfo.weekday)
    : [];
  const tomorrowSessions = tomorrowInfo.inTerm
    ? tomorrowWeekEval.sessions.filter(s => s.weekday === tomorrowInfo.weekday)
    : [];

  const activeAdjustments = (adjustments || [])
    .filter(a => a && a.status === "active")
    .map(a => ({
      id: a.id,
      type: a.type,
      summary: summarizeAdjustmentBrief(a, bases, adjustments, settings),
    }));

  // 统计当前周起到学期末每门课的剩余课次（按生效求值精确计算，杜绝模型心算误差）
  const remainingByCourse = new Map();
  const scanStart = todayInfo.inTerm ? todayInfo.week : 1;
  for (let w = scanStart; w <= totalWeeks; w++) {
    const res = w === viewWeek
      ? viewEval
      : w === todayInfo.week
        ? realWeekEval
        : safeResolveWeek(bases, adjustments, settings, w);
    for (const s of res.sessions) {
      if (w === todayInfo.week && s.weekday < todayInfo.weekday) continue;
      remainingByCourse.set(s.course, (remainingByCourse.get(s.course) || 0) + 1);
    }
  }

  return {
    todayStr,
    tomorrowStr,
    todayInfo,
    tomorrowInfo,
    viewWeek,
    totalWeeks,
    viewEval,
    realWeekEval,
    todaySessions,
    tomorrowSessions,
    viewFreeSlots: summarizeFreeSlots(viewEval.sessions, settings),
    realWeekFreeSlots: summarizeFreeSlots(realWeekEval.sessions, settings),
    activeAdjustments,
    remainingByCourse: [...remainingByCourse.entries()].map(([course, count]) => ({ course, count })),
  };
}
