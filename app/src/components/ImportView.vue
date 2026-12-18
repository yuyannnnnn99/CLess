<template>
  <view class="subpage iv-page">
    <view class="sub-topbar">
      <view class="sub-left" @click="emit('back')">
        <text class="sub-back-ico">‹</text>
        <text class="sub-title">导入课表</text>
      </view>
      <text v-if="previewCourses" class="iv-top-action" @click="resetToPick">重选</text>
      <view v-else class="sub-spacer"></view>
    </view>

    <!-- 阶段一：选文件首屏（单焦点去框留白） -->
    <scroll-view v-if="!previewCourses && !justImported" class="sub-scroll" scroll-y>
      <view class="iv-hero-wrap">
        <view class="iv-hero">
          <view class="iv-emblem">
            <view class="iv-ico-doc">
              <view class="iv-ico-fold"></view>
              <view class="iv-ico-line l1"></view>
              <view class="iv-ico-line l2"></view>
              <view class="iv-ico-line l3"></view>
            </view>
          </view>

          <text class="iv-hero-title kb-serif">导入教务课表</text>
          <text class="iv-hero-sub">支持强智 · 正方 · 青果 · URP 等 .xls / .xlsx 文件</text>
          <text class="iv-hero-meta">网格表与清单表本地秒导 · 零消耗 · 怪格可 AI 补全</text>

          <button class="iv-primary-btn" :disabled="busy" @click="pickXls">
            {{ busy ? "读取文件中…" : "选择课表文件" }}
          </button>

          <!-- 怪表 AI 兜底缺 Key 时的轻提醒 -->
          <view v-if="needKey" class="iv-notice-bar">
            <text class="iv-notice-txt">怪表转 AI 整理需先配置 API Key（主流教务直导无需配置）</text>
            <text class="iv-notice-link" @click="emit('goSettings')">去配置</text>
          </view>
        </view>

        <!-- 底部轻量折叠指引（默认不占视觉） -->
        <view class="iv-guide-block">
          <view class="iv-guide-toggle" @click="guideOpen = !guideOpen">
            <text class="iv-guide-label">如何获取课表文件？</text>
            <text class="iv-guide-chev" :class="{ open: guideOpen }">›</text>
          </view>
          <view v-if="guideOpen" class="iv-guide-body">
            <view class="iv-guide-step">
              <text class="iv-step-dot">1</text>
              <text class="iv-step-copy">在教务系统导出 .xls 或 .xlsx 课表；若从微信或 QQ 收到，先点开下载到本地</text>
            </view>
            <view class="iv-guide-step">
              <text class="iv-step-dot">2</text>
              <text class="iv-step-copy">点击上方「选择课表文件」，在下载目录或最近文件中选中即可</text>
            </view>
          </view>
        </view>
      </view>
    </scroll-view>

    <!-- 阶段二：核对预览（整页自然滚动纯行流 + 底部悬浮毛玻璃确认区） -->
    <template v-else-if="previewCourses">
      <scroll-view class="sub-scroll" scroll-y>
        <view class="iv-preview-body">
          <view class="iv-preview-head">
            <text class="iv-preview-title kb-serif">识别出 {{ previewCourses.length }} 条课程</text>
            <text v-if="pickedFileName" class="iv-preview-file">{{ pickedFileName }}</text>
          </view>

          <view v-if="usedBigSection" class="iv-map-strip">
            <text class="iv-map-line">已按当前作息映射大节：{{ bigSectionMapLabel }}</text>
            <text class="iv-map-link" @click="emit('goSettings')">不符？去调整作息 ›</text>
          </view>

          <view v-if="warnings.length || unparsedCells.length" class="iv-warn-strip">
            <text v-for="(w, i) in warnings" :key="i" class="iv-warn-line">{{ w }}</text>
            <view v-if="unparsedCells.length" class="iv-patch-row">
              <button class="iv-patch-btn" :disabled="patching" @click="patchUnparsedWithAi">
                {{ patching ? "AI 补全中…" : `AI 局部补全这 ${unparsedCells.length} 处` }}
              </button>
              <text v-if="needKey" class="iv-notice-link" @click="emit('goSettings')">去配置 Key</text>
            </view>
          </view>

          <view class="iv-course-list">
            <view v-for="(c, i) in previewCourses" :key="i" class="iv-course-row">
              <view class="iv-color-bar" :style="{ background: previewColorOf(c) }"></view>
              <view class="iv-course-info">
                <text class="iv-course-name">{{ c.course }}</text>
                <text class="iv-course-meta">
                  {{ WEEK_NAMES[c.weekday - 1] }} 第{{ c.startSection }}-{{ c.endSection }}节 · {{ weeksText(c.weeks) }}{{ c.location ? " · " + c.location : "" }}{{ c.teacher ? " · " + c.teacher : "" }}
                </text>
              </view>
            </view>
          </view>
        </view>
      </scroll-view>

      <!-- 底部毛玻璃固定操作栏 -->
      <view class="iv-footer-bar">
        <view v-if="bases.length > 0" class="iv-mode-wrap">
          <view class="iv-seg">
            <view
              class="iv-seg-item"
              :class="{ active: mergeMode === 'merge' }"
              @click="mergeMode = 'merge'"
            >
              <text>更新教务课</text>
            </view>
            <view
              class="iv-seg-item"
              :class="{ active: mergeMode === 'overwrite' }"
              @click="mergeMode = 'overwrite'"
            >
              <text>全新覆盖</text>
            </view>
          </view>
          <text class="iv-mode-hint">
            {{ mergeMode === 'merge' ? `已有 ${bases.length} 门课，保留手动新增与有效调课记录` : `将清空现有 ${bases.length} 门课与历史调课，适合新学期` }}
          </text>
        </view>
        <button class="iv-primary-btn full" @click="confirmImport">确认导入</button>
      </view>
    </template>

    <!-- 阶段三：导入完成（轻捷收尾 + 顺手校准周次） -->
    <scroll-view v-else-if="justImported" class="sub-scroll" scroll-y>
      <view class="iv-done-wrap">
        <view class="iv-done-badge">
          <view class="iv-done-check"></view>
        </view>
        <text class="iv-hero-title kb-serif">导入完成</text>
        <text class="iv-done-summary">{{ importResultText }}</text>

        <view class="iv-calib-strip">
          <text class="iv-calib-label">现在是第几周</text>
          <view class="iv-stepper">
            <view class="iv-step-btn" @click="shiftCurrentWeek(-1)">−</view>
            <text class="iv-step-val kb-serif">第 {{ currentWeek }} 周</text>
            <view class="iv-step-btn" @click="shiftCurrentWeek(1)">+</view>
          </view>
        </view>

        <button class="iv-primary-btn full" @click="emit('back')">回到课表</button>
        <text class="iv-text-link" @click="emit('goSettings')">作息时间不对？去设置调整</text>
      </view>
    </scroll-view>
  </view>
