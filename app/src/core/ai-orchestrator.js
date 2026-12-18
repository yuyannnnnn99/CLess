// 纯逻辑 AI 编排引擎（零 Vue/uni 依赖，负责多轮上下文、指令评估、跨周冲突预演与确认文案生成）
import { WEEK_NAMES } from "./constants.js";
import { effectiveWeeks, bitAt, formatWeeksText, todayDateStr, sectionTimeText } from "./time.js";
import { resolveWeek } from "./engine.js";
import {
  buildAdjustmentFromInstruction,
  summarizeAdjustmentBrief,
} from "./ai-instruction.js";
import { AI_SYSTEM_PROMPT, buildAiScheduleContext } from "./ai-context.js";

const MAX_HISTORY_TURNS = 6; // 保留最近 3 轮 user+assistant 对话，避免上下文膨胀

export function createAiSession() {
  return {
    history: [],
    originalPhrase: "",
    lastInstruction: null,
    pickedTargetId: null,
  };
}

export function buildAiMessages(contextText, phrase, history = []) {
  const msgs = [{ role: "system", content: AI_SYSTEM_PROMPT }];
  const cleanHistory = Array.isArray(history)
    ? history
        .filter(m => m && (m.role === "user" || m.role === "assistant") && String(m.content || "").trim())
        .slice(-MAX_HISTORY_TURNS)
    : [];

  if (cleanHistory.length === 0) {
    msgs.push({ role: "user", content: `${contextText}\n用户说：「${phrase}」` });
    return msgs;
  }

  // 把最新课表快照放在首条用户消息前，保留真实多轮追问上下文（不再硬拼字符串）
  msgs.push({ role: "user", content: `${contextText}\n用户说：「${cleanHistory[0].content}」` });
  for (let i = 1; i < cleanHistory.length; i++) {
    msgs.push({ role: cleanHistory[i].role, content: String(cleanHistory[i].content) });
  }
  msgs.push({ role: "user", content: `用户补充：「${phrase}」` });
  return msgs;
}

function safeResolve(bases, adjustments, settings, week) {
  try {
    return resolveWeek(bases, adjustments, settings, week);
  } catch {
    return resolveWeek(bases, [], settings, week);
  }
}

export function collectImpactedWeeks(adjList, totalWeeks, fallbackWeek = 1) {
  const weekSet = new Set();
  for (const adj of adjList || []) {
    const bm = effectiveWeeks(adj, totalWeeks);
    let found = false;
    for (let w = 1; w <= totalWeeks; w++) {
      if (bitAt(bm, w)) { weekSet.add(w); found = true; }
    }
    if (!found && adj.anchorWeek) weekSet.add(adj.anchorWeek);
  }
  if (weekSet.size === 0) weekSet.add(fallbackWeek);
  return [...weekSet].sort((a, b) => a - b);
}

// 扫描所有受影响周次，精确回报新增冲突的周次与撞车课程名
export function previewAdjustmentConflicts(bases, adjustments, nextAdjList, settings, fallbackWeek = 1) {
  const totalWeeks = settings?.totalWeeks || 19;
  const weeks = collectImpactedWeeks(nextAdjList, totalWeeks, fallbackWeek);
  const findings = [];
  for (const w of weeks) {
    const before = safeResolve(bases, adjustments, settings, w);
    const after = resolveWeek(bases, [...(adjustments || []), ...nextAdjList], settings, w);
    if (after.conflicts.length > before.conflicts.length) {
      const beforePairs = new Set(before.conflicts.map(p => [p.a.id, p.b.id].sort().join("|")));
      const newPairs = after.conflicts.filter(p => !beforePairs.has([p.a.id, p.b.id].sort().join("|")));
      const pairNames = (newPairs.length ? newPairs : after.conflicts)
        .slice(0, 2)
        .map(p => `「${p.a.course}」与「${p.b.course}」`);
      findings.push({ week: w, count: after.conflicts.length, pairNames });
    }
  }
  if (findings.length === 0) return { hasConflict: false, warning: "", findings: [] };
  const first = findings[0];
  const more = findings.length > 1 ? `（共涉及 ${findings.length} 个周次）` : "";
  const detail = first.pairNames.length ? `：${first.pairNames.join("、")}` : "";
  return {
    hasConflict: true,
    warning: `提醒：调整后第 ${first.week} 周有课程重叠${detail}${more}，确认后将并排显示`,
    findings,
  };
}

