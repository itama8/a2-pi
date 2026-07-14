import { spawn } from "node:child_process";

export interface TvlyRunOptions {
  signal?: AbortSignal;
  onLine?: (line: string, stream: "stdout" | "stderr") => void;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function ensureTvly(signal?: AbortSignal): Promise<void> {
  await runCommand("tvly", ["--version"], { signal });
}

export async function runTvlyJson<T = unknown>(args: string[], options: TvlyRunOptions = {}): Promise<T> {
  const result = await runCommand("tvly", args, options);
  const text = result.stdout.trim();
  if (!text) throw new Error(`tvly ${args.join(" ")} returned no JSON output`);
  try {
    return JSON.parse(text) as T;
  } catch (err) {
    const preview = text.slice(0, 1000);
    throw new Error(`Failed to parse tvly JSON output: ${errorMessage(err)}\n\nOutput preview:\n${preview}`);
  }
}

export function runCommand(command: string, args: string[], options: TvlyRunOptions = {}): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });

    let stdout = "";
    let stderr = "";
    let stdoutLineBuffer = "";
    let stderrLineBuffer = "";
    let settled = false;

    const abort = () => {
      if (settled) return;
      child.kill("SIGTERM");
      setTimeout(() => {
        if (!settled) child.kill("SIGKILL");
      }, 1000).unref?.();
    };

    if (options.signal) {
      if (options.signal.aborted) abort();
      else options.signal.addEventListener("abort", abort, { once: true });
    }

    const handleChunk = (chunk: Buffer, stream: "stdout" | "stderr") => {
      const text = chunk.toString("utf8");
      if (stream === "stdout") stdout += text;
      else stderr += text;

      let buffer = stream === "stdout" ? stdoutLineBuffer : stderrLineBuffer;
      buffer += text;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      if (stream === "stdout") stdoutLineBuffer = buffer;
      else stderrLineBuffer = buffer;

      for (const line of lines) options.onLine?.(line, stream);
    };

    child.stdout?.on("data", (chunk) => handleChunk(chunk, "stdout"));
    child.stderr?.on("data", (chunk) => handleChunk(chunk, "stderr"));

    child.on("error", (err) => {
      settled = true;
      if (options.signal) options.signal.removeEventListener("abort", abort);
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        reject(new Error("tvly CLI not found. Install with: curl -fsSL https://cli.tavily.com/install.sh | bash && tvly login"));
      } else {
        reject(err);
      }
    });

    child.on("close", (code) => {
      settled = true;
      if (options.signal) options.signal.removeEventListener("abort", abort);
      if (stdoutLineBuffer) options.onLine?.(stdoutLineBuffer, "stdout");
      if (stderrLineBuffer) options.onLine?.(stderrLineBuffer, "stderr");

      if (options.signal?.aborted) {
        reject(new Error("tvly command cancelled"));
        return;
      }
      if (code !== 0) {
        reject(new Error(`tvly ${args.join(" ")} failed with exit code ${code ?? "unknown"}: ${stderr || stdout}`));
        return;
      }
      resolve({ stdout, stderr, code: code ?? 0 });
    });
  });
}
