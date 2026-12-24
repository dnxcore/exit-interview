import { expect, test, type Page } from '@playwright/test';

const doors = (page: Page) => page.getByTestId('door');
const holders = (page: Page) => page.getByTestId('holder').locator('strong');
const press = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).click();

async function demoTeam(page: Page) {
  await page.goto('/');
  await press(page, 'Set up a demo team');
  await expect(holders(page)).toHaveText(['Dev', 'Dev', 'Dev', 'Dev', 'Dev']);
}

test('five contracts move together or not at all, and the old key is refused', async ({ page }) => {
  await demoTeam(page);

  await press(page, 'Check what Dev’s key can do now');
  await expect(page.getByTestId('control-summary')).toHaveText('5 of 5 accepted.');

  // One contract changes hands after the approval: the handover must move nothing.
  await press(page, 'Approve as Sam');
  await press(page, /Rehearse a failure/);
  await expect(page.getByText('no longer holds Fee switch')).toBeVisible();
  await press(page, 'Send it anyway');
  await expect(page.getByTestId('handover-failed')).toContainText('moved nothing');
  await expect(holders(page)).toHaveText(['Dev', 'Dev', 'Dev', 'Dev', 'A spare key']);
  await press(page, 'Put Fee switch back');
  await expect(holders(page)).toHaveText(['Dev', 'Dev', 'Dev', 'Dev', 'Dev']);

  await press(page, 'Approve as Sam');
  await press(page, 'Hand over as Dev');
  await expect(page.getByTestId('handover-result')).toContainText('All moved in one transaction');
  await expect(holders(page)).toHaveText(['Sam', 'Sam', 'Sam', 'Sam', 'Sam']);

  await press(page, 'Try Dev’s key on all 5');
  await expect(page.getByTestId('proof-summary')).toHaveText('5 of 5 refused on the ledger.');
  await expect(page.getByText('The contract asked for Sam’s signature.')).toHaveCount(5);

  // What the page recorded is still there after a reload.
  await page.reload();
  await expect(page.getByTestId('proof-summary')).toHaveText('5 of 5 refused on the ledger.');
});

test('two people on two computers, and a contract added by hand', async ({ page, browser }) => {
  await demoTeam(page);

  // Take the payroll off and add it again by its address; the page works out what it is.
  const payroll = doors(page).filter({ hasText: 'Payroll' });
  const address = await payroll.locator('a').first().getAttribute('title');
  await press(page, 'Take Payroll off the list');
  await expect(doors(page)).toHaveCount(4);
  await page.getByLabel('Contract address').fill('GNOTACONTRACT');
  await page.getByLabel('Kind').selectOption('admin');
  await press(page, 'Add to the list');
  await expect(page.getByRole('status')).toContainText('should start with C');
  await page.getByLabel('Kind').selectOption('');
  await page.getByLabel('Contract address').fill(address!);
  await page.getByLabel('What you call it').fill('Salaries');
  await press(page, 'Add to the list');
  await expect(doors(page).filter({ hasText: 'Salaries' })).toContainText('OpenZeppelin');

  await press(page, 'Approve as Sam');
  await expect(page.getByText('Sam signed a handover of 5 contracts')).toBeVisible();

  // The leaver's computer: an empty page, and only the leaver's key. The approval arrives as text.
  const { approval, leaver, storageKey } = await page.evaluate(() => {
    const storageKey = Object.keys(localStorage).find((k) => k.startsWith('exit-interview:'))!;
    const saved = JSON.parse(localStorage.getItem(storageKey)!);
    return { approval: saved.approval as string, leaver: saved.leaver, storageKey };
  });
  const theirs = await (await browser.newContext()).newPage();
  await theirs.goto('/');
  await theirs.evaluate(
    ([key, person]) => localStorage.setItem(key as string, JSON.stringify({ leaver: person })),
    [storageKey, leaver],
  );
  await theirs.reload();
  await theirs.getByText('I am leaving, and was sent an approval').click();
  await theirs.getByLabel('Approval sent by the new admin').fill(approval);
  await press(theirs, 'Open it');
  await expect(doors(theirs)).toHaveCount(5);
  await press(theirs, 'Hand over as Dev');
  await expect(theirs.getByTestId('handover-result')).toContainText('All moved in one transaction');
  await expect(holders(theirs)).toHaveText(Array(5).fill('New admin'));

  // The new admin's page sees it from the ledger.
  await press(page, 'Read again');
  await expect(holders(page)).toHaveText(Array(5).fill('Sam'));
});
