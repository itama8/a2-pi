import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";

function StringEnum<T extends readonly string[]>(values: T, options?: { description?: string; default?: T[number] }) {
  return Type.Unsafe<T[number]>({
    type: "string",
    enum: values,
    ...(options?.description ? { description: options.description } : {}),
    ...(options?.default ? { default: options.default } : {}),
  });
}
import { WebCard, renderFallbackText } from "./card.ts";
import { ensureTvly, runCommand, runTvlyJson } from "./tvly.ts";
import type {
  SourceResult,
  TavilyExtractResponse,
  TavilySearchResponse,
  WebDetails,
  WebMode,
} from "./types.ts";

const WebParams = Type.Object({
  mode: StringEnum(["search", "fetch", "crawl", "map", "research"] as const, {
    description: "Operation to run: search, fetch, crawl, map, or research.",
  }),
  query: Type.Optional(Type.String({ description: "Search or research query." })),
  url: Type.Optional(Type.String({ description: "Single URL/site for crawl or map." })),
  urls: Type.Optional(Type.Array(Type.String(), { description: "URLs to fetch/extract." })),
  maxResults: Type.Optional(Type.Number({ description: "Search result count, 1-20. Default 5." })),
  fetchContent: Type.Optional(Type.Boolean({ description: "For search mode, extract full content from top result pages. Default true." })),
  maxFetch: Type.Optional(Type.Number({ description: "For search mode, number of top pages to extract. Default min(maxResults, 5)." })),
  searchDepth: Type.Optional(StringEnum(["ultra-fast", "fast", "basic", "advanced"] as const)),
  extractDepth: Type.Optional(StringEnum(["basic", "advanced"] as const)),
  timeRange: Type.Optional(StringEnum(["day", "week", "month", "year"] as const)),
  topic: Type.Optional(StringEnum(["general", "news", "finance"] as const)),
  includeDomains: Type.Optional(Type.Array(Type.String())),
  excludeDomains: Type.Optional(Type.Array(Type.String())),
  maxDepth: Type.Optional(Type.Number({ description: "Map/crawl maximum depth, 1-5." })),
  limit: Type.Optional(Type.Number({ description: "Map/crawl total URL/page limit." })),
  instructions: Type.Optional(Type.String({ description: "Natural-language guidance for map/crawl semantic focus." })),
  chunksPerSource: Type.Optional(Type.Number({ description: "Chunks per page/source when instructions/query are used." })),
  researchModel: Type.Optional(StringEnum(["mini", "pro", "auto"] as const)),
});

type WebParamsType = {
  mode: WebMode;
  query?: string;
  url?: string;
  urls?: string[];
  maxResults?: number;
  fetchContent?: boolean;
  maxFetch?: number;
  searchDepth?: "ultra-fast" | "fast" | "basic" | "advanced";
  extractDepth?: "basic" | "advanced";
  timeRange?: "day" | "week" | "month" | "year";
  topic?: "general" | "news" | "finance";
  includeDomains?: string[];
  excludeDomains?: string[];
  maxDepth?: number;
  limit?: number;
  instructions?: string;
  chunksPerSource?: number;
  researchModel?: "mini" | "pro" | "auto";
};

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function textPart(text: string) {
  return { type: "text" as const, text };
}

function clean(value: string | undefined, maxChars = 1000): string {
  if (!value) return "";
  const normalized = value.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return normalized.length > maxChars ? normalized.slice(0, maxChars - 1) + "…" : normalized;
}

function host(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}

function snapshot(details: WebDetails): WebDetails {
  return {
    ...details,
    progress: details.progress ? { ...details.progress } : undefined,
    pages: details.pages.map((p) => ({ ...p })),
    sources: details.sources.map((s) => ({ ...s })),
    log: [...details.log],
  };
}

function summaryText(details: WebDetails): string {
  if (details.status === "error") return `web(${details.mode}) failed: ${details.error ?? "unknown error"}`;
  if (details.status === "done") return formatForModel(details);
  const progress = details.progress ? ` (${details.progress.done}/${details.progress.total})` : "";
  return `${details.stage}${progress}`;
}

