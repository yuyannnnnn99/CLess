// AI 上下文构建、系统提示词与容错 JSON 提取（零框架依赖，供 ai.js、编排层与 Node 单测共用）
import { WEEK_NAMES, DEFAULT_SECTIONS_COUNT } from "./constants.js";
import {
  todayDateStr,
  formatWeeksText,
  getPeriodCounts,
  getLongBreakSections,
  formatBigSectionMapText,
  normalizeTimeRule,
} from "./time.js";
import { computeScheduleFacts } from "./ai-instruction.js";

export const AI_SYSTEM_PROMPT = `你是大学课表助手。把用户的话解析成课表调整指令、全局作息时间设置、临时事项新增、撤销指令或查课回答，输出严格的 JSON，不要输出任何其他内容。

周次说明：中国高校一学期约 16-20 个教学周，课程可能只在部分周上课（如单周=第1,3,5...周，双周=第2,4,6...周）。用户说"就这周""下周开始"时，相对当前所在周或正在查看的周计算。

输出格式：
{
  "action": "reschedule | cancel | swap | add | revert | query | update_schedule_time",
  "kind": "course | event（仅 action=add 时区分：普通课程/补课填 course；讲座/会议/考试/答辩/小组讨论/自习/活动等临时事项填 event）",
  "revert_scope": "last | match | null（仅 action=revert 时填写：撤销刚才/上一条填 last，按课名指定恢复填 match）",
  "target": { "course": "课程名或事项名原文或null", "weekday": 数字1-7(周一=1)或null, "section": "节次原文或null", "week": "周次原文或null", "date": "绝对日期YYYY-MM-DD或null", "adjustment_id": "仅 action=revert 且明确命中生效调整列表的 id 时填写，否则 null" },
  "change": { "new_weekday": 数字1-7或null, "new_section": "节次或时间原文或null", "section_shift": 相对节次偏移整数(如往前挪一节填-1，推迟两节填2)或null, "new_location": "教室/地点或null", "new_date": "绝对日期YYYY-MM-DD或null", "new_week_scope": "this_week_only | from_now_on | specific_weeks | null", "note": "补充备注或null" },
  "schedule_time": {
    "mode": "rule | sections | patch_sections（仅 action=update_schedule_time 时填写：按节数/开课时间/课间规律重排填 rule；给出完整逐节起止时间表填 sections；只改某几节起止时间填 patch_sections）",
    "sections_count": "每日总节数(6-16整数)或null",
    "morning_count": "上午节数整数或null",
    "afternoon_count": "下午节数整数或null",
    "evening_count": "晚上节数整数或null",
    "morning_start": "上午开课时间HH:MM或null",
    "afternoon_start": "下午开课时间HH:MM或null",
    "evening_start": "晚上开课时间HH:MM或null",
    "class_duration": "每节课时长(分钟整数)或null",
    "break_duration": "普通课间时长(分钟整数)或null",
    "long_break_duration": "大课间时长(分钟整数)或null",
    "long_break_after": "大课间所在节次数组(如上午3+2、下午2+3填[3,7]，明确无大课间填[])或null",
    "sections": "仅 mode=sections/patch_sections 时填写 [{index:节次整数, start:\"HH:MM\", end:\"HH:MM\"}]，否则 null"
  },
  "reply": "当 action=query 时用简洁自然语言直接给出查询结论，其他情况为空字符串",
  "ambiguity": { "detected": 布尔, "question": "需要追问时的问题，否则为空字符串" }
}

规则：
1. 结合输入中的「今天与明天真实课表、真实本周与当前查看周生效课表、生效中的调课与临时事项、其他周课程摘要、剩余课次统计、空闲节次与作息表」精准匹配课程全称与时间。
2. 遇到"明天""后天""下周三"或"6月10号"等日期表达时，结合今天日期推算并填入 date / new_date（YYYY-MM-DD）及对应 weekday。
3. 支持在已调过位置或已临时添加的课/事项上继续修改或取消（直接参考生效课表与生效调整列表定位，不必拘泥于原课表位置）。
4. 当用户要添加讲座、宣讲会、小组讨论、开会、答辩、考试等非正式课表安排时，设 action="add"、kind="event"，把事项名填进 target.course，时间/地点填入 change，new_week_scope 默认 this_week_only（有具体日期则填 new_date）。
5. 当用户说"撤销刚才那条调课""恢复本周的高数""取消刚才加的讲座"时：若要撤回已有调课记录设 action="revert"（优先从生效调整列表匹配 adjustment_id，或设 revert_scope="last"/"match"）；若是取消刚加的某次课/事项，用 revert 或 cancel 均可。
6. 遇到"往前挪一节""提前两节""推迟一节"等相对描述时，填入 change.section_shift（如 -1、-2、1），同时保留 new_section 原文或 null。
7. 只有当用户明确要求修改**全局作息表 / 每日节数 / 上下午晚上分段 / 各节上下课时间 / 课间或大课间规律**（如"我们上午5节3+2、下午5节2+3、晚上3节""下午改到两点半开始""每节课50分钟，第3节后大课间20分钟""把第5节改成11:30-12:15""按下面作息表设置：..."）时，才设 action="update_schedule_time" 并填充 schedule_time（其他 action 一律将 schedule_time 设为 null）。严禁把单门课调课误判为改作息（如"以后高数都改成早上8点半上""把周五英语换到下午第一节"必须仍是 reschedule）。
8. 处理 update_schedule_time 时：遇到"上午3+2、下午2+3、晚上3节"这类分组表述，自动推算 morning_count=5、afternoon_count=5、evening_count=3、sections_count=13，并将组间大课间位置换算为全天节次写入 long_break_after（如 [3, 7]）。用户未提及的作息参数填 null 即可（本地自动沿用现有设置），不要多余追问；仅当用户完全未说明具体怎么改（如只说"帮我改一下作息表"）时才设 ambiguity.detected=true 追问。
9. 只有当课表里有多门同名/近似课且用户没给出星期节次，或对调双方节次完全缺失，或用户想改课但未说明是哪门课（如"就这周换，下周恢复正常"），或范围过大无法锁定具体课（如"把周五的课全取消"）时，才设对应改课 action（禁止改成 query）并设 detected=true、在 ambiguity.question 里追问；禁止无依据猜测课程。节次、口语时间（如"下午""晚上""第三四节""2点半"）保留原文即可，不算模糊。
10. 当用户只是查课、找空课、问某门课上第几周到第几周、问剩余课次或问上课时间地点（如"这周哪天下午没课""明天有什么课""通信网与现代交换技术上第几周到第几周""高数还剩几节"）时，设 action="query"，严格依据上下文中的「全学期课程周次总览」与生效课表事实在 reply 里给出简明回答（禁止编造），detected=false。
11. 明确说出具体周次或周次范围（如"第10周""第一周到第12周""1-12周""单周""双周""第3、5、7周"）时，必须设 new_week_scope="specific_weeks"，并把周次范围填入 target.week（优先写成 "1-12周" 等简洁形式）；明确说出"整学期""一整个学期""全学期""所有周""全部周次"时，设 new_week_scope="from_now_on" 且 target.week="1"（或 specific_weeks 并填入该课全学期周次）；明确说出"从下周开始""以后都""每周""一直""14周及以后"时，设 new_week_scope="from_now_on"（若说了起始周如"14周及以后""从第14周起"，target.week 填纯数字如 "14"）；仅当用户完全未提及任何多周范围或长期生效时，new_week_scope 才默认填 this_week_only。
12. 课程对调（swap）时，target.course 填第一门，change.new_weekday / new_section 填第二门的时段；双方明确时设 detected=false 且 question 为空字符串。
13. 只输出 JSON，不解释。`;