</template>

<script setup>
import { ref, computed } from "vue";
import { useScheduleStore, WEEK_NAMES } from "../composables/timetable.js";
import { parseCourseGridWithAi, parseUnparsedCellsWithAi, weeksText } from "../composables/importer.js";
import { parseCourseFile } from "../core/xls-parser.js";
import { pickFile, readLocalFileBase64 } from "../composables/native-picker.js";
import {
  applyImportMerge,
  startDateFromCurrentWeek,
  formatBigSectionMapText,
} from "../core/schedule.js";

const MAX_XLS_BYTES = 5 * 1024 * 1024;

const emit = defineEmits(["back", "goSettings"]);
const store = useScheduleStore();
const { settings, bases, adjustments, currentWeek } = store;

const busy = ref(false);
const patching = ref(false);
const needKey = ref(false);
const guideOpen = ref(false);
const pickedFileName = ref("");
const previewCourses = ref(null);
const warnings = ref([]);
const unparsedCells = ref([]);
const usedBigSection = ref(false);
let rawRowsSnapshot = null;
let rawSpansSnapshot = null;
const mergeMode = ref("merge");
const justImported = ref(false);
const importResultText = ref("");

const bigSectionMapLabel = computed(() =>
  formatBigSectionMapText(settings.value.timeRule, settings.value.sectionsCount, true)
);

