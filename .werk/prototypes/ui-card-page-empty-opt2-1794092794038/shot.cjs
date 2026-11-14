const { chromium } = require("/Users/eryk.napierala/Projects/werk-v0/node_modules/playwright");
(async () => {
  const dir = process.argv[2];
  const browser = await chromium.launch();
  for (const scheme of ["light", "dark"]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
    await page.goto("file://" + dir + "/index.html");
    await page.screenshot({ path: `${dir}/${scheme}.png` });
  }
  await browser.close();
})();
