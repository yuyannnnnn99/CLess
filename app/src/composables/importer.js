// 课表导入 AI 兜底：未知怪表全表整理 + 机械解析漏认单元格的局部 AI 补洞
import { getSettingsSnapshot } from "./timetable.js";
import { requestJsonChat, requireAiConfig } from "./ai.js";
import {
  formatWeeksText,
  mergeImportedCourses,
  getPeriodCounts,
  formatBigSectionMapText,
} from "../core/schedule.js";
import { formatUnparsedCellsForAi } from "../core/xls-parser.js";

function buildImportScheduleHint(settings) {
  const counts = getPeriodCounts(settings?.timeRule, settings?.sectionsCount);
  const bigMap = formatBigSectionMapText(settings?.timeRule, counts.total);
  return `学期共${settings.totalWeeks}周，每日${counts.total}节（上午${counts.morningCount}节、下午${counts.afternoonCount}节、晚上${counts.eveningCount}节）；大节对应小节：${bigMap}。`;
}

export const IMPORT_PROMPT = `你是大学课表解析器。输入是从教务导出的课表文件中提取出来的纯文本表格（可能是「周一~周日二维网格」或「每行一门课的清单明细表」），按行用 | 分隔列、同一格多行用 / 分隔，[跨N行] 表示该单元格纵向合并了 N 行。请提取所有课程，输出严格的 JSON，不要输出任何其他内容。

输出格式：
{
  "courses": [
    {
      "course": "课程名",
      "teacher": "教师名，没有则空字符串",
      "location": "上课地点，没有则空字符串",
      "weekday": 数字1-7（周一=1），
      "startSection": 起始节次数字,
      "endSection": 结束节次数字,
      "weeks": [上课周次数字数组，如 [1,2,3]；单周=[1,3,5,...]；整学期不上课或待定的不要输出],
      "note": "解析不确定时的备注，确定则为空字符串"
    }
  ],
  "warnings": ["无法解析或存疑的点，没有则空数组"]
}

规则：
1. 只依据表格里的真实信息提取，禁止编造。一个格子里可能有多门课，要拆开输出。
2. 若输入是「每行一门课的清单明细表」（表头含课程名称/星期/节次/周次/教室等列），按行逐条提取；合并单元格导致下几行课程名为空时，沿用上方同一门课的课程名与教师。
3. 单双周标记：{第1-16周|单周} / 1-16(单) → 奇数周数组；(双) → 偶数周数组。
4. 节次优先取格内标记，若格内没写则严格按输入中提供的「大节对应小节」映射与行首节次结合 [跨N行] 推算。
5. 表头可能是 星期一/周一/Monday，统一映射到 1-7。
6. 同一门课同名多次出现（不同周次/地点）保留为多条记录。
7. 解析不出的格子放 warnings，不要猜。`;

export async function parseCourseGridWithAi(gridText) {
  const cfg = requireAiConfig();
  const clean = String(gridText || "").trim();
  if (clean.length < 20) throw new Error("表格内容太少，无法识别课表");
  const settings = getSettingsSnapshot();
  const out = await requestJsonChat(cfg, {
    model: cfg.model,
    messages: [
      { role: "system", content: IMPORT_PROMPT },
      { role: "user", content: `${buildImportScheduleHint(settings)}以下是已去除样式杂质的课表纯文本：\n${clean}` },
    ],
    temperature: 0,
  }, 120000);
  const warnings = Array.isArray(out.warnings) ? out.warnings.map(String) : [];
  const rawList = Array.isArray(out.courses) ? out.courses : [];
  const courses = mergeImportedCourses(rawList);
  if (courses.length === 0) {
    throw new Error("没解析出有效课程：" + (warnings.join("；") || "模型返回格式无效").slice(0, 140));
  }
  return { courses, warnings };
}

// 局部 AI 补洞：仅把机械解析未能识别的少数单元格交给 AI 提取，并与已稳课程合并
export async function parseUnparsedCellsWithAi(unparsedCells, existingCourses = [], rows = null, rowSpans = null) {
  const payload = formatUnparsedCellsForAi(unparsedCells, rows, rowSpans);
  if (!payload || payload.length < 15) {
    return { courses: mergeImportedCourses(existingCourses), addedCount: 0, warnings: [] };
  }
  const cfg = requireAiConfig();
  const settings = getSettingsSnapshot();
  const out = await requestJsonChat(cfg, {
    model: cfg.model,
    messages: [
      { role: "system", content: IMPORT_PROMPT },
      { role: "user", content: `${buildImportScheduleHint(settings)}\n${payload}` },
    ],
    temperature: 0,
  }, 90000);
  const warnings = Array.isArray(out.warnings) ? out.warnings.map(String) : [];
  const patched = mergeImportedCourses(Array.isArray(out.courses) ? out.courses : []);
  const combined = mergeImportedCourses([...(existingCourses || []), ...patched]);
  return { courses: combined, addedCount: patched.length, warnings };
}

export function weeksText(weeks) {
  return formatWeeksText(weeks);
}