function formatSessionLine(s, extra = "") {
  const wd = WEEK_NAMES[(s.weekday || 1) - 1] || `周${s.weekday}`;
  const loc = s.location ? `@${s.location}` : "";
  const tag = s.kind === "event" ? "[事项]" : "";
  const mod = s.from && String(s.from).startsWith("adj:") ? "(已调)" : "";
  return `${wd}${s.startSection}-${s.endSection}节:${tag}${s.course}${loc}${mod}${extra}`;
}

function formatSessionWeeksSuffix(s) {
  const txt = formatWeeksText(s?.weeks);
  return txt ? `(${txt})` : "";
}

// 聚合全学期基准课周次总览（避免仅停留在某一周视图时查不到课程全学期起止周）
function summarizeAllCoursesWeeks(bases) {
  if (!Array.isArray(bases) || bases.length === 0) return "";
  const byCourse = new Map();
  for (const b of bases) {
    if (!b?.course) continue;
    const wd = WEEK_NAMES[(b.weekday || 1) - 1] || `周${b.weekday}`;
    const wk = formatWeeksText(b.weeks) || "未设周次";
    const slot = `${wd}${b.startSection}-${b.endSection}节:${wk}`;
    if (!byCourse.has(b.course)) byCourse.set(b.course, []);
    byCourse.get(b.course).push(slot);
  }
  return [...byCourse.entries()]
    .slice(0, 30)
    .map(([course, slots]) => `${course}(${slots.join(", ")})`)
    .join("；");
}

