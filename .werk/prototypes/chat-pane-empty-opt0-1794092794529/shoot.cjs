const { chromium } = require(process.argv[2] + "/node_modules/playwright");
(async () => {
  const b = await chromium.launch();
  for (const scheme of ["light", "dark"]) {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: scheme });
    await p.goto("file://" + process.argv[3] + "/index.html");
    await p.screenshot({ path: process.argv[3] + "/" + scheme + ".png" });
  }
  await b.close();
})();
