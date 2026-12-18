// 真校园 AI 话术全链路评测脚本（共用纯逻辑编排引擎 runAiTurn + 落库求值校验）
// 用法：node test-phrases.mjs
// 前置：项目根目录 .env.local 中配置 API_KEY、API_BASE、API_MODEL（不进 git）
import { readFileSync, existsSync } from "node:fs";
import {
  extractJsonObject,
  generateSectionsFromRule,
  validateSectionsChronology,
  resolveWeek,
  makeWeeks,
  runAiTurn,
} from "./src/model.mjs";

// ---------- 配置读取 ----------
function loadConfig() {
  const candidates = [process.env.KB_ENV_FILE, ".env.local", ".env"].filter(Boolean);
  for (const f of candidates) {
    if (!existsSync(f)) continue;
    const raw = readFileSync(f, "utf8");
    const cfg = {};
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
      if (m) cfg[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
    if (cfg.API_KEY) return cfg;
  }
  console.error("未找到 API_KEY：请在项目根目录创建 .env.local");
  process.exit(1);
}

const cfg = loadConfig();

const DEMO_SETTINGS = {
  startDate: "2026-09-07",
  totalWeeks: 18,
  sectionsCount: 11,
  sections: generateSectionsFromRule(undefined, 11),
  showSaturday: true,
  showSunday: true,
};
const DEMO_BASES = [
  { id: "b1", course: "计算机网络", weekday: 3, startSection: 3, endSection: 4, location: "A101", weeks: makeWeeks(18, [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]) },
  { id: "b2", course: "高等数学", weekday: 6, startSection: 1, endSection: 2, location: "A202", weeks: makeWeeks(18, [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]) },
  { id: "b3", course: "大学英语", weekday: 4, startSection: 3, endSection: 4, location: "A303", weeks: makeWeeks(18, [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]) },
  { id: "b4", course: "体育实验", weekday: 5, startSection: 7, endSection: 8, location: "体育馆", weeks: makeWeeks(18, [1,3,5,7,9,11,13,15]) },
  { id: "b5", course: "马原", weekday: 5, startSection: 1, endSection: 2, location: "A404", weeks: makeWeeks(18, [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]) },
  { id: "b6", course: "线性代数", weekday: 2, startSection: 1, endSection: 2, location: "1309", weeks: makeWeeks(18, [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]) },
];

// 预设已有生效调整：用于测二次定位、口语撤销与临时事项二次取消
const PRESET_ADJUSTMENTS = [
  {
    id: "adj-net-moved",
    type: "reschedule",
    status: "active",
    anchorWeek: 8,
    scope: { kind: "this_week_only", weeks: null },
    target: { sessionId: "b1" },
    change: { weekday: 5, startSection: 5, endSection: 6, location: "B302" },
  },
  {
    id: "adj-talk-1",
    type: "add",
    status: "active",
    anchorWeek: 8,
    scope: { kind: "this_week_only", weeks: null },
    target: { course: "AI学术讲座", kind: "event" },
    change: { weekday: 4, startSection: 9, endSection: 10, location: "大报告厅", kind: "event" },
  },
];

// ---------- 28 句分层评测集（原 22 句回归 + 4 句作息调整 + 2 句全学期周次查课与多周调课） ----------
const CASES = [
  // 原阶段一 + 扩展 12 句
  { phrase: "周三第三四节的计算机网络换到周五下午，教室换成 B 楼 302", expectAction: "reschedule" },
  { phrase: "明天的高数不用上了，老师出差", expectAction: "cancel" },
  { phrase: "就这周换，下周恢复正常", expectAction: "reschedule", allowClarifyCourse: true },
  { phrase: "从下周开始英语课都换到上午第一节", expectAction: "reschedule" },
  { phrase: "单周的体育课改到操场，双周的还在体育馆", expectAction: "reschedule" },
  { phrase: "大物实验调到第 10 周周三晚上", expectAction: "reschedule", allowNotFound: true },
  { phrase: "老师说这周和下周的课都往前挪一节", expectAction: "reschedule", allowClarifyCourse: true },
  { phrase: "周五那节马原和周二的线代对调", expectAction: "swap" },
  { phrase: "6 月 3 号那节课补到 6 月 10 号晚上", expectAction: "add", allowClarifyCourse: true },
  { phrase: "帮我把周五的课全都取消", expectAmbiguous: true },
  { phrase: "这周哪天下午没课", expectAction: "query" },
  { phrase: "单周的体育实验第3周还要上吗", expectAction: "query" },

  // 新增 10 句：二次调课 / 简单事项(讲座考试讨论) / 相对偏移 / 口语撤销 / 跨周视角查课
  { phrase: "把调到周五下午的计算机网络教室改成 B305", expectAction: "reschedule", usePresetAdj: true, checkResult: (r) => r.status === "confirm" && r.adjustments[0].change.weekday === 5 && r.adjustments[0].change.location === "B305" },
  { phrase: "取消周四晚上的AI学术讲座", expectAction: ["cancel", "revert"], usePresetAdj: true, checkResult: (r) => r.status === "confirm" || r.status === "confirm_revert" },
  { phrase: "周四晚上7点到9点在学术报告厅有个大模型讲座", expectAction: "add", checkResult: (r) => r.status === "confirm" && r.adjustments[0].target.kind === "event" },
  { phrase: "下周三下午2点半在教201有线性代数期中考试", expectAction: "add", checkResult: (r) => r.status === "confirm" && r.adjustments[0].target.kind === "event" },
  { phrase: "把这周四的大学英语往前挪一节", expectAction: "reschedule", checkResult: (r) => r.status === "confirm" && r.adjustments[0].change.startSection === 2 && r.adjustments[0].change.endSection === 3 },
  { phrase: "撤销刚才那条调课", expectAction: "revert", usePresetAdj: true, checkResult: (r) => r.status === "confirm_revert" && r.revertIds.length >= 1 },
  { phrase: "把计算机网络刚才的调课恢复原样", expectAction: "revert", usePresetAdj: true, checkResult: (r) => r.status === "confirm_revert" && r.revertIds.includes("adj-net-moved") },
  { phrase: "明天有什么课", expectAction: "query", viewWeek: 12, checkResult: (r) => r.status === "query" && r.reply.includes("高") },
  { phrase: "这学期大学英语还剩几节课", expectAction: "query", checkResult: (r) => r.status === "query" && /\d+/.test(r.reply) },
  { phrase: "周三第三四节在图书馆有个小组讨论", expectAction: "add", checkResult: (r) => r.status === "confirm" && r.adjustments[0].target.kind === "event" && Boolean(r.conflictWarning) },

  // 新增 4 句：全局作息调整（多校不对称分段、单参数改开课、模糊追问）+ 防误触对抗句
  { phrase: "我们学校上午5节(3+2)、下午5节(2+3)、晚上3节，上午8点、下午2点、晚上7点上课，每节45分钟，普通课间5分钟，大课间15分钟", expectAction: "update_schedule_time", checkResult: (r) => r.status === "confirm_schedule" && r.schedulePatch?.sectionsCount === 13 && r.schedulePatch?.timeRule?.morningCount === 5 && r.schedulePatch?.timeRule?.afternoonCount === 5 },
  { phrase: "把下午开课时间改成两点半", expectAction: "update_schedule_time", checkResult: (r) => r.status === "confirm_schedule" && r.schedulePatch?.timeRule?.afternoonStart === "14:30" },
  { phrase: "帮我改一下作息表", expectAmbiguous: true },
  { phrase: "从下周开始高等数学都改成早上8点半上", expectAction: "reschedule", checkResult: (r) => r.status === "confirm" && Array.isArray(r.adjustments) && r.adjustments.length > 0 },

  // 新增 2 句：停在单周视图查全学期周次 + 跨多周一次性调课
  { phrase: "计算机网络上第几周到第几周", expectAction: "query", checkResult: (r) => r.status === "query" && /1/.test(r.reply) && /16/.test(r.reply) },
  { phrase: "第一周到第12周的大学英语，只上第4节", expectAction: "reschedule", checkResult: (r) => r.status === "confirm" && r.adjustments[0].scope.kind === "specific_weeks" && r.confirmView?.scopeText === "1-12周" },
];

async function callModel(messages) {
  const res = await fetch(cfg.API_BASE.replace(/\/$/, "") + "/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.API_KEY}`,
    },
    body: JSON.stringify({
      model: cfg.API_MODEL || "deepseek-chat",
      messages,
      response_format: { type: "json_object" },
      temperature: 0,
    }),
  });
  if (!res.ok) throw new Error(`API ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return extractJsonObject(data.choices?.[0]?.message?.content);
}

function gradeCase(c, res) {
  const out = res.instruction;
  const issues = [];
  if (!out || typeof out !== "object") return { level: "失败", issues: ["无有效输出"] };

  if (c.expectAmbiguous) {
    if (res.status !== "need_clarify") issues.push(`期望反问，实际 status=${res.status}`);
    return issues.length ? { level: "失败", issues } : { level: "通过", issues: [] };
  }

  if (res.status === "need_clarify" && c.allowClarifyCourse) {
    return { level: "通过", issues: ["合理反问补课程名"] };
  }

  const allowedActions = Array.isArray(c.expectAction) ? c.expectAction : [c.expectAction];
  if (!allowedActions.includes(out.action)) {
    issues.push(`action=${out.action} 期望 ${allowedActions.join("/")}`);
  }

  if (res.status === "error" && !c.allowNotFound) {
    issues.push(`编排报错: ${res.error}`);
  }

  if (res.status === "confirm_schedule" && res.schedulePatch?.sections?.length) {
    const chk = validateSectionsChronology(res.schedulePatch.sections);
    if (!chk.ok) issues.push(`作息时间校验异常: ${chk.error}`);
  }

  if (res.status === "confirm" && res.adjustments?.length) {
    try {
      const adjs = c.usePresetAdj ? [...PRESET_ADJUSTMENTS, ...res.adjustments] : res.adjustments;
      resolveWeek(DEMO_BASES, adjs, DEMO_SETTINGS, res.adjustments[0].anchorWeek || 8);
    } catch (e) {
      issues.push(`落库求值异常: ${e.message}`);
    }
  }

  if (c.checkResult && !issues.length && !c.checkResult(res)) {
    issues.push(`闭环断言未通过 (status=${res.status})`);
  }

  if (!issues.length) return { level: "通过", issues: [] };
  return { level: res.status === "need_clarify" ? "部分通过" : "失败", issues };
}

const TODAY = "2026-10-30"; // 第8周周五
console.log(`模型: ${cfg.API_MODEL || "deepseek-chat"}  基址: ${cfg.API_BASE}  样本数: ${CASES.length}\n`);
let pass = 0, partial = 0, fail = 0;

for (let i = 0; i < CASES.length; i++) {
  const c = CASES[i];
  const state = {
    bases: DEMO_BASES,
    adjustments: c.usePresetAdj ? PRESET_ADJUSTMENTS : [],
    settings: DEMO_SETTINGS,
    viewWeek: c.viewWeek || 8,
  };
  try {
    const res = await runAiTurn({ phrase: c.phrase, history: [], state, todayStr: TODAY, callModel });
    const g = gradeCase(c, res);
    if (g.level === "通过") pass++;
    else if (g.level === "部分通过") partial++;
    else fail++;
    console.log(`#${i + 1} [${g.level}] ${c.phrase}`);
    console.log(`   status=${res.status}  action=${res.instruction?.action ?? "-"}`);
    if (res.status === "query") console.log(`   答复: ${res.reply}`);
    else if (res.lines?.length) console.log(`   确认: ${res.lines.join(" | ")}`);
    else if (res.question) console.log(`   反问: ${res.question}`);
    else if (res.error) console.log(`   提示: ${res.error}`);
    if (res.conflictWarning) console.log(`   冲突: ${res.conflictWarning}`);
    if (g.issues.length) console.log(`   问题: ${g.issues.join("; ")}`);
  } catch (e) {
    fail++;
    console.log(`#${i + 1} [失败] ${c.phrase}\n   ${String(e.message).slice(0, 150)}`);
  }
  console.log("");
}

console.log(`结果: 通过 ${pass} / 部分通过 ${partial} / 失败 ${fail}（共 ${CASES.length}）`);
if (pass + partial < Math.ceil(CASES.length * 0.85)) process.exit(1);
