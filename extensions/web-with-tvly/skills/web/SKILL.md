---
name: web
description: Use the web-with-tvly extension for web search, URL extraction, site mapping, crawling, and deep research with live progress UI. Prefer the `web` tool over raw `tvly` shell commands when available.
---

# Web with tvly

Use the `web` tool for web access powered by the Tavily CLI (`tvly`). It provides a live tool card with searched pages, fetched content previews, and progress.

## Modes

- `mode: "search"` — find web pages for a query. Default path for “search”, “find”, “look up”, “latest”. Keep `fetchContent: true` when source text matters.
- `mode: "fetch"` — extract clean content from specific URLs.
- `mode: "map"` — discover URLs on a site before choosing which to fetch.
- `mode: "crawl"` — fetch many pages from one site/docs section.
- `mode: "research"` — long-running cited deep research/report synthesis.

## Patterns

```typescript
// Search and fetch source content
web({ mode: "search", query: "React Server Components cache invalidation", maxResults: 6, fetchContent: true })

// Extract specific URLs
web({ mode: "fetch", urls: ["https://example.com/article"] })

// Map site structure
web({ mode: "map", url: "https://docs.example.com", instructions: "authentication API docs", limit: 100 })

// Crawl docs section
web({ mode: "crawl", url: "https://docs.example.com", maxDepth: 2, limit: 30, instructions: "auth and API reference" })

// Deep research
web({ mode: "research", query: "Compare Tavily, Exa, and Perplexity for agentic web search", researchModel: "pro" })
```

## Guidelines

- Use `search` first when you do not know URLs.
- Use `map` before `crawl` for large sites when you need to understand structure.
- Use `crawl` with `instructions` and `chunksPerSource` for docs/site context to avoid context explosion.
- Use `research` for comprehensive comparisons, market analysis, or multi-source synthesis; it takes longer but streams progress.
- The final tool card shows source URLs and truncated content previews; expand the tool card for more content.
