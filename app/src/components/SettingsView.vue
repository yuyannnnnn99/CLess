<template>
  <view class="sv-subpage">
    <view class="sub-topbar">
      <view class="sub-left" @click="onBackClick">
        <text class="sub-back-ico">‹</text>
        <text class="sub-title">设置</text>
      </view>
    </view>

    <!-- 主设置页：7 行 3 组极净目录（常驻保留滚动位） -->
    <scroll-view class="sub-scroll" scroll-y>
      <view class="sub-body">
        <text class="sv-sec-lbl first">课表核心</text>
        <view class="sv-row sv-tap-row" @click="openSubPanel('term')">
          <view class="sv-ico-box acc"><view class="kb-ico kb-ico-cal"></view></view>
          <text class="row-title">学期与周次</text>
          <text class="row-val">第 {{ currentWeek }} 周 · {{ settings.totalWeeks }} 周</text>
          <text class="row-chev">›</text>
        </view>
        <view class="sv-row sv-tap-row" @click="openSubPanel('times')">
          <view class="sv-ico-box acc"><view class="kb-ico kb-ico-clock"></view></view>
          <text class="row-title">节数与作息</text>
          <text class="row-val">{{ settings.sectionsCount }} 节 · {{ settings.sections[0]?.start || "08:00" }} 起</text>
          <text class="row-chev">›</text>
        </view>
        <view class="sv-row sv-tap-row nb" @click="openSubPanel('display')">
          <view class="sv-ico-box acc"><view class="kb-ico kb-ico-eye"></view></view>
          <text class="row-title">课表显示</text>
          <text class="row-val">{{ displaySummary }}</text>
          <text class="row-chev">›</text>
        </view>

        <text class="sv-sec-lbl">外观与智能</text>
        <view class="sv-row sv-tap-row" @click="openSubPanel('theme')">
          <view class="sv-ico-box">
            <view class="theme-duo" :style="{ background: currentLightMeta.swatch }">
              <view class="theme-duo-half" :style="{ background: currentDarkMeta.swatch }"></view>
            </view>
          </view>
          <text class="row-title">主题皮肤</text>
          <text class="row-val">{{ currentThemeName }}</text>
          <text class="row-chev">›</text>
        </view>
        <view class="sv-row sv-tap-row nb" @click="openSubPanel('ai')">
          <view class="sv-ico-box acc"><view class="kb-ico kb-ico-spark"></view></view>
          <text class="row-title">AI 接口与密钥</text>
          <text class="row-val" :class="{ muted: !settings.aiConfig?.apiKey }">{{ aiStatusLabel }}</text>
          <text class="row-chev">›</text>
        </view>

        <text class="sv-sec-lbl">数据与其他</text>
        <view class="sv-row sv-tap-row" @click="openCoursesPanel('courses')">
          <view class="sv-ico-box"><view class="kb-ico kb-ico-list"></view></view>
          <text class="row-title">课程与调课</text>
          <text class="row-chev">›</text>
        </view>
        <view class="sv-row sv-tap-row nb" @click="openSubPanel('about')">
          <view class="sv-ico-box acc">
            <view class="cless-mark cless-mark-xs">
              <view class="cless-mark-arc"></view>
              <view class="cless-mark-diamond"></view>
            </view>
          </view>
          <text class="row-title">关于 CLess</text>
          <view class="ab-entry-right">
            <view v-if="updateInfo && updateInfo.hasUpdate" class="ab-dot"></view>
            <text class="row-val">{{ APP_VERSION }}</text>
          </view>
          <text class="row-chev">›</text>
        </view>

        <!-- 底部极淡 CLess 品牌署名 -->
        <view class="sv-brand-foot" @click="openSubPanel('about')">
          <view class="sv-brand-row">
            <view class="cless-mark cless-mark-sm">
              <view class="cless-mark-arc"></view>
              <view class="cless-mark-diamond"></view>
            </view>
            <text class="sv-brand-name kb-serif">CLess</text>
          </view>
          <text class="sv-brand-sub">课表本该如此 Less</text>
        </view>
      </view>
    </scroll-view>

    <!-- 二级设置滑入层 -->
    <view v-if="subPanel" class="sv-panel-overlay" :class="{ open: panelOpen }">
      <view class="sub-topbar">
        <view class="sub-left" @click="closeSubPanel">
          <text class="sub-back-ico">‹</text>
          <text class="sub-title">{{ pageTitle }}</text>
        </view>
        <view
          v-if="subPanel === 'courses' && courseTab === 'courses'"
          class="cm-top-ico-btn"
          :class="{ active: courseSearchOpen }"
          @click="toggleCourseSearch"
        >
          <view class="kb-ico kb-ico-search"></view>
        </view>
      </view>

      <!-- 二级页 1：学期与周次（全自绘主题滚轮，零系统弹窗） -->
      <scroll-view v-if="subPanel === 'term'" class="sub-scroll" scroll-y>
        <view class="sub-body">
          <view class="sv-row sv-tap-row" @click="openDateSheet">
            <text class="row-title">开学时间（第 1 周周一）</text>
            <text class="row-val-act">{{ settings.startDate }} ›</text>
          </view>
          <view class="sv-row sv-tap-row" @click="openWeekSheet">
            <text class="row-title">校准当前周</text>
            <text class="row-val-act">第 {{ currentWeek }} 周 ›</text>
          </view>
          <view class="sv-row nb">
            <text class="row-title">学期总周数</text>
            <view class="stepper">
              <view class="step-btn" @click="changeTotalWeeks(-1)">−</view>
              <text class="step-val">{{ settings.totalWeeks }} 周</text>
              <view class="step-btn" @click="changeTotalWeeks(1)">+</view>
            </view>
          </view>
        </view>
      </scroll-view>

      <!-- 二级页 2：节数与作息（方案 3 极简 4 行 + 方案 1 去框排全天弹窗） -->
      <scroll-view v-else-if="subPanel === 'times'" class="sub-scroll" scroll-y>
        <view class="sub-body">
          <view class="sv-row">
            <text class="row-title">每日节数</text>
            <view class="stepper">
              <view class="step-btn" @click="changeSectionsCount(-1)">−</view>
              <text class="step-val">{{ settings.sectionsCount }} 节</text>
              <view class="step-btn" @click="changeSectionsCount(1)">+</view>
            </view>
          </view>
          <text v-if="higherSectionWarn" class="hint-warn">{{ higherSectionWarn }}</text>

          <view class="sv-row sv-tap-row" @click="toggleFixedDuration(!ruleForm.fixedDuration)">
            <view class="row-col">
              <text class="row-title">固定每节时长</text>
              <view v-if="ruleForm.fixedDuration" class="row-sub-line">
                <text class="row-sub">改开始自动推算</text>
                <text class="dur-chip" @click.stop="openValModal('classDuration')">{{ ruleForm.classDuration }} 分钟 ›</text>
              </view>
              <text v-else class="row-sub">已自由放开各节下课时间</text>
            </view>
            <view class="kb-switch" :class="{ on: ruleForm.fixedDuration }"><view class="kb-knob"></view></view>
          </view>

          <view class="sv-row sv-tap-row" @click="openRuleSheet">
            <view class="row-col">
              <text class="row-title">按规律一键排全天</text>
              <text class="row-sub">{{ ruleBriefSummary }}</text>
            </view>
            <text class="row-val-act">设置 ›</text>
          </view>

          <!-- 默认折叠：灵活微调各节起止时间 -->
          <view class="sv-row sv-tap-row" :class="{ nb: !sectionsOpen }" @click="sectionsOpen = !sectionsOpen">
            <view class="row-col">
              <text class="row-title">微调各节起止时间</text>
              <text class="row-sub">{{ currentSectionsSummary }}</text>
            </view>
            <text class="row-val-act">{{ sectionsOpen ? "收起 ▴" : "展开 ▾" }}</text>
          </view>

          <view v-if="sectionsOpen" class="sec-groups-wrap">
            <template v-for="grp in groupedSections" :key="grp.key">
              <text class="sec-sub-lbl">{{ grp.label }}</text>
              <view
                v-for="(sec, sIdx) in grp.items"
                :key="sec.index"
                class="sv-row st-row"
                :class="{ nb: sIdx === grp.items.length - 1 }"
              >
                <text class="row-title">第 {{ sec.index }} 节</text>
                <view class="st-time-pair">
                  <view class="time-pill" @click="openSectionTimePicker(sec.index - 1, 'start')">{{ sec.start }}</view>
                  <text class="time-sep">-</text>
                  <view
                    class="time-pill"
                    :class="{ auto: ruleForm.fixedDuration }"
                    @click="onEndPillTap(sec.index - 1)"
                  >
                    {{ sec.end }}
                  </view>
                </view>
              </view>
            </template>
          </view>
        </view>
      </scroll-view>

      <!-- 二级页 3：课表显示 -->
      <scroll-view v-else-if="subPanel === 'display'" class="sub-scroll" scroll-y>
        <view class="sub-body">
          <view class="sv-row sv-tap-row" @click="store.updateSettings({ showSaturday: !settings.showSaturday })">
            <text class="row-title">显示周六</text>
            <view class="kb-switch" :class="{ on: settings.showSaturday }"><view class="kb-knob"></view></view>
          </view>
          <view class="sv-row sv-tap-row" @click="store.updateSettings({ showSunday: !settings.showSunday })">
            <text class="row-title">显示周日</text>
            <view class="kb-switch" :class="{ on: settings.showSunday }"><view class="kb-knob"></view></view>
          </view>
          <view class="sv-row sv-tap-row nb" @click="store.updateSettings({ showNonCurrentWeek: !settings.showNonCurrentWeek })">
            <view class="row-col">
              <text class="row-title">显示非本周课程</text>
              <text class="row-sub">以灰色浅显展示其他周次才上的课</text>
            </view>
            <view class="kb-switch" :class="{ on: settings.showNonCurrentWeek }"><view class="kb-knob"></view></view>
          </view>
        </view>
      </scroll-view>

      <!-- 二级页 4：主题皮肤 -->
      <SettingsThemePanel v-else-if="subPanel === 'theme'" />

      <!-- 二级页 5：AI 接口与密钥 -->
      <SettingsAiPanel v-else-if="subPanel === 'ai'" />

      <!-- 二级页 6：课程与调课（按课程聚合 + 轻展管理） -->
      <SettingsCoursesPanel
        v-else-if="subPanel === 'courses'"
        v-model:courseTab="courseTab"
        v-model:searchOpen="courseSearchOpen"
      />

      <!-- 二级页 7：关于 CLess（品牌、检查更新、更新日志与开源信息） -->
      <SettingsAboutPanel v-else-if="subPanel === 'about'" ref="aboutPanelRef" />
    </view>

    <!-- 底部抽屉：按规律一键排全天（支持多校自由分段与大课间位置配置） -->
    <view v-if="ruleSheetMounted" class="sv-sheet-mask rule-mask" :class="{ open: ruleSheetOpen }" @click="closeRuleSheet">
      <view class="sv-sheet sv-rule-sheet" @click.stop>
        <view class="sv-ps-head">
          <view class="sv-ps-spacer"></view>
          <text class="sv-ps-title">按规律排全天作息</text>
          <view class="sv-ps-close" @click="closeRuleSheet">×</view>
        </view>
        <scroll-view class="sv-rule-scroll" scroll-y>
          <view class="sv-row">
            <text class="row-title">上午节数</text>
            <view class="stepper">
              <view class="step-btn" @click="changeRulePeriodCount('morning', -1)">−</view>
              <text class="step-val">{{ ruleMorningLen }} 节</text>
              <view class="step-btn" @click="changeRulePeriodCount('morning', 1)">+</view>
            </view>
          </view>
          <view class="sv-row">
            <text class="row-title">下午节数</text>
            <view class="stepper">
              <view class="step-btn" @click="changeRulePeriodCount('afternoon', -1)">−</view>
              <text class="step-val">{{ ruleAfternoonLen }} 节</text>
              <view class="step-btn" @click="changeRulePeriodCount('afternoon', 1)">+</view>
            </view>
          </view>
          <view class="sv-row">
            <view class="row-col">
              <text class="row-title">晚上节数</text>
              <text class="row-sub">全天共 {{ ruleTotalCount }} 节（支持 6–16 节）</text>
            </view>
            <view class="stepper">
              <view class="step-btn" @click="changeRulePeriodCount('evening', -1)">−</view>
              <text class="step-val">{{ ruleEveningLen }} 节</text>
              <view class="step-btn" @click="changeRulePeriodCount('evening', 1)">+</view>
            </view>
          </view>

          <view class="sv-row sv-tap-row" @click="openRuleTimePicker('morningStart', '上午开课时间')">
            <text class="row-title">上午开课（第 1 节）</text>
            <text class="row-val-act">{{ ruleForm.morningStart }} ›</text>
          </view>
          <view v-if="ruleAfternoonLen > 0" class="sv-row sv-tap-row" @click="openRuleTimePicker('afternoonStart', `下午第 ${ruleAfternoonStartSec} 节开课`)">
            <text class="row-title">下午开课（第 {{ ruleAfternoonStartSec }} 节）</text>
            <text class="row-val-act">{{ ruleForm.afternoonStart }} ›</text>
          </view>
          <view v-if="ruleEveningLen > 0" class="sv-row sv-tap-row" @click="openRuleTimePicker('eveningStart', `晚上第 ${ruleEveningStartSec} 节开课`)">
            <text class="row-title">晚上开课（第 {{ ruleEveningStartSec }} 节）</text>
            <text class="row-val-act">{{ ruleForm.eveningStart }} ›</text>
          </view>
          <view class="sv-row sv-tap-row" @click="openValModal('breakDuration')">
            <text class="row-title">普通课间</text>
            <text class="row-val-act">{{ ruleForm.breakDuration }} 分钟 ›</text>
          </view>
          <view class="sv-row sv-tap-row" @click="openValModal('longBreakAfterMorning2')">
            <text class="row-title">大课间时长</text>
            <text class="row-val-act">{{ ruleForm.longBreakAfterMorning2 === ruleForm.breakDuration ? "同普通" : ruleForm.longBreakAfterMorning2 + " 分钟" }} ›</text>
          </view>

          <view v-if="longBreakGroups.length" class="sv-lb-block">
            <view class="sv-lb-head">
              <text class="row-title">大课间位置</text>
              <text class="sv-lb-summary">{{ ruleLongBreakSummary }}</text>
            </view>
            <text class="sv-lb-hint">点选「第几节后」使用大课间时长，可多选或全不选</text>
            <view v-for="grp in longBreakGroups" :key="grp.key" class="sv-lb-group">
              <text class="sv-lb-grp-lbl">{{ grp.label }}</text>
              <view class="sv-lb-chips">
                <view
                  v-for="secIdx in grp.items"
                  :key="secIdx"
                  class="sv-lb-chip"
                  :class="{ on: activeRuleLongBreaks.includes(secIdx) }"
                  @click="toggleLongBreakAfter(secIdx)"
                >
                  <text>{{ secIdx }} 节后</text>
                </view>
              </view>
            </view>
          </view>

          <text v-if="rulePreviewError" class="hint-warn">{{ rulePreviewError }}</text>
          <text class="rule-preview-line">{{ rulePreviewText }}</text>
          <text class="sv-rule-big-line">大节映射：{{ ruleBigSectionPreview }}</text>
        </scroll-view>
        <view class="sv-rule-foot">
          <button class="sv-ps-save" @click="applyTimeRule">应用到全部 {{ ruleTotalCount }} 节</button>
        </view>
      </view>
    </view>

    <!-- 统一自绘滚轮弹窗 1：双列时分选择器（模仿参考图，彻底替换绿色表盘） -->
    <view v-if="timeSheet" class="sv-sheet-mask" :class="{ open: timeSheetOpen }" @click="closeTimeSheet">
      <view class="sv-sheet" @click.stop>
        <view class="sv-ps-head">
          <view class="sv-ps-spacer"></view>
          <text class="sv-ps-title">{{ timeSheet.title }}</text>
          <view class="sv-ps-close" @click="closeTimeSheet">×</view>
        </view>
        <text v-if="timeWheelHint" class="sv-ps-sub">{{ timeWheelHint }}</text>
        <picker-view
          class="sv-wheel"
          :value="timeWheelVal"
          @change="onTimeWheelChange"
          :indicator-style="pickerIndicatorStyle"
          :mask-style="pickerMaskStyle"
        >
          <picker-view-column>
            <view v-for="h in HOURS" :key="'h-' + h" class="sv-w-item">{{ h }}</view>
          </picker-view-column>
          <picker-view-column>
            <view v-for="m in MINUTES" :key="'m-' + m" class="sv-w-item">{{ m }}</view>
          </picker-view-column>
        </picker-view>
        <button class="sv-ps-save" @click="confirmTimeSheet">保存</button>
      </view>
    </view>

    <!-- 统一自绘滚轮弹窗 2：三列开学日期选择器（彻底替换系统绿日历） -->
    <view v-if="dateSheetOpen" class="sv-sheet-mask" :class="{ open: dateSheetVisible }" @click="closeDateSheet">
      <view class="sv-sheet" @click.stop>
        <view class="sv-ps-head">
          <view class="sv-ps-spacer"></view>
          <text class="sv-ps-title">选择第 1 周周一</text>
          <view class="sv-ps-close" @click="closeDateSheet">×</view>
        </view>
        <picker-view
          class="sv-wheel"
          :value="dateWheelVal"
          @change="onDateWheelChange"
          :indicator-style="pickerIndicatorStyle"
          :mask-style="pickerMaskStyle"
        >
          <picker-view-column>
            <view v-for="y in YEARS" :key="'y-' + y" class="sv-w-item">{{ y }} 年</view>
          </picker-view-column>
          <picker-view-column>
            <view v-for="m in MONTHS" :key="'mo-' + m" class="sv-w-item">{{ m }} 月</view>
          </picker-view-column>
          <picker-view-column>
            <view v-for="d in dayOptions" :key="'d-' + d" class="sv-w-item">{{ d }} 日</view>
          </picker-view-column>
        </picker-view>
        <button class="sv-ps-save" @click="confirmDateSheet">保存</button>
      </view>
    </view>

    <!-- 统一自绘滚轮弹窗 3：校准当前周选择器 -->
    <view v-if="weekSheetOpen" class="sv-sheet-mask" :class="{ open: weekSheetVisible }" @click="closeWeekSheet">
      <view class="sv-sheet" @click.stop>
        <view class="sv-ps-head">
          <view class="sv-ps-spacer"></view>
          <text class="sv-ps-title">校准当前周</text>
          <view class="sv-ps-close" @click="closeWeekSheet">×</view>
        </view>
        <picker-view
          class="sv-wheel"
          :value="weekWheelVal"
          @change="onWeekWheelChange"
          :indicator-style="pickerIndicatorStyle"
          :mask-style="pickerMaskStyle"
        >
          <picker-view-column>
            <view v-for="w in settings.totalWeeks" :key="'wk-' + w" class="sv-w-item">第 {{ w }} 周</view>
          </picker-view-column>
        </picker-view>
        <button class="sv-ps-save" @click="confirmWeekSheet">保存</button>
      </view>
    </view>

    <!-- 自定义时长/课间分钟调节弹层 -->
    <view v-if="valModal" class="sv-sheet-mask" :class="{ open: valModalOpen }" @click="closeValModal">
      <view class="sv-sheet" @click.stop>
        <view class="sv-ps-head">
          <view class="sv-ps-spacer"></view>
          <text class="sv-ps-title">{{ valModal.title }}</text>
          <view class="sv-ps-close" @click="closeValModal">×</view>
        </view>
        <view class="val-step-box">
          <view class="step-btn lg" @click="stepModalVal(-5)">−5</view>
          <view class="step-btn" @click="stepModalVal(-1)">−</view>
          <text class="val-big">{{ valModal.val }} 分</text>
          <view class="step-btn" @click="stepModalVal(1)">+</view>
          <view class="step-btn lg" @click="stepModalVal(5)">+5</view>
        </view>
        <button class="sv-ps-save" @click="confirmValModal">确定</button>
      </view>
    </view>
  </view>
