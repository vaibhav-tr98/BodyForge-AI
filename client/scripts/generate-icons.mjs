import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientDir = path.resolve(__dirname, "..");
const masterPngPath = path.join(
  clientDir,
  "assets",
  "branding",
  "bodyforge-app-icon-master.png"
);
const pythonGeneratorPath = path.join(__dirname, "generate-icons.py");

function validateMasterPngExists() {
  if (!fs.existsSync(masterPngPath)) {
    throw new Error(
      `Approved master brand icon not found at: ${masterPngPath}`
    );
  }
  const buf = fs.readFileSync(masterPngPath);
  const pngSignature = "89504e470d0a1a0a";
  if (buf.length < 29 || buf.subarray(0, 8).toString("hex") !== pngSignature) {
    throw new Error(`Invalid PNG file at: ${masterPngPath}`);
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width !== height || width < 1024) {
    throw new Error(
      `Master brand icon must be square and >= 1024x1024, got ${width}x${height}`
    );
  }
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function findPythonExecutable() {
  const candidates = process.platform === "win32" ? ["python", "py"] : ["python3", "python"];
  for (const cmd of candidates) {
    const probe = spawnSync(cmd, ["-c", "import PIL; print(PIL.__version__)"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (probe.status === 0) {
      return cmd;
    }
  }
  throw new Error(
    "Python with Pillow (PIL) is required to run icons:generate. Install Python 3 and Pillow (`pip install pillow`)."
  );
}

function main() {
  const beforeSha = validateMasterPngExists();
  const pythonCmd = findPythonExecutable();

  const result = spawnSync(pythonCmd, [pythonGeneratorPath], {
    cwd: clientDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || "").trim();
    throw new Error(
      `Icon generation failed with exit code ${result.status}${detail ? `: ${detail}` : ""}`
    );
  }

  const afterSha = validateMasterPngExists();
  if (afterSha !== beforeSha) {
    throw new Error("Master brand icon checksum changed unexpectedly after generation.");
  }

  process.stdout.write(result.stdout);
}

try {
  main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[icons:generate] ${message}`);
  process.exit(1);
}
