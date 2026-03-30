# AGENTS.md - AI Coding Agent Guidelines

This document provides guidelines for AI coding agents working on the Zho IDE project.

## Project Overview

Zho IDE is a Theia-based IDE for managing distributed nodes via Zenoh communication. It's a monorepo using Lerna + Yarn workspaces.

## Build Commands

```bash
# Install dependencies
yarn

# Full build (production)
yarn build

# Development build
yarn build:dev

# Build specific packages only
yarn build:packages

# Build applications
yarn build:applications

# Watch mode for development
yarn watch

# Quick rebuild
yarn rebuild:quick

# Clean everything
yarn clean
```

## Test Commands

```bash
# Run all tests across packages
yarn test

# Run tests for a specific package
yarn workspace zho-core test

# Currently no single test runner configured - tests run via lerna
```

## Lint Commands

```bash
# Lint all files
yarn lint

# Fix linting issues
yarn lint:fix

# Lint specific package
yarn workspace zho-core lint
yarn workspace zho-core lint:fix
```

## Package Management

```bash
# Add dependency to specific package
yarn workspace zho-core add <package>

# Add dev dependency
yarn workspace zho-core add -D <package>

# Add to root
yarn add -W <package>
```

## Code Style Guidelines

### TypeScript Configuration
- Target: ES2017
- Strict null checks enabled
- No implicit any
- Experimental decorators enabled
- Composite project references required

### Formatting (Enforced by ESLint)
- Single quotes for strings
- Semicolons required
- Max line length: 180 characters
- No trailing spaces
- No tabs (spaces only)
- One empty line max between statements
- EOL at end of file

### Naming Conventions
- Classes: PascalCase (e.g., `NodeRegistry`, `ZenohClient`)
- Interfaces: PascalCase (e.g., `NodeInfo`, `NodeEvent`)
- Variables/functions: camelCase (e.g., `nodeId`, `connect()`)
- Constants: UPPER_SNAKE_CASE for true constants
- Private members: Use private keyword, can prefix with underscore if needed
- Type definitions: Required for all call signatures and property declarations

### Imports
```typescript
// External imports first
import { ContainerModule } from '@theia/core/shared/inversify';

// Internal imports after blank line
import { NodeInfo } from './types';
```

### Error Handling
- Use try-catch with typed errors
- Log errors with context: `console.error('[Module] Action failed:', error)`
- Re-throw errors after logging when appropriate
- Use `error?.message || error` for safe error message access

### Theia Patterns
- Use Inversify for dependency injection
- Define backend modules in `src/node/*-backend-module.ts`
- Define frontend modules in `src/browser/*-frontend-module.ts`
- Use `ContainerModule` for binding services
- Export protocols in `src/common/protocol.ts`

### File Headers
All files must include SPDX license identifier:
```typescript
// SPDX-License-Identifier: MIT
```

### Type Definitions
Always provide explicit types:
```typescript
// Good
private nodes: Map<string, NodeInfo> = new Map();
async connect(url: string = "ws://localhost:10000"): Promise<void>

// Bad
private nodes = new Map();
async connect(url = "ws://localhost:10000")
```

### Arrow Functions
- Use arrow body style "as-needed"
- Arrow parens "as-needed"
- Space before function paren for anonymous functions

### React/JSX
- This project uses React JSX
- ESLint React plugin is configured

## Project Structure

```
applications/          # Theia applications
├── electron/         # Desktop app
└── browser/          # Browser app
theia-extensions/     # Original Theia extensions
packages/             # Custom packages
├── zho-core/        # Zenoh communication
├── zho-node-panel/  # Node management UI
├── zho-task-panel/  # Task management
└── ...              # Other panels
proto/               # Protobuf definitions
configs/             # Shared configs
```

## License

SPDX-License-Identifier: MIT