function findBaseBySid(bases, sid) {
  return sid ? (bases || []).find(b => b.id === sid) || null : null;
}

function findAddBySid(adjustments, sid) {
  if (!sid || !String(sid).startsWith("add:")) return null;
  const rawId = String(sid).slice(4);
  return (adjustments || []).find(a => a.id === rawId) || null;
}

function lookupSessionName(bases, adjustments, sid, fallback = "课程") {
  const hitBase = findBaseBySid(bases, sid);
  if (hitBase) return hitBase.course;
  const hitAdd = findAddBySid(adjustments, sid);
  if (hitAdd?.target?.course) return hitAdd.target.course;
  return fallback;
}

function formatAdjustmentScope(adj) {
  if (adj.scope?.kind === "from_now_on") {
    return adj.scope.startWeek <= 1 ? "全学期（第 1 周起）" : `第 ${adj.scope.startWeek} 周起到学期末`;
  }
  if (adj.scope?.kind === "specific_weeks") return formatWeeksText(adj.scope.weeks);
  return `仅第 ${adj.anchorWeek} 周`;
}

function isEventAdjustment(adj, prevAdd = null) {
  return Boolean(
    adj?.target?.kind === "event" ||
    adj?.change?.kind === "event" ||
    prevAdd?.target?.kind === "event" ||
    prevAdd?.change?.kind === "event"
  );
}

function formatScheduleLines(preview) {
  if (!preview || typeof preview !== "object") return [];
  const after = preview.afterCounts;
  const lines = [];
  if (after) {
    const segs = [`上午 1-${after.morningEnd} 节`];
    if (after.afternoonCount > 0) segs.push(`下午 ${after.morningEnd + 1}-${after.afternoonEnd} 节`);
    if (after.eveningCount > 0) segs.push(`晚上 ${after.afternoonEnd + 1}-${after.total} 节`);
    lines.push(`分段：${segs.join(" · ")}`);
  }
  if (preview.afterSummary) {
    lines.push(`时段：${preview.afterSummary}`);
  }
  if (preview.mode === "patch_sections" && Array.isArray(preview.changedSections) && preview.changedSections.length) {
    const items = preview.changedSections.slice(0, 4).map(x => `第${x.index}节 ${x.before} → ${x.after}`);
    const more = preview.changedSections.length > 4 ? ` 等 ${preview.changedSections.length} 节` : "";
    lines.push(`微调：${items.join("；")}${more}`);
  } else if (preview.mode === "rule") {
    const lb = preview.longBreakAfter || [];
    const hasLong = lb.length > 0 && preview.longBreakDuration !== preview.breakDuration;
    const lbText = hasLong ? `大课间 ${preview.longBreakDuration} 分（第 ${lb.join("、")} 节后）` : "无大课间";
    lines.push(`课间：每节 ${preview.classDuration} 分 · 普通 ${preview.breakDuration} 分 · ${lbText}`);
  }
  if (preview.bigSectionSummary && preview.mode !== "patch_sections") {
    lines.push(`大节：${preview.bigSectionSummary}`);
  }
  return lines;
}

