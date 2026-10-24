import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { chromium } from "@playwright/test"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

const output = "docs/ui-polish/iteration-2"
mkdirSync(output, { recursive: true })
const css = readFileSync("app/globals.css", "utf8")
const themes = [
  css.match(/:root\s*\{[^}]+\}/)[0],
  css.match(/\n\.dark\s*\{[^}]+\}/)[0],
].join("\n")
const links = ["Explore", "Screener", "Watchlist", "Portfolio", "Orders"]
const nav = links
  .map(
    (name, i) => `<span ${i === 0 ? 'aria-current="page"' : ""}>${name}</span>`
  )
  .join("")
const html = `<!doctype html><html class="dark"><meta charset="utf-8"><title>Stox navigation proposal</title><style>
${themes}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:var(--text-body) system-ui}header{display:flex;align-items:center;gap:var(--space-6);padding:var(--space-4) var(--space-8);background:var(--surface);border-bottom:1px solid var(--border)}.logo{font-size:var(--text-title);font-weight:var(--weight-value);color:var(--brand)}nav{display:flex;gap:var(--space-6)}nav span{padding-block:var(--space-3);color:var(--text-muted)}nav [aria-current]{color:var(--brand);border-bottom:2px solid var(--brand)}.search{margin-left:auto;flex:1;max-width:480px;min-width:360px;padding:var(--space-3);border:1px solid var(--border);border-radius:var(--radius-control);color:var(--text-muted)}.chip{border:1px solid var(--border);border-radius:var(--radius-pill);padding:var(--space-2) var(--space-3);white-space:nowrap;color:var(--text-muted);font-size:var(--text-meta)}.profile{width:var(--control-height);height:var(--control-height);border-radius:var(--radius-pill);background:var(--surface-2);display:grid;place-items:center}main{max-width:var(--content-width);margin:auto;padding:var(--space-8)}h1{font-size:var(--text-heading);font-weight:var(--weight-value);margin:0 0 var(--space-6)}.indices{display:grid;grid-template-columns:repeat(3,1fr);gap:var(--space-4)}.card{padding:var(--space-6);border:1px solid var(--border);border-radius:var(--radius-card);background:var(--surface)}.value{font-size:var(--text-value);margin:var(--space-3) 0}.muted{color:var(--text-muted)}section{margin-top:var(--space-8)}.columns{display:grid;grid-template-columns:1fr 320px;gap:var(--space-8)}.row{display:flex;justify-content:space-between;padding-block:var(--space-6);border-bottom:1px solid var(--border)}footer{padding:var(--space-8);text-align:center;color:var(--text-muted);font-size:var(--text-meta)}.bottom{display:none}.preview{font-size:var(--text-meta);color:var(--text-muted);margin-top:var(--space-6)}@media(max-width:767px){header{padding:var(--space-4);gap:var(--space-3);flex-wrap:wrap}header nav{display:none}.search{order:4;min-width:0;max-width:none;flex-basis:100%;margin:0}.logo{margin-right:auto}.chip{font-size:var(--text-meta)}main{padding:var(--space-4);padding-bottom:calc(var(--space-12)*2)}.indices{grid-template-columns:1fr}.columns{grid-template-columns:1fr}.bottom{display:flex;position:fixed;bottom:0;left:0;right:0;justify-content:space-around;padding:var(--space-3) var(--space-2);background:var(--surface);border-top:1px solid var(--border);gap:var(--space-2)}.bottom span{display:flex;flex-direction:column;align-items:center;gap:var(--space-1);font-size:var(--text-meta);color:var(--text-muted)}.bottom span:first-child{color:var(--brand)}.bottom b{font-size:var(--text-emphasis)}.profile{flex-shrink:0}}
</style><header><span class="logo">stox.</span><nav>${nav}</nav><div class="search">⌕　Search stocks, ETFs…　 <small>Ctrl K</small></div><span class="chip">Market closed</span><span class="profile">☼</span><span class="profile">◯</span></header><main><h1>Explore</h1><div class="indices">${["Nifty 50", "Sensex", "Bank Nifty"].map((name) => `<div class="card"><span>${name}</span><div class="value">—</div><span class="muted">Prices not available</span></div>`).join("")}</div><div class="columns"><section><h2>Across the market</h2><p class="muted">Active　 Gainers　 Losers</p>${["Company name", "Company name", "Company name"].map((name) => `<div class="row"><span>${name}<br><small class="muted">SYMBOL</small></span><span>—</span></div>`).join("")}</section><section class="card"><h2>Portfolio</h2><p class="chip">Paper trading</p><div class="value">—</div><p class="muted">Virtual cash　—</p></section></div><p class="preview">Navigation proposal only. Placeholder content illustrates layout; final screen-specific changes remain in later iterations. Settings is available from the account menu.</p></main><footer>Paper trading · No real orders</footer><nav class="bottom">${links.map((name, i) => `<span><b>${["⌂", "☷", "☆", "◴", "≡"][i]}</b>${name}</span>`).join("")}</nav></html>`
writeFileSync(`${output}/navigation-proposal.html`, html)
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.goto(
    pathToFileURL(resolve(`${output}/navigation-proposal.html`)).href
  )
  for (const width of [1280, 360]) {
    await page.setViewportSize({ width, height: 900 })
    await page.screenshot({
      path: `${output}/proposed-navigation-${width}.png`,
      fullPage: false,
    })
  }
} finally {
  await browser.close()
}
