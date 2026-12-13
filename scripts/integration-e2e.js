// Cross-cutting test of the whole of Phase 1 (Stage 7): access rules on every endpoint, security headers,
// every real page at three widths in light and dark, basic accessibility, header drag, exports with the
// worker stopped and restarted, and nothing secret in the logs.
// Needs the app and the worker running. LOGS=<dir> points at next.log / worker.log to scan (optional).
// Usage: BASE_URL=http://localhost:3100 node scripts/integration-e2e.js
const { chromium } = require('playwright');
const { Client } = require('pg');
const { execSync, spawn } = require('child_process');
const fs = require('fs');

const BASE = process.env.BASE_URL || 'http://localhost:3100';
const SHOTS = process.env.SHOTS;
for (const line of fs.readFileSync('.env.local', 'utf8').split('\n')) { const m = line.match(/^([A-Z_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2]; }
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + String(extra).slice(0, 400)}`); };
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return true; } catch { /* retry */ } await new Promise((r) => setTimeout(r, 200)); } return false; };
const pw = 'Correct-Horse-42';
const stamp = Date.now();

(async () => {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const browser = await chromium.launch();
  const errors = [];
  const register = async (email, name, role) => {
    const r = await (await browser.newContext()).request.post(`${BASE}/api/v1/auth/register`, { headers: { origin: BASE }, data: { name, email, password: pw } });
    if (r.status() !== 201) throw new Error(`register failed: ${await r.text()}`);
    const id = (await r.json()).data.user.id;
    if (role) await db.query('insert into user_roles (user_id, role_id) select $1, id from roles where key = $2', [id, role]);
    await db.query("insert into user_limit_overrides (user_id, limit_id, value) select $1, id, null from limit_definitions where key in ('keyword.searches','keyword.exports')", [id]);
    return id;
  };
  const login = async (email, viewport = { width: 1280, height: 850 }) => {
    const ctx = await browser.newContext({ viewport, acceptDownloads: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${page.url()} ${e}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${page.url()} ${m.text()}`); });
    await page.goto(`${BASE}/login`);
    await page.fill('#email', email); await page.fill('#password', pw);
    await page.getByRole('button', { name: 'Log in' }).click();
    await page.waitForURL('**/dashboard');
    return page;
  };
  const userEmail = `int${stamp}@example.test`, adminEmail = `intadmin${stamp}@example.test`;
  await register(userEmail, 'Ina Integration');
  await register(adminEmail, 'Adam Admin', 'super_admin');
  const page = await login(userEmail);
  const admin = await login(adminEmail);
  const anon = await browser.newContext();

  /* ── 1. Every endpoint: who may call it ── */
  const spec = (await (await anon.request.get(`${BASE}/api/v1/openapi.json`)).json()).data;
  const ops = Object.entries(spec.paths).flatMap(([path, v]) => Object.entries(v).map(([method, o]) => ({ method: method.toUpperCase(), path, isPublic: Array.isArray(o.security) && o.security.length === 0, o })));
  check(`the API document lists all endpoints (${ops.length})`, ops.length >= 93);
  const fill = (p) => p.replace(/\{[^}]+\}/g, '00000000-0000-4000-8000-000000000000');
  const callAs = (ctx, op) => ctx.request.fetch(`${BASE}/api/v1${fill(op.path)}`, { method: op.method, headers: { origin: BASE, 'content-type': 'application/json' }, data: op.method === 'GET' ? undefined : '{}' });
  const open = [];
  for (const op of ops.filter((o) => !o.isPublic)) { const r = await callAs(anon, op); if (r.status() !== 401) open.push(`${op.method} ${op.path} → ${r.status()}`); }
  check(`all ${ops.filter((o) => !o.isPublic).length} protected endpoints refuse an anonymous caller with 401`, open.length === 0, open.join('; '));
  const adminOps = ops.filter((o) => o.path.startsWith('/admin'));
  const leaky = [];
  for (const op of adminOps) { const r = await callAs(page.context(), op); if (r.status() !== 403) leaky.push(`${op.method} ${op.path} → ${r.status()}`); }
  check(`all ${adminOps.length} admin endpoints refuse an ordinary user with 403`, leaky.length === 0, leaky.join('; '));
  const cross = await page.context().request.post(`${BASE}/api/v1/keywords/lists`, { headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, data: { name: 'x' } });
  check('a cross-site request with the session cookie is blocked', cross.status() === 403 && (await cross.json()).error.code === 'csrf_failed');
  const bad = await anon.request.get(`${BASE}/api/v1/does/not/exist`);
  check('an unknown endpoint answers 404 in the standard error shape', bad.status() === 404 && !!(await bad.json()).error.requestId);
  const ser = await page.context().request.post(`${BASE}/api/v1/keywords/lists`, { headers: { origin: BASE, 'content-type': 'application/json' }, data: '{not json' });
  const serBody = await ser.text();
  check('a malformed body is a 422, with no stack trace or file path', ser.status() === 422 && !/at \w+ \(|node_modules|\/home\//.test(serBody));

  /* ── 2. Headers ── */
  for (const [label, url] of [['a page', '/login'], ['an API response', '/api/v1/health']]) {
    const h = (await anon.request.get(`${BASE}${url}`)).headers();
    check(`${label} carries the security headers`, h['x-content-type-options'] === 'nosniff' && h['x-frame-options'] === 'DENY' && /frame-ancestors 'none'/.test(h['content-security-policy'] || '') && !!h['referrer-policy'] && !!h['strict-transport-security'], JSON.stringify(h));
    check(`${label} does not name the framework`, !h['x-powered-by']);
  }
  const cookieRes = await (await browser.newContext()).request.post(`${BASE}/api/v1/auth/login`, { headers: { origin: BASE }, data: { email: userEmail, password: pw } });
  const setCookie = cookieRes.headers()['set-cookie'] || '';
  check('the session cookie is HttpOnly and SameSite=Lax', /HttpOnly/i.test(setCookie) && /SameSite=Lax/i.test(setCookie), setCookie.replace(/=[^;]+/, '=…'));
  check('the login response does not contain the password hash or token hashes', !/argon2|passwordHash|tokenHash/i.test(await cookieRes.text()));

  /* ── 3. Signed-out visitors ── */
  for (const p of ['/dashboard', '/keywords/lists', '/keywords/exports', '/settings', '/admin']) {
    const pg = await anon.newPage();
    await pg.goto(`${BASE}${p}`);
    check(`signed out, ${p} goes to the login page`, new URL(pg.url()).pathname === '/login', pg.url());
    await pg.close();
  }

  /* ── 4. Data for the page matrix ── */
  const api = (p, method, path, data) => p.context().request.fetch(`${BASE}/api/v1${path}`, { method, headers: { origin: BASE, 'content-type': 'application/json' }, data: data ? JSON.stringify(data) : undefined });
  const SEED = 'coffee grinder';
  const ds = await (await api(page, 'GET', `/keywords/ideas/dataset?q=${encodeURIComponent(SEED)}&country=US`)).json();
  check('a keyword search returns ideas with a named source', ds.data.length > 3 && !!ds.meta.source.providerName, JSON.stringify(ds.meta || ds.error));
  check('numbers the source does not have are null, never 0', ds.meta.source.isMock || ds.data.every((r) => r.volume === null && r.difficulty === null && r.cpc === null));
  const list = (await (await api(page, 'POST', '/keywords/lists', { name: `Matrix ${stamp}` })).json()).data;
  await api(page, 'POST', `/keywords/lists/${list.id}/items`, { seed: SEED, country: 'US', keywords: ds.data.slice(0, 6).map((r) => r.keyword) });
  const exp = (await (await api(page, 'POST', '/keywords/exports', { format: 'csv', source: { type: 'list', listId: list.id } })).json()).data;
  check('an export is built by the worker', await until(async () => (await (await api(page, 'GET', `/keywords/exports/${exp.id}`)).json()).data.status === 'ready', 30000));

  /* ── 5. Every real page × width × colour mode ── */
  const q = `?q=${encodeURIComponent(SEED)}&country=US`;
  const userPages = [['dashboard', '/dashboard'], ['search', '/keywords'], ['overview', `/keywords/overview${q}`], ['ideas', `/keywords/ideas${q}`], ['lists', '/keywords/lists'], ['list', `/keywords/lists/${list.id}`], ['exports', '/keywords/exports'], ['settings', '/settings'], ['settings-security', '/settings?tab=security'], ['settings-plan', '/settings?tab=plan']];
  const adminPages = [['admin', '/admin'], ...['users', 'roles', 'plans', 'providers', 'activity', 'settings'].map((t) => [`admin-${t}`, `/admin?tab=${t}`])];
  const audit = () => {
    const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const name = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim() || (el.getAttribute('aria-labelledby') ? 'labelled' : '');
    const unnamed = [...document.querySelectorAll('button, a[href], [role=button]')].filter((el) => visible(el) && !name(el) && !el.querySelector('img[alt]')).map((el) => el.outerHTML.slice(0, 90));
    const unlabelled = [...document.querySelectorAll('input:not([type=hidden]), select, textarea')].filter((el) => visible(el) && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !(el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) && !el.closest('label')).map((el) => el.outerHTML.slice(0, 90));
    return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, h1: document.querySelectorAll('h1').length, text: (document.querySelector('main') || document.body).innerText.trim().length, unnamed, unlabelled, dark: document.documentElement.classList.contains('dark'), lang: document.documentElement.lang, title: document.title };
  };
  const problems = [];
  let visited = 0;
  for (const mode of ['light', 'dark']) {
    for (const [who, p, pages] of [['user', page, userPages], ['admin', admin, adminPages]]) {
      await api(p, 'PATCH', '/me', { colorMode: mode });
      for (const width of [360, 768, 1280]) {
        await p.setViewportSize({ width, height: width === 360 ? 740 : 900 });
        for (const [id, url] of pages) {
          await p.goto(`${BASE}${url}`);
          await p.waitForLoadState('networkidle').catch(() => undefined);
          await p.waitForTimeout(250);
          const a = await p.evaluate(audit);
          visited++;
          const tag = `${who}:${id}@${width}/${mode}`;
          if (a.overflow > 1) problems.push(`${tag} overflows by ${a.overflow}px`);
          if (a.h1 !== 1) problems.push(`${tag} has ${a.h1} h1`);
          if (a.text < 40) problems.push(`${tag} is nearly empty`);
          if (a.dark !== (mode === 'dark')) problems.push(`${tag} wrong colour mode`);
          if (!a.lang || !a.title) problems.push(`${tag} missing lang/title`);
          if (a.unnamed.length) problems.push(`${tag} unnamed control ${a.unnamed[0]}`);
          if (a.unlabelled.length) problems.push(`${tag} unlabelled field ${a.unlabelled[0]}`);
          if (SHOTS && ((mode === 'dark' && width !== 360) || (width === 768 && mode === 'light')) && ['ideas', 'list', 'exports', 'lists', 'admin-providers', 'dashboard'].includes(id)) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${id}-${width}-${mode}.png` }); }
        }
      }
    }
  }
  check(`${visited} page views (17 pages × 3 widths × light and dark): no overflow, one h1, named controls, labelled fields, right colour mode`, problems.length === 0, problems.slice(0, 6).join(' | ') + (problems.length > 6 ? ` … ${problems.length} in all` : ''));
  if (problems.length) console.log(problems.join('\n'));
  await api(page, 'PATCH', '/me', { colorMode: 'light' });
  await api(admin, 'PATCH', '/me', { colorMode: 'light' });

  /* ── 6. Dark-mode contrast of body text ── */
  await api(page, 'PATCH', '/me', { colorMode: 'dark' });
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto(`${BASE}/keywords/lists/${list.id}`);
  await page.getByTestId('list-total').waitFor();
  const contrast = await page.evaluate(() => {
    const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const toRgb = (c) => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data; return `rgb(${d[0]},${d[1]},${d[2]})`; };
    const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const b = getComputedStyle(e).backgroundColor; if (b && !/rgba?\(0, 0, 0, 0\)|transparent/.test(b) && !/\/ 0\)/.test(b)) return b; } return 'rgb(255,255,255)'; };
    const ratio = (el) => { const a = lum(toRgb(getComputedStyle(el).color)), b = lum(toRgb(bgOf(el))); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
    return { heading: ratio(document.querySelector('h1')), cell: ratio(document.querySelector('tbody td a')), muted: ratio(document.querySelector('tbody td.text-muted-foreground')) };
  });
  check('dark mode: heading, link and muted text meet 4.5:1 contrast', contrast.heading >= 4.5 && contrast.cell >= 4.5 && contrast.muted >= 4.5, JSON.stringify(contrast));
  await api(page, 'PATCH', '/me', { colorMode: 'light' });

  /* ── 7. Reordering a column by dragging its header ── */
  await page.goto(`${BASE}/keywords/ideas${q}`);
  await page.locator('tbody tr[aria-rowindex]').first().waitFor({ timeout: 30000 });
  const headers = () => page.locator('thead th[data-col]').evaluateAll((ths) => ths.map((t) => t.dataset.col));
  const h0 = await headers();
  await page.locator(`thead th[data-col="${h0[2]}"]`).dragTo(page.locator(`thead th[data-col="${h0[0]}"]`));
  const h1 = await headers();
  check('dragging a header moves the column', h1[0] === h0[2] && h1.length === h0.length, `${h0} → ${h1}`);
  await page.getByRole('button', { name: 'Columns' }).click();
  await page.getByRole('button', { name: 'Reset' }).click();
  await page.keyboard.press('Escape');

  /* ── 8. Keyboard: the main flow without a mouse ── */
  await page.goto(`${BASE}/keywords`);
  const box = page.getByRole('textbox').first();
  await box.focus();
  await page.keyboard.type('espresso machine');
  await page.keyboard.press('Enter');
  check('a search can be started from the keyboard', await until(() => /\/keywords\/(overview|ideas)\?q=espresso/.test(page.url())), page.url());
  await page.goto(`${BASE}/keywords/lists`);
  await page.locator('#list-name').focus();
  await page.keyboard.type(`Keyboard ${stamp}`);
  await page.keyboard.press('Enter');
  check('a list can be created from the keyboard', await until(() => page.getByRole('link', { name: `Keyboard ${stamp}` }).isVisible()));
  await page.keyboard.press('Tab');
  const focusRing = await page.evaluate(() => { const el = document.activeElement; const s = getComputedStyle(el); return el !== document.body && (s.outlineStyle !== 'none' || s.boxShadow !== 'none'); });
  check('the focused control has a visible focus indicator', focusRing);

  /* ── 9. Exports when the worker is down, and recovery ── */
  if (process.env.SKIP_WORKER !== '1') {
    try { execSync('pkill -f "src/worker.ts"'); } catch { /* not running */ }
    await new Promise((r) => setTimeout(r, 1500));
    const waiting = (await (await api(page, 'POST', '/keywords/exports', { format: 'json', source: { type: 'list', listId: list.id } })).json()).data;
    await new Promise((r) => setTimeout(r, 3000));
    const still = (await (await api(page, 'GET', `/keywords/exports/${waiting.id}`)).json()).data;
    check('with the worker stopped an export waits; it is not lost or shown as ready', still.status === 'queued');
    const dl = await api(page, 'GET', `/keywords/exports/${waiting.id}/download`);
    check('a waiting export cannot be downloaded (409, with a reason)', dl.status() === 409 && /not ready/.test((await dl.json()).error.message));
    await page.goto(`${BASE}/keywords/exports`);
    check('the Exports page shows it as Waiting', await until(() => page.getByText('Waiting', { exact: true }).isVisible()));
    const out = fs.openSync(process.env.LOGS ? `${process.env.LOGS}/worker.log` : '/dev/null', 'a');
    spawn('npx', ['tsx', '--env-file=.env.local', 'src/worker.ts'], { detached: true, stdio: ['ignore', out, out], env: { ...process.env, NODE_USE_ENV_PROXY: '1' } }).unref();
    check('when the worker comes back the waiting export is finished, and the page updates by itself', await until(async () => (await page.getByText('Waiting', { exact: true }).count()) === 0 && (await page.getByText('Ready', { exact: true }).count()) === 2, 45000));
  }

  /* ── 10. Suspended account ── */
  const victimEmail = `intsus${stamp}@example.test`;
  const victimId = await register(victimEmail, 'Sam Suspended');
  const victim = await login(victimEmail);
  const sus = await api(admin, 'POST', `/admin/users/${victimId}/status`, { status: 'suspended', reason: 'integration test' });
  check('an administrator can suspend an account', sus.status() === 200, await sus.text());
  const after = await api(victim, 'GET', '/keywords/lists');
  check('a suspended account is refused at once, on its existing session', after.status() === 401 || after.status() === 403, after.status());
  const auditRows = (await (await api(admin, 'GET', '/admin/audit-logs?pageSize=20')).json()).data;
  check('the suspension is in the audit log with the administrator as actor', auditRows.some((r) => /suspend|status/.test(r.action) && r.targetId === victimId));

  /* ── 11. Nothing secret in logs or stored in clear ── */
  const hashes = (await db.query('select password_hash from users where email = $1', [userEmail])).rows[0].password_hash;
  check('passwords are stored as Argon2id hashes', /^\$argon2id\$/.test(hashes));
  const sess = (await db.query('select * from sessions limit 1')).rows[0];
  check('session tokens are stored hashed', !Object.values(sess).some((v) => typeof v === 'string' && setCookie.includes(`rf_session=${v};`)));
  if (process.env.LOGS) {
    const logs = ['next.log', 'worker.log'].map((f) => { try { return fs.readFileSync(`${process.env.LOGS}/${f}`, 'utf8'); } catch { return ''; } }).join('\n');
    check('the logs contain no password, session token or provider key', logs.length > 0 && !logs.includes(pw) && !/sim_e2e_key|rf_session=[A-Za-z0-9_-]{20}|\$argon2id\$/.test(logs), `${logs.length} bytes scanned`);
    check('the logs contain no upstream address', !/suggestqueries/.test(logs));
  }

  check('no browser errors on any page', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  await db.end();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
