---
name: session-search
description: >
  Search past Pi agent conversations to recall previous work, decisions,
  fixes, and context. Use when the user references something from a past
  session, asks "what did we do about", "how did we fix", "remember when",
  "we did this before", or any phrase suggesting cross-session memory.
  Also use proactively when you suspect relevant context exists from a
  prior conversation.
---

# Session Search

Search and recall past Pi agent sessions. Backed by an SQLite FTS5 index
built from Pi session JSONL files.

## Before using

The index must be built at least once. If `pi-session-tool context` returns
"(No session index built)", run the indexer first:

```bash
pi-session-tool index
```

This is fast (~1-3 seconds for hundreds of sessions). It's incremental —
only processes sessions not already indexed. Subsequent runs are <0.5s.

The index should be rebuilt after every session so new conversations are
searchable. Pi can either run it at session end (hook) or you can run it
manually before asking session-dependent questions.

## When to search

Proactively use this tool when:

- User says "we did this before", "last time", "as I mentioned"
- User asks "what did we do about X" or "how did we fix Y"
- User references a past project, bug, or decision
- You suspect relevant context exists from a prior session
- You're about to answer a question that might have been addressed before

Do NOT search for:
- Trivial facts already in the current conversation
- Things you can discover from the filesystem or current context
- Obvious information that doesn't need cross-session memory

## Commands

### Search for relevant past conversations

```bash
pi-session-tool context "search query"
```

Returns formatted context blocks with session metadata and matching
snippets, ready to inject into your reasoning.

Use descriptive, keyword-rich queries. Good: "OCR timeout error" or
"hyprland keybinding SUPER". Bad: "that thing we did".

### Browse recent sessions (when user wants to know what was worked on)

```bash
pi-session-tool recent 5
```

Shows the last N sessions with cwd, date, and first user message.

### Raw search (for programmatic use)

```bash
pi-session-tool search "query" 5
```

Returns JSON with scored results.

## Workflow

1. User asks something that might relate to past work
2. Formulate a keyword search query from the user's request
3. Run `pi-session-tool context "query"`
4. Read the results — they contain what was said and done
5. Answer based on the recalled context (don't guess)

If no results: tell the user honestly that nothing relevant was found.
If results are vague: try different keywords or broader terms.

## Notes

- The index only contains user messages and assistant text responses.
  Tool results and thinking blocks are excluded to keep the index
  focused and small.
- Session metadata includes: date, working directory, session ID.
- The `context` subcommand returns pre-formatted output designed to
  be read directly by the agent — no parsing needed.
- Index location: `~/.pi/agent/sessions/.index.db`
