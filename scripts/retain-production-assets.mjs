import { access, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const productionBase = new URL(process.env.PRODUCTION_BASE_URL || "https://infinite.petfashion.tw/");
const outputRoot = path.resolve(process.env.DIST_DIR || "dist");
const manifestName = "asset-compat-manifest.json";
// Vite uses root paths in the entry/manifest, but relative specifiers for
// static imports, lazy imports, re-exports and URLs in emitted chunks.
const assetPattern = /(?:["'\x60(])((?:https?:\/\/[^/"'\x60()\s]+\/assets\/|\/?assets\/|(?:\.\.?\/)+)[A-Za-z0-9._/-]+\.(?:css|js|wasm))(?=["'\x60)])/g;
const fetchOptions = { redirect: "error", headers: { "cache-control": "no-cache, no-store" } };
const maximumAssets = 240;

function normalizedAssetPath(value, base = productionBase) {
  try {
    const url = new URL(value, base);
    if (url.origin !== productionBase.origin || !url.pathname.startsWith("/assets/")) return "";
    if (url.search || url.hash || !/^\/assets\/[A-Za-z0-9._/-]+\.(?:css|js|wasm)$/.test(url.pathname)) return "";
    return url.pathname.slice(1);
  } catch {
    return "";
  }
}

async function exists(filename) {
  try { await access(filename); return true; } catch { return false; }
}

async function fetchText(url, required = false) {
  try {
    const response = await fetch(url, fetchOptions);
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    return await response.text();
  } catch (error) {
    if (required) throw new Error(`無法讀取正式站資產清單：${url}（${error.message}）`);
    return "";
  }
}

function collectAssetReferences(source, target, parent = productionBase) {
  for (const match of String(source || "").matchAll(assetPattern)) {
    const asset = normalizedAssetPath(match[1], match[1].startsWith(".") ? parent : productionBase);
    if (asset) target.add(asset);
  }
}

const discovered = new Set();
const retained = new Set();
const home = await fetchText(productionBase, true);
collectAssetReferences(home, discovered);

const previousManifestText = await fetchText(new URL(manifestName, productionBase));
if (previousManifestText) {
  try {
    const previous = JSON.parse(previousManifestText);
    for (const entry of previous.assets || []) {
      const asset = normalizedAssetPath(entry);
      if (asset) discovered.add(asset);
    }
  } catch {
    console.warn("忽略無法解析的舊資產相容清單。");
  }
}

for (const asset of discovered) {
  const destination = path.join(outputRoot, asset);
  const url = new URL(asset, productionBase);
  if (!(await exists(destination))) {
    if (retained.size >= maximumAssets) throw new Error(`正式站資產超過保留上限 ${maximumAssets}，請先檢查相容清單。`);
    const response = await fetch(url, fetchOptions);
    if (!response.ok) {
      if (response.status !== 404 && response.status !== 410) throw new Error(`無法保留 ${asset}（${response.status}）`);
      console.warn(`略過已不存在的正式站資產：${asset}（${response.status}）`);
      continue;
    }
    if (response.headers.get("content-type")?.includes("text/html")) throw new Error(`資產回傳非預期 HTML：${asset}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, bytes, { flag: "wx" });
    retained.add(asset);
  }
  // A shared hash may already exist locally. Still traverse its dependencies.
  if (/\.(?:css|js)$/.test(asset)) collectAssetReferences(await readFile(destination, "utf8"), discovered, url);
}

// Inventory the actual files, including lazy chunks invisible to the previous
// homepage. Vite's optional manifest is disabled for the normal Pages build.
const localAssets = new Set();
for (const file of await readdir(path.join(outputRoot, "assets"), { recursive: true, withFileTypes: true })) {
  if (!file.isFile()) continue;
  const relative = path.relative(outputRoot, path.join(file.parentPath, file.name)).split(path.sep).join("/");
  const asset = normalizedAssetPath(relative);
  if (asset) localAssets.add(asset);
}

await writeFile(path.join(outputRoot, manifestName), `${JSON.stringify({
  generatedAt: new Date().toISOString(),
  source: productionBase.origin,
  assets: [...localAssets].sort(),
}, null, 2)}\n`);

console.log(`保留 ${retained.size} 個正式站資產；相容清單共 ${localAssets.size} 個。`);
