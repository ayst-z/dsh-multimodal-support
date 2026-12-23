#!/usr/bin/env node
/**
 * DSH kernel patch: native read-style tool-call titles for media/PDF tools.
 *
 * Adds read variant + localized tool.title.* keys to:
 *   read_video / view_video    -> tool.title.readVideo
 *   read_audio / listen_audio  -> tool.title.readAudio
 *   read_pdf                  -> tool.title.readPdf
 *   load_media                -> tool.title.readMedia
 *
 * Run with system Node.js (>= 18), NOT inside an Electron process:
 *   node apply.mjs                       # backup + build + verify + install
 *   node apply.mjs --check               # dry-run inspection only (no writes)
 *   node apply.mjs --rollback <backup>   # restore app.asar from a backup dir or file
 *
 * Optional flags / env:
 *   --asar <file>          or DSH_APP_ASAR     path to resources/app.asar
 *   --asar-lib <path>      or DSH_ASAR_LIB     path to @electron/asar package dir or lib/asar.js
 *   --backup-root <dir>                        backup parent dir (default: ~/.dsh/backups)
 *
 * Fully quit and reopen DeepSeek Harness after applying or rolling back.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const TOOL_UI_PKG = 'dsh/node_modules/@deepseek-ai/dsh-client-ui-tool';
const CONV_PKG = 'dsh/node_modules/@deepseek-ai/dsh-client-ui-conversation';

const FILES = {
  toolJs: TOOL_UI_PKG + '/lib/client.js',
  toolTs: TOOL_UI_PKG + '/src/client/tool/models/tool-call-model.ts',
  convJs: CONV_PKG + '/lib/client.js',
  convTs: CONV_PKG + '/src/client/locales.ts',
};

const TOOL_MAP = [
  { name: 'read_video', titleKey: 'tool.title.readVideo', tsKey: 'readVideo' },
  { name: 'read_audio', titleKey: 'tool.title.readAudio', tsKey: 'readAudio' },
  { name: 'read_pdf', titleKey: 'tool.title.readPdf', tsKey: 'readPdf' },
  { name: 'load_media', titleKey: 'tool.title.readMedia', tsKey: 'readMedia' },
  { name: 'view_video', titleKey: 'tool.title.readVideo', tsKey: 'readVideo' },
  { name: 'listen_audio', titleKey: 'tool.title.readAudio', tsKey: 'readAudio' },
];

// Localized readImage values per dictionary in bundled lib/client.js and src/client/locales.ts.
const LOCALES = [
  { lang: 'zh', readImageJs: '`读取图片`', readImageTs: `'读取图片'`, video: '读取视频', audio: '读取音频', pdf: '读取 PDF', media: '读取媒体' },
  { lang: 'en', readImageJs: '`Read image`', readImageTs: `'Read image'`, video: 'Read video', audio: 'Read audio', pdf: 'Read PDF', media: 'Read media' },
  { lang: 'ja', readImageJs: '`画像を読み取り`', readImageTs: `'画像を読み取り'`, video: '動画を読み取り', audio: '音声を読み取り', pdf: 'PDFを読み取り', media: 'メディアを読み取り' },
  { lang: 'es', readImageJs: '`Leer imagen`', readImageTs: `'Leer imagen'`, video: 'Leer video', audio: 'Leer audio', pdf: 'Leer PDF', media: 'Leer medios' },
  { lang: 'fr', readImageJs: '`Lire l\'image`', readImageTs: `"Lire l'image"`, video: 'Lire la vidéo', audio: "Lire l'audio", pdf: 'Lire le PDF', media: 'Lire le média' },
  { lang: 'de', readImageJs: '`Bild lesen`', readImageTs: `'Bild lesen'`, video: 'Video lesen', audio: 'Audio lesen', pdf: 'PDF lesen', media: 'Medien lesen' },
  { lang: 'ru', readImageJs: '`Читать изображение`', readImageTs: `'Читать изображение'`, video: 'Читать видео', audio: 'Читать аудио', pdf: 'Читать PDF', media: 'Читать медиа' },
  { lang: 'pt', readImageJs: '`Ler imagem`', readImageTs: `'Ler imagem'`, video: 'Ler vídeo', audio: 'Ler áudio', pdf: 'Ler PDF', media: 'Ler mídia' },
];

function countOccurrences(haystack, needle) {
  return haystack.split(needle).length - 1;
}

function replaceOnce(content, anchor, replacement, label) {
  const n = countOccurrences(content, anchor);
  if (n !== 1) throw new Error(`Expected exactly 1 occurrence of anchor for ${label}, found ${n}. Archive layout/version may differ — aborting safely.`);
  return content.replace(anchor, () => replacement);
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    const s = fs.createReadStream(filePath);
    s.on('data', (c) => hash.update(c));
    s.on('end', resolve);
    s.on('error', reject);
  });
  return hash.digest('hex');
}

function patchToolLibJs(text) {
  const varAnchor = 'pwsh:`bash`,read:`read`,read_image:`read`,web_fetch:`read`';
  const varAdd = TOOL_MAP.map((m) => m.name + ':`read`').join(',') + ',';
  text = replaceOnce(text, varAnchor, `pwsh:\`bash\`,read:\`read\`,read_image:\`read\`,${varAdd}web_fetch:\`read\``, 'TOOL_VARIANTS read_image');
  const titleAnchor = 'read_image:`tool.title.readImage`,';
  const titleAdd = TOOL_MAP.map((m) => m.name + ':`' + m.titleKey + '`').join(',') + ',';
  text = replaceOnce(text, titleAnchor, `read_image:\`tool.title.readImage\`,${titleAdd}`, 'TOOL_TITLE_KEYS read_image');
  return text;
}

function patchToolModelTs(text) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const varLines = ['read_video', 'read_audio', 'read_pdf', 'load_media', 'view_video', 'listen_audio'].map((n) => `  ${n}: 'read',`).join(nl);
  text = replaceOnce(text, "  read_image: 'read',", `  read_image: 'read',${nl}${varLines}`, 'TS TOOL_VARIANTS');
  const titleLines = TOOL_MAP.map((m) => `  ${m.name}: '${m.titleKey}',`).join(nl);
  text = replaceOnce(text, "  read_image: 'tool.title.readImage',", `  read_image: 'tool.title.readImage',${nl}${titleLines}`, 'TS TOOL_TITLE_KEYS');
  return text;
}

function patchConvLibJs(text) {
  for (const l of LOCALES) {
    const anchor = `"tool.title.readImage":${l.readImageJs}`;
    const extra = `,"tool.title.readVideo":\`${l.video}\`,"tool.title.readAudio":\`${l.audio}\`,"tool.title.readPdf":\`${l.pdf}\`,"tool.title.readMedia":\`${l.media}\``;
    text = replaceOnce(text, anchor, anchor + extra, `locale ${l.lang}`);
  }
  return text;
}

function patchLocalesTs(text) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const q = (s) => (s.includes("'") ? JSON.stringify(s) : `'${s}'`);
  for (const l of LOCALES) {
    const anchor = `  'tool.title.readImage': ${l.readImageTs},`;
    const lines = [
      `  'tool.title.readVideo': ${q(l.video)},`,
      `  'tool.title.readAudio': ${q(l.audio)},`,
      `  'tool.title.readPdf': ${q(l.pdf)},`,
      `  'tool.title.readMedia': ${q(l.media)},`,
    ].join(nl);
    text = replaceOnce(text, anchor, anchor + nl + lines, `locales.ts ${l.lang}`);
  }
  return text;
}

function defaultAsarCandidates() {
  const home = os.homedir();
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const list = [path.join(local, 'Programs', 'DeepSeek Harness', 'resources', 'app.asar')];
    if (process.env.ProgramFiles) list.push(path.join(process.env.ProgramFiles, 'DeepSeek Harness', 'resources', 'app.asar'));
    return list;
  }
  if (process.platform === 'darwin') return ['/Applications/DeepSeek Harness.app/Contents/Resources/app.asar'];
  return ['/opt/DeepSeek Harness/resources/app.asar', '/usr/lib/deepseek-harness/resources/app.asar'];
}

function parseArgs(argv) {
  const out = { mode: 'apply' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') out.mode = 'check';
    else if (a === '--help' || a === '-h') out.mode = 'help';
    else if (a === '--rollback') { out.mode = 'rollback'; out.rollbackTarget = argv[++i]; }
    else if (a === '--asar') out.asarPath = argv[++i];
    else if (a === '--asar-lib') out.asarLib = argv[++i];
    else if (a === '--backup-root') out.backupRoot = argv[++i];
    else throw new Error(`Unknown argument: ${a}`);
  }
  return out;
}

async function loadAsarModule(asarLibArg) {
  const candidates = [];
  const push = (p) => { if (p && !candidates.includes(p)) candidates.push(p); };
  push(asarLibArg);
  push(process.env.DSH_ASAR_LIB);
  for (const p of [...candidates]) {
    if (p && fs.existsSync(p) && fs.statSync(p).isDirectory()) push(path.join(p, 'lib', 'asar.js'));
  }
  const directFiles = [...candidates].filter((p) => p && fs.existsSync(p) && fs.statSync(p).isFile());
  for (const f of directFiles) {
    const mod = await import(pathToFileURL(f).href);
    if (mod.createPackageFromStreams && mod.getRawHeader) return mod;
  }
  try {
    const mod = await import('@electron/asar');
    if (mod.createPackageFromStreams && mod.getRawHeader) return mod;
  } catch {}
  const tmpCandidate = path.join(os.tmpdir(), 'dsh-asar-tool', 'node_modules', '@electron', 'asar', 'lib', 'asar.js');
  if (fs.existsSync(tmpCandidate)) {
    const mod = await import(pathToFileURL(tmpCandidate).href);
    if (mod.createPackageFromStreams && mod.getRawHeader) return mod;
  }
  throw new Error('Cannot locate @electron/asar. Pass --asar-lib <path-to-@electron/asar-or-lib/asar.js> or set DSH_ASAR_LIB.');
}

function parseAsarHeader(buf) {
  const headerSize = buf.readUInt32LE(12);
  // Standard ASAR pickle layout: rh.headerSize is exact; prefer headerSize + 8 base verified against integrity.
  return headerSize;
}

function readArchiveData(archivePath, asarMod) {
  const rh = asarMod.getRawHeader(archivePath);
  const header = typeof rh.header === 'string' ? JSON.parse(rh.header) : rh.header;
  const fd = fs.openSync(archivePath, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const raw = Buffer.alloc(size);
    let pos = 0;
    while (pos < size) {
      const n = fs.readSync(fd, raw, pos, size - pos, pos);
      if (!n) break;
      pos += n;
    }
    return { header, base: raw.readUInt32LE(4) + 8, raw, fileSize: size };
  } finally {
    fs.closeSync(fd);
  }
}

function sliceForEntry(data, entry) {
  const start = data.base + Number(entry.offset);
  return data.raw.subarray(start, start + entry.size);
}

async function writeAsarSafely(targetPath, sourceFile) {
  const sibling = path.join(path.dirname(targetPath), `.app.asar.tool-read-titles-${process.pid}.tmp`);
  try {
    fs.copyFileSync(sourceFile, sibling);
    fs.renameSync(sibling, targetPath);
    return 'atomic-rename';
  } catch {
    try { fs.unlinkSync(sibling); } catch {}
  }
  fs.writeFileSync(targetPath, fs.readFileSync(sourceFile));
  return 'in-place-overwrite';
}

function buildStreams(header, data, overrides, archivePath) {
  const streams = [];
  const originalHashes = new Map();
  const patchedHashes = new Map();
  function walk(node, relDir) {
    for (const [name, entry] of Object.entries(node.files || {})) {
      const rel = relDir ? relDir + '/' + name : name;
      if (entry.files) {
        streams.push({ path: rel, type: 'directory', unpacked: Boolean(entry.unpacked) });
        walk(entry, rel);
      } else if (entry.link) {
        streams.push({ path: rel, type: 'link', unpacked: Boolean(entry.unpacked), symlink: entry.link, link: entry.link, stat: { size: 0, mode: 0o644 }, streamGenerator: () => Readable.from([]) });
      } else {
        let buf;
        if (entry.unpacked) {
          buf = fs.readFileSync(path.join(archivePath + '.unpacked', ...rel.split('/')));
          if (buf.length !== entry.size) throw new Error('Unpacked file size mismatch: ' + rel);
        } else {
          buf = Buffer.from(sliceForEntry(data, entry));
        }
        originalHashes.set(rel, sha256(buf));
        if (Object.prototype.hasOwnProperty.call(overrides, rel)) {
          buf = overrides[rel];
        }
        patchedHashes.set(rel, sha256(buf));
        streams.push({
          path: rel,
          type: 'file',
          unpacked: Boolean(entry.unpacked),
          stat: { size: buf.length, mode: entry.executable ? 0o755 : 0o644 },
          streamGenerator: () => Readable.from([buf]),
        });
      }
    }
  }
  walk(header, '');
  return { streams, originalHashes, patchedHashes };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.mode === 'help') {
    console.log('Usage: node apply.mjs [--check] [--asar <app.asar>] [--asar-lib <@electron/asar>] [--backup-root <dir>]');
    console.log('       node apply.mjs --rollback <backupDir|app.asar.before-tool-read-titles> [--asar <app.asar>]');
    return;
  }
  const candidates = args.asarPath ? [args.asarPath] : (process.env.DSH_APP_ASAR ? [process.env.DSH_APP_ASAR] : defaultAsarCandidates());
  const asarPath = candidates.find((p) => { try { return fs.existsSync(p) && fs.statSync(p).isFile(); } catch { return false; } });
  if (!asarPath) throw new Error(`app.asar not found as a regular file. Pass --asar <path>. Checked: ${candidates.join(', ')}`);
  const asarMod = await loadAsarModule(args.asarLib);
  const oldData = readArchiveData(asarPath, asarMod);
  const currentSha256 = await sha256File(asarPath);

  if (args.mode === 'rollback') {
    if (!args.rollbackTarget) throw new Error('--rollback requires a backup directory or backup file path');
    let src = args.rollbackTarget;
    if (fs.statSync(src).isDirectory()) src = path.join(src, 'app.asar.before-tool-read-titles');
    if (!fs.existsSync(src)) throw new Error(`Rollback source not found: ${src}`);
    const expectedRestoreSha = await sha256File(src);
    const tmpRestore = path.join(os.tmpdir(), `dsh-tool-read-titles-restore-${process.pid}.asar`);
    fs.copyFileSync(src, tmpRestore);
    const method = await writeAsarSafely(asarPath, tmpRestore);
    const afterSha = await sha256File(asarPath);
    fs.rmSync(tmpRestore, { force: true });
    if (afterSha !== expectedRestoreSha) throw new Error(`Rollback verification failed: expected ${expectedRestoreSha}, got ${afterSha}`);
    console.log(JSON.stringify({ rolledBack: true, method, asarPath, restoredSha256: afterSha, restartRequired: true, note: 'Fully quit and reopen DeepSeek Harness to load restored app.asar.' }, null, 2));
    return;
  }

  // Locate our target files in the archive tree.
  const findEntry = (rel) => {
    let node = oldData.header;
    const parts = rel.split('/');
    for (let i = 0; i < parts.length; i++) {
      node = node?.files?.[parts[i]];
      if (!node) return undefined;
    }
    return node;
  };
  const origContents = {};
  for (const [k, rel] of Object.entries(FILES)) {
    const entry = findEntry(rel);
    if (!entry || entry.files) throw new Error('Target entry missing in app.asar: ' + rel);
    origContents[rel] = entry.unpacked ? fs.readFileSync(path.join(asarPath + '.unpacked', ...rel.split('/'))) : Buffer.from(sliceForEntry(oldData, entry));
  }
  const toolJsText = origContents[FILES.toolJs].toString('utf8');
  const convJsText = origContents[FILES.convJs].toString('utf8');
  const alreadyTool = toolJsText.includes('read_video:`tool.title.readVideo`') && toolJsText.includes('load_media:`tool.title.readMedia`');
  const alreadyConv = convJsText.includes('"tool.title.readVideo":`');
  if (alreadyTool && alreadyConv) {
    console.log(JSON.stringify({ alreadyApplied: true, changed: false, asarPath, currentSha256, restartRequired: false, note: 'Patch is already present in app.asar. Full restart still required if not restarted since it was applied.' }, null, 2));
    return;
  }
  if (alreadyTool !== alreadyConv) throw new Error('Partial patch state detected — run --rollback with your backup first.');

  const patchedContents = {
    [FILES.toolJs]: Buffer.from(patchToolLibJs(toolJsText), 'utf8'),
    [FILES.toolTs]: Buffer.from(patchToolModelTs(origContents[FILES.toolTs].toString('utf8')), 'utf8'),
    [FILES.convJs]: Buffer.from(patchConvLibJs(convJsText), 'utf8'),
    [FILES.convTs]: Buffer.from(patchLocalesTs(origContents[FILES.convTs].toString('utf8')), 'utf8'),
  };

  const tmpBuildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tool-read-titles-build-'));
  try {
    for (const [rel, label] of [[FILES.toolJs, 'tool-ui-client.mjs'], [FILES.convJs, 'conv-ui-client.mjs']]) {
      const checkFile = path.join(tmpBuildDir, label);
      fs.writeFileSync(checkFile, patchedContents[rel]);
      execFileSync(process.execPath, ['--check', checkFile], { stdio: 'pipe' });
    }
    const { streams, originalHashes, patchedHashes } = buildStreams(oldData.header, oldData, patchedContents, asarPath);
    const builtAsar = path.join(tmpBuildDir, 'app.asar');
    await asarMod.createPackageFromStreams(builtAsar, streams);

    // Verify rebuilt archive: check integrity hashes of every entry except the 4 expected files, and exact sha256 of the 4.
    const newData = readArchiveData(builtAsar, asarMod);
    const expectedNewHash = new Map(Object.entries(patchedContents).map(([k, b]) => [k, sha256(b)]));
    let checked = 0, unexpectedDiffs = 0;
    const sampleDiffs = [];
    const compare = (aNode, bNode, prefix) => {
      const keysA = Object.keys(aNode.files || {});
      const keysB = Object.keys(bNode.files || {});
      if (keysA.length !== keysB.length) { unexpectedDiffs++; return; }
      for (const k of keysA) {
        const va = aNode.files[k], vb = bNode.files[k];
        const p = prefix ? prefix + '/' + k : k;
        if (!vb) { unexpectedDiffs++; continue; }
        if (va.files) { compare(va, vb, p); continue; }
        checked++;
        if (expectedNewHash.has(p)) {
          const slice = vb.unpacked ? fs.readFileSync(path.join(builtAsar + '.unpacked', ...p.split('/'))) : sliceForEntry(newData, vb);
          if (sha256(slice) !== expectedNewHash.get(p)) { unexpectedDiffs++; sampleDiffs.push('patched-hash ' + p + ' meta=' + JSON.stringify({ size: va.size, headerInt: va.integrity?.hash, expected: expectedNewHash.get(p), sliceSha: sha256(slice), sliceHead: slice.subarray(0,30).toString('utf8'), base: newData.base })); }
        } else {
          if (va.size !== vb.size || Boolean(va.unpacked) !== Boolean(vb.unpacked) || Boolean(va.executable) !== Boolean(vb.executable) || va.integrity?.hash !== vb.integrity?.hash) {
            unexpectedDiffs++;
            if (sampleDiffs.length < 10) sampleDiffs.push(p);
          }
        }
      }
    };
    compare(oldData.header, newData.header, '');
    const patchedAsarSha = await sha256File(builtAsar);
    if (unexpectedDiffs > 0) throw new Error(`Rebuilt archive failed diff verification (${unexpectedDiffs}): ${sampleDiffs.join(', ')}`);

    const filesSummary = Object.entries(FILES).map(([, rel]) => ({ path: rel, originalSha256: originalHashes.get(rel), patchedSha256: patchedHashes.get(rel), sizeBefore: origContents[rel].length, sizeAfter: patchedContents[rel].length }));
    if (args.mode === 'check') {
      console.log(JSON.stringify({ dryRun: true, alreadyApplied: false, asarPath, baseSha256: currentSha256, rebuiltSha256: patchedAsarSha, checkedEntries: checked, unexpectedDiffs, files: filesSummary, restartRequired: true }, null, 2));
      return;
    }

    const backupRoot = args.backupRoot || path.join(os.homedir(), '.dsh', 'backups');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupDir = path.join(backupRoot, `tool-read-titles-${stamp}`);
    fs.mkdirSync(backupDir, { recursive: true });
    const backupFile = path.join(backupDir, 'app.asar.before-tool-read-titles');
    fs.copyFileSync(asarPath, backupFile);
    const backupSha = await sha256File(backupFile);
    if (backupSha !== currentSha256) throw new Error(`Backup sha256 mismatch (${backupSha} != ${currentSha256}); aborting before touching app.asar.`);
    fs.mkdirSync(path.join(backupDir, 'original-files'), { recursive: true });
    for (const [rel, content] of Object.entries(origContents)) {
      fs.writeFileSync(path.join(backupDir, 'original-files', rel.replace(/\//g, '__')), content);
    }
    fs.writeFileSync(path.join(backupDir, 'backup-meta.json'), JSON.stringify({ createdAt: new Date().toISOString(), asarPath, originalSha256: currentSha256, patchedSha256: patchedAsarSha, files: filesSummary }, null, 2));

    const method = await writeAsarSafely(asarPath, builtAsar);
    const installedSha = await sha256File(asarPath);
    if (installedSha !== patchedAsarSha) {
      await writeAsarSafely(asarPath, backupFile);
      throw new Error(`Installed app.asar hash mismatch (got ${installedSha}); rolled back to original ${currentSha256}`);
    }
    console.log(JSON.stringify({ applied: true, method, asarPath, baseSha256: currentSha256, patchedSha256: installedSha, backupDir, checkedEntries: checked, files: filesSummary, restartRequired: true, note: 'Fully quit and reopen DeepSeek Harness (not just refresh) to load the patched client bundle.' }, null, 2));
  } finally {
    try { fs.rmSync(tmpBuildDir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(tmpBuildDir + '.unpacked', { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err?.stack || String(err));
  process.exitCode = 1;
});