// 预览列表色条：与导入后课表卡的自动配色一致（按课程名稳定取色）
function previewColorOf(c) {
  const name = String(c.course || "");
  const idx = (name.length + (name.charCodeAt(0) || 0) + (c.weekday || 1)) % 12;
  return `var(--kb-c${idx}-bd)`;
}

function resetToPick() {
  previewCourses.value = null;
  warnings.value = [];
  unparsedCells.value = [];
  usedBigSection.value = false;
  rawRowsSnapshot = null;
  rawSpansSnapshot = null;
  pickedFileName.value = "";
}

function pickInBrowser() {
  if (typeof document === "undefined") {
    uni.showModal({ title: "暂不支持", content: "当前环境不支持文件选择。", showCancel: false });
    return;
  }
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".xls,.xlsx,.csv,.html,.htm,.xml,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  input.onchange = () => {
    const file = input.files && input.files[0];
    if (!file) return;
    if (file.size > MAX_XLS_BYTES) {
      uni.showModal({
        title: "文件过大",
        content: `文件约 ${Math.round(file.size / 1024 / 1024)}MB，请确认是教务导出的课表文件（上限 5MB）`,
        showCancel: false,
      });
      return;
    }
    busy.value = true;
    uni.showLoading({ title: "读取文件中", mask: true });
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const bytes = new Uint8Array(reader.result);
        parseRawBytes(bytes, file.size, file.name || "所选文件");
      } catch (err) {
        uni.hideLoading();
        busy.value = false;
        uni.showModal({ title: "读取失败", content: String(err.message || err).slice(0, 200), showCancel: false });
      }
    };
    reader.onerror = () => {
      uni.hideLoading();
      busy.value = false;
      uni.showModal({ title: "读文件失败", content: "无法读取所选文件，请重试", showCancel: false });
    };
    reader.readAsArrayBuffer(file);
  };
  input.click();
}

function pickXls() {
  if (typeof plus === "undefined") {
    pickInBrowser();
    return;
  }
  busy.value = true;
  uni.showLoading({ title: "读取文件中", mask: true });
  pickFile("*/*", (json) => {
    const picked = JSON.parse(json);
    readLocalFileBase64(picked.path, (b64) => {
      parseBytes(b64, picked.size, picked.name || "所选文件");
    }, (err) => {
      busy.value = false;
      uni.hideLoading();
      uni.showModal({ title: "读文件失败", content: String(err).slice(0, 200), showCancel: false });
    });
  }, (err) => {
    busy.value = false;
    uni.hideLoading();
    if (String(err).includes("未选择文件")) return; // 用户取消，静默
    uni.showModal({ title: "选择文件失败", content: String(err).slice(0, 200), showCancel: false });
  });
}

function setPreviewResult(courses, extraWarnings = [], fileName = "", extraUnparsed = [], rows = null, rowSpans = null, bigFlag = false) {
  const maxSec = Math.max(0, ...(courses || []).map(c => Number(c.endSection) || 0));
  const list = [...(extraWarnings || [])];
  if (maxSec > settings.value.sectionsCount) {
    if (maxSec <= 16) {
      list.unshift(`课表最大排到第 ${maxSec} 节（当前作息仅 ${settings.value.sectionsCount} 节），确认导入时将自动扩充每日节数`);
    } else {
      list.unshift(`课表最大到第 ${maxSec} 节，超过当前支持上限 16 节，请核对超出节次`);
    }
  }
  pickedFileName.value = fileName;
  previewCourses.value = courses;
  warnings.value = list;
  unparsedCells.value = Array.isArray(extraUnparsed) ? extraUnparsed : [];
  usedBigSection.value = Boolean(bigFlag);
  rawRowsSnapshot = rows || null;
  rawSpansSnapshot = rowSpans || null;
  needKey.value = false;
  justImported.value = false;
}

