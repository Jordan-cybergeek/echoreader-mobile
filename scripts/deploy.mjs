#!/usr/bin/env node
/**
 * Deploy dist/ to Hostinger shared hosting over FTP / explicit FTPS.
 *
 * Credentials are read from .deploy.env (untracked) or the environment:
 *   FTP_HOST   e.g. 194.164.74.165
 *   FTP_USER   e.g. u389523828
 *   FTP_PASS   the hosting account password, or a dedicated FTP account password
 *   FTP_PORT   optional, default 21
 *   FTP_SECURE optional, "false" forces plain FTP (TLS is tried first)
 *   REMOTE_DIR optional, default /domains/echoreadermobile.co.za/public_html
 *
 * Usage:
 *   node scripts/deploy.mjs --dry     list what would be uploaded
 *   node scripts/deploy.mjs           upload
 */

import { Client } from "basic-ftp";
import { readFile, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const DIST = path.join(ROOT, "dist");
const DRY = process.argv.includes("--dry");

const DEFAULTS = {
  FTP_PORT: "21",
  FTP_SECURE: "true",
  REMOTE_DIR: "/domains/echoreadermobile.co.za/public_html",
};

async function loadEnvFile() {
  const file = path.join(ROOT, ".deploy.env");
  if (!existsSync(file)) return {};
  const text = await readFile(file, "utf8");
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

async function collect(dir, base = dir) {
  const entries = await readdir(dir);
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry);
    const info = await stat(full);
    if (info.isDirectory()) {
      files.push(...(await collect(full, base)));
    } else {
      files.push({
        local: full,
        remote: path.posix.join("/", path.relative(base, full).split(path.sep).join("/")),
        size: info.size,
      });
    }
  }
  return files;
}

async function main() {
  if (!existsSync(DIST)) {
    console.error("dist/ not found. Run `bun run build` first.");
    process.exit(1);
  }

  const env = { ...(await loadEnvFile()), ...process.env };
  const config = {
    host: env.FTP_HOST,
    user: env.FTP_USER,
    password: env.FTP_PASS,
    port: Number(env.FTP_PORT || DEFAULTS.FTP_PORT),
    remoteDir: env.REMOTE_DIR || DEFAULTS.REMOTE_DIR,
    forcePlain: String(env.FTP_SECURE ?? DEFAULTS.FTP_SECURE).toLowerCase() === "false",
  };

  const files = await collect(DIST);
  const total = files.reduce((sum, f) => sum + f.size, 0);
  console.log(`Prepared ${files.length} files (${(total / 1024).toFixed(1)} KB) -> ${config.remoteDir}`);

  if (DRY) {
    for (const f of files) console.log(`  ${f.remote}  ${f.size} B`);
    console.log("Dry run only, nothing uploaded.");
    return;
  }

  const missing = ["host", "user", "password"].filter((k) => !config[k]);
  if (missing.length) {
    console.error(
      `Missing FTP credentials: ${missing.join(", ")}.\n` +
        "Create .deploy.env next to package.json with FTP_HOST, FTP_USER and FTP_PASS " +
        "(see scripts/deploy.mjs for the full list). The file is git-ignored."
    );
    process.exit(1);
  }

  const attempts = config.forcePlain ? [false] : [true, false];
  let lastError;

  for (const secure of attempts) {
    const client = new Client(30_000);
    client.ftp.verbose = false;
    try {
      console.log(`Connecting to ${config.host}:${config.port} (${secure ? "explicit FTPS" : "plain FTP"})...`);
      await client.access({
        host: config.host,
        user: config.user,
        password: config.password,
        port: config.port,
        secure,
        secureOptions: { rejectUnauthorized: false },
      });
      await client.ensureDir(config.remoteDir);
      await client.cd(config.remoteDir);

      for (const file of files) {
        const remoteDir = path.posix.dirname(file.remote);
        if (remoteDir !== "/" && remoteDir !== ".") {
          await client.ensureDir(path.posix.join(config.remoteDir, remoteDir));
          await client.cd(path.posix.join(config.remoteDir, remoteDir));
        }
        await client.uploadFrom(file.local, path.posix.basename(file.remote));
        console.log(`  uploaded ${file.remote}`);
      }

      await client.cd(config.remoteDir);
      console.log("Upload complete. Remote listing:");
      for (const item of await client.list()) {
        console.log(`  ${item.isDirectory ? "dir " : "file"} ${item.name}`);
      }
      client.close();
      return;
    } catch (error) {
      lastError = error;
      client.close();
      if (secure) console.warn(`FTPS failed (${error.message}); trying plain FTP...`);
    }
  }

  console.error(`Deploy failed: ${lastError?.message || "unknown error"}`);
  process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
