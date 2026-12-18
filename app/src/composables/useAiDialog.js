// 首页 AI 多轮对话、确认/候选抽屉、轻提示与撤销条状态管理
import { ref, computed, onUnmounted } from "vue";
import { runScheduleAi, evaluateAiInstruction } from "./ai.js";
import { buildConfirmViewModel } from "../core/schedule.js";

export function useAiDialog({ store, viewWeek, collapseAiDock }) {
  const { settings, bases, adjustments, todayStr } = store;

  const phrase = ref("");
  const reply = ref("");
  const feedback = ref("");
  const feedbackIsError = ref(false);
  const needKeyGuide = ref(false);
  const busy = ref(false);
  const pending = ref(null);
  const pendingSheetOpen = ref(false);
  const undoToast = ref(null);

  let aiHistory = [];
  let feedbackTimer = null;
  let undoTimer = null;
  let pendingTimer = null;

  const pendingConfirmView = computed(() => {
    const p = pending.value;
    if (!p || p.needPickTarget || p.needPickSwap || p.needPickRevert || p.question || p.queryReply) return null;
    return buildConfirmViewModel(p, bases.value, adjustments.value, settings.value);
  });

  function setFeedback(msg, isErr = false, keyHint = false) {
    if (feedbackTimer) { clearTimeout(feedbackTimer); feedbackTimer = null; }
    feedback.value = msg;
    feedbackIsError.value = isErr;
    needKeyGuide.value = keyHint;
    if (msg && !isErr) {
      feedbackTimer = setTimeout(() => { feedback.value = ""; }, 4000);
    }
  }

  function clearFeedback() {
    if (feedbackTimer) { clearTimeout(feedbackTimer); feedbackTimer = null; }
    feedback.value = "";
    needKeyGuide.value = false;
  }

  function showUndoToast(adjIds, text) {
    if (undoTimer) { clearTimeout(undoTimer); undoTimer = null; }
    clearFeedback();
    const ids = Array.isArray(adjIds) ? adjIds : [adjIds];
    undoToast.value = { adjIds: ids, prevSettingsSnapshot: null, text };
    undoTimer = setTimeout(() => {
      undoToast.value = null;
      undoTimer = null;
    }, 5000);
  }

  function showScheduleUndoToast(prevSettingsSnapshot, text) {
    if (undoTimer) { clearTimeout(undoTimer); undoTimer = null; }
    clearFeedback();
    undoToast.value = { adjIds: [], prevSettingsSnapshot, text };
    undoTimer = setTimeout(() => {
      undoToast.value = null;
      undoTimer = null;
    }, 6000);
  }

  function dismissUndoToast() {
    if (undoTimer) { clearTimeout(undoTimer); undoTimer = null; }
    undoToast.value = null;
  }

  function undoToastAction() {
    const current = undoToast.value;
    dismissUndoToast();
    if (!current) return;
    if (current.prevSettingsSnapshot) {
      store.updateSettings(current.prevSettingsSnapshot);
      setFeedback("已撤销作息调整");
      return;
    }
    const ids = current.adjIds;
    if (!ids || !ids.length) return;
    store.revertAdjustments(ids);
    setFeedback("已撤销调整");
  }

  function setPendingModal(val) {
    if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
    pending.value = val;
    pendingSheetOpen.value = false;
    pendingTimer = setTimeout(() => {
      pendingSheetOpen.value = true;
      pendingTimer = null;
    }, 20);
  }

  function clearPendingImmediate() {
    if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
    pendingSheetOpen.value = false;
    pending.value = null;
  }

  function dismissPending() {
    aiHistory = [];
    if (!pending.value) return;
    if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
    pendingSheetOpen.value = false;
    reply.value = "";
    pendingTimer = setTimeout(() => {
      pending.value = null;
      pendingTimer = null;
    }, 220);
  }

  function applyOrchestratorResult(res) {
    if (!res || typeof res !== "object") {
      setFeedback("未收到有效结果", true);
      return;
    }
    if (Array.isArray(res.nextHistory)) {
      aiHistory = res.nextHistory;
    }
    if (res.status === "need_clarify") {
      reply.value = "";
      setPendingModal({
        instruction: res.instruction,
        originalPhrase: res.originalPhrase || phrase.value.trim(),
        question: res.question || "请补充课程、星期或节次信息",
      });
      return;
    }
    if (res.status === "query") {
      aiHistory = [];
      phrase.value = "";
      reply.value = "";
      collapseAiDock(true);
      setPendingModal({ queryReply: res.reply });
      return;
    }
    if (res.status === "need_pick_target") {
      setPendingModal({
        instruction: res.instruction,
        originalPhrase: res.originalPhrase || "",
        needPickTarget: res.candidates,
      });
      return;
    }
    if (res.status === "need_pick_swap") {
      setPendingModal({
        instruction: res.instruction,
        originalPhrase: res.originalPhrase || "",
        pickedTargetId: res.pickedTarget?.id || null,
        needPickSwap: res.candidates,
      });
      return;
    }
    if (res.status === "need_pick_revert") {
      setPendingModal({
        instruction: res.instruction,
        originalPhrase: res.originalPhrase || "",
        needPickRevert: res.candidates,
      });
      return;
    }
    if (res.status === "confirm_schedule") {
      aiHistory = [];
      setPendingModal({
        instruction: res.instruction,
        isScheduleTime: true,
        schedulePatch: res.schedulePatch,
        schedulePreview: res.schedulePreview,
        lines: res.lines || [],
        conflictWarning: res.conflictWarning || "",
      });
      return;
    }
    if (res.status === "confirm_revert") {
      aiHistory = [];
      setPendingModal({
        instruction: res.instruction,
        isRevert: true,
        revertIds: res.revertIds || [],
        lines: res.lines || ["撤销选中的调课记录"],
      });
      return;
    }
    if (res.status === "confirm") {
      aiHistory = [];
      setPendingModal({
        instruction: res.instruction,
        adjustments: res.adjustments || [],
        lines: res.lines || [],
        conflictWarning: res.conflictWarning || "",
      });
      return;
    }
    setFeedback(res.error || "未能理解该操作", true);
  }

  async function submitPhrase(isFollowUp = false) {
    const input = (isFollowUp ? reply.value : phrase.value).trim();
    if (!input || busy.value) {
      setFeedback(busy.value ? "正在解析中，请稍候" : "先输入一句话", true);
      return;
    }
    if (!isFollowUp) aiHistory = [];
    busy.value = true;
    setFeedback("");
    try {
      const res = await runScheduleAi(input, viewWeek.value, {
        history: aiHistory,
        bases: bases.value,
        adjustments: adjustments.value,
        settings: settings.value,
        todayStr: todayStr.value,
      });
      applyOrchestratorResult(res);
    } catch (e) {
      setFeedback(String(e.message || e).slice(0, 140), true, e?.code === "NO_API_KEY");
    } finally {
      busy.value = false;
    }
  }

  function pickCandidate(kind, id) {
    if (!pending.value?.instruction) return;
    const ins = pending.value.instruction;
    const orig = pending.value.originalPhrase || "";
    const state = {
      bases: bases.value,
      adjustments: adjustments.value,
      settings: settings.value,
      viewWeek: viewWeek.value,
    };
    try {
      const res = evaluateAiInstruction(ins, state, {
        pickedTargetId: kind === "swap" ? pending.value.pickedTargetId : id,
        pickedSwapId: kind === "swap" ? id : null,
        originalPhrase: orig,
      });
      applyOrchestratorResult(res);
    } catch (e) {
      dismissPending();
      setFeedback(String(e.message || e).slice(0, 140), true);
    }
  }

  function applyPending() {
    if (pending.value?.isScheduleTime && pending.value.schedulePatch) {
      const prevSettingsSnapshot = {
        sectionsCount: settings.value.sectionsCount,
        timeRule: {
          ...settings.value.timeRule,
          longBreakAfter: Array.isArray(settings.value.timeRule?.longBreakAfter)
            ? [...settings.value.timeRule.longBreakAfter]
            : (settings.value.timeRule?.longBreakAfter ?? null),
        },
        sections: (settings.value.sections || []).map(s => ({ ...s })),
      };
      const nextCount = pending.value.schedulePatch.sectionsCount;
      store.updateSettings(pending.value.schedulePatch);
      dismissPending();
      phrase.value = "";
      reply.value = "";
      collapseAiDock(true);
      showScheduleUndoToast(prevSettingsSnapshot, `已更新作息（共 ${nextCount} 节）`);
      return;
    }
    if (pending.value?.isRevert) {
      const ids = pending.value.revertIds || [];
      if (!ids.length) return;
      store.revertAdjustments(ids);
      dismissPending();
      phrase.value = "";
      reply.value = "";
      collapseAiDock(true);
      setFeedback(ids.length > 1 ? `已撤销 ${ids.length} 条调整` : "已撤销该调整");
      return;
    }
    const list = pending.value?.adjustments;
    if (!list || !list.length) return;
    store.setAdjustments([...adjustments.value, ...list]);
    dismissPending();
    phrase.value = "";
    reply.value = "";
    collapseAiDock(true);
    const isEventAdd = list.length === 1 && list[0].type === "add" && (list[0].target?.kind === "event" || list[0].change?.kind === "event");
    showUndoToast(
      list.map(a => a.id),
      list.length > 1 ? "已生效跨周调课" : (isEventAdd ? "已记入 1 条事项" : "已生效 1 条调整")
    );
  }

  onUnmounted(() => {
    if (undoTimer) clearTimeout(undoTimer);
    if (feedbackTimer) clearTimeout(feedbackTimer);
    if (pendingTimer) clearTimeout(pendingTimer);
  });

  return {
    phrase,
    reply,
    feedback,
    feedbackIsError,
    needKeyGuide,
    busy,
    pending,
    pendingSheetOpen,
    pendingConfirmView,
    undoToast,
    setFeedback,
    clearFeedback,
    showUndoToast,
    dismissUndoToast,
    undoToastAction,
    submitPhrase,
    pickCandidate,
    applyPending,
    dismissPending,
    clearPendingImmediate,
  };
}
