// Chrome with fresh browser storage, dev fixtures and loopback-only requests.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = new URL(process.env.INFINITE_STUDIO_TEST_URL || 'http://127.0.0.1:5276/');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)) throw Error('Local preview required');
const button = (page, name) => page.getByRole('button', { name, exact: true });
const text = (page, value) => page.getByText(value, { exact: true }).first();
const errors = [];

async function preview(browser, width, colorScheme, query = 'authPreview=signed-in') {
  const ctx = await browser.newContext({ viewport: { width, height: width <= 390 ? 700 : 846 }, locale: 'zh-TW',
    timezoneId: 'Asia/Taipei', hasTouch: width <= 390, colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await ctx.route('**/*', r => new URL(r.request().url()).origin === base.origin ? r.continue() : r.abort());
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(new URL('?' + query, base).href);
  if (query.startsWith('authPreview')) {
    await p.locator('.canvas-empty').waitFor();
    await p.waitForFunction(() => document.querySelector('.brand-block img')?.naturalWidth > 0 && !document.querySelector('.is-booting'));
    await p.evaluate(() => document.fonts.ready);
  }
  return p;
}

async function layout(p, width) {
  const bounds = await p.evaluate(() => ['.brand-block img', '.topbar-app-version', '.board-title-field input', '.topbar-save-button', '.canvas-toolbar', '.canvas-empty h1']
    .map(selector => ({ selector, ...document.querySelector(selector).getBoundingClientRect().toJSON() })));
  for (const [i, a] of bounds.entries()) {
    assert(a.width > 0 && a.left >= -1 && a.right <= width + 1, width + ' ' + a.selector);
    for (const b of bounds.slice(i + 1)) {
      assert(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1 || b.bottom <= a.top + 1,
        width + ' collision: ' + a.selector + ' and ' + b.selector);
    }
  }
  assert.equal(await p.locator('.export-dock:visible').count(), 0);
  if (width <= 390) {
    assert(bounds[3].height >= 44 && bounds[3].width >= 44);
    await button(p, '主選單').tap();
    await text(p, '我的工作檔…').tap();
    const modal = p.getByRole('dialog', {name: '我的工作檔'});
    await modal.waitFor();
    assert(await modal.evaluate(e => e.scrollWidth <= e.clientWidth + 1 && document.getElementById(e.getAttribute('aria-describedby'))));
    await p.keyboard.press('Escape');
  }
}

async function panAndGroup(p) {
  await button(p, '加入文字').click();
  await p.keyboard.press('Escape');
  await button(p, '縮小').click();
  const obj = p.locator('.board-object.is-selected');
  const frame = obj.locator('.object-frame');
  const zoom = await p.locator('.zoom-value').innerText();
  const style = await obj.getAttribute('style');
  const rect = await frame.boundingBox();
  await p.keyboard.down('Space');
  assert.equal(await frame.evaluate(el => getComputedStyle(el).cursor), 'grab');
  assert.equal(await p.locator('.canvas-toolbar').getAttribute('data-temporary-pan'), 'true');
  await p.mouse.move(rect.x + 38, rect.y + 20);
  await p.mouse.down();
  await p.mouse.move(rect.x + 98, rect.y + 60, { steps: 8 });
  await p.mouse.up();
  await p.keyboard.up('Space');
  const after = await frame.boundingBox();
  assert(Math.abs(after.x - rect.x - 60) < 1 && Math.abs(after.y - rect.y - 40) < 1);
  assert.equal(await obj.getAttribute('style'), style);
  assert.equal(await p.locator('.zoom-value').innerText(), zoom);
  assert.equal(await p.locator('.canvas-viewport.uses-hand').count(), 0);
  for (const key of ['Shift+d', 'ControlOrMeta+a', 'Shift+g']) await p.keyboard.press(key);
  const label = p.locator('.selection-group-label').first();
  await label.waitFor();
  const feedback = p.locator('.toast.is-in-header > span');
  assert.equal(await feedback.innerText(), '已將 2 個物件建立為群組');
  assert(await feedback.evaluate(el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1));
  assert(await label.evaluate(el => {
    const lum = rgb => rgb.match(/\d+(\.\d+)?/g).slice(0,3).reduce((acc, v, i) => {
      const s = Number(v) / 255;
      return acc + [0.2126, 0.7152, 0.0722][i] * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
    }, 0);
    const css = getComputedStyle(el);
    const a = lum(css.color), b = lum(css.backgroundColor);
    return (Math.max(a,b) + 0.05) / (Math.min(a,b) + 0.05) >= 4.5;
  }));
  assert.equal(await p.getByRole('button', {name:/^解散群組/}).count(), 1);
  await p.locator('.layer-type-icon').first().hover();
  await p.getByRole('tooltip').filter({ hasText: '文字' }).waitFor();
}

async function fileRecovery(p) {
  const open = async () => {
    await button(p, '主選單').click();
    await text(p, '開啟工作檔…').click();
  };
  await p.evaluate(() => {
    window.showOpenFilePicker = async () => { throw new DOMException('Test denial', 'NotAllowedError'); };
  });
  await open();
  await p.locator('.toast.is-in-header').filter({hasText:'請允許存取'}).waitFor();
  await p.evaluate(() => {
    window.showOpenFilePicker = async () => [{getFile: async () => ({
      name:'test.studio', text:() => new Promise(resolve => {window.finishRead = () => resolve(JSON.stringify({
        id:'qa-local', format:'infinite-moodboard', schemaVersion:15, name:'重試成功', objects:[],
      }));}),
    })}];
  });
  await open();
  await text(p, '正在讀取工作檔…').waitFor();
  assert(await p.locator('.topbar-save-button').isDisabled());
  await p.evaluate(() => window.finishRead());
  await p.waitForFunction(() => document.querySelector('.board-title-field input').value === '重試成功');
  await p.waitForFunction(() => !document.querySelector('.topbar-save-button').disabled);
  await p.reload();
  await p.waitForFunction(() => document.querySelector('.board-title-field input')?.value === '重試成功');
}

(async () => {
  const browser = await chromium.launch({ channel:'chrome', headless:true });
  try {
    for (const width of [320, 390, 620, 621, 900, 1024, 1150, 1250, 1440]) {
      for (const mode of ['light', 'dark']) {
        const p = await preview(browser, width, mode);
        await layout(p, width);
        if (width <= 390) {
          await button(p, '加入文字').click();
          for (const key of ['Escape', 'Shift+d', 'ControlOrMeta+a', 'Shift+g']) await p.keyboard.press(key);
          const group = p.locator('.selection-group-frame.is-semantic-group');
          await group.waitFor();
          const frame = await group.boundingBox();
          const label = await group.locator('.selection-group-label').boundingBox();
          const bar = await p.locator('.selection-action-bar').boundingBox();
          assert(frame.x >= 8 && frame.x + frame.width <= width - 8, 'both handles fit on a phone');
          assert(bar.y + bar.height < label.y || bar.y > frame.y + frame.height, 'actions clear selection and group name');
          assert(bar.y >= (await p.locator('.canvas-toolbar').boundingBox()).y + 50);
          assert(await p.locator('.toast.is-in-header > span').evaluate(e => e.scrollHeight <= e.clientHeight + 1));
        }
        if (width === 1440) {
          await p.getByRole('tab', {name:'圖層'}).focus();
          for (const name of ['分群', '素材', '構圖', '圖層']) {
            await p.keyboard.press('ArrowRight');
            assert(await p.getByRole('tab',{name, selected:true}).evaluate(e =>
              document.activeElement === e && document.getElementById(e.getAttribute('aria-controls')).getAttribute('aria-labelledby') === e.id));
            if (name === '素材') assert.equal(await p.locator('.canvas-toolbar:visible').count(), 0);
          }
          await button(p, '加入素材與形狀').click();
          assert.equal(await button(p, '加入圖片').count(), 1);
          await p.keyboard.press('Escape');
          await panAndGroup(p);
          await fileRecovery(p);
          // Our synthetic file handle cannot be persisted across reloads.
          await button(p, '暫時只存這個瀏覽器').click();
          await button(p, '主選單').click();
          await text(p, '介面語言').click();
          await text(p, 'English').click();
          await p.getByRole('tab',{name:'Layers'}).waitFor();
          assert.equal(await p.locator('.board-title-field input').inputValue(), '重試成功');
          await button(p,'Zoom out').hover();
          await p.getByRole('tooltip').filter({hasText:'Zoom out'}).waitFor();
          await p.evaluate(() => localStorage.setItem('infinite-moodboard-interface-locale-v1', 'zh-Hans'));
          await p.reload();
          await p.getByRole('tab',{name:'图层'}).waitFor();
        }
        console.log('PASS workspace', width, mode);
        await p.context().close();
      }
    }
    const p = await preview(browser, 390, 'dark', 'sharingPreview=owner-restricted');
    await button(p, '複製受限連結').click();
    await p.getByText(/無法自動複製/).first().waitFor();
    assert.equal(await button(p, '開啟連結檢視').getAttribute('aria-pressed'), 'false');
    await button(p, '開啟連結檢視').click();
    await button(p, '複製檢視連結').waitFor();
    console.log('PASS restricted copy failure keeps access restricted until an explicit change');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
})().catch(error => {console.error(error); process.exitCode=1;});