</template>

<script setup>
import { ref, computed, watch, onUnmounted } from "vue";
import { useScheduleStore, APP_VERSION } from "../composables/timetable.js";
import { latestUpdateRef } from "../composables/updater.js";
import {
  MIN_SECTIONS_COUNT,
  MAX_SECTIONS_COUNT,
  LIGHT_THEMES,
  DARK_THEMES,
  startDateFromCurrentWeek,
  generateSectionsFromRule,
  getPeriodCounts,
  getLongBreakSections,
  formatBigSectionMapText,
  normalizeTimeRule,
  validateSectionsChronology,
  updateSectionTime,
  toMinutes,
  fromMinutes,
  clampInt,
} from "../core/schedule.js";
import SettingsThemePanel from "./settings/SettingsThemePanel.vue";
import SettingsAiPanel from "./settings/SettingsAiPanel.vue";
import SettingsCoursesPanel from "./settings/SettingsCoursesPanel.vue";
import SettingsAboutPanel from "./settings/SettingsAboutPanel.vue";

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));
const YEARS = Array.from({ length: 9 }, (_, i) => 2024 + i);
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

const emit = defineEmits(["back"]);
const store = useScheduleStore();
const { settings, bases, activeTheme, currentWeek } = store;

const subPanel = ref(null);
const panelOpen = ref(false);
const courseTab = ref("courses");
const courseSearchOpen = ref(false);
const sectionsOpen = ref(false);
const aboutPanelRef = ref(null);
const updateInfo = latestUpdateRef;

