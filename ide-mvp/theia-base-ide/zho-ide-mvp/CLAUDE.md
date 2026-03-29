# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Zho IDE MVP** is a customized IDE built on Eclipse Theia 1.67.0, designed for managing distributed nodes (UE5, Python, HarmonyOS, etc.) with Zenoh-based pub/sub communication. It provides an AI-driven workflow orchestration system with an Agent that selects and executes local DAG workflows via keyword matching.

## Prerequisites

- Node.js >= 20
- Yarn 1.x (not Yarn 2+)
- Python (for native module compilation)

## Common Commands

```bash
# Install dependencies (run first)
yarn

# Development build (packages → extensions → apps)
yarn build:dev

# Production build
yarn build

# Start Electron app
yarn electron start

# Start browser version
yarn browser start

# Watch mode (all packages)
yarn watch

# Watch a single package
yarn workspace zho-core watch

# Build a single package
yarn workspace zho-core build

# Run tests
yarn test

# Lint
yarn lint
yarn lint:fix

# Clean all build artifacts and node_modules
yarn clean

# Download VSX plugins
yarn download:plugins

# Generate Protobuf types (PowerShell)
cd proto && .\generate.ps1

# Quick rebuild (skip full app rebuild)
yarn rebuild:quick
```

## Monorepo Structure

Yarn Workspaces + Lerna monorepo with three workspace groups:
- `applications/*` — Electron and browser Theia apps (`theia-ide*app`)
- `theia-extensions/*` — Theia native extensions (`theia-ide*ext`): launcher, product, updater
- `packages/*` — Custom packages (`zho-*`, `right-workflow`, `left-metadata`, `bottom-norm`)

Build order is always: `build:packages` → `build:extensions` → `build:applications`.

## Core Architecture: `zho-core`

The heart of the system. Key subsystems:

| Subsystem | Path | Purpose |
|-----------|------|---------|
| `zenoh/` | `src/zenoh/client.ts` | Zenoh WebSocket client (connects to `ws://localhost:10000`) |
| `websocket/` | `src/websocket/server.ts` | WebSocket server on port 8081 bridging IDE ↔ external nodes |
| `registry/` | `src/registry/node-registry.ts`, `capability-registry.ts`, `central-registry.ts` | Node lifecycle, capability registration |
| `connector/` | `src/connector/` | Per-node-type connectors: UE5, Ollama, DevEco |
| `executor/` | `src/executor/plan-executor.ts` | Plan execution with deviation detection and replan triggers |
| `scheduler/` | `src/scheduler/task-scheduler.ts` | Task queue with conflict detection |
| `context/` | `src/context/` | Entity snapshots and context indexing |
| `infra/` | `src/infra/event-bus.ts` | Central event bus (Theia `Emitter<T>`) |
| `node/agent-core.ts` | | Agent orchestration: keyword matching → workflow selection → local DAG execution |
| `node/dag-executor.ts` | | DAG-based workflow execution (LLM nodes unsupported) |
| `node/workflow-generator.ts` | | Dynamic workflow generation (requires LLM — currently unavailable) |

**Agent flow**: `AgentCore` receives user intent → keyword-matches against registered workflows in `WorkflowCatalogService` → executes matched workflow as a local DAG via `DAGExecutor` → emits `AgentEvent` for frontend updates → supports human-in-the-loop approval via `question` nodes.

## Theia Extension Pattern

All `packages/` follow the standard Theia DI pattern:
- `src/browser/*-frontend-module.ts` — frontend Inversify container module
- `src/node/*-backend-module.ts` — backend Inversify container module
- `@postConstruct` for async initialization, `dispose()` for cleanup
- Use `@theia/core`'s `Emitter<T>` / `Event<T>` for internal events

## Key Protocols

- **Zenoh topics**: `zho/**` namespace for node communication
- **Protobuf messages** (`proto/schema.proto`): `Heartbeat`, `NodeStatus`, `RegisterRequest/Response`, `TaskInfo/Execute`, `LogMessage`
- **Node heartbeat timeout**: 10 seconds (configurable via `NodeRegistry` constructor)
- **WebSocket port**: 8081 (IDE ↔ external clients)

## Network / Dependency Notes

If `yarn` fails due to network issues (common in China):
```bash
yarn config set registry https://registry.npmmirror.com
```
Or configure a proxy: `git config --global http.proxy http://127.0.0.1:7890`
