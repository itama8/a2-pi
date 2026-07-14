import type { Component } from "@earendil-works/pi-tui";
import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { Theme } from "@earendil-works/pi-coding-agent";

function keyHint(_keybinding: string, description: string): string {
  return description;
}
import type { SourceResult, WebDetails, WebMode } from "./types.ts";

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠴", "⠦", "⠧", "⠇", "⠏"];

function modeLabel(mode: WebMode): string {
  switch (mode) {
    case "search": return "Web search";
    case "fetch": return "Fetch pages";
    case "crawl": return "Crawl site";
    case "map": return "Map site";
    case "research": return "Deep research";
  }
}

function iconForMode(mode: WebMode): string {
  switch (mode) {
    case "search": return "⌕";
    case "fetch": return "↓";
    case "crawl": return "◇";
    case "map": return "⌘";
    case "research": return "✦";
  }
}

function cleanPreview(value: string | undefined, maxChars = 240): string {
  if (!value) return "";
  const cleaned = value.replace(/\s+/g, " ").trim();
  return cleaned.length > maxChars ? cleaned.slice(0, maxChars - 1) + "…" : cleaned;
}

function hostname(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}

function bar(theme: Theme, width: number, details: WebDetails): string {
  const inner = Math.max(4, Math.min(32, Math.max(4, width - 18)));
  if (details.progress && details.progress.total > 0) {
    const frac = Math.max(0, Math.min(1, details.progress.done / details.progress.total));
    const filled = Math.round(frac * inner);
    const raw = "█".repeat(filled) + "░".repeat(inner - filled);
    const percent = `${Math.round(frac * 100)}%`;
    return `${theme.fg("accent", raw)} ${theme.fg("muted", `${details.progress.done}/${details.progress.total}`)} ${theme.fg("dim", percent)}`;
  }

  const span = Math.max(3, Math.floor(inner / 4));
  const start = details.tick % (inner + span);
  let raw = "";
  for (let i = 0; i < inner; i++) {
    const lit = i >= start - span && i <= start;
    raw += lit ? "█" : "░";
  }
  return theme.fg("accent", raw) + " " + theme.fg("dim", "working…");
}

function line(theme: Theme, width: number, text: string, color: Parameters<Theme["fg"]>[0] = "text"): string {
  return truncateToWidth(theme.fg(color, text), width);
}

function border(theme: Theme, width: number, title?: string): string {
  if (!title) return theme.fg("borderMuted", "─".repeat(Math.max(0, width)));
  const t = ` ${title} `;
  const left = "─".repeat(2);
  const right = "─".repeat(Math.max(0, width - 2 - t.length));
  return truncateToWidth(theme.fg("borderMuted", left) + theme.fg("accent", t) + theme.fg("borderMuted", right), width);
}

function arrayOrEmpty<T>(value: T[] | undefined | null): T[] {
  return Array.isArray(value) ? value : [];
}

function sourceLines(theme: Theme, source: SourceResult, index: number, width: number, expanded: boolean): string[] {
  const lines: string[] = [];
  const title = source.title || hostname(source.url);
  const host = hostname(source.url);
  const score = typeof source.score === "number" ? ` · ${source.score.toFixed(2)}` : "";
  lines.push(truncateToWidth(`  ${theme.fg("accent", `${index + 1}.`)} ${theme.fg("toolTitle", title)} ${theme.fg("dim", `(${host}${score})`)}`, width));
  lines.push(truncateToWidth(`     ${theme.fg("mdLinkUrl", source.url)}`, width));

  const body = cleanPreview(source.content || source.snippet, expanded ? 900 : 180);
  if (body) {
    const wrapped = wrapTextWithAnsi(theme.fg("muted", body), Math.max(20, width - 5)).slice(0, expanded ? 6 : 2);
    for (const row of wrapped) lines.push(truncateToWidth(`     ${row}`, width));
  }
  return lines;
}

export class WebCard implements Component {
  constructor(private details: WebDetails, private theme: Theme, private isPartial: boolean, private expanded: boolean) {}

  invalidate(): void {}