function buildRuleDraft(rule, sectionsCount) {
  const norm = normalizeTimeRule(rule, sectionsCount);
  const counts = getPeriodCounts(norm, sectionsCount);
  return {
    ...norm,
    eveningCount: counts.eveningCount,
    longBreakAfter: Array.isArray(norm.longBreakAfter) ? [...norm.longBreakAfter] : null,
  };
}

const ruleSheetMounted = ref(false);
const ruleSheetOpen = ref(false);
const ruleForm = ref(buildRuleDraft(settings.value.timeRule, settings.value.sectionsCount));

watch(
  () => [settings.value.timeRule, settings.value.sectionsCount],
  ([nextRule, nextCount]) => {
    if (!ruleSheetMounted.value) {
      ruleForm.value = buildRuleDraft(nextRule, nextCount);
    }
  },
  { deep: true }
);

let panelTimer = null;
let sheetTimer = null;
let ruleSheetTimer = null;
onUnmounted(() => {
  if (panelTimer) clearTimeout(panelTimer);
  if (sheetTimer) clearTimeout(sheetTimer);
  if (ruleSheetTimer) clearTimeout(ruleSheetTimer);
});

const pickerMaskStyle = computed(() => activeTheme.value.isDark
  ? "background-image: linear-gradient(180deg, rgba(20,26,43,0.92), rgba(20,26,43,0.16)), linear-gradient(0deg, rgba(20,26,43,0.92), rgba(20,26,43,0.16));"
  : "background-image: linear-gradient(180deg, rgba(255,255,255,0.94), rgba(255,255,255,0.2)), linear-gradient(0deg, rgba(255,255,255,0.94), rgba(255,255,255,0.2));"
);
const pickerIndicatorStyle = computed(() => activeTheme.value.isDark
  ? "height: 44px; border-top: 1px solid rgba(255,255,255,0.14); border-bottom: 1px solid rgba(255,255,255,0.14);"
  : "height: 44px; border-top: 1px solid rgba(31,36,33,0.1); border-bottom: 1px solid rgba(31,36,33,0.1);"
);