// base64 → 字节数组 → 统一解析
function parseBytes(b64, size, fileName = "所选文件") {
  try {
    if (size > MAX_XLS_BYTES) {
      throw new Error(`文件过大（${Math.round(size / 1024 / 1024)}MB），请确认这是教务导出的课表文件（上限 5MB）`);
    }
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    parseRawBytes(bytes, size, fileName);
  } catch (err) {
    uni.hideLoading();
    busy.value = false;
    uni.showModal({ title: "解析失败", content: String(err.message || err).slice(0, 200), showCancel: false });
  }
}

// Uint8Array → 本地解码/提取 → 预览 / 怪表 AI 兜底
function parseRawBytes(bytes, size, fileName = "所选文件") {
  busy.value = true;
  uni.showLoading({ title: "解析文件中", mask: true });
  try {
    if (size > MAX_XLS_BYTES) {
      throw new Error(`文件过大（${Math.round(size / 1024 / 1024)}MB），请确认这是教务导出的课表文件（上限 5MB）`);
    }
    const parsed = parseCourseFile(bytes, {
      totalWeeks: settings.value.totalWeeks,
      settings: settings.value,
    });
    uni.hideLoading();
    busy.value = false;
    if (parsed.courses.length > 0) {
      setPreviewResult(
        parsed.courses,
        parsed.warnings || [],
        fileName,
        parsed.unparsedCells || [],
        parsed.rows,
        parsed.rowSpans,
        parsed.usedBigSection
      );
      return;
    }
    if (!parsed.gridText || parsed.gridText.length < 20) {
      uni.showModal({ title: "没认出课程", content: `${fileName}（${size} 字节）未读取到有效课表内容。`, showCancel: false });
      return;
    }
    uni.showModal({
      title: "未匹配到常见教务格式",
      content: "已提取出表格纯文本，是否交由已配置的 AI 整理成课表？",
      confirmText: "AI 整理",
      success: async (res) => {
        if (!res.confirm) return;
        busy.value = true;
        needKey.value = false;
        uni.showLoading({ title: "AI 整理表格中", mask: true });
        try {
          const out = await parseCourseGridWithAi(parsed.gridText);
          setPreviewResult(out.courses, out.warnings || [], fileName);
        } catch (e) {
          if (e?.code === "NO_API_KEY") needKey.value = true;
          uni.showModal({ title: "整理失败", content: String(e.message || e).slice(0, 220), showCancel: false });
        } finally {
          uni.hideLoading();
          busy.value = false;
        }
      },
    });
  } catch (err) {
    uni.hideLoading();
    busy.value = false;
    uni.showModal({ title: "解析失败", content: String(err.message || err).slice(0, 200), showCancel: false });
  }
}

async function patchUnparsedWithAi() {
  if (patching.value || !unparsedCells.value.length || !previewCourses.value) return;
  patching.value = true;
  needKey.value = false;
  uni.showLoading({ title: "AI 局部补全中", mask: true });
  try {
    const out = await parseUnparsedCellsWithAi(
      unparsedCells.value,
      previewCourses.value,
      rawRowsSnapshot,
      rawSpansSnapshot
    );
    const keptWarnings = warnings.value.filter(w => !w.includes("未能自动识别"));
    const nextWarnings = [...keptWarnings, ...(out.warnings || [])];
    setPreviewResult(out.courses, nextWarnings, pickedFileName.value, [], null, null);
    uni.showToast({
      title: out.addedCount > 0 ? `已补全 ${out.addedCount} 条课程` : "未发现遗漏课程",
      icon: "none",
    });
  } catch (e) {
    if (e?.code === "NO_API_KEY") needKey.value = true;
    uni.showModal({ title: "局部补全失败", content: String(e.message || e).slice(0, 220), showCancel: false });
  } finally {
    uni.hideLoading();
    patching.value = false;
  }
}

