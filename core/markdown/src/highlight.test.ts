import { describe, expect, test } from 'bun:test'
import { escapeHtml, highlight, languageFor } from './highlight.ts'

describe('languageFor', () => {
  test('a common name picks a grammar in any letter case', () => {
    expect(languageFor('TS')).toBe('typescript')
    expect(languageFor(' Javascript ')).toBe('typescript')
    expect(languageFor('YML')).toBe('yaml')
    expect(languageFor('Zsh')).toBe('bash')
  })
  test('an unknown name and an inherited property name pick none', () => {
    expect(languageFor('zzz')).toBeUndefined()
    expect(languageFor('constructor')).toBeUndefined()
    expect(languageFor('')).toBeUndefined()
  })
})

describe('highlight', () => {
  test('an unknown tag gives escaped plain text', () => {
    expect(highlight('a < b', 'zzz')).toBe('a &lt; b')
  })
  test('characters stay in order and are escaped', () => {
    const code = 'const a = "x<y" // c & d\n  let b = 0x1'
    const html = highlight(code, 'ts')
    expect(
      html
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"'),
    ).toBe(code)
  })
  test('an unterminated string and an unterminated comment run to their end', () => {
    expect(highlight('"abc', 'ts')).toBe('<span class="tok-str">&quot;abc</span>')
    expect(highlight('/* abc', 'ts')).toBe('<span class="tok-com">/* abc</span>')
  })
  test('a digit inside a name is not a number', () => {
    expect(highlight('a1', 'ts')).toBe('a1')
  })
  test('escapeHtml escapes the four characters', () => {
    expect(escapeHtml('<a href="x">&')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;')
  })
})