const pageTitle = computed(() => ({
  term: "学期与周次",
  times: "节数与作息",
  display: "课表显示",
  theme: "主题皮肤",
  ai: "AI 接口与密钥",
  courses: "课程与调课",
  about: "关于 CLess",
}[subPanel.value] || "设置"));

const currentThemeName = computed(() => {
  const all = [...LIGHT_THEMES, ...DARK_THEMES];
  return all.find(t => t.id === activeTheme.value.themeId)?.name || "";
});
const currentLightMeta = computed(() => LIGHT_THEMES.find(t => t.id === settings.value.lightTheme) || LIGHT_THEMES[0]);
const currentDarkMeta = computed(() => DARK_THEMES.find(t => t.id === settings.value.darkTheme) || DARK_THEMES[0]);

const displaySummary = computed(() => {
  const wk = settings.value.showSaturday && settings.value.showSunday
    ? "含周末"
    : settings.value.showSaturday ? "含周六"
    : settings.value.showSunday ? "含周日" : "仅工作日";
  return settings.value.showNonCurrentWeek ? `${wk} · 显非本周` : wk;
});

const aiStatusLabel = computed(() => (settings.value.aiConfig?.apiKey ? "已配置" : "未填写"));

const higherSectionWarn = computed(() => {
  const maxUsed = bases.value.reduce((m, b) => Math.max(m, b.endSection || 0), 0);
  return maxUsed > settings.value.sectionsCount
    ? `课表中有第 ${maxUsed} 节，网格会自动向下延伸`
    : "";
});

const savedCounts = computed(() => getPeriodCounts(settings.value.timeRule, settings.value.sectionsCount));
const morningLen = computed(() => savedCounts.value.morningCount);
const afternoonLen = computed(() => savedCounts.value.afternoonCount);

const ruleMorningLen = computed(() => Math.max(1, Number(ruleForm.value.morningCount) || 1));
const ruleAfternoonLen = computed(() => Math.max(0, Number(ruleForm.value.afternoonCount) || 0));
const ruleEveningLen = computed(() => Math.max(0, Number(ruleForm.value.eveningCount) || 0));
const ruleTotalCount = computed(() =>
  clampInt(ruleMorningLen.value + ruleAfternoonLen.value + ruleEveningLen.value, MIN_SECTIONS_COUNT, MAX_SECTIONS_COUNT, settings.value.sectionsCount)
);
const ruleAfternoonStartSec = computed(() => ruleMorningLen.value + 1);
const ruleEveningStartSec = computed(() => ruleMorningLen.value + ruleAfternoonLen.value + 1);

const activeRuleLongBreaks = computed(() => getLongBreakSections(ruleForm.value, ruleTotalCount.value));

const longBreakGroups = computed(() => {
  const groups = [];
  const m = ruleMorningLen.value;
  const a = ruleAfternoonLen.value;
  const e = ruleEveningLen.value;
  if (m >= 2) {
    groups.push({ key: "am", label: "上午", items: Array.from({ length: m - 1 }, (_, i) => i + 1) });
  }
  if (a >= 2) {
    groups.push({ key: "pm", label: "下午", items: Array.from({ length: a - 1 }, (_, i) => m + i + 1) });
  }
  if (e >= 2) {
    groups.push({ key: "ev", label: "晚上", items: Array.from({ length: e - 1 }, (_, i) => m + a + i + 1) });
  }
  return groups;
});

const ruleLongBreakSummary = computed(() => {
  const list = activeRuleLongBreaks.value;
  return list.length ? `第 ${list.join("、")} 节后` : "未设大课间";
});

const formatSpanSummary = (secs, mEnd = morningLen.value, aLen = afternoonLen.value) => {
  const aEnd = mEnd + aLen;
  const parts = [];
  if (mEnd > 0 && secs[mEnd - 1]) parts.push(`上午 ${secs[0].start}-${secs[mEnd - 1].end}`);
  if (aLen > 0 && secs[aEnd - 1]) parts.push(`下午 ${secs[mEnd].start}-${secs[aEnd - 1].end}`);
  if (secs.length > aEnd) parts.push(`晚 ${secs[aEnd].start}-${secs[secs.length - 1].end}`);
  return parts.join(" · ");
};

