# web-with-tvly

A beautiful Pi extension that wraps the Tavily CLI (`tvly`) with a live, custom tool card.

It brings the functionality of the Tavily skills — search, extract/fetch, map, crawl, and research — into a single Pi tool named `web`, with a progress UI inspired by `pi-web-access`.

## Features

- Live progress card while `tvly` runs
- Animated progress bar / spinner
- Shows pages being searched or fetched
- Shows truncated previews as source data arrives
- Final tool card lists all fetched sources with content previews
- Supports:
  - `search`
  - `fetch`
  - `map`
  - `crawl`
  - `research`

## Prerequisites

Install and authenticate the Tavily CLI:

```bash
curl -fsSL https://cli.tavily.com/install.sh | bash
 tvly login
```

Or set `TAVILY_API_KEY` in your environment.

Check:

```bash
tvly --status
```

## Install in Pi

From this repo:

```bash
pi -e ./src/index.ts
```

As a package, add it through Pi package config or install from a git/npm source once published.

## Tool examples

```typescript
// Search and fetch page contents
web({ mode: "search", query: "TypeScript 2026 best practices", maxResults: 6, fetchContent: true })

// Fetch URLs
web({ mode: "fetch", urls: ["https://example.com/article"] })

// Map a site
web({ mode: "map", url: "https://docs.example.com", limit: 100 })

// Crawl a docs site
web({ mode: "crawl", url: "https://docs.example.com", maxDepth: 2, limit: 30, instructions: "authentication guides" })

// Deep research
web({ mode: "research", query: "Compare Tavily, Exa, and Perplexity for AI agents", researchModel: "pro" })
```

## Notes

`search` mode intentionally runs a two-stage workflow by default:

1. `tvly search` finds sources.
2. `tvly extract` fetches clean markdown from the top results.

That lets the card show a real progress bar across source fetching and gives the model both URLs and useful content previews.
