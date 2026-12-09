import { execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import ts from "typescript";

interface WorkerMetrics {
  size: number;
  variant: string;
  loadMs: number;
  sanitizeMs: number;
  childActiveMs: number;
  redacted: boolean;
  leaked: boolean;
  actualOutput: string;
}

interface ChildRunResult {
  timedOut: boolean;
  error: Error | null;
  totalWallMs: number;
  startupAndLoadMs: number;
  metrics: WorkerMetrics | null;
  stderr: string;
}

const runIsolatedWorker = (
  workerPath: string,
  size: number,
  variant: string,
  compiledModulePath: string,
  timeoutMs: number
): Promise<ChildRunResult> => {
  return new Promise((resolve) => {
    const start = process.hrtime.bigint();
    let settled = false;

    const child = execFile(
      process.execPath,
      [workerPath, String(size), variant, compiledModulePath],
      { cwd: path.dirname(workerPath) },
      (error, stdout, stderr) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        const totalWallMs = Number(process.hrtime.bigint() - start) / 1e6;

        let metrics: WorkerMetrics | null = null;
        try {
          metrics = JSON.parse(stdout.trim()) as WorkerMetrics;
        } catch {
          metrics = null;
        }

        const sanitizeMs = metrics?.sanitizeMs ?? 0;
        resolve({
          timedOut: false,
          error: error ?? null,
          totalWallMs: Number(totalWallMs.toFixed(3)),
          startupAndLoadMs: Number(Math.max(0, totalWallMs - sanitizeMs).toFixed(3)),
          metrics,
          stderr: stderr.trim(),
        });
      }
    );

    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      child.kill("SIGKILL");
      const totalWallMs = Number(process.hrtime.bigint() - start) / 1e6;
      resolve({
        timedOut: true,
        error: new Error(`Hard timeout exceeded (${timeoutMs} ms)`),
        totalWallMs: Number(totalWallMs.toFixed(3)),
        startupAndLoadMs: Number(totalWallMs.toFixed(3)),
        metrics: null,
        stderr: "",
      });
    }, timeoutMs);
  });
};

describe("logSanitizer C1 ReDoS isolation tests against patched sanitize()", () => {
  const sizes = [128, 256, 512, 1024, 2048, 4096, 8192];
  const variants = ["unterminated-backslashes", "terminated-backslashes"] as const;
  const hardTimeoutMs = 500;
  const workerPath = path.resolve(__dirname, "..", "redos_worker.js");

  let tempDir = "";
  let compiledModulePath = "";

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "bodyforge-sanitizer-redos-"));
    compiledModulePath = path.join(tempDir, "logSanitizer.js");
    const tsSourcePath = path.resolve(__dirname, "..", "logSanitizer.ts");
    const tsSource = fs.readFileSync(tsSourcePath, "utf8");
    const { outputText } = ts.transpileModule(tsSource, {
      fileName: tsSourcePath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        strict: true,
      },
    });
    fs.writeFileSync(compiledModulePath, outputText, "utf8");
  });

  afterAll(() => {
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test.each(
    sizes.flatMap((size) => variants.map((variant) => ({ size, variant })))
  )(
    "redacts $variant payload with $size backslashes within 500 ms hard timeout",
    async ({ size, variant }) => {
      const result = await runIsolatedWorker(
        workerPath,
        size,
        variant,
        compiledModulePath,
        hardTimeoutMs
      );

      console.log(
        `[ReDoS size=${size} variant=${variant}] totalWallMs=${result.totalWallMs} startupAndLoadMs=${result.startupAndLoadMs} sanitizeMs=${result.metrics?.sanitizeMs ?? "N/A"} redacted=${result.metrics?.redacted} leaked=${result.metrics?.leaked}`
      );

      expect(result.timedOut).toBe(false);
      expect(result.error).toBeNull();
      expect(result.totalWallMs).toBeLessThan(hardTimeoutMs);
      expect(result.metrics).not.toBeNull();
      expect(result.metrics?.redacted).toBe(true);
      expect(result.metrics?.leaked).toBe(false);
    },
    10000
  );
});