function confirmImport() {
  if (!previewCourses.value?.length) return;
  const maxSec = Math.max(0, ...previewCourses.value.map(c => Number(c.endSection) || 0));
  if (maxSec > settings.value.sectionsCount) {
    store.updateSettings({ sectionsCount: Math.min(16, maxSec) });
  }
  const mode = bases.value.length > 0 ? mergeMode.value : "overwrite";
  const res = applyImportMerge(bases.value, adjustments.value, previewCourses.value, settings.value, mode);
  store.setBases(res.bases);
  store.setAdjustments(res.adjustments);
  store.updateSettings({ hasCompletedOnboarding: true });

  const s = res.summary;
  importResultText.value = mode === "merge"
    ? `已导入 ${s.imported} 条教务课，保留 ${s.keptManual} 条自建课与 ${s.keptAdjustments} 条生效调整`
    : `已导入 ${s.imported} 条课程`;

  previewCourses.value = null;
  justImported.value = true;
  uni.showToast({ title: "导入成功", icon: "success" });
}

function shiftCurrentWeek(delta) {
  const next = Math.min(Math.max(currentWeek.value + delta, 1), settings.value.totalWeeks);
  store.updateSettings({ startDate: startDateFromCurrentWeek(next) });
}
</script>

<style>
.subpage {
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  padding-top: max(var(--status-bar-height, 0px), env(safe-area-inset-top, 0px));
}
.sub-spacer { min-width: 110rpx; }

.iv-top-action {
  font-size: 26rpx;
  font-weight: 600;
  color: var(--kb-accent);
  padding: 12rpx 8rpx;
}

/* 阶段一：极净居中单焦点首屏 */
.iv-hero-wrap {
  min-height: calc(100vh - 140rpx - max(var(--status-bar-height, 0px), env(safe-area-inset-top, 0px)));
  padding: 72rpx 48rpx calc(64rpx + env(safe-area-inset-bottom, 0px));
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.iv-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding-top: 64rpx;
}
.iv-emblem {
  width: 124rpx;
  height: 124rpx;
  border-radius: 36rpx;
  background: var(--kb-glass-sheen), var(--kb-glass-bg);
  border: 1rpx solid var(--kb-glass-border);
  box-shadow: var(--kb-glass-rim);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 42rpx;
}
.iv-ico-doc {
  position: relative;
  width: 48rpx;
  height: 60rpx;
  border: 3rpx solid var(--kb-accent);
  border-radius: 10rpx;
  padding: 16rpx 9rpx 0;
  display: flex;
  flex-direction: column;
  gap: 7rpx;
}
.iv-ico-fold {
  position: absolute;
  top: -3rpx;
  right: -3rpx;
  width: 15rpx;
  height: 15rpx;
  background: var(--kb-bg-page);
  border-left: 3rpx solid var(--kb-accent);
  border-bottom: 3rpx solid var(--kb-accent);
  border-bottom-left-radius: 5rpx;
}
.iv-ico-line {
  height: 3rpx;
  border-radius: 2rpx;
  background: var(--kb-accent);
  opacity: 0.72;
}
.iv-ico-line.l1 { width: 58%; }
.iv-ico-line.l2 { width: 100%; }
.iv-ico-line.l3 { width: 78%; }

.iv-hero-title {
  font-size: 44rpx;
  font-weight: 600;
  color: var(--kb-text-main);
  letter-spacing: 0.5rpx;
}
.iv-hero-sub {
  margin-top: 18rpx;
  font-size: 26rpx;
  color: var(--kb-text-sub);
  line-height: 1.5;
}
.iv-hero-meta {
  margin-top: 10rpx;
  font-size: 22rpx;
  color: var(--kb-text-muted);
  letter-spacing: 0.4rpx;
}

.iv-primary-btn {
  margin: 56rpx 0 0;
  width: 100%;
  max-width: 520rpx;
  height: 88rpx;
  line-height: 88rpx;
  border-radius: 99rpx;
  background: var(--kb-accent);
  color: var(--kb-accent-fg);
  font-size: 28rpx;
  font-weight: 600;
  letter-spacing: 0.6rpx;
  box-shadow: 0 10rpx 26rpx rgba(0, 0, 0, 0.14);
  transition: transform 0.12s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.16s ease;
}
.iv-primary-btn:active {
  transform: scale(0.975);
}
.iv-primary-btn[disabled] {
  opacity: 0.55;
}
.iv-primary-btn.full {
  max-width: none;
  margin-top: 0;
}