function summarizeSectionTimes(settings) {
  const secs = settings?.sections || [];
  if (!secs.length) return "";
  return secs.map(s => `${s.index}:${s.start}-${s.end}`).join(" ");
}

function summarizeTimeRule(settings) {
  const count = settings?.sectionsCount || settings?.sections?.length || DEFAULT_SECTIONS_COUNT;
  const rule = normalizeTimeRule(settings?.timeRule, count);
  const { total, morningCount, afternoonCount, eveningCount } = getPeriodCounts(rule, count);
  const longBreaks = getLongBreakSections(rule, total);
  const lbText = longBreaks.length ? `大课间${rule.longBreakAfterMorning2}分(第${longBreaks.join("/")}节后)` : "无大课间";
  const bigMap = formatBigSectionMapText(rule, total);
  const starts = [`上午${rule.morningStart}起`];
  if (afternoonCount > 0) starts.push(`下午${rule.afternoonStart}起`);
  if (eveningCount > 0) starts.push(`晚上${rule.eveningStart}起`);
  return `共${total}节（上午${morningCount}节、下午${afternoonCount}节、晚上${eveningCount}节），${starts.join("、")}，每节${rule.classDuration}分，普通课间${rule.breakDuration}分，${lbText}；大节映射：${bigMap}`;
}

