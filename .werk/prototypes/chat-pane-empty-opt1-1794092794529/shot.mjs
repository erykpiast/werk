import { chromium } from "/Users/eryk.napierala/Projects/werk-v0/node_modules/playwright/index.mjs";
const browser = await chromium.launch();
for (const scheme of ["light", "dark"]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
  await page.goto("file:///var/folders/xc/_stjh9891jq3t3gsp9j1vy4h0000gn/T/werk-prototype-1794092794529-1/index.html");
  await page.screenshot({ path: "/var/folders/xc/_stjh9891jq3t3gsp9j1vy4h0000gn/T/werk-prototype-1794092794529-1/" + scheme + ".png" });
}
await browser.close();
