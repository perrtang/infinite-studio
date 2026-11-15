import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const productionBase = new URL(process.env.PRODUCTION_BASE_URL || "https://infinite.petfashion.tw/");
const outputRoot = path.resolve(process.env.DIST_DIR || "dist");
const manifestName = "asset-compat-manifest.json";
const assetPattern = /(?:https?:\/\/[^"'`()\s]+)?\/?assets\/[A-Za-z0-9._/-]+\.(?:css|js|wasm)/g;
const maximumAssets = 240;

function normalizedAssetPath(value) {
  try {
    const url = new URL(value, productionBase);
    if (url.origin !== productionBase.origin || !url.pathname.startsWith("/assets/")) return "";
    if (!/\.(?:css|js|wasm)$/.test(url.pathname)) return "";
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
    const response = await fetch(url, { headers: { "cache-control": "no-cache, no-store" } });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    return await response.text();
  } catch (error) {
    if (required) throw new Error(`無法讀取正式站資產清單：${url}（${error.message}）`);
    return "";
  }
}

function collectAssetReferences(source, target) {
  for (const match of String(source || "").matchAll(assetPattern)) {
    const asset = normalizedAssetPath(match[0]);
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
  if (retained.size >= maximumAssets) throw new Error(`正式站資產超過保留上限 ${maximumAssets}，請先檢查相容清單。`);
  const destination = path.join(outputRoot, asset);
  if (await exists(destination)) continue;
  const response = await fetch(new URL(asset, productionBase), { headers: { "cache-control": "no-cache, no-store" } });
  if (!response.ok) {
    console.warn(`略過已不存在的正式站資產：${asset}（${response.status}）`);
    continue;
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, bytes);
  retained.add(asset);
  if (/\.(?:css|js)$/.test(asset)) collectAssetReferences(new TextDecoder().decode(bytes), discovered);
}

const localAssets = new Set();
try {
  const viteManifest = JSON.parse(await readFile(path.join(outputRoot, ".vite/manifest.json"), "utf8"));
  for (const item of Object.values(viteManifest)) {
    for (const entry of [item.file, ...(item.css || []), ...(item.assets || []), ...(item.dynamicImports || [])]) {
      const asset = normalizedAssetPath(entry);
      if (asset) localAssets.add(asset);
    }
  }
} catch {
  // The normal production build may not emit a Vite manifest; retained assets are still recorded below.
}

for (const asset of discovered) {
  if (await exists(path.join(outputRoot, asset))) localAssets.add(asset);
}

await writeFile(path.join(outputRoot, manifestName), `${JSON.stringify({
  generatedAt: new Date().toISOString(),
  source: productionBase.origin,
  assets: [...localAssets].sort(),
}, null, 2)}\n`);

console.log(`保留 ${retained.size} 個正式站資產；相容清單共 ${localAssets.size} 個。`);