  render(width: number): string[] {
    width = Math.max(1, width);
    const th = this.theme;
    const d = this.details;
    const lines: string[] = [];
    const spinner = this.isPartial ? SPINNER[d.tick % SPINNER.length] : d.status === "done" ? "✓" : d.status === "error" ? "✗" : "•";
    const statusColor = d.status === "error" ? "error" : d.status === "done" ? "success" : "accent";

    lines.push(border(th, width, `${iconForMode(d.mode)} ${modeLabel(d.mode)}`));
    lines.push(truncateToWidth(`  ${th.fg(statusColor, spinner)} ${th.fg("toolTitle", d.stage)}${d.query ? th.fg("dim", ` — ${d.query}`) : ""}`, width));

    if (d.status === "error") {
      lines.push(line(th, width, `  ${d.error ?? "Unknown error"}`, "error"));
      lines.push(border(th, width));
      return lines;
    }

    if (this.isPartial || d.status === "running") return this.renderLive(width, lines);
    return this.renderFinal(width, lines);
  }

  private renderLive(width: number, lines: string[]): string[] {
    const th = this.theme;
    const d = this.details;
    lines.push(truncateToWidth(`  ${bar(th, width - 2, d)}`, width));

    const pages = arrayOrEmpty(d.pages);
    if (pages.length > 0) {
      lines.push("");
      lines.push(line(th, width, "  Sources in flight", "muted"));
      const display = pages.slice(0, 8);
      for (const page of display) {
        const icon = page.status === "done" ? th.fg("success", "✓") : page.status === "failed" ? th.fg("error", "✗") : page.status === "active" ? th.fg("accent", "●") : th.fg("dim", "○");
        const title = page.title || hostname(page.url);
        lines.push(truncateToWidth(`  ${icon} ${th.fg("toolTitle", title)} ${th.fg("dim", hostname(page.url))}`, width));
        const preview = cleanPreview(page.error || page.preview, 150);
        if (preview) lines.push(truncateToWidth(`     ${th.fg(page.error ? "error" : "dim", preview)}`, width));
      }
      if (pages.length > display.length) lines.push(line(th, width, `  … ${pages.length - display.length} more`, "dim"));
    }

    const log = arrayOrEmpty(d.log);
    if (log.length > 0) {
      lines.push("");
      lines.push(line(th, width, "  Stream", "muted"));
      for (const entry of log.slice(-6)) lines.push(truncateToWidth(`  ${th.fg("dim", "│")} ${th.fg("toolOutput", cleanPreview(entry, 180))}`, width));
    }

    lines.push(border(th, width));
    return lines;
  }

  private renderFinal(width: number, lines: string[]): string[] {
    const th = this.theme;
    const d = this.details;

    const sources = arrayOrEmpty(d.sources);
    if (sources.length > 0) {
      lines.push(truncateToWidth(`  ${th.fg("success", "✓")} ${th.fg("muted", `${sources.length} source${sources.length === 1 ? "" : "s"} fetched`)}`, width));
      lines.push("");
      const display = this.expanded ? sources : sources.slice(0, 6);
      display.forEach((source, index) => {
        lines.push(...sourceLines(th, source, index, width, this.expanded));
        if (index < display.length - 1) lines.push("");
      });
      if (!this.expanded && sources.length > display.length) {
        lines.push("");
        lines.push(line(th, width, `  … ${sources.length - display.length} more sources (${keyHint("app.tools.expand", "expand")})`, "dim"));
      } else if (!this.expanded) {
        lines.push("");
        lines.push(line(th, width, `  ${keyHint("app.tools.expand", "show more content")}`, "dim"));
      }
    } else if (d.resultText) {
      lines.push(truncateToWidth(`  ${th.fg("success", "✓")} ${th.fg("muted", "Research report ready")}`, width));
      lines.push("");
      const wrapped = wrapTextWithAnsi(th.fg("toolOutput", cleanPreview(d.resultText, this.expanded ? 3000 : 900)), Math.max(20, width - 4));
      for (const row of wrapped.slice(0, this.expanded ? 24 : 10)) lines.push(truncateToWidth(`  ${row}`, width));
      if (!this.expanded) lines.push(line(th, width, `  ${keyHint("app.tools.expand", "expand report")}`, "dim"));
    } else {
      lines.push(line(th, width, "  No sources returned", "warning"));
    }

    lines.push(border(th, width));
    return lines;
  }
}

export function renderFallbackText(result: unknown): string {
  const maybe = result as { content?: Array<{ type?: string; text?: string }> };
  return maybe.content?.find((part) => part.type === "text")?.text ?? "";
}