function createProgress(details: WebDetails, onUpdate?: (result: { content: Array<{ type: "text"; text: string }>; details: WebDetails }) => void) {
  const push = () => onUpdate?.({ content: [textPart(summaryText(details))], details: snapshot(details) });
  const timer = setInterval(() => {
    details.tick++;
    push();
  }, 220);
  timer.unref?.();
  return {
    push,
    stop() { clearInterval(timer); },
  };
}

function formatForModel(details: WebDetails): string {
  const header = `web(${details.mode}) complete`;
  if (details.sources.length === 0) {
    return [header, details.resultText ? clean(details.resultText, 12000) : "No sources returned."].filter(Boolean).join("\n\n");
  }

  const lines = [header, "", `Sources fetched: ${details.sources.length}`, ""];
  details.sources.forEach((source, index) => {
    lines.push(`${index + 1}. ${source.title || host(source.url)}`);
    lines.push(`   URL: ${source.url}`);
    if (source.snippet) lines.push(`   Snippet: ${clean(source.snippet, 500)}`);
    if (source.content) lines.push(`   Content preview: ${clean(source.content, 1200)}`);
    lines.push("");
  });
  return lines.join("\n").trim();
}

function baseDetails(mode: WebMode, params: WebParamsType): WebDetails {
  return {
    mode,
    status: "running",
    stage: "Starting tvly…",
    query: params.query,
    url: params.url,
    tick: 0,
    pages: [],
    sources: [],
    log: [],
  };
}

function addOptionalArg(args: string[], name: string, value: string | number | undefined) {
  if (value !== undefined && value !== "") args.push(name, String(value));
}

function addCsvArg(args: string[], name: string, values: string[] | undefined) {
  const filtered = values?.map((v) => v.trim()).filter(Boolean) ?? [];
  if (filtered.length > 0) args.push(name, filtered.join(","));
}

async function runSearch(params: WebParamsType, details: WebDetails, progress: ReturnType<typeof createProgress>, signal?: AbortSignal) {
  if (!params.query?.trim()) throw new Error("query is required for search mode");
  const maxResults = clampInt(params.maxResults, 5, 1, 20);
  const fetchContent = params.fetchContent !== false;
  const maxFetch = fetchContent ? clampInt(params.maxFetch, Math.min(maxResults, 5), 1, Math.min(maxResults, 10)) : 0;

  details.stage = "Searching the web";
  progress.push();

  const args = ["search", params.query, "--json", "--max-results", String(maxResults), "--depth", params.searchDepth ?? "basic"];
  addOptionalArg(args, "--time-range", params.timeRange);
  addOptionalArg(args, "--topic", params.topic);
  addCsvArg(args, "--include-domains", params.includeDomains);
  addCsvArg(args, "--exclude-domains", params.excludeDomains);

  const search = await runTvlyJson<TavilySearchResponse>(args, { signal });
  const results = (search.results ?? []).filter((r) => r.url);
  details.sources = results.map((r) => ({
    url: r.url!,
    title: r.title,
    snippet: r.content,
    content: r.raw_content ?? undefined,
    score: r.score,
  }));

  if (!fetchContent || maxFetch === 0 || results.length === 0) return;

  details.stage = "Fetching result pages";
  details.pages = results.slice(0, maxFetch).map((r) => ({ url: r.url!, title: r.title, status: "pending", preview: r.content }));
  details.progress = { done: 0, total: details.pages.length };
  progress.push();

  let next = 0;
  const concurrency = Math.min(3, details.pages.length);
  const workers = Array.from({ length: concurrency }, async () => {
    while (next < details.pages.length) {
      const index = next++;
      const page = details.pages[index];
      page.status = "active";
      progress.push();
      try {
        const extracted = await runTvlyJson<TavilyExtractResponse>([
          "extract", page.url, "--json", "--format", "markdown", "--extract-depth", params.extractDepth ?? "basic",
        ], { signal });
        const item = extracted.results?.find((r) => r.url === page.url) ?? extracted.results?.[0];
        const raw = item?.raw_content || item?.content || "";
        page.status = "done";
        page.title = item?.title || page.title;
        page.preview = clean(raw, 500);
        const source = details.sources.find((s) => s.url === page.url);
        if (source) {
          source.title = item?.title || source.title;
          source.content = raw || source.content || source.snippet;
        }
      } catch (err) {
        page.status = "failed";
        page.error = err instanceof Error ? err.message : String(err);
      } finally {
        if (details.progress) details.progress.done++;
        progress.push();
      }
    }
  });
  await Promise.all(workers);
}

