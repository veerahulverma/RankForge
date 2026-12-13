const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:3100';
const themes = (process.env.THEMES||'a,b,c,d,e').split(',');
const screens = ['dashboard','search','overview','ideas','login','register','settings','admin'];
const widths = (process.env.WIDTHS || '320,390,768,1280,1920').split(',').map(Number);
const shots = process.env.SHOTS === '1';
(async () => {
  const browser = await chromium.launch();
  const problems = [];
  for (const mode of (process.env.MODES || 'light').split(',')) for (const w of widths) {
    const ctx = await browser.newContext({ viewport: { width: w, height: w <= 430 ? 844 : 900 } });
    const page = await ctx.newPage();
    page.on('console', m => { if (m.type() === 'error') problems.push(`console ${w}: ${m.text().slice(0,200)}`); });
    page.on('pageerror', e => problems.push(`pageerror ${w}: ${e.message.slice(0,200)}`));
    for (const t of themes) for (const s of screens) {
      await page.goto(`${BASE}/preview#${t}-${s}-${mode}`);
      await page.reload();
      await page.waitForTimeout(700);
      const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
      if (o.sw > o.cw + 1) {
        const culprit = await page.evaluate(() => { const cw = document.documentElement.clientWidth; let worst = null; for (const el of document.querySelectorAll('body *')) { const r = el.getBoundingClientRect(); if (r.right > cw + 1 && r.width < cw * 1.5) { let p = el.parentElement, clipped = false; while (p && p !== document.body) { const st = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(st.overflowX)) { clipped = true; break; } p = p.parentElement; } if (!clipped) { worst = el.tagName + '.' + String(el.className).slice(0, 80) + ' right=' + Math.round(r.right); break; } } } return worst; });
        problems.push(`OVERFLOW ${t}/${s}@${w}: ${o.sw}>${o.cw} ${culprit}`);
      }
      if (shots) await page.screenshot({ path: `./.audit-shots/${t}-${s}-${w}-${mode}.png` });
    }
    await ctx.close();
  }
  console.log(problems.length ? problems.join('\n') : 'NO PROBLEMS');
  await browser.close();
})();