const ruleBriefSummary = computed(() => {
  const { morningCount, afternoonCount, eveningCount } = savedCounts.value;
  const seg = eveningCount > 0 ? `${morningCount}+${afternoonCount}+${eveningCount}` : `${morningCount}+${afternoonCount}`;
  const r = settings.value.timeRule || ruleForm.value;
  const parts = [seg, `${r.morningStart}`];
  if (afternoonCount > 0) parts.push(`${r.afternoonStart}`);
  if (eveningCount > 0) parts.push(`${r.eveningStart}`);
  parts.push(`课间 ${r.breakDuration}/${r.longBreakAfterMorning2} 分`);
  return parts.join(" · ");
});

const currentSectionsSummary = computed(() => formatSpanSummary(settings.value.sections || []));

const rulePreviewSections = computed(() => generateSectionsFromRule(ruleForm.value, ruleTotalCount.value));

const rulePreviewError = computed(() => {
  const v = validateSectionsChronology(rulePreviewSections.value);
  return v.ok ? "" : v.error;
});

const rulePreviewText = computed(() =>
  "排表预览：" + formatSpanSummary(rulePreviewSections.value, ruleMorningLen.value, ruleAfternoonLen.value)
);

const ruleBigSectionPreview = computed(() =>
  formatBigSectionMapText(ruleForm.value, ruleTotalCount.value, true)
);

const groupedSections = computed(() => {
  const secs = settings.value.sections || [];
  const mEnd = morningLen.value;
  const aEnd = mEnd + afternoonLen.value;
  const groups = [];
  if (mEnd > 0) groups.push({ key: "am", label: `上午 · 1-${mEnd} 节`, startIdx: 0, endIdx: mEnd - 1, items: secs.slice(0, mEnd) });
  if (aEnd > mEnd) groups.push({ key: "pm", label: `下午 · ${mEnd + 1}-${aEnd} 节`, startIdx: mEnd, endIdx: aEnd - 1, items: secs.slice(mEnd, aEnd) });
  if (secs.length > aEnd) groups.push({ key: "ev", label: `晚上 · ${aEnd + 1}-${secs.length} 节`, startIdx: aEnd, endIdx: secs.length - 1, items: secs.slice(aEnd) });
  return groups;
});

function toggleCourseSearch() {
  courseSearchOpen.value = !courseSearchOpen.value;
}

function openSubPanel(name) {
  if (panelTimer) { clearTimeout(panelTimer); panelTimer = null; }
  subPanel.value = name;
  panelOpen.value = false;
  panelTimer = setTimeout(() => {
    panelOpen.value = true;
    panelTimer = null;
  }, 20);
}

function closeSubPanel() {
  if (!subPanel.value) return;
  if (panelTimer) { clearTimeout(panelTimer); panelTimer = null; }
  courseSearchOpen.value = false;
  panelOpen.value = false;
  panelTimer = setTimeout(() => {
    subPanel.value = null;
    panelTimer = null;
  }, 220);
}

function openCoursesPanel(tab = "courses") {
  courseTab.value = tab;
  openSubPanel("courses");
}

function onBackClick() {
  emit("back");
}

// ---------- 自绘时间滚轮弹窗（替代系统绿表盘） ----------
const timeSheet = ref(null); // { mode: 'rule'|'sec', key?, idx?, field?, title }
const timeSheetOpen = ref(false);
const timeWheelVal = ref([8, 0]);

function openTimeSheet(payload, initialHHMM) {
  if (sheetTimer) { clearTimeout(sheetTimer); sheetTimer = null; }
  const mins = toMinutes(initialHHMM || "08:00");
  timeWheelVal.value = [Math.floor(mins / 60) % 24, mins % 60];
  timeSheet.value = payload;
  timeSheetOpen.value = false;
  sheetTimer = setTimeout(() => {
    timeSheetOpen.value = true;
    sheetTimer = null;
  }, 20);
}

function closeTimeSheet() {
  if (!timeSheet.value) return;
  if (sheetTimer) { clearTimeout(sheetTimer); sheetTimer = null; }
  timeSheetOpen.value = false;
  sheetTimer = setTimeout(() => {
    timeSheet.value = null;
    sheetTimer = null;
  }, 200);
}

function openRuleTimePicker(key, title) {
  openTimeSheet({ mode: "rule", key, title }, ruleForm.value[key]);
}

function openSectionTimePicker(idx, field) {
  const sec = settings.value.sections[idx];
  if (!sec) return;
  const label = `第 ${sec.index} 节 · ${field === "start" ? "上课时间" : "下课时间"}`;
  openTimeSheet({ mode: "sec", idx, field, title: label }, sec[field]);
}

function onEndPillTap(idx) {
  if (ruleForm.value.fixedDuration) {
    uni.showToast({ title: "已开固定时长，关闭上方开关后可单改下课", icon: "none" });
    return;
  }
  openSectionTimePicker(idx, "end");
}

function onTimeWheelChange(e) {
  const v = e.detail.value || [8, 0];
  timeWheelVal.value = [v[0] || 0, v[1] || 0];
}

const selectedWheelHHMM = computed(() =>
  `${HOURS[timeWheelVal.value[0]] || "08"}:${MINUTES[timeWheelVal.value[1]] || "00"}`
);

const timeWheelHint = computed(() => {
  if (!timeSheet.value || timeSheet.value.mode !== "sec") return "";
  if (timeSheet.value.field === "start" && ruleForm.value.fixedDuration) {
    const dur = clampInt(ruleForm.value.classDuration, 10, 180, 45);
    const end = fromMinutes(toMinutes(selectedWheelHHMM.value) + dur);
    return `固定 ${dur} 分钟 · 下课自动设为 ${end}`;
  }
  if (timeSheet.value.field === "end") {
    const sec = settings.value.sections[timeSheet.value.idx];
    const startM = toMinutes(sec?.start || "08:00");
    const endM = toMinutes(selectedWheelHHMM.value);
    return endM > startM ? `本节时长 ${endM - startM} 分钟` : "下课时间需晚于上课时间";
  }
  return "";
});

function blockRangeOf(idx) {
  const mEnd = morningLen.value;
  const aEnd = mEnd + afternoonLen.value;
  if (idx < mEnd) return [0, mEnd - 1];
  if (idx < aEnd) return [mEnd, aEnd - 1];
  return [aEnd, settings.value.sections.length - 1];
}