// 统一确认卡片视图模型（唯一事实源：同时供首页 AI 确认抽屉渲染与单测校验）
export function buildConfirmViewModel(plan, bases, adjustments, settings) {
  if (!plan || typeof plan !== "object") return null;
  if (plan.isScheduleTime && plan.schedulePatch) {
    const preview = plan.schedulePreview || {};
    const after = preview.afterCounts;
    const segLabel = after
      ? (after.eveningCount > 0
          ? `${after.morningCount}+${after.afternoonCount}+${after.eveningCount}`
          : `${after.morningCount}+${after.afternoonCount}`)
      : "";
    const title = preview.mode === "patch_sections"
      ? "微调作息时间"
      : `每日 ${plan.schedulePatch.sectionsCount} 节${segLabel ? " · " + segLabel : ""}`;
    const lines = Array.isArray(plan.lines) && plan.lines.length ? plan.lines : formatScheduleLines(preview);
    return {
      eyebrow: "调整作息",
      title,
      barClass: "ai-bar-accent",
      isEvent: false,
      isScheduleTime: true,
      timeText: "",
      timeSub: "",
      location: "",
      scopeText: "",
      revertLines: [],
      scheduleLines: lines,
      sectionPreview: (plan.schedulePatch.sections || []).map(s => ({
        index: s.index,
        start: s.start,
        end: s.end,
      })),
    };
  }
  if (plan.isRevert) {
    const revertIds = plan.revertIds || [];
    const lines = plan.lines || (
      Array.isArray(plan.revertTargets) && plan.revertTargets.length
        ? plan.revertTargets.map(a => `撤销：${summarizeAdjustmentBrief(a, bases, adjustments, settings)}`)
        : ["撤销选中的调课记录"]
    );
    return {
      eyebrow: "确认撤销",
      title: revertIds.length > 1 ? `撤销 ${revertIds.length} 条记录` : "恢复原课表",
      barClass: "ai-bar-accent",
      isEvent: false,
      timeText: "",
      timeSub: "",
      location: "",
      scopeText: "",
      revertLines: lines,
    };
  }

  const list = plan.adjustments || (plan.adjustment ? [plan.adjustment] : []);
  if (!list.length) return null;

  if (list.length === 2 && list[0].type === "cancel" && list[1].type === "add") {
    const [cAdj, aAdj] = list;
    const base = findBaseBySid(bases, cAdj.target?.sessionId);
    const title = aAdj.target?.course || base?.course || plan.instruction?.target?.course || "课程";
    const ch = aAdj.change || {};
    return {
      eyebrow: "跨周调课",
      title,
      barClass: base ? `c-${(base.colorIndex || 0) % 12}` : "ai-bar-accent",
      isEvent: false,
      timeText: ch.weekday ? `${WEEK_NAMES[ch.weekday - 1]} 第${ch.startSection}-${ch.endSection}节` : "",
      timeSub: ch.startSection && settings ? sectionTimeText(settings, ch.startSection, ch.endSection) : "",
      location: ch.location || base?.location || "",
      scopeText: `第 ${cAdj.anchorWeek} 周调至第 ${aAdj.anchorWeek} 周`,
      revertLines: [],
    };
  }

  const adj = list[0];
  const base = findBaseBySid(bases, adj.target?.sessionId);
  const prevAdd = findAddBySid(adjustments, adj.target?.sessionId);
  const isEvent = isEventAdjustment(adj, prevAdd);
  const noun = isEvent ? "事项" : "课程";
  const targetName = base?.course || prevAdd?.target?.course || adj.target?.course || plan.instruction?.target?.course || noun;

  let eyebrow = "调整课程";
  let title = targetName;
  if (adj.type === "add") eyebrow = isEvent ? "新增事项" : "新增课程";
  else if (adj.type === "cancel") eyebrow = isEvent ? "取消事项" : "取消课程";
  else if (adj.type === "reschedule") eyebrow = isEvent ? "调整事项" : "调整课程";
  else if (adj.type === "swap") {
    eyebrow = "课程对调";
    const swapName = lookupSessionName(bases, adjustments, adj.swapWith?.sessionId, "另一门课");
    title = `${targetName} ↔ ${swapName}`;
  }

  const ch = adj.change || {};
  const hasSlot = (adj.type === "reschedule" || adj.type === "add") && ch.weekday;
  return {
    eyebrow,
    title,
    barClass: base ? `c-${(base.colorIndex || 0) % 12}` : "ai-bar-accent",
    isEvent,
    timeText: hasSlot ? `${WEEK_NAMES[ch.weekday - 1]} 第${ch.startSection}-${ch.endSection}节` : "",
    timeSub: hasSlot && settings ? sectionTimeText(settings, ch.startSection, ch.endSection) : "",
    location: ch.location || (adj.type === "reschedule" ? (base?.location || prevAdd?.change?.location || "") : ""),
    scopeText: formatAdjustmentScope(adj),
    revertLines: [],
  };
}