.iv-notice-bar {
  margin-top: 28rpx;
  width: 100%;
  padding: 18rpx 22rpx;
  border-radius: 18rpx;
  background: var(--kb-warn-bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  text-align: left;
}
.iv-notice-txt {
  flex: 1;
  font-size: 23rpx;
  color: var(--kb-warn-fg);
  line-height: 1.45;
}
.iv-notice-link {
  font-size: 24rpx;
  font-weight: 600;
  color: var(--kb-accent);
  flex-shrink: 0;
}

/* 底部轻量折叠指引 */
.iv-guide-block {
  margin-top: 64rpx;
  border-top: 1rpx solid var(--kb-border);
  padding-top: 12rpx;
}
.iv-guide-toggle {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8rpx;
  padding: 20rpx 0;
}
.iv-guide-label {
  font-size: 24rpx;
  color: var(--kb-text-muted);
}
.iv-guide-chev {
  font-size: 28rpx;
  color: var(--kb-text-muted);
  line-height: 1;
  transition: transform 0.2s ease;
}
.iv-guide-chev.open {
  transform: rotate(90deg);
}
.iv-guide-body {
  padding: 8rpx 8rpx 16rpx;
  display: flex;
  flex-direction: column;
  gap: 18rpx;
}
.iv-guide-step {
  display: flex;
  align-items: flex-start;
  gap: 16rpx;
}
.iv-step-dot {
  width: 34rpx;
  height: 34rpx;
  line-height: 34rpx;
  text-align: center;
  border-radius: 50%;
  background: var(--kb-bg-subtle);
  color: var(--kb-text-sub);
  font-size: 21rpx;
  font-weight: 600;
  flex-shrink: 0;
  margin-top: 2rpx;
}
.iv-step-copy {
  flex: 1;
  font-size: 24rpx;
  color: var(--kb-text-sub);
  line-height: 1.55;
}

/* 阶段二：整页去框预览行流 */
.iv-preview-body {
  padding: 12rpx 32rpx 48rpx;
}
.iv-preview-head {
  padding: 8rpx 0 24rpx;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}
.iv-preview-title {
  font-size: 40rpx;
  font-weight: 600;
  color: var(--kb-text-main);
}
.iv-preview-file {
  font-size: 23rpx;
  color: var(--kb-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iv-warn-strip {
  margin-bottom: 20rpx;
  padding: 16rpx 20rpx;
  border-radius: 16rpx;
  background: var(--kb-warn-bg);
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}
.iv-map-strip {
  margin-bottom: 20rpx;
  padding: 16rpx 20rpx;
  border-radius: 16rpx;
  background: var(--kb-bg-subtle);
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}
.iv-map-line {
  font-size: 22.5rpx;
  color: var(--kb-text-sub);
  line-height: 1.45;
  font-variant-numeric: tabular-nums;
}
.iv-map-link {
  font-size: 22.5rpx;
  font-weight: 600;
  color: var(--kb-accent);
  align-self: flex-start;
}
.iv-warn-line {
  font-size: 23rpx;
  color: var(--kb-warn-fg);
  line-height: 1.45;
}
.iv-patch-row {
  margin-top: 10rpx;
  display: flex;
  align-items: center;
  gap: 18rpx;
}
.iv-patch-btn {
  margin: 0;
  padding: 0 24rpx;
  height: 58rpx;
  line-height: 58rpx;
  border-radius: 99rpx;
  font-size: 23rpx;
  font-weight: 600;
  background: var(--kb-bg-surface);
  color: var(--kb-accent);
  border: 1rpx solid var(--kb-border);
}
.iv-patch-btn::after {
  border: none;
}
.iv-patch-btn:active {
  opacity: 0.78;
}
.iv-course-list {
  display: flex;
  flex-direction: column;
}
.iv-course-row {
  display: flex;
  align-items: center;
  gap: 20rpx;
  padding: 22rpx 0;
  border-bottom: 1rpx solid var(--kb-border);
}
.iv-course-row:last-child {
  border-bottom: none;
}
.iv-color-bar {
  width: 8rpx;
  height: 44rpx;
  border-radius: 99rpx;
  flex-shrink: 0;
}
.iv-course-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}
.iv-course-name {
  font-size: 28rpx;
  font-weight: 600;
  color: var(--kb-text-main);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iv-course-meta {
  font-size: 22.5rpx;
  color: var(--kb-text-sub);
  line-height: 1.4;
}

/* 底部悬浮毛玻璃操作区 */
.iv-footer-bar {
  padding: 20rpx 32rpx calc(24rpx + env(safe-area-inset-bottom, 0px));
  background: var(--kb-glass-sheen), var(--kb-glass-bg);
  -webkit-backdrop-filter: blur(18px) saturate(190%);
  backdrop-filter: blur(18px) saturate(190%);
  border-top: 1rpx solid var(--kb-border);
  display: flex;
  flex-direction: column;
  gap: 18rpx;
}
.iv-mode-wrap {
  display: flex;
  flex-direction: column;
  gap: 10rpx;
}
.iv-seg {
  display: flex;
  background: var(--kb-bg-subtle);
  border-radius: 99rpx;
  padding: 5rpx;
  gap: 6rpx;
}
.iv-seg-item {
  flex: 1;
  height: 60rpx;
  border-radius: 99rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24rpx;
  font-weight: 500;
  color: var(--kb-text-sub);
  transition: background-color 0.18s ease, color 0.18s ease;
}
.iv-seg-item.active {
  background: var(--kb-bg-surface);
  color: var(--kb-text-main);
  font-weight: 600;
  box-shadow: 0 2rpx 8rpx rgba(0, 0, 0, 0.08);
}
.iv-mode-hint {
  font-size: 21.5rpx;
  color: var(--kb-text-muted);
  text-align: center;
}

/* 阶段三：导入完成轻收尾 */
.iv-done-wrap {
  min-height: calc(100vh - 160rpx - max(var(--status-bar-height, 0px), env(safe-area-inset-top, 0px)));
  padding: 96rpx 48rpx calc(64rpx + env(safe-area-inset-bottom, 0px));
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}
.iv-done-badge {
  width: 112rpx;
  height: 112rpx;
  border-radius: 50%;
  background: var(--kb-bg-subtle);
  border: 1rpx solid var(--kb-border);
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 34rpx;
}
.iv-done-check {
  width: 34rpx;
  height: 20rpx;
  border-left: 4.5rpx solid var(--kb-success);
  border-bottom: 4.5rpx solid var(--kb-success);
  transform: rotate(-45deg);
  margin-top: -6rpx;
}
.iv-done-summary {
  margin-top: 16rpx;
  font-size: 25rpx;
  color: var(--kb-text-sub);
  line-height: 1.55;
}
.iv-calib-strip {
  width: 100%;
  margin: 56rpx 0 48rpx;
  padding: 26rpx 0;
  border-top: 1rpx solid var(--kb-border);
  border-bottom: 1rpx solid var(--kb-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.iv-calib-label {
  font-size: 27rpx;
  font-weight: 500;
  color: var(--kb-text-main);
}
.iv-stepper {
  display: flex;
  align-items: center;
  gap: 20rpx;
}
.iv-step-btn {
  width: 58rpx;
  height: 58rpx;
  border-radius: 50%;
  background: var(--kb-bg-subtle);
  color: var(--kb-text-main);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 30rpx;
  font-weight: 600;
}
.iv-step-btn:active {
  opacity: 0.72;
}
.iv-step-val {
  font-size: 28rpx;
  font-weight: 600;
  color: var(--kb-accent);
  min-width: 116rpx;
  text-align: center;
}
.iv-text-link {
  margin-top: 28rpx;
  padding: 12rpx 16rpx;
  font-size: 24rpx;
  color: var(--kb-text-muted);
}
</style>
