<div align="center">

<img src="app/src/static/brand/cless-icon-dark.svg" alt="CLess" width="84" height="84" />

# CLess

[English](README_EN.md) | [中文](README.md)

**College timetable that takes one sentence — local-first, ad-free, undoable.**

CLess is a week-view timetable app for university students: import your class schedule, then just say "move Monday's second period to Thursday" and AI does the rest — every change reviewable and reversible.

[![Release](https://img.shields.io/github/v/release/zhangxq0606-ctrl/CLess?color=166573&label=Release)](https://github.com/zhangxq0606-ctrl/CLess/releases)
[![CI](https://github.com/zhangxq0606-ctrl/CLess/actions/workflows/ci.yml/badge.svg)](https://github.com/zhangxq0606-ctrl/CLess/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)

[**Use it now**](https://cless.captainxq.me/) · [**iPhone / Web PWA**](https://cless.captainxq.me/app/) · [**Android APK (Releases)**](https://github.com/zhangxq0606-ctrl/CLess/releases)

</div>

---

## See it in action

<p align="center">
  <img src="website/assets/shots/skin-seafoam.webp" alt="CLess timetable, seafoam theme" width="230" />
  &nbsp;&nbsp;
  <img src="website/assets/shots/skin-starry.webp" alt="CLess timetable, starry theme" width="230" />
  &nbsp;&nbsp;
  <img src="website/assets/shots/skin-sakura.webp" alt="CLess timetable, sakura theme" width="230" />
</p>

<p align="center"><sub>Real screenshots — Seafoam (default) · Starry night · Sakura; 6 light + 6 dark themes in total</sub></p>

### One sentence, then confirm

<p align="center">
  <img src="website/assets/shots/ai-bar-ask.webp" alt="Type a natural-language timetable change" width="460" />
</p>

<p align="center">
  <img src="website/assets/shots/ai-sheet-move.webp" alt="AI recognizes the change and proposes a diff" width="356" />
  &nbsp;&nbsp;
  <img src="website/assets/shots/ai-grid-focus.webp" alt="Grid highlights the affected cell" width="243" />
</p>

<p align="center"><sub>Natural language in → card preview → confirm to apply → undo anytime from the timetable</sub></p>

---

## Getting started

### Android

1. Download the signed APK (`CLess_*.apk`, arm64, ≈ 14.7 MB) from [cless.captainxq.me](https://cless.captainxq.me/) or [GitHub Releases](https://github.com/zhangxq0606-ctrl/CLess/releases) and install it directly. Updates can be applied in-app via "About CLess → Check updates"; your timetable is preserved.
2. If your university does not use the default 4+4+3 timetable, configure your morning/afternoon/evening periods and long-break slots first in Settings (or via one-sentence schedule editing), then tap the corner icon to import a `.xls` / `.xlsx` timetable file exported from your school system (save locally from WeChat/QQ first if needed).
3. Optionally configure an OpenAI-compatible API key (e.g. DeepSeek) in settings to use one-sentence AI editing for both classes and daily bell schedules; without a key everything still works fully offline with manual editing.

### iPhone / iPad / any modern browser (no install)

1. Open [cless.captainxq.me/app/](https://cless.captainxq.me/app/) in Safari (desktop browsers also show subtle translucent prev/next week arrows; mobile uses horizontal swipe).
2. Use the bottom browser controls to "Add to Home Screen" for a full-screen, offline-capable app.
3. Align your bell schedule if needed, then import `.xls` / `.xlsx` files from the Files app in the import page.

---

## Why CLess

- **Speak, preview, undo**: colloquial single-week, multi-week, or full-term rescheduling ("weeks 1 to 12", "move to Thursday", "cancel week 8"), full-term week queries, and one-sentence daily bell-schedule configuration (rule-based, pasted full table, or per-slot tweaks) with preview cards and instant undo.
- **Robust local import & multi-university bell mapping**: pure client-side JS parsing of `.xls` / `.xlsx` dialects (OLE2, XLSX, HTML-disguised `.xls`, XML, course lists) that dynamically maps multi-period blocks ("Period 1–5") from your configured morning/afternoon splits and long breaks; AI only fills genuinely ambiguous cells.
- **12 themes, calm glass**: 6 light + 6 dark OKLCH-tuned themes with system auto-switching and native Android splash rendering.
- **Private by design**: no account, no timetable upload; AI keys and updates stay under your control.

Unlike AI-native schedule apps that need network round-trips for every command, CLess only needs AI for the sentence you choose to speak.

---

## Build from source & docs

Requires Node.js 22+ (see `.nvmrc`).

```bash
# Install app dependencies
npm --prefix app ci

# Run the core engine tests (schedule, storage migration, AI orchestration, import)
npm run test

# Verify global version consistency
npm run version:check

# Dev server / H5 build preview
npm --prefix app run dev:h5

# Release builds (Android app bundle & Cloudflare Pages site)
CLESS_RELEASE=1 npm run build:app
npm run build:site
```

- Architecture & data model: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Release & deployment handbook: [docs/OPERATIONS.md](docs/OPERATIONS.md)
- Natural-language test corpus: [docs/test-phrases.md](docs/test-phrases.md)
- License: [GNU AGPL-3.0](LICENSE) (network-use triggers the same repo obligation — source must accompany any service you offer)
