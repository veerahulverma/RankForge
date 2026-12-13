// Browser test of Stage 5: provider configuration, encrypted credentials, health, failover and routing.
// Uses only the sample-data providers, so it does not depend on the network.
// Needs the app running against the development database, like app-e2e.js.
// Usage: BASE_URL=http://localhost:3100 node scripts/providers-e2e.js
const { chromium } = require('playwright');
const { Client } = require('pg');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:3100';
const SHOTS = process.env.SHOTS;
for (const line of fs.readFileSync('.env.local', 'utf8').split('\n')) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + extra}`); };
const shot = async (page, name, fullPage = false) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(450); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); } };
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const pw = 'Correct-Horse-42';
const stamp = Date.now();
const KEY = `sim_e2e_key_${stamp}`;

(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  // The state a fresh install has; also restored at the end so the app is left serving live data.
  const restore = async () => {
    await db.query("delete from routing_rules");
    await db.query("delete from provider_health");
    await db.query("update providers set enabled = identifier in ('live-suggest','mock'), settings = '{}'::jsonb");
    await db.query("delete from provider_accounts where label <> 'default'");
    await db.query("update provider_accounts set credentials_enc = null, daily_quota = null, monthly_quota = null, rate_limit_per_min = null, status = 'active'");
    await db.query("update plugins set status = 'active'");
  };
  await restore();
  const browser = await chromium.launch();
  const errors = [];
  const register = async (email, name, role) => {
    const r = await (await browser.newContext()).request.post(`${BASE}/api/v1/auth/register`, { headers: { origin: BASE }, data: { name, email, password: pw } });
    if (r.status() !== 201) throw new Error(`register failed: ${await r.text()}`);
    const id = (await r.json()).data.user.id;
    await db.query('insert into user_roles (user_id, role_id) select $1, id from roles where key = $2', [id, role]);
    await db.query("insert into user_limit_overrides (user_id, limit_id, value) select $1, id, null from limit_definitions where key = 'keyword.searches'", [id]);
  };
  const session = async (email, viewport = { width: 1366, height: 850 }) => {
    const page = await (await browser.newContext({ viewport })).newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.goto(`${BASE}/login`);
    await page.fill('#email', email); await page.fill('#password', pw);
    await page.getByRole('button', { name: 'Log in' }).click();
    await page.waitForURL('**/dashboard');
    return page;
  };
  const adminEmail = `provadmin${stamp}@example.test`, analystEmail = `analyst${stamp}@example.test`;
  await register(adminEmail, 'Petra Provider', 'super_admin');
  await register(analystEmail, 'Ana Analyst', 'analyst');
  const page = await session(adminEmail);
  let n = 0;
  const source = async () => (await (await page.request.get(`${BASE}/api/v1/keywords/ideas/dataset?q=${encodeURIComponent(`e2e seed ${stamp} ${++n}`)}&country=US`)).json()).meta?.source?.providerId;
  const sheet = page.getByRole('dialog');
  const openProvider = async (name) => { await page.getByRole('button', { name, exact: true }).click(); await sheet.getByRole('heading', { name: 'Configuration' }).waitFor(); };
  const closeSheet = async () => { await sheet.getByRole('button', { name: 'Close' }).click(); await sheet.waitFor({ state: 'detached' }); };

  /* ── List ── */
  await page.goto(`${BASE}/admin?tab=providers`);
  await page.getByRole('table', { name: 'Data providers' }).waitFor();
  const rowOf = (name) => page.getByRole('table', { name: 'Data providers' }).locator('tr', { hasText: name });
  check('four providers are listed', (await page.getByRole('table', { name: 'Data providers' }).locator('tbody tr').count()) === 4);
  check('simulated providers are labelled as sample data and start switched off', await rowOf('Simulated provider A').getByText('Sample data').isVisible() && !(await page.getByRole('switch', { name: 'Simulated provider A enabled' }).isChecked()));
  check('the live provider is labelled live', await rowOf('Live search suggestions').getByText('Live', { exact: true }).isVisible());
  check('a provider without its key says so', await rowOf('Simulated provider A').getByText('Needs API key').isVisible());
  await shot(page, 'providers-list', true);

  /* ── Credentials ── */
  await openProvider('Simulated provider A');
  await sheet.getByRole('button', { name: 'Run health check' }).click();
  await sheet.getByText(/Health check failed/).waitFor();
  check('health check reports the missing key', (await sheet.getByText(/Health check failed/).innerText()).includes('auth_failed'));
  await sheet.getByRole('button', { name: 'Edit', exact: true }).click();
  await sheet.getByLabel('API key').fill(KEY);
  await sheet.getByRole('button', { name: 'Save account' }).click();
  await sheet.getByText('Key saved').waitFor();
  const stored = (await db.query("select a.credentials_enc from provider_accounts a join providers p on p.id = a.provider_id where p.identifier = 'sim-alpha'")).rows[0].credentials_enc;
  check('the key is stored encrypted', /^v1\./.test(stored) && !stored.includes(KEY));
  const apiText = await (await page.request.get(`${BASE}/api/v1/admin/providers/sim-alpha`)).text();
  check('the key is never sent back to the browser', !apiText.includes(KEY) && !(await page.content()).includes(KEY));
  const audit = (await db.query("select meta::text as m from audit_logs where action = 'provider.account_updated' order by created_at desc limit 1")).rows[0].m;
  check('the audit log records the change without the key', audit.includes('replaced') && !audit.includes(KEY));
  await sheet.getByRole('button', { name: 'Run health check' }).click();
  await sheet.getByText(/Health check passed/).waitFor();
  check('health check passes once the key is saved', true);
  await shot(page, 'provider-panel');
  await closeSheet();

  /* ── Sample provider in use, labelled as sample data ── */
  await page.getByRole('switch', { name: 'Live search suggestions enabled' }).click();
  await page.getByRole('switch', { name: 'Simulated provider A enabled' }).click();
  await until(async () => (await db.query("select count(*)::int n from providers where (identifier='sim-alpha' and enabled) or (identifier='live-suggest' and not enabled)")).rows[0].n === 2);
  check('requests go to the enabled provider with the best priority', (await source()) === 'sim-alpha');
  const ideas = await session(adminEmail);
  await ideas.goto(`${BASE}/keywords/ideas?q=${encodeURIComponent(`sample check ${stamp}`)}&country=US`);
  await ideas.getByText('Sample data.').first().waitFor({ timeout: 30000 });
  check('users are told when rows are sample data', true);

  /* ── Simulated failure, failover, circuit ── */
  await openProvider('Simulated provider A');
  await sheet.getByLabel('Failure rate (%)').fill('100');
  await sheet.getByLabel('Kind of failure').selectOption('quota_exhausted');
  await sheet.getByRole('button', { name: 'Save configuration' }).click();
  await sheet.getByText('Saved', { exact: true }).waitFor();
  check('a failing provider falls back to the next one', (await source()) === 'mock');
  await page.reload();
  await openProvider('Simulated provider A');
  await sheet.getByRole('button', { name: 'Resume now' }).waitFor();
  check('the failing provider is paused and the failure is shown', await sheet.getByText('Paused after failures').first().isVisible() && await sheet.getByText('quota_exhausted').first().isVisible());
  const before = (await db.query("select count(*)::int n from provider_requests r join providers p on p.id=r.provider_id where p.identifier='sim-alpha'")).rows[0].n;
  await source();
  const after = (await db.query("select count(*)::int n from provider_requests r join providers p on p.id=r.provider_id where p.identifier='sim-alpha'")).rows[0].n;
  check('a paused provider is not called', before === after);
  await shot(page, 'provider-paused');
  await sheet.getByLabel('Failure rate (%)').fill('0');
  await sheet.getByRole('button', { name: 'Save configuration' }).click();
  await sheet.getByText('Saved', { exact: true }).waitFor();
  await sheet.getByRole('button', { name: 'Resume now' }).click();
  await sheet.getByRole('button', { name: 'Resume now' }).waitFor({ state: 'detached' });
  check('"Resume now" puts it back in use', (await source()) === 'sim-alpha');
  await sheet.getByLabel('Time limit (ms)').fill('10');
  await sheet.getByRole('button', { name: 'Save configuration' }).click();
  await sheet.locator('p[role=alert]').first().waitFor();
  check('invalid configuration is refused with a message', true);
  await closeSheet();

  /* ── Routing ── */
  await page.reload();
  await page.getByLabel('Strategy').waitFor();
  await page.getByLabel('Strategy').selectOption('lowest_cost');
  await page.getByRole('button', { name: 'Save routing' }).click();
  await until(async () => (await db.query("select strategy from routing_rules where capability='keyword_ideas'")).rows[0]?.strategy === 'lowest_cost');
  check('lowest-cost routing starts with the free provider', (await source()) === 'mock');
  await page.getByLabel('Strategy').selectOption('manual');
  check('manual routing needs a provider before it can be saved', await page.getByRole('button', { name: 'Save routing' }).isDisabled());
  await page.getByLabel('Provider to use first').selectOption('sim-alpha');
  await page.getByRole('button', { name: 'Save routing' }).click();
  await until(async () => (await db.query("select strategy from routing_rules where capability='keyword_ideas'")).rows[0]?.strategy === 'manual');
  check('manual routing starts with the chosen provider', (await source()) === 'sim-alpha');
  check('a capability without providers says so', await page.getByText('No provider offers this yet').isVisible());
  await shot(page, 'providers-routing', true);

  /* ── Accounts and quotas ── */
  await openProvider('Simulated provider A');
  await sheet.getByRole('button', { name: 'Add account' }).click();
  await sheet.locator('#a-label-new').fill('Second key'); await sheet.locator('#a-day-new').fill('1'); await sheet.locator('#a-pri-new').fill('1');
  await sheet.locator('#a-cred-apiKey-new').fill(`${KEY}_b`);
  await sheet.getByRole('button', { name: 'Add account' }).click();
  await sheet.getByText('Second key').waitFor();
  check('a second account can be added', (await sheet.getByRole('heading', { name: 'Accounts (2)' }).count()) === 1);
  await source(); await source();
  await page.reload();
  await openProvider('Simulated provider A');
  const second = sheet.locator('li', { hasText: 'Second key' });
  check('an account stops at its daily quota and the next one takes over', await second.getByText('1 of 1').isVisible() && (await source()) === 'sim-alpha');
  await second.getByRole('button', { name: 'Delete' }).click();
  await second.getByRole('button', { name: 'Delete', exact: true }).click();
  await sheet.getByRole('heading', { name: 'Accounts (1)' }).waitFor();
  check('an account can be deleted, but not the last one', (await sheet.getByRole('button', { name: 'Delete' }).count()) === 0);
  await closeSheet();

  /* ── Read-only role ── */
  const analyst = await session(analystEmail);
  await analyst.goto(`${BASE}/admin?tab=providers`);
  await analyst.getByRole('table', { name: 'Data providers' }).waitFor();
  check('a read-only role cannot switch providers', await analyst.getByRole('switch', { name: 'Mock data provider enabled' }).isDisabled());
  await analyst.getByRole('button', { name: 'Mock data provider', exact: true }).click();
  await analyst.getByRole('dialog').getByRole('heading', { name: 'Configuration' }).waitFor();
  check('and sees no save, test or account buttons', (await analyst.getByRole('dialog').getByRole('button', { name: /Save|Run health check|Add account|Edit/ }).count()) === 0);
  check('the API refuses its writes too', (await analyst.request.patch(`${BASE}/api/v1/admin/providers/mock`, { headers: { origin: BASE }, data: { enabled: false } })).status() === 403);

  /* ── Mobile ── */
  const mob = await session(adminEmail, { width: 360, height: 740 });
  await mob.goto(`${BASE}/admin?tab=providers`); await mob.getByRole('table', { name: 'Data providers' }).waitFor(); await mob.waitForTimeout(600);
  const over = await mob.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  // On failure, name the outermost elements that stick out past the screen.
  const wide = over <= 1 ? [] : await mob.evaluate(() => [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > 361 && el.parentElement.getBoundingClientRect().right <= 361).slice(0, 6).map((el) => `${el.tagName}.${String(el.className).slice(0, 80)}<${el.parentElement.tagName}.${String(el.parentElement.className).slice(0, 60)}`));
  check('no horizontal overflow at 360px on the providers tab', over <= 1, `overflow ${over}px: ${wide.join(' | ')}`);
  await mob.getByRole('button', { name: 'Simulated provider A', exact: true }).click();
  await mob.getByRole('dialog').getByRole('heading', { name: 'Configuration' }).waitFor();
  const inside = await until(async () => { const b = await mob.getByRole('dialog').boundingBox(); return b.x >= 0 && b.x + b.width <= 360.5; }, 3000);
  const inner = await mob.getByRole('dialog').evaluate((el) => { const s = el.querySelector('.overflow-y-auto'); return s.scrollWidth - s.clientWidth; });
  check('the provider panel fits a 360px screen', inside && inner <= 1, `inner overflow ${inner}px`);
  await shot(mob, 'mobile-provider-panel');

  await restore();
  check('no browser console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await db.end(); await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
