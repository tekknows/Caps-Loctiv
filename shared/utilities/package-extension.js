const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const os = require("node:os");

const root = path.resolve(__dirname, "..", "..");
const source = path.join(root, "extension");
const output = path.join(root, "dist");
const environment = process.argv[2] || process.env.LOCTIV_EXTENSION_ENV || "production";

if (!["development", "production"].includes(environment)) {
  throw new Error("Choose an extension environment: development or production.");
}

const supabaseUrl = process.env.LOCTIV_SUPABASE_URL;
const supabaseAnonKey = process.env.LOCTIV_SUPABASE_ANON_KEY;
if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error("Set LOCTIV_SUPABASE_URL and LOCTIV_SUPABASE_ANON_KEY before packaging.");
}

const parsedUrl = new URL(supabaseUrl);
if (parsedUrl.protocol !== "https:" && !(environment === "development" && ["localhost", "127.0.0.1"].includes(parsedUrl.hostname))) {
  throw new Error("The Supabase URL must use HTTPS (development builds may use localhost).");
}
if (parsedUrl.username || parsedUrl.password) {
  throw new Error("The Supabase URL must not contain credentials.");
}

function isPublishableKey(key) {
  if (key.startsWith("sb_secret_")) return false;
  if (key.startsWith("sb_publishable_")) return true;
  const [header, payload, signature] = key.split(".");
  if (!header || !payload || !signature) return false;
  try {
    const claims = JSON.parse(Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    return claims.role === "anon";
  } catch {
    return false;
  }
}

if (!isPublishableKey(supabaseAnonKey)) {
  throw new Error("LOCTIV_SUPABASE_ANON_KEY must be a Supabase publishable key or an anon-role JWT; service-role keys are not allowed.");
}

const archive = path.join(output, `loctiv-extension-${environment}.zip`);
fs.mkdirSync(output, { recursive: true });
const stage = fs.mkdtempSync(path.join(os.tmpdir(), "loctiv-extension-"));
const config = {
  supabaseUrl: parsedUrl.href.replace(/\/+$/, ""),
  supabaseAnonKey,
  environment,
  localDemoMode: environment === "development" && process.env.LOCTIV_LOCAL_DEMO_MODE === "true"
};

function copyExtensionFiles(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (environment === "production" && entry.name === "demo-admin-bridge.js") continue;
    const sourcePath = path.join(from, entry.name);
    const targetPath = path.join(to, entry.name);
    if (entry.isDirectory()) copyExtensionFiles(sourcePath, targetPath);
    else fs.copyFileSync(sourcePath, targetPath);
  }
}

try {
  copyExtensionFiles(source, stage);
  const stagedBackgroundPath = path.join(stage, "background.js");
  const stagedBackground = fs.readFileSync(stagedBackgroundPath, "utf8");
  const configAssignment = `globalThis.LOCTIV_CONFIG = Object.freeze(${JSON.stringify(config)});\n`;
  const sourceConfigStart = stagedBackground.indexOf("globalThis.LOCTIV_CONFIG ||= Object.freeze({");
  const sourceConfigEnd = stagedBackground.indexOf("\n});", sourceConfigStart);
  if (sourceConfigStart !== 0 || sourceConfigEnd < 0) {
    throw new Error("The extension worker is missing the source configuration fallback.");
  }
  const sourceConfigAssignment = stagedBackground.slice(sourceConfigStart, sourceConfigEnd + 4);
  fs.writeFileSync(
    stagedBackgroundPath,
    stagedBackground.replace(sourceConfigAssignment, configAssignment.trimEnd()),
    "utf8"
  );
  fs.writeFileSync(
    path.join(stage, "config.js"),
    configAssignment,
    "utf8"
  );
  if (environment === "production") {
    const manifestPath = path.join(stage, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    delete manifest.content_scripts;
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  }

  if (fs.existsSync(archive)) fs.unlinkSync(archive);
  if (process.platform === "win32") {
    const script = [
      "$ErrorActionPreference = 'Stop'",
      `$source = '${stage.replace(/'/g, "''")}'`,
      `$output = '${archive.replace(/'/g, "''")}'`,
      "Compress-Archive -Path (Join-Path $source '*') -DestinationPath $output -Force"
    ].join("; ");
    cp.execFileSync("powershell.exe", ["-NoProfile", "-Command", script], { stdio: "inherit" });
  } else {
    cp.execFileSync("zip", ["-qr", archive, "."], { cwd: stage, stdio: "inherit" });
  }
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}

console.log(`Extension package created: ${archive}`);