async function runFetch(params: WebParamsType, details: WebDetails, progress: ReturnType<typeof createProgress>, signal?: AbortSignal) {
  const urls = [...(params.urls ?? []), ...(params.url ? [params.url] : [])].map((u) => u.trim()).filter(Boolean);
  if (urls.length === 0) throw new Error("url or urls is required for fetch mode");
  if (urls.length > 20) throw new Error("fetch mode accepts at most 20 URLs per call");

  details.stage = `Fetching ${urls.length} page${urls.length === 1 ? "" : "s"}`;
  details.pages = urls.map((url) => ({ url, title: host(url), status: "active" as const }));
  details.progress = { done: 0, total: urls.length };
  progress.push();

  const data = await runTvlyJson<TavilyExtractResponse>([
    "extract", ...urls, "--json", "--format", "markdown", "--extract-depth", params.extractDepth ?? "basic",
  ], { signal });

  const failed = new Map((data.failed_results ?? []).map((f) => [f.url, f.error ?? "Extraction failed"]));
  for (const page of details.pages) {
    const item = data.results?.find((r) => r.url === page.url);
    if (item) {
      page.status = "done";
      page.title = item.title || page.title;
      page.preview = clean(item.raw_content || item.content, 500);
      details.sources.push({ url: page.url, title: page.title, content: item.raw_content || item.content });
    } else {
      page.status = "failed";
      page.error = failed.get(page.url) ?? "No content returned";
    }
    if (details.progress) details.progress.done++;
  }
}

async function runMap(params: WebParamsType, details: WebDetails, progress: ReturnType<typeof createProgress>, signal?: AbortSignal) {
  if (!params.url?.trim()) throw new Error("url is required for map mode");
  details.stage = `Mapping ${host(params.url)}`;
  progress.push();
  const args = ["map", params.url, "--json"];
  addOptionalArg(args, "--max-depth", clampInt(params.maxDepth, 1, 1, 5));
  addOptionalArg(args, "--limit", clampInt(params.limit, 50, 1, 1000));
  addOptionalArg(args, "--instructions", params.instructions);
  const data = await runTvlyJson<{ results?: string[] }>(args, { signal });
  details.sources = (data.results ?? []).map((url) => ({ url, title: host(url), snippet: "Discovered URL" }));
}

async function runCrawl(params: WebParamsType, details: WebDetails, progress: ReturnType<typeof createProgress>, signal?: AbortSignal) {
  if (!params.url?.trim()) throw new Error("url is required for crawl mode");
  details.stage = `Crawling ${host(params.url)}`;
  progress.push();
  const args = ["crawl", params.url, "--json"];
  addOptionalArg(args, "--max-depth", clampInt(params.maxDepth, 1, 1, 5));
  addOptionalArg(args, "--limit", clampInt(params.limit, 20, 1, 200));
  addOptionalArg(args, "--instructions", params.instructions);
  if (params.instructions) addOptionalArg(args, "--chunks-per-source", clampInt(params.chunksPerSource, 3, 1, 5));
  addOptionalArg(args, "--extract-depth", params.extractDepth ?? "basic");
  const data = await runTvlyJson<{ results?: Array<{ url?: string; title?: string; raw_content?: string; content?: string }> }>(args, { signal });
  details.sources = (data.results ?? []).flatMap((item) => item.url ? [{
    url: item.url,
    title: item.title || host(item.url),
    content: item.raw_content || item.content,
  }] : []);
}

