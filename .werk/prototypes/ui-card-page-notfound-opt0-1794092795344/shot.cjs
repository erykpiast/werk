const { chromium } = require("/Users/eryk.napierala/Projects/werk-v0/node_modules/playwright");
(async () => {
  const b = await chromium.launch();
  for (const t of ["light", "dark"]) {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    await p.goto("file://" + __dirname + "/index.html?theme=" + t);
    await p.focus("#q");
    await p.screenshot({ path: __dirname + "/" + t + ".png" });
  }
  await b.close();
})();
