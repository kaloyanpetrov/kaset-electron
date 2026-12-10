'use strict';
// In-app updates from GitHub Releases, for the portable Windows zip.
//
// 1. Ask the GitHub API for the latest release and compare its tag with our version.
// 2. On request, download the release's `Kaset-<version>-win-x64.zip`, check its
//    SHA-256 against the digest GitHub publishes, and unzip it next to the app.
// 3. Hand over to a small PowerShell script that waits for Kaset to quit, copies the
//    new files over the install folder (never touching `data\`), and starts Kaset again.
const { app, net, shell } = require('electron');
const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const REPO = 'kaloyanpetrov/kaset-electron';
const RELEASES_URL = `https://github.com/${REPO}/releases`;
const API_LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
const ASSET_RE = /^Kaset-[\d.]+-win-x64\.zip$/;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

function parseVersion(v) {
  const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  return m ? m.slice(1).map(Number) : null;
}

function isNewer(remote, local) {
  const a = parseVersion(remote);
  const b = parseVersion(local);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

class Updater extends EventEmitter {
  constructor() {
    super();
    this.installDir = path.dirname(process.execPath);
    this.workDir = path.join(app.getPath('userData'), 'updates');
    // Self-install only works for the packaged Windows build; elsewhere we just link to the release.
    this.canInstall = app.isPackaged && process.platform === 'win32';
    this.state = { status: 'idle', current: app.getVersion(), latest: null, notes: '', url: RELEASES_URL, progress: 0, error: null, canInstall: this.canInstall };
    this.release = null;
    this.timer = null;
  }

  _set(patch) {
    this.state = { ...this.state, ...patch };
    this.emit('state', this.state);
  }

  startAutoCheck(delayMs = 10000) {
    clearInterval(this.timer);
    setTimeout(() => this.check().catch(() => {}), delayMs);
    this.timer = setInterval(() => this.check().catch(() => {}), CHECK_EVERY_MS);
  }

  stopAutoCheck() {
    clearInterval(this.timer);
    this.timer = null;
  }

  async check() {
    if (['downloading', 'installing'].includes(this.state.status)) return this.state;
    this._set({ status: 'checking', error: null });
    try {
      const res = await net.fetch(API_LATEST, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'kaset-electron-updater' } });
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      const rel = await res.json();
      const asset = (rel.assets || []).find((a) => ASSET_RE.test(a.name));
      this.release = { tag: rel.tag_name, asset };
      if (isNewer(rel.tag_name, app.getVersion())) {
        this._set({
          status: 'available',
          latest: String(rel.tag_name).replace(/^v/i, ''),
          notes: String(rel.body || '').slice(0, 4000),
          url: rel.html_url || RELEASES_URL,
          canInstall: this.canInstall && !!asset,
        });
      } else {
        this._set({ status: 'upToDate', latest: String(rel.tag_name).replace(/^v/i, '') });
      }
    } catch (err) {
      this._set({ status: 'error', error: `Couldn't check for updates: ${err.message}` });
    }
    return this.state;
  }

  openReleasePage() {
    return shell.openExternal(this.state.url || RELEASES_URL);
  }

  async install() {
    if (this.state.status !== 'available' && this.state.status !== 'error') return this.state;
    if (!this.state.canInstall || !this.release?.asset) {
      await this.openReleasePage();
      return this.state;
    }
    const { asset } = this.release;
    try {
      const dl = new URL(asset.browser_download_url);
      if (dl.protocol !== 'https:' || dl.hostname !== 'github.com' || !dl.pathname.startsWith(`/${REPO}/releases/download/`)) {
        throw new Error('Unexpected download address');
      }
      fs.accessSync(this.installDir, fs.constants.W_OK);
      fs.rmSync(this.workDir, { recursive: true, force: true });
      fs.mkdirSync(this.workDir, { recursive: true });
      const zipFile = path.join(this.workDir, asset.name);
      const staging = path.join(this.workDir, 'new');

      // Download with progress, hashing as we go.
      this._set({ status: 'downloading', progress: 0, error: null });
      const res = await net.fetch(dl.href, { headers: { 'User-Agent': 'kaset-electron-updater' } });
      if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
      const total = Number(res.headers.get('content-length')) || asset.size || 0;
      const hash = crypto.createHash('sha256');
      const out = fs.createWriteStream(zipFile);
      let got = 0;
      let lastPct = -1;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        hash.update(chunk);
        got += chunk.length;
        if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
        const pct = total ? Math.floor((got / total) * 100) : 0;
        if (pct !== lastPct) {
          lastPct = pct;
          this._set({ progress: pct });
        }
      }
      await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
      if (asset.size && got !== asset.size) throw new Error('Download was incomplete');
      const digest = String(asset.digest || '');
      if (!digest.startsWith('sha256:')) throw new Error('GitHub gave no checksum for this download');
      if (digest.slice(7).toLowerCase() !== hash.digest('hex')) throw new Error('Downloaded file failed its integrity check');

      // Unzip with Windows' own tools.
      this._set({ status: 'installing', progress: 100 });
      await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', 'Expand-Archive -LiteralPath $env:KASET_ZIP -DestinationPath $env:KASET_STAGE -Force'], {
        KASET_ZIP: zipFile,
        KASET_STAGE: staging,
      });
      let source = staging;
      if (!fs.existsSync(path.join(source, 'Kaset.exe'))) {
        const sub = fs.readdirSync(staging).map((n) => path.join(staging, n)).find((p) => fs.existsSync(path.join(p, 'Kaset.exe')));
        if (!sub) throw new Error('The update package has no Kaset.exe');
        source = sub;
      }

      // Swap files after we exit, then relaunch.
      const script = path.join(this.workDir, 'apply-update.ps1');
      const logFile = path.join(app.getPath('userData'), 'update-last.log');
      fs.writeFileSync(script, APPLY_SCRIPT, 'utf8');
      const stamp = () => new Date().toISOString();
      fs.writeFileSync(logFile, `${stamp()} updater: starting helper for ${this.state.latest}\nsource=${source}\ntarget=${this.installDir}\npid=${process.pid}\n`);
      // Launch through Start-Process so the helper is a fully independent process:
      // a child of Kaset can be taken down with it when Kaset exits.
      // Start-Process joins arguments with spaces and doesn't quote them, so paths get
      // their own double quotes (inside a PowerShell single-quoted string).
      const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
      const qp = (v) => q(`"${v}"`);
      const launch = `Start-Process -FilePath powershell.exe -WindowStyle Hidden -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',${qp(script)},'-WaitPid',${q(process.pid)},'-Source',${qp(source)},'-Target',${qp(this.installDir)},'-Work',${qp(this.workDir)},'-Log',${qp(logFile)})`;
      await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', launch], {});
      fs.appendFileSync(logFile, `${stamp()} updater: helper launched, quitting\n`);
      setTimeout(() => app.quit(), 600);
    } catch (err) {
      this._set({ status: 'error', error: `Update failed: ${err.message}`, canInstall: this.canInstall && !!this.release?.asset });
    }
    return this.state;
  }
}

