const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");

const root = path.resolve(__dirname, "..", "..");
const source = path.join(root, "extension");
const output = path.join(root, "dist");
const archive = path.join(output, "loctiv-extension.zip");

fs.mkdirSync(output, { recursive: true });

if (process.platform === "win32") {
  const script = [
    "$ErrorActionPreference = 'Stop'",
    `$source = '${source.replace(/'/g, "''")}'`,
    `$output = '${archive.replace(/'/g, "''")}'`,
    "if (Test-Path $output) { Remove-Item $output -Force }",
    "Compress-Archive -Path (Join-Path $source '*') -DestinationPath $output"
  ].join("; ");
  cp.execFileSync("powershell.exe", ["-NoProfile", "-Command", script], { stdio: "inherit" });
} else {
  cp.execFileSync("zip", ["-qr", archive, "."], { cwd: source, stdio: "inherit" });
}

console.log(`Extension package created: ${archive}`);
