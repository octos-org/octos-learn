import { expect, test, type Page } from '@playwright/test';
import { installTestAccount } from './helpers/course-test-account';
import { readLearningDocument } from './helpers/learning-documents';

async function openCourse(page: Page) {
  await installTestAccount(page);
  await page.goto('/?collection=multivariable-calculus');
  const card = page.locator('.course-launcher-card').filter({ has: page.getByRole('heading', { name: '水平截线与等高线：以 z=x²+y² 为例', exact: true }) });
  await card.getByRole('button', { name: '开始互动', exact: true }).click();
  await page.getByRole('button', { name: '暂停 OLL 课程', exact: true }).click();
  await expect(page.getByRole('button', { name: '播放 OLL 课程', exact: true })).toBeVisible();
}

async function draw(page: Page, count = 1) {
  await page.getByRole('button', { name: '书写笔迹', exact: true }).click();
  await expect(page.getByRole('button', { name: '书写笔迹', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const y = 300 + (count - 1) * 40;
  await page.mouse.move(160, y);
  await page.mouse.down();
  await page.mouse.move(260, y + 20, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('.learning-ink-status')).toContainText(`${count} 项笔迹`);
}

async function finishCourse(page: Page) {
  const next = page.getByRole('button', { name: '下一 OLL Beat', exact: true });
  for (let i = 0; i < 80 && await next.isEnabled(); i++) {
    await next.evaluate((button: HTMLButtonElement) => button.click());
    await page.waitForTimeout(120);
  }
  await expect(next).toBeDisabled();
}

test('legacy course quota is released without clearing login or preferences', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    localStorage.setItem('octos-learning-oll:v4:legacy:none', 'x'.repeat(4_900_000));
    localStorage.setItem('octos-learning-ink:v1:legacy', 'old');
    localStorage.setItem('storage-test-preference', 'keep');
    sessionStorage.setItem('seeded', 'yes');
  });
  await openCourse(page);
  expect(await page.evaluate(() => ({ old: localStorage.getItem('octos-learning-oll:v4:legacy:none'), preference: localStorage.getItem('storage-test-preference'), token: Boolean(localStorage.getItem('octos_session_token')) }))).toEqual({ old: null, preference: 'keep', token: true });
  await draw(page);
  await expect(page.locator('.learning-ink-status')).toContainText('已保存');
  await page.reload();
  await expect(page.locator('.learning-ink-status')).toContainText('1 项笔迹');
});

test('quota failure retries the same ink write and replay restores once across reloads', async ({ page }) => {
  await openCourse(page);
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    Object.assign(window, { failInkWrite: true });
    IDBObjectStore.prototype.put = function (value, key) {
      if ((window as unknown as { failInkWrite: boolean }).failInkWrite && String(key).startsWith('octos-learning-ink:v1:')) throw new DOMException('test quota', 'QuotaExceededError');
      return original.call(this, value, key!);
    };
  });
  await draw(page);
  await expect(page.getByRole('alert')).toContainText('本地保存失败');
  await expect(page.locator('.learning-ink-status')).not.toContainText('已保存');
  await page.evaluate(() => { Object.assign(window, { failInkWrite: false }); });
  await page.getByRole('button', { name: '重试保存', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('.learning-ink-status')).toContainText('已保存');
  await page.getByRole('button', { name: '重新播放 OLL 课程', exact: true }).click();
  const pause = page.getByRole('button', { name: '暂停 OLL 课程', exact: true });
  if (await pause.isVisible()) await pause.click();
  await finishCourse(page);
  await expect(page.locator('.learning-ink-status')).toContainText('1 项笔迹');
  await expect(page.locator('.learning-ink-status')).toContainText('已保存');
  const id = await page.evaluate(() => Object.keys(localStorage).find(key => key.startsWith('octos-learning-ink-run:v2:'))?.slice('octos-learning-ink-run:v2:'.length));
  expect(id).toBeTruthy();
  expect(await readLearningDocument(page, `octos-learning-ink:v1:${id}:replay:1`)).toBeTruthy();
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await expect(page.locator('.learning-ink-status')).toContainText('1 项笔迹');
    await expect(page.locator('.learning-ink-status')).toContainText('已保存');
  }
});

