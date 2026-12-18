---
name: organize
description: Open the Cross-Code Organizer (CCO) dashboard — view and manage all memories, skills, MCP servers, hooks, and configs across scopes
argument-hint: "[--port <number>]"
allowed-tools: [Bash, Read]
---

# Organize — Claude Code Dashboard

Launch the Cross-Code Organizer (CCO) dashboard to visually manage all your customizations.

## What to do

1. Run the organizer server:

```bash
npx @mcpware/cross-code-organizer@0.21.0
```

2. If the user supplied a port, append only `--port` and its numeric value to the command above.

3. Tell the user the exact dashboard URL printed by CCO. The default port may be busy.

## What this does

Opens a drag-and-drop web dashboard showing:
- All memories, skills, MCP servers, hooks, configs, and plugins
- Shows what loads globally vs per-project (Global and Project scopes)
- Move items between scopes via drag-and-drop
- Search, filter, and preview any item
- Delete items with undo support
