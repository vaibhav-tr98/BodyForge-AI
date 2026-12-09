const fs = require("fs");
const path = require("path");
const Module = require("module");

const workerStart = process.hrtime.bigint();

function loadPatchedSanitize(compiledModulePath) {
  if (compiledModulePath && fs.existsSync(compiledModulePath)) {
    return require(compiledModulePath).sanitize;
  }

  const ts = require(path.resolve(__dirname, "../../node_modules/typescript"));
  const tsPath = path.resolve(__dirname, "logSanitizer.ts");
  const source = fs.readFileSync(tsPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: tsPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      strict: true,
    },
  });

  const compiledModule = new Module(tsPath, module);
  compiledModule.filename = tsPath;
  compiledModule.paths = Module._nodeModulePaths(path.dirname(tsPath));
  compiledModule._compile(outputText, tsPath);
  return compiledModule.exports.sanitize;
}

const size = parseInt(process.argv[2], 10) || 0;
const variant = process.argv[3] || "unterminated-backslashes";
const compiledModulePath = process.argv[4];

const sanitize = loadPatchedSanitize(compiledModulePath);
const afterLoad = process.hrtime.bigint();

const secretMarker = "SecretTailLeakCheck123";
const backslashes = "\\".repeat(size);

const input =
  variant === "terminated-backslashes"
    ? `{"password":"${backslashes}${secretMarker}"}`
    : `{"password":"${backslashes}${secretMarker}`;

const sanitizeStart = process.hrtime.bigint();
const sanitized = sanitize(input);
const sanitizeEnd = process.hrtime.bigint();

const loadMs = Number(afterLoad - workerStart) / 1e6;
const sanitizeMs = Number(sanitizeEnd - sanitizeStart) / 1e6;
const childActiveMs = Number(sanitizeEnd - workerStart) / 1e6;

const expectedOutput =
  variant === "terminated-backslashes"
    ? '{"password":"[REDACTED]"}'
    : '{"password":"[REDACTED]';

const redacted =
  sanitized === expectedOutput &&
  typeof sanitized === "string" &&
  sanitized.includes("[REDACTED]");
const leaked =
  typeof sanitized !== "string" ||
  sanitized.includes(secretMarker) ||
  sanitized.includes("\\");

process.stdout.write(
  JSON.stringify({
    size,
    variant,
    loadMs: Number(loadMs.toFixed(3)),
    sanitizeMs: Number(sanitizeMs.toFixed(3)),
    childActiveMs: Number(childActiveMs.toFixed(3)),
    redacted,
    leaked,
    actualOutput: sanitized,
  })
);