function confirmTimeSheet() {
  const t = timeSheet.value;
  if (!t) return;
  const picked = selectedWheelHHMM.value;
  if (t.mode === "rule") {
    ruleForm.value[t.key] = picked;
    closeTimeSheet();
    return;
  }
  const idx = t.idx;
  const oldSecs = settings.value.sections;
  const oldEndM = toMinutes(oldSecs[idx]?.end || picked);
  if (t.field === "end" && toMinutes(picked) <= toMinutes(oldSecs[idx]?.start || "00:00")) {
    uni.showToast({ title: "下课时间必须晚于上课时间", icon: "none" });
    return;
  }
  const next = updateSectionTime(
    oldSecs,
    idx,
    t.field,
    picked,
    ruleForm.value.fixedDuration,
    ruleForm.value.classDuration
  );
  closeTimeSheet();

  const [, blockEnd] = blockRangeOf(idx);
  const newEndM = toMinutes(next[idx].end);
  const nextSecStartM = idx < blockEnd ? toMinutes(next[idx + 1].start) : Infinity;

  if (idx < blockEnd && newEndM > nextSecStartM) {
    const delta = newEndM - oldEndM;
    store.updateSettings({ sections: next });
    if (delta > 0) {
      uni.showModal({
        title: "时间顺延",
        content: `第 ${idx + 1} 节下课已晚于第 ${idx + 2} 节，是否把同段后面节次一并后移？`,
        confirmText: "顺延后续",
        cancelText: "仅改本节",
        success: (res) => {
          if (!res.confirm) return;
          const shifted = next.map((s, i) => {
            if (i <= idx || i > blockEnd) return s;
            return {
              ...s,
              start: fromMinutes(toMinutes(s.start) + delta),
              end: fromMinutes(toMinutes(s.end) + delta),
            };
          });
          store.updateSettings({ sections: shifted });
          uni.showToast({ title: "已顺延同段后续节次 ✓", icon: "none" });
        },
      });
    }
    return;
  }
  store.updateSettings({ sections: next });
  uni.showToast({ title: `第 ${idx + 1} 节已更新 ✓`, icon: "none" });
}

// ---------- 自定义数字调节弹窗（课长/课间/大课间） ----------
const valModal = ref(null); // { key, title, min, max, val }
const valModalOpen = ref(false);

function openValModal(key) {
  if (sheetTimer) { clearTimeout(sheetTimer); sheetTimer = null; }
  const meta = {
    classDuration: { title: "每节课时长", min: 10, max: 180 },
    breakDuration: { title: "普通课间时长", min: 0, max: 60 },
    longBreakAfterMorning2: { title: "大课间时长", min: 0, max: 60 },
  }[key];
  if (!meta) return;
  valModal.value = { key, ...meta, val: ruleForm.value[key] ?? 45 };
  valModalOpen.value = false;
  sheetTimer = setTimeout(() => {
    valModalOpen.value = true;
    sheetTimer = null;
  }, 20);
}

function closeValModal() {
  if (!valModal.value) return;
  if (sheetTimer) { clearTimeout(sheetTimer); sheetTimer = null; }
  valModalOpen.value = false;
  sheetTimer = setTimeout(() => {
    valModal.value = null;
    sheetTimer = null;
  }, 200);
}

function stepModalVal(delta) {
  if (!valModal.value) return;
  valModal.value.val = clampInt(valModal.value.val + delta, valModal.value.min, valModal.value.max, valModal.value.val);
}

function confirmValModal() {
  if (!valModal.value) return;
  const { key, val } = valModal.value;
  if (key === "breakDuration" && ruleForm.value.longBreakAfterMorning2 === ruleForm.value.breakDuration) {
    ruleForm.value.longBreakAfterMorning2 = val;
  }
  ruleForm.value[key] = val;
  if (key === "classDuration") {
    const nextRule = normalizeTimeRule({ ...settings.value.timeRule, classDuration: val }, settings.value.sectionsCount);
    const patch = { timeRule: nextRule };
    if (nextRule.fixedDuration) {
      patch.sections = settings.value.sections.map(s => ({
        ...s,
        end: fromMinutes(toMinutes(s.start) + val),
      }));
    }
    store.updateSettings(patch);
  }
  closeValModal();
}

// ---------- 自绘开机日期 / 当前周滚轮弹窗 ----------
const dateSheetOpen = ref(false);
const dateSheetVisible = ref(false);
const dateWheelVal = ref([2, 7, 30]);

const dayOptions = computed(() => {
  const y = YEARS[dateWheelVal.value[0]] || 2026;
  const m = MONTHS[dateWheelVal.value[1]] || 1;
  const days = new Date(y, m, 0).getDate();
  return Array.from({ length: days }, (_, i) => i + 1);
});

function openDateSheet() {
  if (sheetTimer) { clearTimeout(sheetTimer); sheetTimer = null; }
  const parts = String(settings.value.startDate || "2026-08-31").split("-").map(Number);
  const yi = Math.max(0, YEARS.indexOf(parts[0]));
  const mi = clampInt((parts[1] || 1) - 1, 0, 11, 0);
  const di = clampInt((parts[2] || 1) - 1, 0, 30, 0);
  dateWheelVal.value = [yi, mi, di];
  dateSheetOpen.value = true;
  dateSheetVisible.value = false;
  sheetTimer = setTimeout(() => {
    dateSheetVisible.value = true;
    sheetTimer = null;
  }, 20);
}

function closeDateSheet() {
  if (!dateSheetOpen.value) return;
  if (sheetTimer) { clearTimeout(sheetTimer); sheetTimer = null; }
  dateSheetVisible.value = false;
  sheetTimer = setTimeout(() => {
    dateSheetOpen.value = false;
    sheetTimer = null;
  }, 200);
}

function onDateWheelChange(e) {
  const v = e.detail.value || [0, 0, 0];
  const y = YEARS[v[0]] || 2026;
  const m = MONTHS[v[1]] || 1;
  const maxD = new Date(y, m, 0).getDate();
  dateWheelVal.value = [v[0] || 0, v[1] || 0, Math.min(v[2] || 0, maxD - 1)];
}

function confirmDateSheet() {
  const y = YEARS[dateWheelVal.value[0]] || 2026;
  const m = String(MONTHS[dateWheelVal.value[1]] || 1).padStart(2, "0");
  const d = String(dayOptions.value[dateWheelVal.value[2]] || 1).padStart(2, "0");
  store.updateSettings({ startDate: `${y}-${m}-${d}` });
  closeDateSheet();
}

const weekSheetOpen = ref(false);
const weekSheetVisible = ref(false);
const weekWheelVal = ref([0]);

function openWeekSheet() {
  if (sheetTimer) { clearTimeout(sheetTimer); sheetTimer = null; }
  weekWheelVal.value = [Math.max(0, currentWeek.value - 1)];
  weekSheetOpen.value = true;
  weekSheetVisible.value = false;
  sheetTimer = setTimeout(() => {
    weekSheetVisible.value = true;
    sheetTimer = null;
  }, 20);
}

function closeWeekSheet() {
  if (!weekSheetOpen.value) return;
  if (sheetTimer) { clearTimeout(sheetTimer); sheetTimer = null; }
  weekSheetVisible.value = false;
  sheetTimer = setTimeout(() => {
    weekSheetOpen.value = false;
    sheetTimer = null;
  }, 200);
}

function onWeekWheelChange(e) {
  weekWheelVal.value = [e.detail.value?.[0] || 0];
}

function confirmWeekSheet() {
  const wk = (weekWheelVal.value[0] || 0) + 1;
  store.updateSettings({ startDate: startDateFromCurrentWeek(wk) });
  closeWeekSheet();
  uni.showToast({ title: `开学日已校为 ${settings.value.startDate}`, icon: "none" });
}

