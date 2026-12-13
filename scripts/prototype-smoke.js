// Functional smoke test of the theme prototypes. Usage: BASE_URL=http://localhost:3100 node scripts/prototype-smoke.js
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:3100';
const results = [];
const check = (name, ok, extra = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const count = async (page) => Number((await page.getByTestId('result-total').innerText()).replace(/,/g, ''));
const firstKw = (page) => page.locator('tbody tr').first().locator('td').nth(1).locator('button');

(async () => {
  const browser = await chromium.launch();
  for (const t of ['a', 'b', 'c', 'd', 'e']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}/preview#${t}-ideas-light`);
    await page.waitForSelector('tbody tr td:nth-child(2) button');
    const total = await count(page);
    check(`${t}: ideas load`, total > 1000, `(${total})`);

    // sort by volume ascending (click toggles desc -> asc)
    const firstBefore = await firstKw(page).innerText();
    await page.locator('thead').getByRole('button', { name: /^Volume/ }).click();
    await page.waitForTimeout(500);
    const firstAfter = await firstKw(page).innerText();
    check(`${t}: sorting changes order`, firstBefore !== firstAfter);

    // pagination
    await page.getByRole('button', { name: 'Next page' }).click();
    await page.waitForTimeout(500);
    check(`${t}: pagination`, await page.locator('text=/Page 2 of/').count() === 1);

    // filter: questions category via tabs or select
    if (await page.getByRole('tab', { name: /^Questions/ }).count()) await page.getByRole('tab', { name: /^Questions/ }).click();
    else await page.getByLabel('Idea type').first().selectOption('questions');
    await page.waitForTimeout(500);
    const q = await count(page);
    check(`${t}: category filter`, q > 0 && q < total, `(${q})`);
    check(`${t}: category resets to page 1`, await page.locator('text=/Page 1 of/').count() === 1);

    // selection + select all matching
    await page.getByLabel('Select all rows on this page').click();
    check(`${t}: page selection`, await page.locator('text=/25 selected/').count() === 1);
    await page.getByRole('button', { name: /Select all \d+ matching/ }).click();
    check(`${t}: select all matching`, await page.locator(`text=/^${q} selected$/`).count() === 1);

    // open keyword overview from the table
    await firstKw(page).click();
    await page.waitForSelector('text=Keyword overview:');
    await page.waitForSelector('text=SERP overview');
    check(`${t}: keyword opens overview with SERP`, true);
    check(`${t}: mock data is labelled`, await page.locator('text=/Mock/').count() > 0);

    // dark mode
    await page.goto(`${BASE}/preview#${t}-dashboard-dark`); await page.reload();
    await page.waitForTimeout(400);
    check(`${t}: dark mode applies`, await page.evaluate(() => document.documentElement.classList.contains('dark')));

    // login validation
    await page.goto(`${BASE}/preview#${t}-login-light`); await page.reload();
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    check(`${t}: login validation errors`, await page.getByRole('alert').count() >= 2);
    await page.getByLabel('Email').fill('user@example.com');
    await page.locator('#password').fill('correct horse');
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    check(`${t}: login valid submit`, await page.locator('text=Continue to dashboard').count() === 1);
    check(`${t}: no page errors`, errors.length === 0, errors.join(' | '));
    await page.close();

    // mobile navigation
    const m = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await m.goto(`${BASE}/preview#${t}-dashboard-light`);
    await m.waitForTimeout(600);
    const menu = m.getByRole('button', { name: 'Open menu' });
    if (await menu.isVisible()) await menu.click(); else await m.getByRole('button', { name: 'More' }).click();
    await m.getByRole('dialog').getByRole('button', { name: 'Keyword ideas' }).click();
    await m.waitForSelector('text=Keyword ideas for');
    check(`${t}: mobile navigation`, true);
    await m.getByRole('button', { name: /Filters/ }).first().click();
    await m.getByRole('dialog').getByRole('button', { name: 'Easy 0–29' }).click();
    await m.waitForTimeout(600);
    check(`${t}: mobile filter sheet applies filter`, await m.getByRole('dialog').locator('text=/Show [\\d,]+ results/').count() === 1 && !(await m.getByRole('dialog').locator('text=Show 1,276 results').count()));
    await m.close();
  }
  await browser.close();
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error('ERROR', e.message.split('\n')[0]); process.exit(1); });
