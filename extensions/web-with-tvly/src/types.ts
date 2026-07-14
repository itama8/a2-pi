export type WebMode = "search" | "fetch" | "crawl" | "map" | "research";
export type WebStatus = "running" | "done" | "error";
export type PageStatus = "pending" | "active" | "done" | "failed";

export interface PageState {
  url: string;
  title?: string;
  status: PageStatus;
  preview?: string;
  error?: string;
}

export interface SourceResult {
  url: string;
  title?: string;
  snippet?: string;
  content?: string;
  score?: number;
}

export interface ProgressState {
  done: number;
  total: number;
}

export interface WebDetails {
  mode: WebMode;
  status: WebStatus;
  stage: string;
  query?: string;
  url?: string;
  tick: number;
  progress?: ProgressState;
  pages: PageState[];
  sources: SourceResult[];
  log: string[];
  resultText?: string;
  error?: string;
}

export interface TavilySearchResult {
  url?: string;
  title?: string;
  content?: string;
  score?: number;
  raw_content?: string | null;
}

export interface TavilySearchResponse {
  query?: string;
  answer?: string | null;
  results?: TavilySearchResult[];
  response_time?: number;
  request_id?: string;
}

export interface TavilyExtractResult {
  url?: string;
  title?: string;
  raw_content?: string;
  content?: string;
  images?: unknown[];
}

export interface TavilyExtractResponse {
  results?: TavilyExtractResult[];
  failed_results?: Array<{ url?: string; error?: string }>;
  response_time?: number;
  request_id?: string;
}
