// Shared helpers for the video pipeline: paths, .env loading, finding FFmpeg, running processes.
import { spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const GRAPHICS_DIR = path.join(ROOT, "graphics");
export const HYPERFRAMES = "hyperframes@0.9.52"; // keep in step with graphics/package.json

// Load .env from the project root (Node 22+ built-in). Missing file is fine.
export function loadEnv() {
  const envPath = path.join(ROOT, ".env");
  if (existsSync(envPath)) process.loadEnvFile(envPath);
}

export const r = (...p) => path.resolve(ROOT, ...p);

export function die(msg) {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=");
      if (v !== undefined) out[k] = v;
      else if (argv[i + 1] && !argv[i + 1].startsWith("--")) out[k] = argv[++i];
      else out[k] = true;
    } else out._.push(a);
  }
  return out;
}

export async function readJson(file) {
  const text = (await readFile(file, "utf8")).replace(/^﻿/, ""); // Notepad/PowerShell may add a BOM
  try {
    return JSON.parse(text);
  } catch (e) {
    die(`${path.relative(ROOT, file)} is not valid JSON: ${e.message}\n  Tip: check for a missing comma or quote.`);
  }
}

// Find ffmpeg/ffprobe: env override → PATH → WinGet install folder (PATH changes need a new shell).
const binCache = {};
export function findBin(name) {
  if (binCache[name]) return binCache[name];
  const envKey = `${name.toUpperCase()}_PATH`;
  if (process.env[envKey] && existsSync(process.env[envKey])) return (binCache[name] = process.env[envKey]);

  const exe = process.platform === "win32" ? `${name}.exe` : name;
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    const p = path.join(dir, exe);
    if (dir && existsSync(p)) return (binCache[name] = p);
  }
  if (process.platform === "win32" && process.env.LOCALAPPDATA) {
    const pk = path.join(process.env.LOCALAPPDATA, "Microsoft", "WinGet", "Packages");
    if (existsSync(pk)) {
      for (const d of readdirSync(pk).filter((d) => d.startsWith("Gyan.FFmpeg"))) {
        for (const sub of readdirSync(path.join(pk, d))) {
          const p = path.join(pk, d, sub, "bin", exe);
          if (existsSync(p)) return (binCache[name] = p);
        }
      }
    }
  }
  return null;
}

export function requireBin(name) {
  const p = findBin(name);
  if (!p) die(`${name} not found. Install it (see README step 2) or set ${name.toUpperCase()}_PATH in .env.`);
  return p;
}

// Run npx without a shell: on Windows call npm's npx-cli.js with this same node.exe.
export function npxCommand() {
  if (process.platform !== "win32") return { cmd: "npx", pre: [] };
  const cli = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npx-cli.js");
  if (!existsSync(cli)) die(`Could not find npx at ${cli}. Reinstall Node.js.`);
  return { cmd: process.execPath, pre: [cli] };
}

export function runNpx(args, opts) {
  const { cmd, pre } = npxCommand();
  return run(cmd, [...pre, ...args], opts);
}

// Run a process, streaming its output.
export function run(cmd, args, { cwd = ROOT, quiet = false } = {}) {
  // Make sure child tools (Hyperframes) can see FFmpeg even if PATH hasn't refreshed since install.
  const env = { ...process.env };
  const ff = findBin("ffmpeg");
  if (ff) {
    const key = Object.keys(env).find((k) => k.toUpperCase() === "PATH") || "PATH";
    env[key] = path.dirname(ff) + path.delimiter + (env[key] || "");
  }
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      env,
      stdio: quiet ? ["ignore", "pipe", "pipe"] : "inherit",
      windowsHide: true,
    });
    let err = "";
    if (quiet) child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`${path.basename(cmd)} exited with code ${code}\n${err.slice(-3000)}`)),
    );
  });
}

export function capture(cmd, args, { cwd = ROOT } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, windowsHide: true });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(err || `exit ${code}`))));
  });
}

export async function probe(file) {
  const out = await capture(requireBin("ffprobe"), [
    "-v", "error", "-print_format", "json", "-show_format", "-show_streams", file,
  ]);
  const j = JSON.parse(out);
  const v = j.streams.find((s) => s.codec_type === "video");
  return {
    duration: Number(j.format.duration),
    hasAudio: j.streams.some((s) => s.codec_type === "audio"),
    width: v?.width,
    height: v?.height,
  };
}

export function fileExists(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

export function slugify(s) {
  return String(s).toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 60) || "video";
}