export function describePlan(ins, built, bases, adjustments, settings) {
  if (built.isScheduleTime) {
    return formatScheduleLines(built.schedulePreview);
  }
  if (built.isRevert) {
    const targets = built.revertTargets || [];
    const lines = targets.map(a => `撤销：${summarizeAdjustmentBrief(a, bases, adjustments, settings)}`);
    return lines.length ? lines : ["撤销选中的调课记录"];
  }

  const adjList = built.adjustments || (built.adjustment ? [built.adjustment] : []);
  if (!adjList.length) return [];

  if (adjList.length === 2 && adjList[0].type === "cancel" && adjList[1].type === "add") {
    const [cAdj, aAdj] = adjList;
    const courseName = aAdj.target?.course || lookupSessionName(bases, adjustments, cAdj.target?.sessionId, "课程");
    return [
      `跨周调课：${courseName}`,
      `原时段：取消第 ${cAdj.anchorWeek} 周原课`,
      `新时段：第 ${aAdj.anchorWeek} 周 ${WEEK_NAMES[aAdj.change.weekday - 1]} 第${aAdj.change.startSection}-${aAdj.change.endSection}节${aAdj.change.location ? " · " + aAdj.change.location : ""}`,
    ];
  }

  const adj = adjList[0];
  const prevAdd = findAddBySid(adjustments, adj.target?.sessionId);
  const isEvent = isEventAdjustment(adj, prevAdd);
  const noun = isEvent ? "事项" : "课程";
  const actMap = { reschedule: "调整", cancel: "取消", swap: "对调", add: `新增${noun}` };
  const targetCourse = lookupSessionName(bases, adjustments, adj.target?.sessionId, ins.target?.course || adj.target?.course || noun);
  const lines = [];
  if (adj.type === "swap") {
    const swapCourse = lookupSessionName(bases, adjustments, adj.swapWith?.sessionId, "另一门课");
    lines.push(`对调：「${targetCourse}」↔「${swapCourse}」`);
  } else if (adj.type === "add") {
    lines.push(`${actMap.add}：${targetCourse}`);
  } else {
    lines.push(`${actMap[adj.type] || "调整"}${noun}：${targetCourse}`);
  }
  if (adj.type === "reschedule" || adj.type === "add") {
    lines.push(`时段：${WEEK_NAMES[adj.change.weekday - 1]} 第${adj.change.startSection}-${adj.change.endSection}节${adj.change.location ? " · " + adj.change.location : ""}`);
  }
  lines.push(`范围：${formatAdjustmentScope(adj)}`);
  return lines;
}