test('interrupted replay restores original and intermediate ink exactly once after rapid restarts', async ({ page }) => {
  await openCourse(page);
  const replay = page.getByRole('button', { name: '重新播放 OLL 课程', exact: true });
  const pause = page.getByRole('button', { name: '暂停 OLL 课程', exact: true });
  const status = page.locator('.learning-ink-status');
  await draw(page);
  await replay.click();
  await pause.click();
  await expect(status).toContainText('0 项笔迹');
  await draw(page);
  await replay.click();
  await expect(pause).toBeVisible();
  await replay.click();
  await pause.click();
  await expect(status).toContainText('0 项笔迹');
  await finishCourse(page);
  await expect(status).toContainText('2 项笔迹');
  await expect(status).toContainText('已保存');
  await page.reload();
  await expect(status).toContainText('2 项笔迹');
  await expect(status).toContainText('已保存');
});

test('a completed replay reopens with pending ink when the receipt failed and localStorage is full', async ({ page }) => {
  await openCourse(page);
  await draw(page);
  const status = page.locator('.learning-ink-status');
  await expect(status).toContainText('已保存');
  const id = new URL(page.url()).searchParams.get('course-instance');
  expect(id).toBeTruthy();
  const base = `octos-learning-ink:v1:${id}`;
  const header = `octos-learning-ink-replay:v1:${id}`;
  await page.evaluate(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('octos-learning-ink-')) throw new DOMException('full', 'QuotaExceededError');
      set.call(this, key, value);
    };
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (String(key).startsWith('octos-learning-ink-replay:') && !value.pending.length) {
        throw new DOMException('full', 'QuotaExceededError');
      }
      return put.call(this, value, key!);
    };
  });
  const replay = page.getByRole('button', { name: '重新播放 OLL 课程', exact: true });
  await replay.click();
  await replay.click();
  await page.getByRole('button', { name: '暂停 OLL 课程', exact: true }).click();
  await finishCourse(page);
  await expect(page.getByRole('alert')).toContainText('本地保存失败');
  await expect(status).toContainText('等待恢复笔迹');
  expect(await readLearningDocument(page, header)).toMatchObject({ run: 2, pending: [0] });
  expect(await readLearningDocument(page, base)).toBeTruthy();
  await page.reload();
  await expect(status).toContainText('1 项笔迹');
  await expect(status).toContainText('已保存');
  expect(await readLearningDocument(page, header)).toMatchObject({ run: 2, pending: [] });
  expect(await readLearningDocument(page, base)).toBeNull();
  expect(await readLearningDocument(page, base + ':replay:1')).toBeNull();
  expect(await readLearningDocument(page, base + ':replay:2')).toBeTruthy();
  await page.reload();
  await expect(status).toContainText('1 项笔迹');
  await expect(status).toContainText('已保存');
});

test('a tab waiting in the Hall resumes the replay completed in another tab and keeps new strokes', async ({ page, context }) => {
  test.setTimeout(150_000);
  const other = await context.newPage();
  await openCourse(other);
  const id = new URL(other.url()).searchParams.get('course-instance');
  expect(id).toBeTruthy();
  const header = `octos-learning-ink-replay:v1:${id}`;
  const base = `octos-learning-ink:v1:${id}:replay:`;
  const resume = (tab: Page) => tab.getByRole('link', { name: '继续学习', exact: true });
  const leave = async (tab: Page) => {
    await tab.getByRole('button', { name: '返回', exact: true }).click();
    await expect(resume(tab)).toBeVisible();
  };
  const replay = async (tab: Page, run: number, strokes: number) => {
    await tab.getByRole('button', { name: '重新播放 OLL 课程', exact: true }).click();
    await tab.getByRole('button', { name: '暂停 OLL 课程', exact: true }).click();
    await finishCourse(tab);
    await expect.poll(() => readLearningDocument(tab, header)).toMatchObject({ run, pending: [] });
    await expect(tab.locator('.learning-ink-status')).toContainText(`${strokes} 项笔迹`);
  };

  await draw(other);
  await replay(other, 1, 1);
  await leave(other);
  await installTestAccount(page);
  await page.goto('/?collection=multivariable-calculus');
  await expect(resume(page)).toBeVisible();

  await resume(other).click();
  await replay(other, 2, 1);
  await leave(other);
  await other.close();
  expect(await readLearningDocument(page, base + '1')).toBeNull();
  const before = await readLearningDocument(page, base + '2');
  expect(before).toBeTruthy();

  // Stay in the same document so the Hall's startup cache still points to replay 1.
  await resume(page).click();
  const status = page.locator('.learning-ink-status');
  await expect(status).toContainText('1 项笔迹');
  await draw(page, 2);
  await expect(status).toContainText('已保存');
  expect(await readLearningDocument(page, base + '1')).toBeNull();
  expect(await readLearningDocument(page, base + '2')).not.toEqual(before);
  await page.reload();
  await expect(status).toContainText('2 项笔迹');
  await replay(page, 3, 2);
  await page.reload();
  await expect(status).toContainText('2 项笔迹');
});