export function buildAiScheduleContext(bases, adjustments, settings, viewWeek, todayStr = todayDateStr()) {
  const facts = computeScheduleFacts(bases, adjustments, settings, viewWeek, todayStr);
  const { todayInfo, tomorrowInfo, totalWeeks, viewEval, realWeekEval } = facts;
  const todayWdName = WEEK_NAMES[todayInfo.weekday - 1];
  const tomorrowWdName = WEEK_NAMES[tomorrowInfo.weekday - 1];

  const activeText = viewEval.sessions.length
    ? viewEval.sessions.slice(0, 60).map(s => formatSessionLine(s, formatSessionWeeksSuffix(s))).join("；")
    : "本周暂无课程";

  const nonCurrentText = viewEval.nonCurrentSessions.length
    ? viewEval.nonCurrentSessions
      .slice(0, 35)
      .map(s => formatSessionLine(s, `(${formatWeeksText(s.weeks) || "非本周"})`))
      .join("；")
    : "无";

  const todayText = facts.todaySessions.length
    ? facts.todaySessions.map(s => formatSessionLine(s)).join("；")
    : "今天无课";

  const tomorrowText = facts.tomorrowSessions.length
    ? facts.tomorrowSessions.map(s => formatSessionLine(s)).join("；")
    : "明天无课";

  const lines = [
    `今天真实日期：${todayStr}（${todayWdName}，属于第${todayInfo.week}周${todayInfo.inTerm ? "" : "，学期未开始或已结束"}）；明天：${facts.tomorrowStr}（${tomorrowWdName}，第${tomorrowInfo.week}周）；当前正在查看第${viewWeek}周（全学期共${totalWeeks}周）。`,
    `今天实际课表：${todayText}`,
    `明天实际课表：${tomorrowText}`,
  ];

  // 查看周与真实本周不同时，补充真实本周的生效课表与空闲，避免翻到下周问本周答偏
  if (todayInfo.week !== viewWeek) {
    const realText = realWeekEval.sessions.length
      ? realWeekEval.sessions.slice(0, 60).map(s => formatSessionLine(s, formatSessionWeeksSuffix(s))).join("；")
      : "真实本周暂无课程";
    lines.push(`真实本周（第${todayInfo.week}周）生效课表：${realText}`);
    lines.push(`真实本周（第${todayInfo.week}周）空闲节次：${facts.realWeekFreeSlots}`);
  }

  lines.push(`第${viewWeek}周生效课表：${activeText}`);
  lines.push(`第${viewWeek}周空闲节次：${facts.viewFreeSlots}`);

  const allCourseWeeksText = summarizeAllCoursesWeeks(bases);
  if (allCourseWeeksText) {
    lines.push(`全学期课程周次总览（原课表，已调课程以生效课表和调课记录为准）：${allCourseWeeksText}`);
  }

  if (facts.activeAdjustments.length > 0) {
    const adjSummary = facts.activeAdjustments
      .slice(-15)
      .map(a => `[id=${a.id}]${a.summary}`)
      .join("；");
    lines.push(`当前生效中的调课/临时事项（按时间顺序，最后一条为最近）：${adjSummary}`);
  }

  lines.push(`其他周课程（非本周/单双周）：${nonCurrentText}`);

  if (facts.remainingByCourse.length > 0) {
    const remText = facts.remainingByCourse
      .slice(0, 25)
      .map(x => `${x.course}剩${x.count}次`)
      .join("、");
    lines.push(`本学期剩余课次统计（含今天及以后）：${remText}`);
  }

  const ruleText = summarizeTimeRule(settings);
  if (ruleText) lines.push(`当前作息规则：${ruleText}`);
  const secText = summarizeSectionTimes(settings);
  if (secText) lines.push(`节次作息：${secText}`);

  return lines.join("\n");
}

// 兼容推理模型 <think> 标签、Markdown 代码块与附带说明文字的严格 JSON 对象提取
export function extractJsonObject(rawText) {
  let s = String(rawText || "").trim();
  if (!s) throw new Error("模型返回为空");

  // 剥离推理模型可能输出的 <think>...</think> 思考过程，避免其中花括号干扰提取
  s = s.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (!s) throw new Error("模型仅返回了思考过程，未输出 JSON");

  const isPlainObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = fenced ? [fenced[1].trim(), s] : [s];
  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand);
      if (isPlainObj(parsed)) return parsed;
    } catch {
      /* 候选文本不是完整 JSON，继续尝试大括号配对扫描 */
    }
  }

  for (let start = s.indexOf("{"); start >= 0; start = s.indexOf("{", start + 1)) {
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < s.length; i++) {
      const ch = s[i];
      if (esc) { esc = false; continue; }
      if (ch === "\\" && inStr) { esc = true; continue; }
      if (ch === "\"") { inStr = !inStr; continue; }
      if (inStr) continue;
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          try {
            const parsed = JSON.parse(s.slice(start, i + 1));
            if (isPlainObj(parsed)) return parsed;
          } catch { break; }
        }
      }
    }
  }
  throw new Error("模型返回的不是有效 JSON");
}
