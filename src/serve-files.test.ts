// #proj-serve-trust: a file of the project, which an agent may have written, gets no access to
// werk's origin. The browser half is e2e/serve-files.e2e.ts.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { PAGE_POLICY, projectFileHeaders } from './serve-guard.ts'
import { serveScratch, type Served } from './test/harness.ts'
import { testPort } from './test/test-ports.ts'

// #build-tree-ports: the ports come from the tree's range when it has one.
const PORT = testPort(8)

let s: Served
let project: string

beforeAll(async () => {
  s = await serveScratch(PORT)
  project = `${s.url}/p/${encodeURIComponent(basename(s.dir))}`
  mkdirSync(join(s.werk, 'attachments'), { recursive: true })
})

afterAll(async () => {
  await s?.stop()
})

const headersOf = async (url: string) => {
  const res = await fetch(url)
  expect(res.status).toBe(200)
  await res.arrayBuffer()
  return Object.fromEntries(res.headers)
}

describe('files of the project', () => {
  test('a mockup, a drawing and every other attachment are sandboxed', async () => {
    const files: [string, string][] = [
      ['mockup.html', 'text/html; charset=utf-8'],
      ['drawing.svg', 'image/svg+xml; charset=utf-8'],
      ['shot.png', 'image/png'],
      ['code.js', 'text/javascript; charset=utf-8'],
      ['unknown.xhtml', 'application/octet-stream'],
    ]
    for (const [name, type] of files) {
      writeFileSync(join(s.werk, 'attachments', name), 'x')
      expect(await headersOf(`${project}/api/image?name=${name}`)).toMatchObject(projectFileHeaders(type))
    }
  })

  test('the diagram and its source are sandboxed on a visit to their address', async () => {
    writeFileSync(join(s.werk, 'diagram-grid-full-minimal.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    expect(await headersOf(`${project}/api/diagram-svg`)).toMatchObject(projectFileHeaders('image/svg+xml; charset=utf-8'))
    expect(await headersOf(`${project}/api/diagram-source?style=grid`)).toMatchObject(projectFileHeaders('text/plain; charset=utf-8'))
  })

  test("werk's own page carries its script policy and no sandbox", async () => {
    for (const view of ['map', 'diagram', 'board']) {
      const headers = await headersOf(`${project}/${view}`)
      expect(headers['content-security-policy']).toBe(PAGE_POLICY)
    }
  })
})
