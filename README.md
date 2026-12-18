<div align="center">

<img src="app/src/static/brand/cless-icon-dark.svg" alt="CLess" width="84" height="84" />

# CLess

**中文** | [English](README_EN.md)

**课表本该如此 Less** —— 零广告、本地优先、能「说一句话改课」的轻盈大学课表

[![Release](https://img.shields.io/github/v/release/zhangxq0606-ctrl/CLess?color=166573&label=Release)](https://github.com/zhangxq0606-ctrl/CLess/releases)
[![CI](https://github.com/zhangxq0606-ctrl/CLess/actions/workflows/ci.yml/badge.svg)](https://github.com/zhangxq0606-ctrl/CLess/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)

[**访问官网**](https://cless.captainxq.me/) · [**打开 iPhone / 网页版 PWA**](https://cless.captainxq.me/app/) · [**下载 Android 正式版 (Releases)**](https://github.com/zhangxq0606-ctrl/CLess/releases)

</div>

---

## 界面实拍

<p align="center">
  <img src="website/assets/shots/skin-seafoam.webp" alt="海盐薄荷主题周视图" width="230" />
  &nbsp;&nbsp;
  <img src="website/assets/shots/skin-starry.webp" alt="静谧星空深色周视图" width="230" />
  &nbsp;&nbsp;
  <img src="website/assets/shots/skin-sakura.webp" alt="樱雪落霞浅色周视图" width="230" />
</p>

<p align="center"><sub>实机周视图：海盐薄荷（默认） · 静谧星空 · 樱雪落霞（全站共 6 浅 + 6 深 12 套主题）</sub></p>

### 说一句话改课，确认即落位

<p align="center">
  <img src="website/assets/shots/ai-bar-ask.webp" alt="底部一句话改课输入胶囊" width="460" />
</p>

<p align="center">
  <img src="website/assets/shots/ai-sheet-move.webp" alt="AI 识别调课确认抽屉" width="356" />
  &nbsp;&nbsp;
  <img src="website/assets/shots/ai-grid-focus.webp" alt="调课与新增事项落位效果" width="243" />
</p>

<p align="center"><sub>口语下达调课或新增事项 → 底部卡片预览确认 → 课表虚线标注改动，随时可撤销还原</sub></p>

---

## 快速上手

### Android 手机

1. 前往 [cless.captainxq.me](https://cless.captainxq.me/) 或 [GitHub Releases](https://github.com/zhangxq0606-ctrl/CLess/releases) 下载最新正式签名包 `CLess_*.apk`（纯 64 位架构，约 14.7 MB）直接安装；后续新版可在 App 内「关于 CLess → 检查更新」直接覆盖升级，原有课表不丢失。
2. 如学校并非默认 4+4+3 作息，建议先在「设置 → 节数与作息 → 按规律一键排全天」调好上午／下午／晚上节数与大课间位置（或在配置 API Key 后直接「一句话改作息」），再点右上角导入教务导出的 `.xls` / `.xlsx` 课表（从微信 / QQ 收到时请先点开保存到本地）。
3. 如需使用底部「一句话改课」，在设置页填入任意 OpenAI 兼容 API Key（如 DeepSeek 等）；不填 Key 也可完整离线看课、手动调作息、加课与调课。

### iPhone / iPad / 桌面浏览器（零安装）

1. 使用 Safari 打开 [cless.captainxq.me/app/](https://cless.captainxq.me/app/)（桌面端浏览器在课表左右两侧提供半透明切周箭头，手机端支持手势左右滑切周）。
2. 点击底部「分享」→「添加到主屏幕」，即可全屏启动并支持离线查看。
3. 核对本校作息后，进入导入页从「文件」App 选中 `.xls` / `.xlsx` 课表确认导入即可。

---

## 核心特点

- **说一句话改课与调作息，随时可撤销**：支持口语化单周／多周／整学期调课、跨周补课、两课对调、临时停课、讲座/考试等轻量事项、全学期周次查询及口语撤回；还支持一句话调整全局作息（规律重排、整表粘贴或单节微调），预览确认即生效并支持快照一键撤销。
- **主流教务表格本地秒导，多校作息动态映射**：内置零依赖纯 JS 解析器，支持二进制 `.xls`、`.xlsx`、HTML 伪装 `.xls`、XML 与清单明细表，完全在本地完成；自动依据当前作息的分段与大课间位置动态推导「第一大节～第五大节」对应小节（适配 3+2 / 2+3 等不对称排课），遇到极少见复杂单元格时再按需调用 AI 局部补全。
- **12 套精选主题与磨砂柔釉课卡**：6 浅 + 6 深独立氛围微光与 12 色避重课卡，支持随系统自动切换，Android 原生冷启无广告秒进课表。
- **零广告、纯本地、隐私可控**：不注册账号、不上传课表数据，AI 密钥仅存本机。与带开屏广告、重社交功能的常见课表 App 不同，CLess 只保留看课、导课与改课三件高频事。

---

## 源码开发与相关文档

环境要求：Node.js 22+（参见 `.nvmrc`）。

```bash
# 安装应用依赖
npm --prefix app ci

# 运行核心引擎、导入解析与 AI 编排单测
npm run test

# 校验全仓版本号一致性
npm run version:check

# 本地启动 H5 开发预览
npm --prefix app run dev:h5

# 构建零内置密钥的 Android 资源包与 Cloudflare Pages 站点产物
CLESS_RELEASE=1 npm run build:app
npm run build:site
```

- 技术架构与数据契约：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- 双端发版与运维手册：[docs/OPERATIONS.md](docs/OPERATIONS.md)
- 自然语言调课评测集：[docs/test-phrases.md](docs/test-phrases.md)
- 开源协议：[GNU AGPL-3.0](LICENSE)（修改并分发或通过网络提供服务时须以相同协议公开全部源码）