async function runResearch(params: WebParamsType, details: WebDetails, progress: ReturnType<typeof createProgress>, signal?: AbortSignal) {
  if (!params.query?.trim()) throw new Error("query is required for research mode");
  details.stage = "Planning research";
  progress.push();

  const reportLines: string[] = [];
  const progressLine = /^(\s*(Planning|WebSearch|Generating|Reading|Analyzing|Searching|Extracting):|\s*Found \d+ sources)/i;
  const args = ["research", params.query, "--stream", "--model", params.researchModel ?? "auto"];
  await runCommand("tvly", args, {
    signal,
    onLine(line, stream) {
      if (stream === "stderr") {
        details.log.push(line);
        if (details.log.length > 20) details.log.shift();
        progress.push();
        return;
      }
      if (progressLine.test(line)) {
        const trimmed = line.trim();
        details.stage = trimmed.replace(/:.*/, "") || details.stage;
        details.log.push(trimmed);
        if (details.log.length > 20) details.log.shift();
      } else {
        reportLines.push(line);
        const preview = reportLines.slice(-8).join("\n").trim();
        if (preview) {
          details.log = preview.split(/\r?\n/).slice(-8);
        }
        details.stage = "Writing research report";
      }
      progress.push();
    },
  });
  details.resultText = reportLines.join("\n").trim();
}

export default function webWithTvly(pi: ExtensionAPI) {
  pi.registerTool({
    name: "web",
    label: "Web with tvly",
    description: "Beautiful Tavily CLI-powered web search, fetch/extract, crawl, map, and deep research. Shows live progress and final fetched source previews.",
    promptSnippet: "Search, fetch, crawl, map websites, or run cited deep research through Tavily CLI with a live progress card.",
    promptGuidelines: [
      "Use web with mode=search when the user asks to search/find/look up current web information; keep fetchContent=true when source content matters.",
      "Use web with mode=fetch when the user provides URLs and wants their page contents.",
      "Use web with mode=map to discover URLs on a site before choosing pages to fetch.",
      "Use web with mode=crawl when the user needs many pages from a site or docs section.",
      "Use web with mode=research for comprehensive comparisons, market reports, literature-style reviews, or multi-source synthesis.",
    ],
    parameters: WebParams,

    async execute(_toolCallId, params: WebParamsType, signal, onUpdate) {
      const details = baseDetails(params.mode, params);
      const progress = createProgress(details, onUpdate as Parameters<typeof createProgress>[1]);
      try {
        await ensureTvly(signal);
        switch (params.mode) {
          case "search": await runSearch(params, details, progress, signal); break;
          case "fetch": await runFetch(params, details, progress, signal); break;
          case "map": await runMap(params, details, progress, signal); break;
          case "crawl": await runCrawl(params, details, progress, signal); break;
          case "research": await runResearch(params, details, progress, signal); break;
        }
        details.status = "done";
        details.stage = params.mode === "research" ? "Research complete" : "Sources ready";
        progress.push();
        return { content: [textPart(formatForModel(details))], details: snapshot(details) };
      } catch (err) {
        details.status = "error";
        details.stage = "tvly failed";
        details.error = err instanceof Error ? err.message : String(err);
        progress.push();
        throw err;
      } finally {
        progress.stop();
      }
    },

    renderCall(args: WebParamsType, theme) {
      const target = args.query ?? args.url ?? args.urls?.[0] ?? "";
      const label = theme.fg("toolTitle", theme.bold("web ")) + theme.fg("accent", args.mode ?? "search");
      return new Text(label + (target ? " " + theme.fg("dim", `“${String(target).slice(0, 80)}”`) : ""), 0, 0);
    },

    renderResult(result, { expanded, isPartial }, theme, _context) {
      const details = result.details as WebDetails | undefined;
      if (!details) return new Text(renderFallbackText(result), 0, 0);
      return new WebCard(details, theme, isPartial, expanded);
    },
  });
}