// 评估单次模型输出，返回统一 UI 无关决策对象
export function evaluateAiInstruction(ins, state, options = {}) {
  const { bases = [], adjustments = [], settings, viewWeek = 1 } = state || {};
  const { pickedTargetId = null, pickedSwapId = null, originalPhrase = "" } = options;

  if (!ins || typeof ins !== "object") {
    return { status: "error", error: "指令格式无效" };
  }

  const normalizedIns = originalPhrase && !ins.originalPhrase
    ? { ...ins, originalPhrase }
    : ins;

  const amb = normalizedIns.ambiguity;
  const isAnsweredQuery = normalizedIns.action === "query" && Boolean(String(normalizedIns.reply || "").trim());
  if (amb && amb.detected && !isAnsweredQuery && !pickedTargetId) {
    return {
      status: "need_clarify",
      instruction: normalizedIns,
      question: amb.question || "请补充课程、星期或节次信息",
      originalPhrase: normalizedIns.originalPhrase || "",
    };
  }

  const built = buildAdjustmentFromInstruction(
    normalizedIns,
    bases,
    settings,
    viewWeek,
    pickedTargetId,
    pickedSwapId,
    adjustments
  );

  if (built.isQuery) {
    return { status: "query", reply: built.reply, instruction: normalizedIns };
  }
  if (built.needPickTarget) {
    return {
      status: "need_pick_target",
      instruction: normalizedIns,
      originalPhrase: normalizedIns.originalPhrase || "",
      candidates: built.needPickTarget,
    };
  }
  if (built.needPickSwap) {
    return {
      status: "need_pick_swap",
      instruction: normalizedIns,
      originalPhrase: normalizedIns.originalPhrase || "",
      pickedTarget: built.pickedTarget,
      candidates: built.needPickSwap,
    };
  }
  if (built.needPickRevert) {
    return {
      status: "need_pick_revert",
      instruction: normalizedIns,
      originalPhrase: normalizedIns.originalPhrase || "",
      candidates: built.needPickRevert,
    };
  }
  if (built.error) {
    return { status: "error", error: built.error, instruction: normalizedIns };
  }
  if (built.isScheduleTime) {
    const lines = describePlan(normalizedIns, built, bases, adjustments, settings);
    return {
      status: "confirm_schedule",
      instruction: normalizedIns,
      schedulePatch: built.schedulePatch,
      schedulePreview: built.schedulePreview,
      lines,
      confirmView: buildConfirmViewModel(
        {
          isScheduleTime: true,
          schedulePatch: built.schedulePatch,
          schedulePreview: built.schedulePreview,
          lines,
        },
        bases,
        adjustments,
        settings
      ),
      conflictWarning: built.warnings?.length ? built.warnings.join("；") : "",
      warnings: built.warnings || [],
    };
  }
  if (built.isRevert) {
    const lines = describePlan(normalizedIns, built, bases, adjustments, settings);
    return {
      status: "confirm_revert",
      instruction: normalizedIns,
      revertIds: built.revertIds,
      revertTargets: built.revertTargets,
      lines,
      confirmView: buildConfirmViewModel(
        { isRevert: true, revertIds: built.revertIds, revertTargets: built.revertTargets, lines },
        bases,
        adjustments,
        settings
      ),
    };
  }

  const adjList = built.adjustments || (built.adjustment ? [built.adjustment] : []);
  if (!adjList.length) {
    return { status: "error", error: "未生成有效调整", instruction: normalizedIns };
  }

  const conflict = previewAdjustmentConflicts(bases, adjustments, adjList, settings, viewWeek);
  const lines = describePlan(normalizedIns, built, bases, adjustments, settings);
  return {
    status: "confirm",
    instruction: normalizedIns,
    adjustments: adjList,
    lines,
    confirmView: buildConfirmViewModel(
      { adjustments: adjList, instruction: normalizedIns },
      bases,
      adjustments,
      settings
    ),
    conflictWarning: conflict.warning,
    conflicts: conflict.findings,
  };
}

// 完整单步异步编排（供 ai.js、test-phrases.mjs 与离线 Mock 单测共用）
export async function runAiTurn({
  phrase,
  history = [],
  state,
  callModel,
  todayStr = todayDateStr(),
  pickedTargetId = null,
  pickedSwapId = null,
}) {
  const cleanPhrase = String(phrase || "").trim();
  if (!cleanPhrase) return { status: "error", error: "先输入一句话", nextHistory: history };
  if (typeof callModel !== "function") throw new Error("缺少 callModel 调用实现");

  const { bases = [], adjustments = [], settings, viewWeek = 1 } = state || {};
  const contextText = buildAiScheduleContext(bases, adjustments, settings, viewWeek, todayStr);
  const messages = buildAiMessages(contextText, cleanPhrase, history);

  const ins = await callModel(messages);
  const firstUserMsg = history.find(m => m.role === "user")?.content || cleanPhrase;
  const fullPhrase = history.length > 0 ? `${firstUserMsg}（补充：${cleanPhrase}）` : cleanPhrase;
  const result = evaluateAiInstruction(ins, state, {
    pickedTargetId,
    pickedSwapId,
    originalPhrase: fullPhrase,
  });

  const nextHistory = result.status === "need_clarify"
    ? [...history, { role: "user", content: cleanPhrase }, { role: "assistant", content: result.question }].slice(-MAX_HISTORY_TURNS)
    : [];

  return { ...result, nextHistory, messages };
}