function changeTotalWeeks(delta) {
  store.updateSettings({ totalWeeks: clampInt(settings.value.totalWeeks + delta, 10, 30, settings.value.totalWeeks) });
}

function changeSectionsCount(delta) {
  const nextCount = clampInt(settings.value.sectionsCount + delta, MIN_SECTIONS_COUNT, MAX_SECTIONS_COUNT, settings.value.sectionsCount);
  if (nextCount === settings.value.sectionsCount) return;
  const nextRule = normalizeTimeRule(settings.value.timeRule, nextCount);
  store.updateSettings({ sectionsCount: nextCount, timeRule: nextRule });
}

function changeRulePeriodCount(period, delta) {
  const curM = ruleMorningLen.value;
  const curA = ruleAfternoonLen.value;
  const curE = ruleEveningLen.value;
  const curTotal = curM + curA + curE;

  if (delta > 0 && curTotal >= MAX_SECTIONS_COUNT) {
    uni.showToast({ title: `每日最多 ${MAX_SECTIONS_COUNT} 节`, icon: "none" });
    return;
  }
  if (delta < 0 && curTotal <= MIN_SECTIONS_COUNT) {
    uni.showToast({ title: `每日至少 ${MIN_SECTIONS_COUNT} 节`, icon: "none" });
    return;
  }

  let nextM = curM;
  let nextA = curA;
  let nextE = curE;
  if (period === "morning") {
    nextM = curM + delta;
    if (nextM < 1) {
      uni.showToast({ title: "上午至少保留 1 节", icon: "none" });
      return;
    }
  } else if (period === "afternoon") {
    nextA = curA + delta;
    if (nextA < 0) return;
  } else if (period === "evening") {
    nextE = curE + delta;
    if (nextE < 0) return;
  }

  const nextTotal = nextM + nextA + nextE;
  if (nextTotal < MIN_SECTIONS_COUNT || nextTotal > MAX_SECTIONS_COUNT) return;

  // 若用户已显式自定义大课间位置，按新分段自动过滤越界/午晚休边界
  const nextDraft = {
    ...ruleForm.value,
    morningCount: nextM,
    afternoonCount: nextA,
    eveningCount: nextE,
  };
  if (Array.isArray(nextDraft.longBreakAfter)) {
    nextDraft.longBreakAfter = getLongBreakSections(nextDraft, nextTotal);
  }
  ruleForm.value = nextDraft;
}

function toggleLongBreakAfter(secIdx) {
  const cur = activeRuleLongBreaks.value;
  const next = cur.includes(secIdx)
    ? cur.filter(n => n !== secIdx)
    : [...cur, secIdx].sort((a, b) => a - b);
  ruleForm.value = { ...ruleForm.value, longBreakAfter: next };
}

function openRuleSheet() {
  if (ruleSheetTimer) { clearTimeout(ruleSheetTimer); ruleSheetTimer = null; }
  ruleForm.value = buildRuleDraft(settings.value.timeRule, settings.value.sectionsCount);
  ruleSheetMounted.value = true;
  ruleSheetOpen.value = false;
  ruleSheetTimer = setTimeout(() => {
    ruleSheetOpen.value = true;
    ruleSheetTimer = null;
  }, 20);
}

function closeRuleSheet() {
  if (!ruleSheetMounted.value) return;
  if (ruleSheetTimer) { clearTimeout(ruleSheetTimer); ruleSheetTimer = null; }
  ruleSheetOpen.value = false;
  ruleSheetTimer = setTimeout(() => {
    ruleSheetMounted.value = false;
    ruleSheetTimer = null;
  }, 200);
}

function applyTimeRule() {
  const nextCount = ruleTotalCount.value;
  const nextRule = normalizeTimeRule(ruleForm.value, nextCount);
  const nextSecs = generateSectionsFromRule(nextRule, nextCount);
  const check = validateSectionsChronology(nextSecs);
  if (!check.ok) {
    uni.showToast({ title: check.error, icon: "none" });
    return;
  }
  store.updateSettings({ sectionsCount: nextCount, timeRule: nextRule, sections: nextSecs });
  closeRuleSheet();
  uni.showToast({ title: `已更新全部 ${nextCount} 节作息 ✓`, icon: "none" });
}

function toggleFixedDuration(val) {
  const nextRule = normalizeTimeRule({ ...settings.value.timeRule, fixedDuration: val }, settings.value.sectionsCount);
  ruleForm.value = buildRuleDraft(nextRule, settings.value.sectionsCount);
  store.updateSettings({ timeRule: nextRule });
  if (!val) sectionsOpen.value = true;
}

defineExpose({
  openAboutUpdate() {
    openSubPanel("about");
    if (updateInfo.value?.hasUpdate) {
      setTimeout(() => aboutPanelRef.value?.openUpdateSheet?.(), 240);
    }
  },
  handleBack() {
    if (aboutPanelRef.value?.handleBack?.()) return true;
    if (timeSheet.value) { closeTimeSheet(); return true; }
    if (dateSheetOpen.value) { closeDateSheet(); return true; }
    if (weekSheetOpen.value) { closeWeekSheet(); return true; }
    if (valModal.value) { closeValModal(); return true; }
    if (ruleSheetMounted.value) { closeRuleSheet(); return true; }
    if (subPanel.value) { closeSubPanel(); return true; }
    return false;
  },
});
</script>

<style>
.sv-subpage {
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  padding-top: max(var(--status-bar-height, 0px), env(safe-area-inset-top, 0px));
  position: relative;
}
.sv-panel-overlay {
  position: fixed;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  z-index: 70;
  display: flex;
  flex-direction: column;
  padding-top: max(var(--status-bar-height, 0px), env(safe-area-inset-top, 0px));
  background-color: var(--kb-bg-page);
  background-image: var(--kb-bg-image);
  transform: translateX(100%);
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}
.sv-panel-overlay.open {
  transform: translateX(0);
}
.sub-ver { font-size: 21rpx; color: var(--kb-text-muted); opacity: 0.72; }

.sec-sub-lbl {
  font-size: 21rpx;
  font-weight: 600;
  color: var(--kb-text-muted);
  padding: 20rpx 0 4rpx;
}

.sv-ico-box {
  width: 34rpx;
  height: 34rpx;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--kb-text-muted);
}
.sv-ico-box.acc { color: var(--kb-accent); }

