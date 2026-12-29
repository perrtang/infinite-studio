import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const main = await readFile(new URL("./main.jsx", import.meta.url), "utf8");
const styles = await readFile(new URL("./styles.css", import.meta.url), "utf8");

test("file menu consolidates file, output, and management actions", () => {
  assert.match(main, /function FileMenu\(/);
  assert.match(main, /下載本機副本…/);
  assert.match(main, /匯出瀏覽器版（HTML）/);
  const menu = main.slice(main.indexOf("function FileMenu("), main.indexOf("function AccountMenu("));
  assert.doesNotMatch(menu, /onExportObjects|onOutputComposition|onToggleGuidesLocked|onOpenAbout/);
  assert.match(main, /className="export-dock"[\s\S]*匯出素材[\s\S]*輸出合成圖/);
  assert.match(main, /分享與共同編輯/);
  assert.match(main, /鎖定所有輔助導引線/);
  assert.match(main, /解除鎖定所有輔助導引線/);
  assert.match(main, /版本紀錄/);
  assert.match(main, /關於 Infinite Studio/);
  assert.match(main, /const \{ createPortableHtml \} = await loadPortableRuntime\(\)/);
});

test("Drive and file actions keep one primary entry point", () => {
  const fileMenu = main.slice(main.indexOf("function FileMenu("), main.indexOf("function AccountMenu("));
  const library = main.slice(main.indexOf("function DriveLibraryModal("), main.indexOf("function DriveSharingModal("));
  const settings = main.slice(main.indexOf("function SettingsModal("), main.indexOf("function InterfaceThemeModal("));

  assert.doesNotMatch(fileMenu, /<strong>更新至雲端<\/strong>|<strong>儲存<\/strong>/);
  assert.match(fileMenu, /新增工作檔/);
  assert.match(fileMenu, /我的工作檔…/);
  assert.match(fileMenu, /開啟工作檔…/);
  assert.match(fileMenu, /最近開啟…/);
  assert.match(fileMenu, /另存雲端新檔…/);
  assert.match(fileMenu, /下載本機副本…/);

  assert.doesNotMatch(library, /自動更新至雲端/);
  assert.doesNotMatch(library, />更新至雲端<|>中斷此分頁<|>從檔案開啟<|>下載 `\.studio` 備份<|>新增工作檔</);
  assert.match(library, /以目前內容覆蓋雲端/);
  assert.match(library, /前往儲存與同步設定/);

  assert.match(settings, /自動更新至雲端/);
  assert.match(settings, /連結 Google Drive/);
  assert.match(settings, /中斷此分頁/);
  assert.doesNotMatch(settings, />更新至雲端<|>我的工作檔<|>下載 `\.studio` 備份</);
});

test("file menu supports keyboard navigation, escape recovery, and disabled output items", () => {
  assert.match(main, /className=\{`topbar-button file-menu-trigger[\s\S]{0,180}aria-label="主選單"/);
  assert.match(main, /aria-label="主選單"\s*title="主選單"/);
  assert.match(main, /aria-haspopup="menu"/);
  assert.match(main, /role="menu"[\s\S]*aria-label="主選單"/);
  assert.match(main, /querySelectorAll\('\[role="menuitem"\]:not\(:disabled\)'\)/);
  assert.match(main, /\['ArrowDown', 'ArrowUp', 'Home', 'End'\]/);
  assert.match(main, /event\.stopImmediatePropagation\(\)/);
  assert.match(main, /disabled=\{!exportCount \|\| isExporting/);
  assert.match(main, /disabled=\{!compositionCount/);
  assert.match(main, /disabled=\{readOnly\}\s+onClick=\{onToggleGuidesLocked\}/);
});

test("header keeps the file menu visible on mobile without restoring scattered file actions", () => {
  assert.match(main, /<FileMenu[\s\S]*onOpenLibrary=\{openGoogleDriveLibrary\}/);
  assert.doesNotMatch(main, /<button className="topbar-button" type="button" onClick=\{exportBrowserHtml\}/);
  assert.doesNotMatch(main, /<button className="topbar-button" type="button" onClick=\{openVersionModal\}/);
  assert.match(styles, /\.file-actions \.file-menu-trigger \{[\s\S]*display: flex;[\s\S]*min-height: 44px;/);
  assert.match(styles, /\.file-menu-section > button \{[\s\S]*min-height: 48px;/);
});


test("header menus are non-modal and account settings remain accessible", () => {
  const file = main.slice(main.indexOf("function FileMenu("), main.indexOf("function AccountMenu("));
  const account = main.slice(main.indexOf("function AccountMenu("), main.indexOf("function MobileTopbarMoreMenu("));
  const settings = main.slice(main.indexOf("function SettingsModal("), main.indexOf("function InterfaceThemeModal("));
  assert.doesNotMatch(file, /<Modal/);
  assert.match(file, /aria-haspopup="menu"/);
  assert.match(account, /aria-haspopup="menu"/);
  assert.match(account, /aria-expanded=\{open\}/);
  for (const name of ["帳號與隱私", "儲存與同步", "一般設定", "外觀", "工作區", "關於"]) assert.ok(account.includes(name));
  assert.match(account, /ArrowDown[\s\S]*ArrowUp/);
  assert.match(settings, /settings-popover/);
  assert.doesNotMatch(settings, /aria-modal="true"/);
  assert.match(settings, /closeOutside/);
});
