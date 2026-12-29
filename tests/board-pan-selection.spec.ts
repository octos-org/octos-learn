import { expect, test, type Page } from '@playwright/test';
import { installTestAccount } from './helpers/course-test-account';

// The app's dark theme draws selected text nearly white, and the board is light in every theme.
test.use({ colorScheme: 'dark', hasTouch: true });

const selected = (page: Page) => page.evaluate(() => getSelection()!.toString().trim());
const worldTransform = (page: Page) => page.locator('.learning-oll-board .world').evaluate((world) => (world as HTMLElement).style.transform);

/** The formulas and notes on screen, each at its middle, its edge and just inside its corner. */
async function pressPoints(page: Page) {
  return page.locator('.board-node:is([data-kind="math"], [data-kind="note"], [data-kind="text"])').evaluateAll((cards) => cards.flatMap((card) => {
    const box = card.getBoundingClientRect();
    return [[.5, .5], [.85, .7], [.97, .95]].map(([x, y]) => ({ x: box.x + box.width * x!, y: box.y + box.height * y! }));
  }).filter(({ x, y }) => x > 0 && x < innerWidth && y > 0 && y < innerHeight
    && Boolean(document.elementFromPoint(x, y)?.closest('.board-node'))));
}

async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number, clickCount = 1) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ clickCount });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
  const during = await selected(page);
  await page.mouse.up({ clickCount });
  return during + await selected(page);
}

test('panning the board from its cards selects no text; selecting on purpose still works and stays readable', async ({ page }) => {
  await installTestAccount(page);
  await page.goto('/?oll-fixture=geometry-v2');
  await expect(page.getByTestId('oll-controls')).toBeAttached();
  const pause = page.getByRole('button', { name: '暂停 OLL 课程', exact: true, includeHidden: true });
  if (await pause.count()) await pause.evaluate((button: HTMLButtonElement) => button.click());
  const next = page.getByRole('button', { name: '下一 OLL Beat', exact: true, includeHidden: true });
  for (let i = 0; i < 80 && await next.isEnabled(); i++) {
    await next.evaluate((button: HTMLButtonElement) => button.click());
    await page.waitForTimeout(120);
  }
  await expect(next).toBeDisabled();
  await page.waitForTimeout(800);

  const directions = [[-120, -60], [110, 70], [-90, 80], [100, -70]] as const;
  const count = (await pressPoints(page)).length;
  expect(count).toBeGreaterThan(5);
  for (let i = 0; i < Math.min(count, 12); i++) {
    const point = (await pressPoints(page))[i];
    if (!point) continue;
    const before = await worldTransform(page);
    const [dx, dy] = directions[i % directions.length]!;
    expect(await drag(page, point, dx, dy), `drag ${i}`).toBe('');
    expect(await worldTransform(page), `drag ${i} moves the board`).not.toBe(before);
    await drag(page, { x: point.x + dx, y: point.y + dy }, -dx, -dy);
  }

  const word = (await pressPoints(page)).at(1)!;
  // Two quick presses, the second one dragged: the word the browser selects first goes as the board moves.
  await page.mouse.click(word.x, word.y);
  expect(await drag(page, word, -100, 60, 2)).toBe('');

  // A drag the browser takes away leaves no selection and no pan behind.
  const taken = (await pressPoints(page)).at(1)!;
  await page.mouse.move(taken.x, taken.y);
  await page.mouse.down();
  await page.mouse.move(taken.x - 40, taken.y - 20, { steps: 3 });
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, pointerType: 'mouse' })));
  const stopped = await worldTransform(page);
  await page.mouse.move(taken.x - 160, taken.y - 80, { steps: 4 });
  await page.mouse.up();
  expect(await selected(page)).toBe('');
  expect(await worldTransform(page)).toBe(stopped);

  // On purpose: a double click takes a word, in dark ink. A press on the board clears it.
  const text = await page.locator('.board-node:is([data-kind="note"], [data-kind="text"]) :is(p, li, h3, strong)').first().evaluate((line) => {
    const range = document.createRange();
    range.selectNodeContents(line);
    const box = range.getClientRects()[0]!;
    return { x: box.x + Math.min(20, box.width / 2), y: box.y + box.height / 2 };
  });
  await page.mouse.dblclick(text.x, text.y);
  expect(await selected(page)).not.toBe('');
  const inks = await page.locator('.board-node').evaluateAll((cards) => cards.map((card) => getComputedStyle(card, '::selection').color.match(/\d+/g)!.slice(0, 3).map(Number)));
  for (const ink of inks) expect(Math.max(...ink), 'dark ink on the light board').toBeLessThan(130);
  await page.mouse.click(text.x, text.y);
  expect(await selected(page)).toBe('');
});
