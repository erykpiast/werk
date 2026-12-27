import {chromium} from '/Users/eryk.napierala/conductor/workspaces/werk/iqaluit/node_modules/playwright/index.mjs'
const b=await chromium.launch()
const p=await b.newPage({viewport:{width:1400,height:900},colorScheme:'dark'})
for(const n of ['entry','thread']){await p.goto(new URL(n+'.html',import.meta.url).href);await p.screenshot({path:new URL(n+'.png',import.meta.url).pathname})}
await b.close()
