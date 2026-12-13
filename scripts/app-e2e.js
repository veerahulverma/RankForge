// End-to-end test of the real application in a browser.
// Needs the app running (npm run build && npm start -- -p 3100) against the development database.
// Usage: BASE_URL=http://localhost:3100 node scripts/app-e2e.js
const { chromium } = require('playwright');
const { Client } = require('pg');
const OTPAuth = require('otpauth');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:3100';
const SHOTS = process.env.SHOTS;
for (const line of fs.readFileSync('.env.local', 'utf8').split('\n')) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + extra}`); };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };

(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 850 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const email = `e2e${Date.now()}@example.test`;
  const pw = 'Correct-Horse-42', pw2 = 'Brand-New-Secret-9';
  const url = () => new URL(page.url()).pathname;

  // Route protection
  await page.goto(`${BASE}/dashboard`);
  check('signed-out visitor is redirected to login', url() === '/login');
  await page.goto(`${BASE}/settings`);
  check('settings is protected too', url() === '/login');
  const anon = await page.request.get(`${BASE}/api/v1/me`);
  check('API refuses anonymous /me with 401', anon.status() === 401);
  await shot(page, 'login');

  // Login errors
  await page.getByRole('button', { name: 'Log in' }).click();
  check('login validates empty fields', await page.getByText('Enter a valid email address.').isVisible());
  await page.fill('#email', email); await page.fill('#password', 'Wrong-Password-1');
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.locator('p[role=alert]').first().waitFor();
  check('wrong credentials show a generic error', (await page.locator('p[role=alert]').first().innerText()).includes('Incorrect email or password'));

  // Registration
  await page.getByRole('link', { name: 'Create an account' }).click();
  await page.waitForURL('**/register');
  await page.getByRole('button', { name: 'Create account' }).click();
  check('registration validates required fields', await page.getByText('Enter your name.').isVisible() && await page.getByText('You need to accept the terms').isVisible());
  await page.fill('#name', 'Eve Tester'); await page.fill('#email', email); await page.fill('#password', pw);
  await page.getByRole('checkbox').click();
  await shot(page, 'register');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/dashboard');
  await page.getByRole('heading', { name: 'Welcome back, Eve' }).waitFor();
  check('registration signs in and opens the dashboard', true);
  const cookies = await ctx.cookies();
  const sess = cookies.find((c) => c.name === 'rf_session');
  check('session cookie is HttpOnly and SameSite=Lax', !!sess && sess.httpOnly && sess.sameSite === 'Lax');
  check('session token is not readable from scripts', !(await page.evaluate(() => document.cookie)).includes('rf_session'));
  await shot(page, 'dashboard');

  // Email verification
  await page.getByText('Confirm your email address').waitFor();
  check('unverified banner is shown', true);
  await page.getByRole('button', { name: 'Resend email' }).click();
  await page.getByText('Email sent').waitFor();
  check('verification email can be resent', true);
  const mail = await db.query("select payload from email_outbox where to_email=$1 and template='verify_email' order by created_at desc limit 1", [email]);
  const verifyUrl = new URL(mail.rows[0].payload.url);
  await page.goto(`${BASE}${verifyUrl.pathname}${verifyUrl.search}`);
  await page.getByRole('heading', { name: 'Email confirmed' }).waitFor();
  await page.getByRole('link', { name: 'Continue' }).click();
  await page.waitForURL('**/dashboard');
  await page.getByRole('heading', { name: /Welcome back/ }).waitFor();
  await page.getByText(/active session/).waitFor();
  check('banner disappears after verification', !(await page.getByText('Confirm your email address').isVisible()));

  // Navigation + keyword tool (mock data, labelled)
  await page.getByRole('button', { name: 'Account menu' }).click();
  check('user menu shows the real account', await page.getByText(email).isVisible());
  check('no admin link before the admin panel exists', !(await page.getByRole('menuitem', { name: /Admin/ }).count()));
  await page.keyboard.press('Escape');
  // Keyword research: live data through our own API
  const upstream = [];
  page.on('request', (r) => { const h = new URL(r.url()).host; if (h !== new URL(BASE).host) upstream.push(h); });
  await page.goto(`${BASE}/keywords`);
  check('nothing is labelled live before any data is on screen', (await page.getByRole('button', { name: /^Live/ }).count()) === 0);
  check('the search form offers only what the server acts on', (await page.locator('main').getByLabel('Language').count()) === 0 && (await page.locator('main').getByLabel('Device').count()) === 0 && (await page.getByRole('tab', { name: 'Multiple keywords' }).count()) === 0);
  await page.locator('main').getByLabel('Keyword', { exact: true }).fill('running shoes');
  await page.locator('main').getByRole('button', { name: 'Search', exact: true }).click();
  await page.waitForURL('**/keywords/overview**');
  await page.getByRole('heading', { name: 'running shoes', exact: true }).waitFor();
  await page.getByText('Keyword ideas found').waitFor({ timeout: 40000 });
  const live = !(await page.getByText('Sample data.').count());
  check('the badge says live only for live data', (await page.getByRole('button', { name: live ? /^Live/ : /^Sample/ }).count()) > 0);
  check('overview shows live ideas (not the sample fallback)', live);
  check('unknown metrics are shown as unavailable, not as numbers', await page.getByText('Not available from the current data source', { exact: true }).count() === 2);
  check('SERP section states that results are not available', await page.getByText('Search results are not available yet').isVisible());
  await shot(page, 'overview');
  await page.getByRole('button', { name: /View all .* ideas/ }).click();
  await page.waitForURL('**/keywords/ideas**');
  await page.getByTestId('result-total').waitFor();
  await page.getByText('running shoes for women').first().waitFor({ timeout: 40000 });
  const total = Number((await page.getByTestId('result-total').innerText()).replace(/\D/g, ''));
  check('ideas table lists real suggestions', total > 50, `total ${total}`);
  await shot(page, 'ideas');
  check('browser only ever talks to our own server', upstream.length === 0, upstream.join(','));
  const hist = await db.query("select h.keyword, h.params->>'provider' as provider from search_history h join users u on u.id=h.user_id where u.email=$1", [email]);
  check('searches are recorded on the server with the provider that answered', hist.rows.length >= 1 && hist.rows.every((r) => r.keyword === 'running shoes' && r.provider));
  const reqs = await db.query("select r.status from provider_requests r join users u on u.id=r.user_id where u.email=$1", [email]);
  check('every provider call is logged', reqs.rows.length >= 1);
  await page.goto(`${BASE}/dashboard`);
  await page.getByRole('button', { name: /running shoes/ }).first().waitFor({ timeout: 8000 }).then(() => check('dashboard shows the search from server history', true)).catch(() => check('dashboard shows the search from server history', false));

  // Settings: profile
  await page.goto(`${BASE}/settings`);
  await page.locator('#s-name').waitFor();
  await page.fill('#s-name', 'E');
  await page.getByRole('button', { name: 'Save changes' }).click();
  check('profile validates name', await page.getByText('Name must be at least 2 characters.').isVisible());
  await page.fill('#s-name', 'Eve Renamed'); await page.selectOption('#s-tz', 'Asia/Kolkata'); await page.selectOption('#s-db', 'IN');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByText('Saved', { exact: true }).waitFor();
  await page.reload(); await page.locator('#s-name').waitFor();
  check('profile changes persist after reload', await page.inputValue('#s-name') === 'Eve Renamed' && await page.inputValue('#s-tz') === 'Asia/Kolkata' && await page.inputValue('#s-db') === 'IN');
  await shot(page, 'settings-profile');

  // Appearance persists
  await page.getByRole('tab', { name: 'Appearance' }).click();
  await page.getByRole('radio', { name: 'Dark' }).click();
  await page.waitForFunction(() => document.documentElement.classList.contains('dark'));
  await page.waitForTimeout(400);
  await page.reload();
  check('dark mode persists after reload', await page.evaluate(() => document.documentElement.classList.contains('dark')));
  await shot(page, 'settings-dark');
  await page.getByRole('radio', { name: 'Light' }).click();
  await page.waitForFunction(() => !document.documentElement.classList.contains('dark'));

  // Security: sessions list, second session revoke
  const other = await browser.newContext();
  const op = await other.newPage();
  await op.goto(`${BASE}/login`); await op.fill('#email', email); await op.fill('#password', pw);
  await op.getByRole('button', { name: 'Log in' }).click(); await op.waitForURL('**/dashboard');
  await page.getByRole('tab', { name: 'Security' }).click();
  await page.getByText('This device').waitFor();
  const revokeBtns = page.getByRole('button', { name: 'Revoke' });
  check('second session is listed', await revokeBtns.count() === 1);
  await revokeBtns.first().click();
  await revokeBtns.first().waitFor({ state: 'detached' });
  await op.goto(`${BASE}/dashboard`);
  check('revoked session is signed out', new URL(op.url()).pathname === '/login');

  // Password change
  await page.fill('#pw-current', 'Wrong-Password-1'); await page.fill('#pw-new', pw2);
  await page.getByRole('button', { name: 'Update password' }).click();
  await page.locator('p[role=alert]').first().waitFor();
  check('wrong current password is rejected', true);
  await page.fill('#pw-current', pw); await page.fill('#pw-new', pw2);
  await page.getByRole('button', { name: 'Update password' }).click();
  await page.getByText('Password updated').waitFor();
  check('password changed', true);

  // Two-factor
  await page.getByRole('button', { name: 'Set up two-factor' }).click();
  await page.locator('#tfa-code').waitFor();
  const secret = (await page.locator('code').first().innerText()).replace(/\s/g, '');
  const totp = () => new OTPAuth.TOTP({ algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) }).generate();
  await page.fill('#tfa-code', '000000'); await page.getByRole('button', { name: 'Turn on' }).click();
  await page.getByText('That code is not correct.').waitFor();
  check('wrong 2FA code is rejected during setup', true);
  await page.fill('#tfa-code', totp()); await page.getByRole('button', { name: 'Turn on' }).click();
  await page.getByText('Your account asks for a code at every login.').waitFor();
  check('two-factor turned on', true);
  await shot(page, 'settings-security');

  // API keys
  await page.getByRole('tab', { name: 'API keys' }).click();
  await page.fill('#key-name', 'E2E key'); await page.getByRole('button', { name: 'Create key' }).click();
  await page.getByText('Copy your new key now').waitFor();
  const key = (await page.locator('[role=status] code').innerText()).trim();
  const viaKey = await page.request.get(`${BASE}/api/v1/me`, { headers: { Authorization: `Bearer ${key}`, Cookie: '' } });
  check('new API key authenticates against the API', key.startsWith('rfk_') && viaKey.status() === 200);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Revoke' }).click();
  await page.getByText('You have no API keys.').waitFor();
  const afterRevoke = await (await browser.newContext()).request.get(`${BASE}/api/v1/me`, { headers: { Authorization: `Bearer ${key}` } });
  check('revoked API key stops working', afterRevoke.status() === 401);

  // Sign out, then log in with 2FA
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForURL('**/login**');
  await page.goto(`${BASE}/dashboard`);
  check('sign out ends the session', url() === '/login');
  await page.fill('#email', email); await page.fill('#password', pw);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.locator('p[role=alert]').first().waitFor();
  check('old password no longer works', true);
  await page.fill('#password', pw2); await page.getByRole('button', { name: 'Log in' }).click();
  await page.locator('#code').waitFor();
  check('login asks for the two-factor code', true);
  await shot(page, 'login-2fa');
  let usedCode = totp();
  await page.fill('#code', usedCode); await page.getByRole('button', { name: 'Verify and continue' }).click();
  await page.waitForURL('**/dashboard');
  await page.getByRole('heading', { name: 'Welcome back, Eve' }).waitFor();
  check('two-factor login succeeds', true);

  // Password reset by email
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForURL('**/login**');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await page.waitForURL('**/forgot-password');
  await page.fill('#email', email); await page.getByRole('button', { name: 'Send reset link' }).click();
  await page.getByRole('heading', { name: 'Check your email' }).waitFor();
  const reset = await db.query("select payload from email_outbox where to_email=$1 and template='reset_password' order by created_at desc limit 1", [email]);
  const resetUrl = new URL(reset.rows[0].payload.url);
  await page.goto(`${BASE}${resetUrl.pathname}${resetUrl.search}`);
  await page.fill('#password', pw); await page.getByRole('button', { name: 'Set new password' }).click();
  await page.waitForURL('**/login?reset=1');
  check('password reset completes and returns to login', await page.getByText('Password updated.').isVisible());
  await page.goto(`${BASE}${resetUrl.pathname}${resetUrl.search}`);
  await page.fill('#password', pw2); await page.getByRole('button', { name: 'Set new password' }).click();
  await page.locator('p[role=alert]').first().waitFor();
  check('reset link cannot be used twice', (await page.locator('p[role=alert]').first().innerText()).includes('invalid or has expired'));

  // Mobile layout: no horizontal overflow on real pages
  const m = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const mp = await m.newPage();
  await mp.goto(`${BASE}/login`); await mp.fill('#email', email); await mp.fill('#password', pw);
  await mp.getByRole('button', { name: 'Log in' }).click(); await mp.locator('#code').waitFor();
  // A code is accepted once, so a second sign-in in the same 30 seconds is refused until the next code.
  if (totp() === usedCode) {
    await mp.fill('#code', usedCode); await mp.getByRole('button', { name: 'Verify and continue' }).click();
    await mp.locator('p[role=alert]').first().waitFor();
    check('a one-time code cannot be used twice', (await mp.locator('p[role=alert]').first().innerText()).includes('not correct'));
    while (totp() === usedCode) await mp.waitForTimeout(1000);
  }
  await mp.fill('#code', totp()); await mp.getByRole('button', { name: 'Verify and continue' }).click(); await mp.waitForURL('**/dashboard');
  for (const path of ['/dashboard', '/settings', '/settings?tab=security', '/settings?tab=api-keys', '/keywords']) {
    await mp.goto(`${BASE}${path}`); await mp.waitForTimeout(700);
    const over = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`no horizontal overflow at 360px on ${path}`, over <= 1, `overflow ${over}px`);
    if (path === '/dashboard' || path === '/settings?tab=security') await shot(mp, `mobile${path.replace(/[/?=]/g, '-')}`);
  }
  await mp.getByRole('button', { name: /menu/i }).first().click();
  check('mobile navigation drawer opens', await mp.getByRole('dialog').isVisible());
  for (const p of ['/login', '/register', '/forgot-password']) {
    const c = await browser.newContext({ viewport: { width: 320, height: 640 } }); const q = await c.newPage();
    await q.goto(`${BASE}${p}`); await q.waitForTimeout(300);
    const over = await q.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`no horizontal overflow at 320px on ${p}`, over <= 1, `overflow ${over}px`);
    await c.close();
  }

  check('no browser console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await db.end(); await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
