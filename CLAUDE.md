# sreal

## Project Overview
SpatialReal Avatar + LiveKit 实时语音数字人 Demo。
采用 Framework Plugin 模式（LiveKit Agents 插件），前端使用 Vue + TypeScript。

## Tech Stack
- **Frontend**: Vue 3 + TypeScript + Vite
  - `@spatialwalk/avatarkit` — 数字人渲染 SDK
  - `@spatialwalk/avatarkit-rtc` — RTC 连接层
  - `livekit-client` — LiveKit 客户端
- **Backend**: Python 3.10+
  - Flask — Token 签发服务
  - `livekit-agents` — Agent Worker
  - `livekit-plugins-google` — Gemini Live 语音模型
  - `livekit-plugins-spatialreal` — SpatialReal 数字人驱动
- **Package Managers**: pnpm (前端), uv (后端)

## Repository
- GitHub: https://github.com/hugleecool
- Author: hugleecool <hugleecool@gmail.com>

## Project Structure
```
sreal/
├── backend/
│   ├── .env              # 后端凭证（LiveKit / Google / SpatialReal）
│   ├── pyproject.toml    # Python 依赖
│   ├── token_server.py   # Flask Token 服务 (port 8080)
│   └── agent.py          # LiveKit Agent Worker
├── frontend/
│   ├── .env              # 前端环境变量
│   ├── vite.config.ts    # Vite 配置 + AvatarKit 插件
│   └── src/
│       └── App.vue       # 主界面组件
└── CLAUDE.md             # 项目文档（本文件）
```

## Architecture
```
Frontend (Vue + TS)          Backend (Python)
┌─────────────────┐    ┌──────────────────────────┐
│ AvatarKit SDK   │    │ token_server.py (Flask)   │
│ LiveKit Client  │◄──►│   - 签发 JWT Token        │
│ 渲染数字人画面    │    │   - Dispatch Agent        │
└─────────────────┘    ├──────────────────────────┤
                       │ agent.py (LiveKit Agent)  │
                       │   - Gemini Live 语音模型   │
                       │   - SpatialReal 插件驱动   │
                       └──────────────────────────┘
```

**数据流**: 前端请求 Token → 后端签发 JWT 并派发 Agent → Agent 加入 LiveKit 房间 → SpatialReal 插件拦截音频推送驱动数据 → 前端 AvatarKit 渲染

## Quick Start

### 1. 配置凭证
填�� `backend/.env` 和 `frontend/.env` 中的 API Key

### 2. 启动后端
```bash
# Terminal 1: Token Server
cd backend && uv sync && uv run token_server.py

# Terminal 2: Agent Worker
cd backend && uv run agent.py dev
```

### 3. 启动前端
```bash
# Terminal 3
cd frontend && pnpm dev
```

### 4. 使用
打开 http://localhost:3000 → Connect → Start Mic → 开始对话

## Development Guidelines
- 使用 Git 进行版本管理
- 提交信息使用规范格式（Conventional Commits）
- `.env` 文件不提交到 Git（含敏感凭证）

## Notes
- 项目初始化于 2026-03-05
