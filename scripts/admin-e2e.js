// Browser test of Stage 4: admin panel, plans, usage limits and simulated billing.
// Needs the app running against the development database, like app-e2e.js.
// Usage: BASE_URL=http://localhost:3100 node scripts/admin-e2e.js
const { chromium } = require('playwright');
const { Client } = require('pg');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:3100';
const SHOTS = process.env.SHOTS;
for (const line of fs.readFileSync('.env.local', 'utf8').split('\n')) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + extra}`); };
// Full-page capture restarts the slide-in animation of an open panel, so panels are captured at viewport size.
const shot = async (page, name, fullPage = true) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }); } };
const pw = 'Correct-Horse-42';
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
const stamp = Date.now();
const TAG = String(stamp).slice(-6); // keeps names unique when the script is run again on the same database

(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const errors = [];
  const session = async (email, viewport = { width: 1366, height: 850 }) => {
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.goto(`${BASE}/login`);
    await page.fill('#email', email); await page.fill('#password', pw);
    await page.getByRole('button', { name: 'Log in' }).click();
    await page.waitForURL('**/dashboard');
    return { ctx, page };
  };
  const register = async (email, name, role) => {
    const r = await (await browser.newContext()).request.post(`${BASE}/api/v1/auth/register`, { headers: { origin: BASE }, data: { name, email, password: pw } });
    if (r.status() !== 201) throw new Error(`register failed: ${await r.text()}`);
    const id = (await r.json()).data.user.id;
    if (role) await db.query('insert into user_roles (user_id, role_id) select $1, id from roles where key = $2', [id, role]);
    return id;
  };
  const adminEmail = `admin${stamp}@example.test`, userEmail = `member${stamp}@example.test`, supportEmail = `support${stamp}@example.test`;
  await register(adminEmail, 'Ada Admin', 'super_admin');
  const userId = await register(userEmail, 'Mia Member');
  await register(supportEmail, 'Sam Support', 'support');
  // Start from a known state so the script can be re-run.
  await db.query("delete from system_settings");
  await db.query("update plugins set status = 'active'");

  /* ── A normal user has no admin area ── */
  const user = await session(userEmail);
  await user.page.goto(`${BASE}/admin`);
  await user.page.waitForURL('**/dashboard');
  check('non-staff user is sent away from /admin', new URL(user.page.url()).pathname === '/dashboard');
  check('non-staff user sees no admin navigation', (await user.page.getByRole('button', { name: 'Admin dashboard' }).count()) === 0);
  check('admin API refuses a non-staff user with 403', (await user.page.request.get(`${BASE}/api/v1/admin/users`)).status() === 403);

  /* ── User: plan and usage ── */
  await user.page.getByText('You are on the Free plan.').waitFor();
  check('dashboard shows the plan and usage', await until(() => user.page.getByText('0 of 10 used').isVisible()));
  await user.page.getByRole('link', { name: 'Manage plan' }).click();
  await user.page.waitForURL('**/settings?tab=plan');
  await user.page.getByRole('heading', { name: 'Available plans' }).waitFor();
  check('plan page says billing is simulated', await user.page.getByText('Billing is simulated.').isVisible());
  await shot(user.page, 'user-plan');
  await user.page.getByRole('button', { name: 'Switch to Pro' }).click();
  await user.page.getByText('Plan changed. Your new limits apply now.').waitFor();
  check('switching plan applies the new limit at once', await user.page.getByText('0 of 300 used').first().isVisible());
  check('a simulated invoice is listed', await user.page.getByText(/Simulated · paid/).first().isVisible());
  await user.page.getByRole('button', { name: 'Cancel subscription' }).click();
  await user.page.getByRole('button', { name: 'Cancel plan' }).click();
  await user.page.getByText(/cancelled, active until/).waitFor();
  check('cancelling keeps the plan until the period ends', true);

  /* ── Admin: overview ── */
  const admin = await session(adminEmail);
  check('staff see the admin navigation', await until(() => admin.page.getByRole('button', { name: 'Admin dashboard' }).first().isVisible()));
  await admin.page.getByRole('button', { name: 'Admin dashboard' }).first().click();
  await admin.page.waitForURL('**/admin');
  await admin.page.getByRole('heading', { name: 'New registrations' }).waitFor();
  check('overview shows totals', await admin.page.getByText('Simulated revenue').isVisible() && await admin.page.getByText('No real payments: billing is simulated').isVisible());
  check('overview draws charts', (await admin.page.locator('.recharts-surface').count()) >= 2);
  await admin.page.selectOption('#stats-range', '7');
  await admin.page.waitForTimeout(600);
  check('overview period can be changed', (await admin.page.locator('#stats-range').inputValue()) === '7');
  await shot(admin.page, 'admin-overview');

  /* ── Admin: users ── */
  await admin.page.getByRole('tab', { name: 'Users' }).click();
  await admin.page.getByLabel('Search users').fill(userEmail);
  await admin.page.getByRole('button', { name: userEmail }).waitFor();
  check('user search finds the account', await until(async () => (await admin.page.locator('tbody tr').count()) === 1));
  await admin.page.getByRole('button', { name: userEmail }).click();
  const sheet = admin.page.getByRole('dialog');
  await sheet.getByText('Limits and usage').waitFor();
  check('user detail shows plan and sessions', await sheet.locator('span', { hasText: /^Pro$/ }).isVisible() && await sheet.getByText(/Active sessions \([12]\)/).isVisible());
  await admin.page.waitForTimeout(500);
  await shot(admin.page, 'admin-user', false);
  // Limit overrides: 1 search per day, 5 results per search.
  await sheet.getByLabel('Override for Keyword searches').fill('1');
  await sheet.locator('li', { hasText: 'Keyword searches' }).getByRole('button', { name: 'Set', exact: true }).click();
  await sheet.getByText('0 of 1 this day').waitFor();
  await sheet.getByLabel('Override for Results per search').fill('5');
  await sheet.locator('li', { hasText: 'Results per search' }).getByRole('button', { name: 'Set', exact: true }).click();
  await sheet.getByText('5 per request').waitFor();
  check('admin can override a user\'s limits', (await sheet.getByText('override for this user').count()) === 2);

  /* ── The user now runs into those limits ── */
  await user.page.goto(`${BASE}/keywords/ideas?q=trail%20shoes&country=US`);
  await user.page.getByText(/Showing the first 5 of/).waitFor({ timeout: 60000 });
  check('results are cut to the per-search cap, with a notice', (await user.page.locator('tbody tr').count()) === 5);
  await shot(user.page, 'user-capped');
  await user.page.goto(`${BASE}/keywords/ideas?q=road%20bikes&country=US`);
  await user.page.getByText('You have reached your plan limit').waitFor({ timeout: 30000 });
  check('a search beyond the limit is refused with a clear message', await user.page.getByRole('link', { name: 'See plans' }).isVisible());
  await shot(user.page, 'user-limit');
  await user.page.goto(`${BASE}/keywords/ideas?q=trail%20shoes&country=US`);
  await user.page.getByText(/Showing the first 5 of/).waitFor({ timeout: 30000 });
  check('an earlier search can still be re-opened', true);

  /* ── Admin: reset usage, suspend, reactivate ── */
  await admin.page.reload();
  await admin.page.getByLabel('Search users').fill(userEmail);
  await admin.page.getByRole('button', { name: userEmail }).click();
  await sheet.getByText('1 of 1 this day').waitFor();
  await sheet.locator('li', { hasText: 'Keyword searches' }).getByRole('button', { name: 'Reset usage' }).click();
  await sheet.getByText('0 of 1 this day').waitFor();
  check('admin can reset a user\'s usage', true);
  await sheet.getByLabel('Reason (kept in the audit log)').fill('e2e check');
  await sheet.getByRole('button', { name: 'Suspend' }).click();
  await sheet.getByRole('button', { name: 'Reactivate' }).waitFor();
  check('suspending signs the user out', (await user.page.request.get(`${BASE}/api/v1/me`)).status() === 401);
  await sheet.getByRole('button', { name: 'Reactivate' }).click();
  await sheet.getByRole('button', { name: 'Suspend' }).waitFor();
  check('user can be reactivated', true);
  await sheet.getByRole('checkbox', { name: 'Analyst' }).click();
  await sheet.getByRole('button', { name: 'Save roles' }).click();
  await admin.page.waitForTimeout(800);
  const roleRows = await db.query('select r.key from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = $1', [userId]);
  check('roles can be assigned from the user panel', roleRows.rows.some((r) => r.key === 'analyst'));
  await sheet.getByRole('button', { name: 'Close' }).click();

  /* ── Admin: roles ── */
  await admin.page.getByRole('tab', { name: 'Roles' }).click();
  await admin.page.getByRole('button', { name: 'New role' }).click();
  await admin.page.fill('#r-key', `auditor${stamp}`); await admin.page.fill('#r-name', `E2E Auditor ${TAG}`);
  await admin.page.getByRole('dialog').getByText('View the audit log').click();
  await admin.page.getByRole('button', { name: 'Create role' }).click();
  await admin.page.getByRole('button', { name: `E2E Auditor ${TAG}` }).waitFor();
  check('custom role is created', true);
  await admin.page.getByRole('button', { name: 'Support staff' }).click();
  check('built-in roles are view only', (await admin.page.getByRole('button', { name: 'Save role' }).count()) === 0 && await admin.page.locator('#r-name').isDisabled());
  await admin.page.getByRole('button', { name: 'Close' }).click();
  await admin.page.getByRole('button', { name: `E2E Auditor ${TAG}` }).click();
  await admin.page.getByRole('button', { name: 'Delete role' }).click();
  await admin.page.getByRole('button', { name: 'Delete', exact: true }).click();
  await admin.page.getByRole('button', { name: `E2E Auditor ${TAG}` }).waitFor({ state: 'detached' });
  check('custom role is deleted', true);

  /* ── Admin: plans and limits ── */
  await admin.page.getByRole('tab', { name: 'Plans & limits' }).click();
  await admin.page.getByRole('button', { name: 'New plan' }).click();
  const slug = `team${stamp}`;
  await admin.page.fill('#p-slug', slug); await admin.page.fill('#p-name', `E2E Team ${TAG}`); await admin.page.fill('#p-price', '99');
  await admin.page.getByLabel('Keyword searches: type').selectOption('limited');
  await admin.page.getByLabel('Keyword searches: value').fill('42');
  await admin.page.getByLabel('Results per search: type').selectOption('unlimited');
  await admin.page.getByRole('button', { name: 'Create plan' }).click();
  await admin.page.getByRole('button', { name: `E2E Team ${TAG}` }).waitFor();
  const planRow = admin.page.locator('tr', { hasText: `E2E Team ${TAG}` });
  check('new plan is listed with its limits', /\$99/.test(await planRow.innerText()) && /42/.test(await planRow.innerText()) && /Unlimited/.test(await planRow.innerText()));
  const pub = await (await user.ctx.request.get(`${BASE}/api/v1/plans`)).json().catch(() => null);
  const fresh = await session(userEmail);
  const offered = await (await fresh.page.request.get(`${BASE}/api/v1/plans`)).json();
  check('users are offered the new plan immediately', offered.data.some((p) => p.slug === slug && p.limits['keyword.searches'] === 42), JSON.stringify(pub));
  await shot(admin.page, 'admin-plans');
  await admin.page.getByRole('button', { name: `E2E Team ${TAG}` }).click();
  await admin.page.getByRole('button', { name: 'Archive plan' }).click();
  await planRow.getByText('archived').waitFor();
  const after = await (await fresh.page.request.get(`${BASE}/api/v1/plans`)).json();
  check('an archived plan is no longer offered', !after.data.some((p) => p.slug === slug));
  await admin.page.getByRole('button', { name: 'New limit' }).click();
  const lkey = `export.rows${stamp}`;
  await admin.page.fill('#l-key', lkey); await admin.page.fill('#l-name', `E2E Export rows ${TAG}`); await admin.page.selectOption('#l-period', 'month');
  await admin.page.getByRole('button', { name: 'Create limit' }).click();
  await admin.page.getByRole('button', { name: `E2E Export rows ${TAG}` }).waitFor();
  check('new limit definition is created', true);
  await admin.page.getByRole('button', { name: `E2E Export rows ${TAG}` }).click();
  await admin.page.getByRole('button', { name: 'Delete limit' }).click();
  await admin.page.getByRole('button', { name: 'Delete', exact: true }).click();
  await admin.page.getByRole('button', { name: `E2E Export rows ${TAG}` }).waitFor({ state: 'detached' });
  check('limit definition is deleted', true);
  check('transactions are labelled as simulated', await admin.page.locator('tr', { hasText: userEmail }).getByText('simulated').first().isVisible());

  /* ── Admin: providers and plugins ── */
  await admin.page.getByRole('tab', { name: 'Providers & plugins' }).click();
  await admin.page.getByRole('heading', { name: 'Plugins' }).waitFor();
  const pluginSwitch = admin.page.getByRole('switch', { name: /Live .* active/i }).first();
  await pluginSwitch.waitFor();
  await pluginSwitch.click();
  await admin.page.waitForTimeout(800);
  let st = await db.query("select status from plugins where id = 'provider:live-suggest'");
  check('a plugin can be deactivated', st.rows[0].status === 'inactive');
  await pluginSwitch.click();
  await admin.page.waitForTimeout(800);
  st = await db.query("select status from plugins where id = 'provider:live-suggest'");
  check('and activated again', st.rows[0].status === 'active');
  await shot(admin.page, 'admin-providers');

  /* ── Admin: settings ── */
  await admin.page.getByRole('tab', { name: 'Settings' }).click();
  const reg = admin.page.getByRole('switch', { name: 'Allow new registrations' });
  await reg.waitFor(); await reg.click();
  await admin.page.waitForTimeout(800);
  const closed = await (await browser.newContext()).request.post(`${BASE}/api/v1/auth/register`, { headers: { origin: BASE }, data: { name: 'Late Comer', email: `late${stamp}@example.test`, password: pw } });
  check('registration can be closed from settings', closed.status() === 403);
  await reg.click();
  await admin.page.waitForTimeout(800);
  const open = await (await browser.newContext()).request.post(`${BASE}/api/v1/auth/register`, { headers: { origin: BASE }, data: { name: 'Late Comer', email: `late${stamp}@example.test`, password: pw } });
  check('and opened again', open.status() === 201);
  await shot(admin.page, 'admin-settings');

  /* ── Admin: activity ── */
  await admin.page.getByRole('tab', { name: 'Activity' }).click();
  await admin.page.getByLabel('Activity type').selectOption('audit');
  await admin.page.getByText('user.suspended').first().waitFor();
  check('audit log records admin actions', await admin.page.getByText('setting.changed').first().isVisible() && await admin.page.getByText('limit.override_set').first().isVisible());
  await admin.page.getByLabel('Activity type').selectOption('requests');
  await admin.page.getByRole('table', { name: 'Provider requests' }).waitFor();
  check('provider requests are listed', (await admin.page.locator('tbody tr').count()) > 0);
  await admin.page.getByLabel('Activity type').selectOption('searches');
  await admin.page.getByRole('table', { name: 'Keyword searches' }).waitFor();
  check('user searches are listed with who ran them', await admin.page.locator('tr', { hasText: userEmail }).first().isVisible());
  await shot(admin.page, 'admin-activity');

  /* ── A support agent sees only their areas ── */
  const support = await session(supportEmail);
  await support.page.goto(`${BASE}/admin`);
  await support.page.getByRole('tab', { name: 'Users' }).waitFor();
  const tabs = await support.page.getByRole('tab').allInnerTexts();
  check('support staff see only Users, Roles and Activity', tabs.join(',') === 'Users,Roles,Activity', tabs.join(','));
  await support.page.getByRole('tab', { name: 'Roles' }).click();
  await support.page.getByRole('table', { name: 'Roles' }).waitFor();
  check('support staff cannot create roles', (await support.page.getByRole('button', { name: 'New role' }).count()) === 0);

  /* ── Mobile ── */
  const mob = await session(adminEmail, { width: 360, height: 740 });
  for (const path of ['/admin', '/admin?tab=users', '/admin?tab=roles', '/admin?tab=plans', '/admin?tab=providers', '/admin?tab=activity', '/admin?tab=settings', '/settings?tab=plan', '/dashboard']) {
    await mob.page.goto(`${BASE}${path}`); await mob.page.waitForTimeout(900);
    const over = await mob.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`no horizontal overflow at 360px on ${path}`, over <= 1, `overflow ${over}px`);
    if (['/admin', '/admin?tab=users', '/settings?tab=plan'].includes(path)) await shot(mob.page, `mobile${path.replace(/[/?=]/g, '-')}`);
  }
  await mob.page.goto(`${BASE}/admin?tab=users`);
  await mob.page.getByRole('button', { name: userEmail }).first().waitFor();
  await mob.page.getByRole('button', { name: userEmail }).first().click();
  await mob.page.getByRole('dialog').getByText('Limits and usage').waitFor();
  const overSheet = await mob.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('user panel fits a 360px screen', overSheet <= 1, `overflow ${overSheet}px`);
  // The panel slides in; measure once it has settled.
  const inside = await until(async () => { const b = await mob.page.getByRole('dialog').boundingBox(); return b.x >= 0 && b.x + b.width <= 360.5; }, 3000);
  check('user panel stays inside a 360px screen', inside);
  await shot(mob.page, 'mobile-admin-user', false);

  check('no browser console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await db.end(); await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