function run(cmd, args, env) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true, env: { ...process.env, ...env } });
    let errText = '';
    p.stderr.on('data', (d) => (errText += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(errText.trim().split('\n')[0] || `${cmd} exited with ${code}`))));
  });
}

// Runs hidden after Kaset quits. Only the files that ship in the new build are
// written: each existing one is backed up first and put back if anything fails.
// Nothing else in the folder (the user's own files, `data`) is touched or deleted,
// which matters because the zip has no top-level folder and may be unzipped
// straight into Downloads or Documents.
const APPLY_SCRIPT = `param([int]$WaitPid, [string]$Source, [string]$Target, [string]$Work, [string]$Log)
$ErrorActionPreference = 'Stop'
function Log($m) { try { Add-Content -LiteralPath $Log -Value ((Get-Date -Format o) + ' helper: ' + $m) } catch {} }
$ok = $false
try {
  Log ('started; waiting for pid ' + $WaitPid)
  try { Wait-Process -Id $WaitPid -Timeout 60 -ErrorAction SilentlyContinue } catch {}
  Start-Sleep -Milliseconds 500
  Get-Process -Name Kaset -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($Target) } | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 500
  $backup = Join-Path $Work 'old'
  $done = New-Object System.Collections.Generic.List[string]
  $srcRoot = (Resolve-Path -LiteralPath $Source).Path.TrimEnd('\\') + '\\'
  try {
    foreach ($f in Get-ChildItem -LiteralPath $Source -Recurse -File -Force) {
      $rel = $f.FullName.Substring($srcRoot.Length)
      if ($rel -like 'data\\*') { continue }
      $dest = Join-Path $Target $rel
      if (Test-Path -LiteralPath $dest) {
        $bak = Join-Path $backup $rel
        New-Item -ItemType Directory -Force -Path (Split-Path $bak) | Out-Null
        Copy-Item -LiteralPath $dest -Destination $bak -Force
      }
      # Record before copying, so a copy that fails halfway is rolled back too.
      $done.Add($rel)
      New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
      Copy-Item -LiteralPath $f.FullName -Destination $dest -Force
    }
    $ok = $true
    Log ('copied ' + $done.Count + ' files')
  } catch {
    Log ('copy failed: ' + $_.Exception.Message + ' - rolling back')
    foreach ($rel in $done) {
      $bak = Join-Path $backup $rel
      $dest = Join-Path $Target $rel
      if (Test-Path -LiteralPath $bak) { Copy-Item -LiteralPath $bak -Destination $dest -Force -ErrorAction SilentlyContinue }
      else { Remove-Item -LiteralPath $dest -Force -ErrorAction SilentlyContinue }
    }
  }
} catch {
  Log ('error: ' + $_.Exception.Message)
}
# Always bring Kaset back, updated or (after a rollback) as before.
try {
  Start-Process -FilePath (Join-Path $Target 'Kaset.exe') -WorkingDirectory $Target
  Log 'restarted Kaset'
} catch {
  Log ('could not restart Kaset: ' + $_.Exception.Message)
}
if ($ok) { Remove-Item -LiteralPath $Work -Recurse -Force -ErrorAction SilentlyContinue }
`;

module.exports = { Updater, isNewer };
