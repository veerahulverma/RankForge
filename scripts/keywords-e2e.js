// Browser test of Stage 6: shareable links, saved filters, keyword lists, background exports and table preferences.
// Needs the app AND the worker running against the development database (exports are built by the worker).
// Usage: BASE_URL=http://localhost:3100 node scripts/keywords-e2e.js
const { chromium } = require('playwright');
const { Client } = require('pg');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:3100';
const SHOTS = process.env.SHOTS;
for (const line of fs.readFileSync('.env.local', 'utf8').split('\n')) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + extra}`); };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(450); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
const until = async (fn, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return true; } catch { /* retry */ } await new Promise((r) => setTimeout(r, 150)); } return false; };
const pw = 'Correct-Horse-42';
const stamp = Date.now();
const SEED = 'running shoes';

(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const errors = [];
  const register = async (email, name) => {
    const r = await (await browser.newContext()).request.post(`${BASE}/api/v1/auth/register`, { headers: { origin: BASE }, data: { name, email, password: pw } });
    if (r.status() !== 201) throw new Error(`register failed: ${await r.text()}`);
    return (await r.json()).data.user.id;
  };
  const session = async (email, viewport = { width: 1366, height: 850 }) => {
    const ctx = await browser.newContext({ viewport, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.goto(`${BASE}/login`);
    await page.fill('#email', email); await page.fill('#password', pw);
    await page.getByRole('button', { name: 'Log in' }).click();
    await page.waitForURL('**/dashboard');
    return page;
  };
  const email = `kw${stamp}@example.test`, otherEmail = `kwother${stamp}@example.test`;
  const userId = await register(email, 'Kira Keyword');
  await register(otherEmail, 'Omar Other');
  const page = await session(email);
  const total = async () => Number((await page.getByTestId('result-total').textContent()).replace(/,/g, ''));
  const ideasUrl = (extra = '') => `${BASE}/keywords/ideas?q=${encodeURIComponent(SEED)}&country=US${extra}`;
  const openIdeas = async (extra) => { await page.goto(ideasUrl(extra)); await page.getByTestId('result-total').waitFor({ timeout: 30000 }); await page.locator('tbody tr button.text-link').first().waitFor({ timeout: 30000 }); };
  const keywords = () => page.locator('tbody tr[aria-rowindex] td:nth-child(2)').allTextContents();

  /* ── Navigation ── */
  await page.getByRole('button', { name: 'Keyword lists' }).first().click();
  await page.waitForURL('**/keywords/lists');
  check('the sidebar opens Keyword lists', await page.getByRole('heading', { name: 'Keyword lists' }).isVisible());
  check('an account with no lists sees an empty state, not a blank page', await until(() => page.getByText('No lists yet').isVisible()));
  check('the page states the plan allowance', await until(() => page.getByText(/0 of \d+ lists used on your plan/).isVisible()));

  /* ── Shareable links ── */
  await openIdeas();
  const all = await total();
  check('keyword ideas load', all > 5, `total ${all}`);
  // A word that some, but not all, of this account's ideas contain — so the filter visibly narrows the table.
  const rows = (await (await page.request.get(`${BASE}/api/v1/keywords/ideas/dataset?q=${encodeURIComponent(SEED)}&country=US`)).json()).data;
  const counts = {};
  for (const r of rows) for (const w of new Set(r.keyword.split(' '))) if (!SEED.split(' ').includes(w) && /^[a-z]{3,}$/.test(w)) counts[w] = (counts[w] || 0) + 1;
  const TERM = Object.entries(counts).filter(([, n]) => n >= 3 && n < rows.length).sort((a, b) => b[1] - a[1])[0][0];
  await openIdeas(`&inc=${TERM}&sort=keyword:asc`);
  const filtered = await total();
  const names = await keywords();
  check('a link with filters opens the filtered view', filtered > 0 && filtered < all && names.every((k) => k.includes(TERM)), `${filtered} of ${all}`);
  check('a link with a sort opens the sorted view', JSON.stringify(names) === JSON.stringify([...names].sort((a, b) => a.localeCompare(b))));
  check('the active filter is shown as a chip', await page.getByText(new RegExp(`Include.*${TERM}`, 'i')).first().isVisible());
  await page.locator('thead').getByRole('button', { name: /^Keyword/ }).click();
  check('changing the sort in the table updates the link', await until(async () => new URL(page.url()).searchParams.get('sort') === 'keyword:desc'), page.url());
  check('the link keeps the keyword, country and filter', page.url().includes('q=running') && page.url().includes('country=US') && page.url().includes(`inc=${TERM}`));
  await page.getByRole('button', { name: 'Copy link' }).click();
  check('Copy link confirms', await until(() => page.getByRole('button', { name: 'Link copied' }).isVisible()));
  check('the copied link is the current view', (await page.evaluate(() => navigator.clipboard.readText())) === page.url() && page.url().includes('sort=keyword%3Adesc'));
  await page.goto(ideasUrl('&type=nonsense&vmin=abc&sort=hack:desc'));
  await page.getByTestId('result-total').waitFor({ timeout: 30000 });
  check('a link with invalid values still opens (values ignored)', await until(async () => (await total()) === all));

  /* ── Saved filters ── */
  await openIdeas(`&inc=${TERM}`);
  await page.getByRole('button', { name: /Saved filters/ }).click();
  check('the saved filters menu explains itself when empty', await page.getByText('Nothing saved yet').isVisible());
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save filters' }).click();
  await page.fill('#saved-filter-name', 'Best of');
  await shot(page, 'saved-filter-name');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.locator('#saved-filter-name').waitFor({ state: 'detached' });
  await openIdeas();
  check('Save filters is unavailable while nothing is filtered', await page.getByRole('button', { name: 'Save filters' }).isDisabled());
  await page.getByRole('button', { name: /Saved filters/ }).click();
  await shot(page, 'saved-filters-menu');
  await page.getByRole('menuitem', { name: 'Best of' }).click();
  check('applying a saved filter filters the table', await until(async () => (await total()) === filtered));
  check('applying a saved filter updates the link', new URL(page.url()).searchParams.get('inc') === TERM);
  await page.getByRole('button', { name: 'Save filters' }).click();
  await page.fill('#saved-filter-name', 'best OF');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  check('a duplicate saved-filter name is refused with a reason', await until(() => page.getByText('You already have a saved filter with this name.').isVisible()));
  await page.keyboard.press('Escape');

  /* ── Add to list ── */
  await openIdeas();
  const boxes = page.getByRole('checkbox', { name: /^Select (?!all)/ });
  const picked = [];
  for (let i = 1; i <= 3; i++) { picked.push((await boxes.nth(i).getAttribute('aria-label')).replace('Select ', '')); await boxes.nth(i).click(); }
  check('selecting rows shows the selection bar', await page.getByText('3 selected').isVisible());
  await page.getByRole('button', { name: 'Add to list' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByText('3 keywords selected').waitFor();
  const LIST = `Campaign ${stamp}`;
  await sheet.locator('#new-list-name').fill(LIST);
  await page.waitForTimeout(450);
  await shot(page, 'add-to-list');
  await sheet.getByRole('button', { name: 'Create and add' }).click();
  check('the keywords are added to a new list', await sheet.getByText(/Added 3 keywords to/).isVisible({ timeout: 15000 }).catch(() => false) || await until(() => sheet.getByText(/Added 3 keywords to/).isVisible()));
  await sheet.getByRole('link', { name: 'Open list' }).click();
  await page.waitForURL('**/keywords/lists/*');
  await page.getByTestId('list-total').waitFor();
  check('the list page shows the saved keywords', (await page.getByTestId('list-total').textContent()) === '3' && await page.getByRole('link', { name: picked[0], exact: true }).isVisible());
  check('saved keywords say where their numbers came from', (await page.locator('tbody tr').first().textContent()).match(/Live search suggestions|Sample data/) !== null);
  const listUrl = page.url();

  /* ── Row menu: one keyword into the existing list ── */
  await openIdeas();
  const firstKw = (await keywords())[0];
  await page.getByRole('button', { name: `Actions for ${firstKw}`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save to list' }).click();
  await sheet.getByRole('button', { name: new RegExp(LIST) }).click();
  check('a single keyword can be saved from the row menu', await until(() => sheet.getByText(/Added [01] keywords? to/).isVisible()));
  await page.keyboard.press('Escape');

  /* ── Working in a list ── */
  await page.goto(listUrl);
  await page.getByTestId('list-total').waitFor();
  const before = Number(await page.getByTestId('list-total').textContent());
  await page.getByRole('button', { name: 'Add keywords' }).click();
  await page.fill('#add-keywords', 'zebra crossing shoes\nQuartz Runner, zebra crossing shoes');
  await page.getByRole('button', { name: /^Add 3 keywords$/ }).click();
  check('typed keywords are added and duplicates skipped', await until(async () => Number(await page.getByTestId('list-total').textContent()) === before + 2));
  check('typed keywords are marked as added by hand, without numbers', await page.locator('tr', { hasText: 'quartz runner' }).getByText('Added by hand').isVisible());
  const row = page.locator('tr', { hasText: 'quartz runner' });
  await row.getByRole('button', { name: 'Add a note' }).click();
  await page.getByLabel('Note for quartz runner').fill('Landing page idea');
  await row.getByRole('button', { name: 'Save' }).click();
  check('a note is saved on a keyword', await until(() => row.getByText('Landing page idea').isVisible()));
  await shot(page, 'list-detail');
  await page.getByLabel('Search this list').fill('zebra');
  check('searching the list narrows it', await until(async () => (await page.getByTestId('list-total').textContent()) === '1'));
  await page.getByLabel('Search this list').fill('zzzz-nothing');
  check('a search with no match explains itself', await until(() => page.getByText('No keywords match your search').isVisible()));
  await page.getByRole('button', { name: 'Clear search' }).click();
  await until(async () => Number(await page.getByTestId('list-total').textContent()) === before + 2);
  await page.getByRole('checkbox', { name: 'Select zebra crossing shoes' }).click();
  await page.getByRole('button', { name: 'Remove from list' }).click();
  check('selected keywords are removed', await until(async () => Number(await page.getByTestId('list-total').textContent()) === before + 1));

  /* ── Exports ── */
  let [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), (async () => { await page.getByRole('button', { name: 'Export', exact: true }).click(); await page.getByRole('menuitem', { name: 'Excel (XLSX)' }).click(); })()]);
  const xlsx = fs.readFileSync(await dl.path());
  check('a list exports as an XLSX file built in the background', dl.suggestedFilename().endsWith('.xlsx') && xlsx.subarray(0, 2).toString() === 'PK' && xlsx.length > 500, dl.suggestedFilename());
  check('the page says when the export is ready', await page.getByTestId('export-status').getByText(/is ready \(\d+ rows\)/).isVisible());
  await shot(page, 'export-ready');

  await openIdeas(`&inc=${TERM}`);
  [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), (async () => { await page.getByRole('button', { name: 'Export', exact: true }).click(); await page.getByRole('menuitem', { name: 'CSV' }).click(); })()]);
  const csv = fs.readFileSync(await dl.path(), 'utf8').replace(/^﻿/, '').trim().split('\r\n');
  check('the filtered view exports as CSV with exactly the filtered rows', csv[0].startsWith('Keyword,Country') && csv.length === filtered + 1 && csv.slice(1).every((l) => l.includes(TERM)), `${csv.length - 1} rows, expected ${filtered}`);
  const boxes2 = page.getByRole('checkbox', { name: /^Select (?!all)/ });
  await boxes2.nth(0).click(); await boxes2.nth(1).click();
  [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), (async () => { await page.getByRole('button', { name: 'Export selected' }).click(); await page.getByRole('menuitem', { name: 'JSON' }).click(); })()]);
  const json = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  check('a selection exports as JSON with its source', json.rows.length === 2 && typeof json.meta.source === 'string' && typeof json.meta.sampleData === 'boolean');

  await page.goto(`${BASE}/keywords/exports`);
  await page.getByRole('heading', { name: 'Exports' }).waitFor();
  check('the Exports page lists the three files as ready', await until(async () => (await page.getByText('Ready', { exact: true }).count()) === 3));
  await shot(page, 'exports');
  const href = await page.getByRole('link', { name: 'Download' }).first().getAttribute('href');
  const again = await page.request.get(`${BASE}${href}`);
  check('a ready export can be downloaded again', again.status() === 200 && /attachment/.test(again.headers()['content-disposition'] || ''));
  await page.getByRole('button', { name: /^Delete / }).first().click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  check('an export can be deleted after confirming', await until(async () => (await page.getByText('Ready', { exact: true }).count()) === 2));
  check('the deleted file is gone', (await page.request.get(`${BASE}${href}`)).status() === 404);
  const usage = (await (await page.request.get(`${BASE}/api/v1/me/usage`)).json()).data.find((l) => l.key === 'keyword.exports');
  check('exports are counted against the plan', usage.used === 3, JSON.stringify(usage));

  /* ── Table preferences ── */
  await openIdeas();
  const headers = () => page.locator('thead th[data-col]').evaluateAll((ths) => ths.map((t) => t.dataset.col));
  const h0 = await headers();
  await page.getByRole('button', { name: 'Columns' }).click();
  const second = h0[1];
  const label = await page.locator(`[data-testid=column-list] li`).nth(1).locator('label').textContent();
  await page.getByRole('button', { name: `Move ${label.trim()} earlier` }).click();
  await shot(page, 'columns');
  const h1 = await headers();
  check('a column can be moved from the Columns panel', h1[0] === second, `${h0} → ${h1}`);
  await page.keyboard.press('Escape');
  const th = page.locator(`thead th[data-col="${h1[0]}"]`);
  const w0 = (await th.boundingBox()).width;
  const handle = th.getByRole('separator');
  await handle.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  const w1 = (await th.boundingBox()).width;
  check('a column can be resized from the keyboard', Math.round(w1 - w0) === 64, `${w0} → ${w1}`);
  const hb = await handle.boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down(); await page.mouse.move(hb.x + hb.width / 2 + 40, hb.y + hb.height / 2, { steps: 4 }); await page.mouse.up();
  const w2 = (await th.boundingBox()).width;
  check('a column can be resized by dragging its edge', Math.abs(w2 - w1 - 40) <= 3, `${w1} → ${w2}`);
  await page.getByLabel('Rows per page').selectOption('500');
  await page.waitForTimeout(300);
  const shown = Math.min(all, 500);
  const inDom = await page.locator('tbody tr[aria-rowindex]').count();
  if (shown > 80) {
    check('a long page renders only the rows near the viewport', inDom < shown && inDom >= 10, `${inDom} of ${shown} in the document`);
    await page.getByTestId('ideas-scroller').evaluate((el) => el.scrollTo(0, el.scrollHeight));
    check('scrolling to the end shows the last row', await until(async () => (await page.locator(`tbody tr[aria-rowindex="${shown + 1}"]`).count()) === 1));
    const gap = await page.getByTestId('ideas-scroller').evaluate((el) => { const last = el.querySelector('tbody tr[aria-rowindex]:last-of-type'); return Math.abs(el.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom); });
    check('the last row sits at the bottom of the scroll area (row heights add up)', gap < 20, `gap ${gap}`);
    await shot(page, 'ideas-500-rows-end');
  } else check(`windowing not exercised: only ${shown} rows available`, true);
  await page.reload();
  await page.locator('tbody tr[aria-rowindex]').first().waitFor({ timeout: 30000 });
  check('column order, width and page size survive a reload', await until(async () => (await headers())[0] === second && Math.abs((await th.boundingBox()).width - w2) <= 2 && (await page.getByLabel('Rows per page').inputValue()) === '500'));
  await page.getByRole('button', { name: 'Columns' }).click();
  await page.getByRole('button', { name: 'Reset' }).click();
  check('Reset restores the default columns', JSON.stringify(await headers()) === JSON.stringify(h0));
  await page.keyboard.press('Escape');
  await page.getByLabel('Rows per page').selectOption('25');
  await shot(page, 'ideas-toolbar');

  /* ── Limits and privacy ── */
  await db.query("insert into user_limit_overrides (user_id, limit_id, value) select $1, id, 1 from limit_definitions where key = 'keyword.lists'", [userId]);
  await page.goto(`${BASE}/keywords/lists`);
  await page.fill('#list-name', 'One too many');
  await page.getByRole('button', { name: 'Create list' }).click();
  check('the plan limit on lists is enforced with a clear message', await until(() => page.getByText(/Your plan allows 1 keyword list\./).isVisible()));
  await shot(page, 'lists-limit');
  const other = await session(otherEmail);
  await other.goto(listUrl);
  check("another user cannot open someone's list", await until(() => other.getByText('This list does not exist').isVisible()));
  check('another user sees none of the exports', (await (await other.request.get(`${BASE}/api/v1/keywords/exports`)).json()).data.length === 0);

  /* ── Rename and delete ── */
  await page.getByRole('button', { name: `Rename ${LIST}` }).click();
  await page.getByLabel('List name').fill(`${LIST} v2`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  check('a list can be renamed', await until(() => page.getByRole('link', { name: `${LIST} v2` }).isVisible()));

  /* ── Mobile ── */
  const m = await session(email, { width: 360, height: 740 });
  const noOverflow = () => m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  await m.goto(`${BASE}/keywords/lists`);
  await m.getByRole('link', { name: `${LIST} v2` }).waitFor();
  check('mobile: lists page fits the screen', await noOverflow());
  await m.getByRole('link', { name: `${LIST} v2` }).click();
  await m.getByTestId('list-total').waitFor();
  check('mobile: list page fits the screen', await noOverflow());
  await shot(m, 'mobile-list');
  await m.goto(`${BASE}/keywords/exports`);
  await m.getByText('Ready', { exact: true }).first().waitFor();
  check('mobile: exports page fits the screen', await noOverflow());
  await m.goto(ideasUrl());
  await m.getByTestId('result-total').waitFor({ timeout: 30000 });
  check('mobile: keyword ideas with the new toolbar fits the screen', await noOverflow());
  await shot(m, 'mobile-ideas');

  await page.getByRole('button', { name: `Delete ${LIST} v2` }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  check('a list is deleted after confirming', await until(() => page.getByText('No lists yet').isVisible()));

  check('no browser errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  await db.end();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
