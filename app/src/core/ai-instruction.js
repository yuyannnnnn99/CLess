// AI 指令翻译、生效课表二次定位、口语撤销、简单事项识别与确定性事实计算（零框架依赖）
import {
  WEEK_NAMES,
  VALID_ENTRY_KINDS,
} from "./constants.js";
import {
  clampInt,
  getBigSectionRanges,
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
const THIS_WEEK_ONLY_PHRASE_RE = /(?:仅本周|就这周|只改这周|只调这周|仅这一周|只这周|今天|明天|后天|这周停一次|本周停一次|本周取消|这周取消)/;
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
