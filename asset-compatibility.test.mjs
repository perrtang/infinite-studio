import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { promisify } from "node:util";

test("an old tab keeps its lazy chunks across releases without overwriting current assets", async t => {
  const dist = await mkdtemp(path.join(tmpdir(), "studio-asset-"));
  t.after(() => rm(dist, { recursive: true, force: true }));
  await mkdir(path.join(dist, "assets"));
  await writeFile(path.join(dist, "assets/shared.js"), 'export * from "./sub/legacy.js"');
  await writeFile(path.join(dist, "assets/new.js"), "/* new lazy chunk */");
  const files = {
    "/": '<script type="module" src="/assets/start.js"></script>',
    "/asset-compat-manifest.json": JSON.stringify({ assets: ["assets/older.js", "assets/absent.js", "../outside.js"] }),
    "/assets/start.js": 'import"./shared.js";import("./drive.js"); const paths=["assets/styles.css","https://other.invalid/assets/external.js"]',
    "/assets/older.js": 'import"./start.js"',
    "/assets/sub/legacy.js": 'import x from"../drive.js"',
    "/assets/styles.css": '/* css */',
    "/assets/drive.js": 'new URL("./model.wasm",import.meta.url)',
    "/assets/model.wasm": Buffer.from([0, 255, 5]),
  };
  const requests = [];
  const server = createServer((req, res) => {
    requests.push(req.url);
    res.writeHead(Object.hasOwn(files, req.url) ? 200 : 404);
    res.end(files[req.url]);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const env = { ...process.env, DIST_DIR: dist, PRODUCTION_BASE_URL: `http://127.0.0.1:${server.address().port}/` };
  const retain = () => promisify(execFile)(process.execPath, ["scripts/retain-production-assets.mjs"], { env });
  await retain();
  assert.deepEqual(requests.sort(), [...Object.keys(files), "/assets/absent.js"].sort());
  const { assets } = JSON.parse(await readFile(path.join(dist, "asset-compat-manifest.json")));
  assert.deepEqual(assets, ["assets/drive.js", "assets/model.wasm", "assets/new.js", "assets/older.js",
    "assets/shared.js", "assets/start.js", "assets/styles.css", "assets/sub/legacy.js"]);
  assert.deepEqual(await readFile(path.join(dist, "assets/model.wasm")), files["/assets/model.wasm"]);
  assert.equal(await readFile(path.join(dist, "assets/shared.js"), "utf8"), 'export * from "./sub/legacy.js"');
});
