// Puts a native Stockfish where Tauri bundles it (src-tauri/binaries/stockfish-<target>):
//
//   pnpm --filter @holyoke/desktop stockfish            copy a stockfish already installed
//                                                       (STOCKFISH_PATH, or on the PATH)
//   pnpm --filter @holyoke/desktop stockfish --download  download the latest official
//                                                       release for this platform (CI)
//   … --target x86_64-apple-darwin                     for another target
//
// Stockfish is GPL-3.0 like Holyoke; its source is at github.com/official-stockfish/Stockfish.
import { execFileSync } from 'node:child_process';
import { chmod, copyFile, mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

const target =
  option('--target') ??
  execFileSync('rustc', ['--print', 'host-tuple'], { encoding: 'utf8' }).trim();
const windows = target.includes('windows');
const dir = new URL('../src-tauri/binaries/', import.meta.url).pathname;
const dest = join(dir, `stockfish-${target}${windows ? '.exe' : ''}`);
await mkdir(dir, { recursive: true });

/** Release asset per target: builds that run on any CPU of that kind (no AVX2 needed). */
const ASSETS = {
  'aarch64-apple-darwin': /macos-m1-apple-silicon\.tar$/,
  'x86_64-apple-darwin': /macos-x86-64(-sse41-popcnt)?\.tar$/,
  'x86_64-unknown-linux-gnu': /ubuntu-x86-64-sse41-popcnt\.tar$/,
  'x86_64-pc-windows-msvc': /windows-x86-64-sse41-popcnt\.zip$/,
};

if (!flag('--download')) {
  const found =
    process.env.STOCKFISH_PATH ??
    (() => {
      try {
        return execFileSync(windows ? 'where' : 'which', ['stockfish'], { encoding: 'utf8' })
          .split('\n')[0]
          .trim();
      } catch {
        return '';
      }
    })();
  if (!found) {
    console.error('No stockfish found: install one, set STOCKFISH_PATH, or use --download.');
    process.exit(1);
  }
  await copyFile(found, dest);
  await chmod(dest, 0o755);
  const version = execFileSync(dest, [], { input: 'uci\nquit\n', encoding: 'utf8' }).split('\n')[0];
  console.log(`${dest}\n  copied from ${found} (${version})`);
  process.exit(0);
}

const pattern = ASSETS[target];
if (!pattern) throw new Error(`No Stockfish download known for ${target}`);
const headers = { 'User-Agent': 'holyoke-build', Accept: 'application/vnd.github+json' };
const release = await (
  await fetch('https://api.github.com/repos/official-stockfish/Stockfish/releases/latest', {
    headers,
  })
).json();
const asset = release.assets?.find((a) => pattern.test(a.name));
if (!asset) {
  const names = (release.assets ?? []).map((a) => a.name).join('\n  ');
  throw new Error(`No asset matching ${pattern} in ${release.tag_name}:\n  ${names}`);
}
console.log(
  `Downloading ${asset.name} (${release.tag_name}, ${(asset.size / 1e6).toFixed(0)} MB)…`,
);
const work = await mkdtemp(join(tmpdir(), 'stockfish-'));
const archive = join(work, asset.name);
await writeFile(
  archive,
  Buffer.from(await (await fetch(asset.browser_download_url)).arrayBuffer()),
);
execFileSync('tar', ['-xf', archive, '-C', work]); // (bsdtar reads .zip too)

// the engine is the biggest file named stockfish* in the archive
let best = { path: '', size: 0 };
async function scan(d) {
  for (const e of await readdir(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) await scan(p);
    else if (/^stockfish/i.test(e.name) && p !== archive) {
      const { size } = await stat(p);
      if (size > best.size) best = { path: p, size };
    }
  }
}
await scan(work);
if (!best.path) throw new Error(`No stockfish binary in ${asset.name}`);
await copyFile(best.path, dest);
await chmod(dest, 0o755);
await rm(work, { recursive: true, force: true });
console.log(`${dest}\n  ${release.tag_name} from ${asset.name}`);
