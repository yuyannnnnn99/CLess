// 课表核心常量与唯一口径事实源（零框架依赖）

export const MIN_SECTIONS_COUNT = 6;
export const MAX_SECTIONS_COUNT = 16;
export const DEFAULT_SECTIONS_COUNT = 11;

export const MIN_TOTAL_WEEKS = 1;
export const MAX_TOTAL_WEEKS = 30;
export const DEFAULT_TOTAL_WEEKS = 19;

// 本地存储与备份统一结构版本号（字段升级时递增并在 storage-migration.js 追加幂等迁移）
export const STORAGE_SCHEMA_VERSION = 1;

// 已撤销历史调整自动修剪上限（仅裁剪 status="reverted"，绝不动 active）
export const MAX_REVERTED_ADJUSTMENTS = 50;

export const WEEK_NAMES = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

export const COURSE_PALETTE_SIZE = 12;

export const VALID_ADJ_TYPES = new Set(["reschedule", "cancel", "swap", "add"]);
export const VALID_SCOPE_KINDS = new Set(["this_week_only", "from_now_on", "specific_weeks"]);
export const VALID_ENTRY_KINDS = new Set(["course", "event"]);

export const DEFAULT_TIME_RULE = {
  morningStart: "08:00",
  afternoonStart: "14:00",
  eveningStart: "19:00",
  morningCount: 4,
  afternoonCount: 4,
  classDuration: 45,
  breakDuration: 10,
  longBreakAfterMorning2: 20,
  // 大课间所在节次（如上午 3+2、下午 2+3 为 [3, 7]）；null 表示沿用默认（上午/下午满 3 节时在第 2 节后）
  longBreakAfter: null,
  fixedDuration: true,
};

export const LIGHT_THEMES = [
  {
    id: "seafoam",
    name: "海盐薄荷",
    tag: "玻璃晴海",
    swatch: "#EDF5F5",
    preview: "radial-gradient(120% 90% at 20% 0%, rgba(176,236,232,0.68), transparent 65%), #EDF5F5",
    accent: "#267A8C",
    fg: "#14262a",
  },
  {
    id: "paper",
    name: "晨光亚麻",
    tag: "暖纸斜阳",
    swatch: "#F3EFE6",
    preview: "radial-gradient(120% 90% at 15% 0%, rgba(255,228,184,0.65), transparent 65%), #F3EFE6",
    accent: "#2F6B54",
    fg: "#1f2421",
  },
  {
    id: "cloud",
    name: "雾蓝瓷",
    tag: "清润青瓷",
    swatch: "#ECEFF5",
    preview: "radial-gradient(120% 90% at 85% 0%, rgba(196,214,255,0.65), transparent 65%), #ECEFF5",
    accent: "#3D4FD1",
    fg: "#141824",
  },
  {
    id: "sakura",
    name: "樱雪落霞",
    tag: "胶片柔粉",
    swatch: "#F8F0F2",
    preview: "radial-gradient(120% 90% at 80% 0%, rgba(255,204,218,0.65), transparent 65%), #F8F0F2",
    accent: "#C2526B",
    fg: "#2a1b20",
  },
  {
    id: "matcha",
    name: "青岚竹影",
    tag: "护眼竹宣",
    swatch: "#EEF3EC",
    preview: "radial-gradient(120% 90% at 20% 0%, rgba(202,232,198,0.68), transparent 65%), #EEF3EC",
    accent: "#3A6B4C",
    fg: "#1b261e",
  },
  {
    id: "lilac",
    name: "雾紫丁香",
    tag: "丁香雪雾",
    swatch: "#F3F0F8",
    preview: "radial-gradient(120% 90% at 20% 0%, rgba(208,194,252,0.68), transparent 65%), #F3F0F8",
    accent: "#6E52B8",
    fg: "#1e182e",
  },
];

export const DARK_THEMES = [
  {
    id: "starry",
    name: "静谧星空",
    tag: "星云微光",
    swatch: "#0E1320",
    preview: "radial-gradient(100% 80% at 18% 12%, rgba(96,165,250,0.32), transparent 65%), radial-gradient(90% 80% at 88% 92%, rgba(167,139,250,0.26), transparent 65%), #0E1320",
    accent: "#7CB3F8",
    fg: "#e6ecf5",
  },
  {
    id: "aurora",
    name: "暮色极光",
    tag: "青紫极光",
    swatch: "#0B131A",
    preview: "radial-gradient(110% 80% at 15% 10%, rgba(56,226,192,0.28), transparent 62%), radial-gradient(90% 80% at 90% 88%, rgba(139,124,255,0.26), transparent 65%), #0B131A",
    accent: "#52DFC2",
    fg: "#e6f4f1",
  },
  {
    id: "pine",
    name: "深林松雾",
    tag: "幽绿月光",
    swatch: "#0B1411",
    preview: "radial-gradient(108% 82% at 16% 10%, rgba(110,219,168,0.28), transparent 62%), radial-gradient(92% 80% at 88% 90%, rgba(164,214,152,0.22), transparent 64%), #0B1411",
    accent: "#6EDBA8",
    fg: "#e8f3ed",
  },
  {
    id: "plum",
    name: "月影绯樱",
    tag: "烟熏霞光",
    swatch: "#160F17",
    preview: "radial-gradient(108% 82% at 84% 12%, rgba(244,146,182,0.3), transparent 62%), radial-gradient(90% 80% at 14% 90%, rgba(186,134,240,0.24), transparent 64%), #160F17",
    accent: "#F094B8",
    fg: "#f5ecf2",
  },
  {
    id: "twilight",
    name: "蓝调余晖",
    tag: "落日琥珀",
    swatch: "#121424",
    preview: "radial-gradient(108% 82% at 86% 12%, rgba(248,166,98,0.34), transparent 60%), radial-gradient(94% 80% at 14% 90%, rgba(92,134,242,0.28), transparent 64%), #121424",
    accent: "#F4A86A",
    fg: "#f4efe8",
  },
  {
    id: "glacier",
    name: "深海冰川",
    tag: "极境冰蓝",
    swatch: "#09131C",
    preview: "radial-gradient(108% 82% at 22% 10%, rgba(116,212,248,0.3), transparent 62%), radial-gradient(92% 80% at 88% 92%, rgba(74,168,224,0.22), transparent 64%), #09131C",
    accent: "#74D4F8",
    fg: "#eaf5fc",
  },
];