.sv-ico-cal {
  width: 24rpx;
  height: 22rpx;
  border: 2.5rpx solid currentColor;
  border-top-width: 6rpx;
  border-radius: 5rpx;
}
.sv-ico-clk {
  width: 24rpx;
  height: 24rpx;
  border: 2.5rpx solid currentColor;
  border-radius: 50%;
  position: relative;
}
.ico-clk::after {
  content: "";
  position: absolute;
  left: 9rpx;
  top: 4rpx;
  width: 6rpx;
  height: 7rpx;
  border-left: 2.5rpx solid currentColor;
  border-bottom: 2.5rpx solid currentColor;
}
.ico-eye {
  width: 26rpx;
  height: 16rpx;
  border: 2.5rpx solid currentColor;
  border-radius: 14rpx;
  position: relative;
}
.ico-eye::after {
  content: "";
  position: absolute;
  left: 8rpx;
  top: 3rpx;
  width: 6rpx;
  height: 6rpx;
  border-radius: 50%;
  background: currentColor;
}
/* 主题皮肤双半月图标：左半浅色主题底色、右半深色主题底色，直切分界 */
.theme-duo {
  width: 26rpx;
  height: 26rpx;
  border-radius: 50%;
  overflow: hidden;
  position: relative;
  border: 2.5rpx solid var(--kb-border);
}
.theme-duo-half {
  position: absolute;
  right: 0;
  top: 0;
  width: 50%;
  height: 100%;
}
.ico-spark { font-size: 26rpx; line-height: 1; color: currentColor; }
.ico-list {
  width: 24rpx;
  height: 20rpx;
  border-top: 2.5rpx solid currentColor;
  border-bottom: 2.5rpx solid currentColor;
  position: relative;
}
.ico-list::after {
  content: "";
  position: absolute;
  left: 0;
  top: 6.5rpx;
  width: 16rpx;
  height: 2.5rpx;
  background: currentColor;
}
.ico-db {
  width: 22rpx;
  height: 24rpx;
  border: 2.5rpx solid currentColor;
  border-radius: 6rpx;
  position: relative;
}
.ico-db::after {
  content: "";
  position: absolute;
  left: 3rpx;
  right: 3rpx;
  top: 8rpx;
  height: 2rpx;
  background: currentColor;
}

.row-sub-line { display: flex; align-items: center; gap: 10rpx; }
.dur-chip {
  font-size: 22rpx;
  font-weight: 600;
  color: var(--kb-accent);
  background: var(--kb-bg-subtle);
  padding: 4rpx 14rpx;
  border-radius: 10rpx;
}
.danger-txt { color: var(--kb-danger); }

.hint-warn {
  display: block;
  font-size: 22rpx;
  color: var(--kb-warn-fg);
  background: var(--kb-warn-bg);
  border-radius: 12rpx;
  padding: 12rpx 16rpx;
  margin: 12rpx 0;
}
.stepper { display: flex; align-items: center; gap: 14rpx; flex-shrink: 0; }
.step-btn {
  width: 54rpx;
  height: 54rpx;
  border-radius: 14rpx;
  background: var(--kb-bg-input);
  color: var(--kb-text-main);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 30rpx;
  font-weight: 600;
}
.step-btn.lg { width: 72rpx; font-size: 24rpx; }
.step-val { font-size: 26rpx; font-weight: 600; color: var(--kb-text-main); min-width: 78rpx; text-align: center; font-variant-numeric: tabular-nums; }

/* 按规律排全天弹层预览与微调展开 */
.rule-mask { z-index: 105; }
.sv-rule-sheet {
  max-height: 86vh;
  display: flex;
  flex-direction: column;
}
.sv-rule-scroll {
  height: 58vh;
  padding-right: 8rpx;
  box-sizing: border-box;
}
.sv-rule-foot {
  padding-top: 20rpx;
  border-top: 1rpx solid var(--kb-border);
  margin-top: 4rpx;
  flex-shrink: 0;
}
.sv-lb-block {
  padding: 20rpx 0 8rpx;
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}
.sv-lb-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
}
.sv-lb-summary {
  font-size: 24rpx;
  font-weight: 600;
  color: var(--kb-accent);
}
.sv-lb-hint {
  font-size: 21.5rpx;
  color: var(--kb-text-muted);
  line-height: 1.4;
}
.sv-lb-group {
  display: flex;
  align-items: flex-start;
  gap: 14rpx;
  padding-top: 4rpx;
}
.sv-lb-grp-lbl {
  font-size: 22rpx;
  color: var(--kb-text-muted);
  width: 58rpx;
  flex-shrink: 0;
  padding-top: 10rpx;
}
.sv-lb-chips {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
}
.sv-lb-chip {
  padding: 8rpx 18rpx;
  border-radius: 99rpx;
  background: var(--kb-bg-input);
  border: 1rpx solid transparent;
  font-size: 22.5rpx;
  color: var(--kb-text-sub);
  font-variant-numeric: tabular-nums;
}
.sv-lb-chip.on {
  background: var(--kb-bg-subtle);
  border-color: var(--kb-accent);
  color: var(--kb-accent);
  font-weight: 600;
}
.rule-preview-line {
  display: block;
  font-size: 22rpx;
  color: var(--kb-text-muted);
  line-height: 1.5;
  padding: 18rpx 0 6rpx;
  font-variant-numeric: tabular-nums;
}
.sv-rule-big-line {
  display: block;
  font-size: 21.5rpx;
  color: var(--kb-text-muted);
  line-height: 1.5;
  padding: 0 0 22rpx;
  font-variant-numeric: tabular-nums;
}
.sec-groups-wrap { display: flex; flex-direction: column; padding-bottom: 24rpx; }
.st-row { padding: 20rpx 0; }
/* 独立类名，避免与首页时间轴 .sec-times 发生全局 CSS 冲突 */
.st-time-pair { display: flex; flex-direction: row; align-items: center; gap: 12rpx; flex-shrink: 0; }
.time-pill {
  background: var(--kb-bg-input);
  border-radius: 12rpx;
  padding: 12rpx 24rpx;
  font-size: 25rpx;
  font-weight: 500;
  color: var(--kb-text-main);
  font-variant-numeric: tabular-nums;
}
.time-pill.auto { color: var(--kb-text-muted); }
.time-sep { color: var(--kb-text-muted); font-size: 22rpx; }

/* 底部自绘滚轮弹窗 */
.sv-wheel { width: 100%; height: 420rpx; margin: 6rpx 0 24rpx; }
.sv-w-item {
  line-height: 44px;
  text-align: center;
  font-size: 30rpx;
  color: var(--kb-text-main);
  font-variant-numeric: tabular-nums;
}
.val-step-box {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18rpx;
  padding: 56rpx 0 64rpx;
}
.val-big {
  font-size: 40rpx;
  font-weight: 700;
  color: var(--kb-text-main);
  min-width: 140rpx;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.cm-top-ico-btn {
  width: 68rpx;
  height: 68rpx;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--kb-text-sub);
}
.cm-top-ico-btn.active {
  color: var(--kb-accent);
  background: var(--kb-bg-subtle);
}

.sv-brand-foot {
  margin-top: 96rpx;
  padding: 28rpx 0 12rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10rpx;
  opacity: 0.62;
  transition: opacity 0.16s ease;
}
.sv-brand-foot:active {
  opacity: 0.95;
}
.sv-brand-row {
  display: flex;
  align-items: center;
  gap: 10rpx;
}
.sv-brand-name {
  font-size: 30rpx;
  font-weight: 600;
  color: var(--kb-text-main);
  letter-spacing: 0.5rpx;
}
.sv-brand-sub {
  font-size: 21rpx;
  color: var(--kb-text-muted);
  letter-spacing: 1.5rpx;
}

/* 关于入口共享徽标 */
.cless-mark-xs {
  width: 34rpx;
  height: 34rpx;
}
</style>
