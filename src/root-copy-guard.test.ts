import { describe, expect, test } from 'bun:test'
import { rootCopyVerdict, tokenize } from './root-copy-guard.ts'

// See #agent-root-copy-hook.
const env = { HOME: '/Users/a', SRC: '/tmp/src', EMPTY: '', TWO: '/a /b' }
const ctx: { env: Record<string, string>; cwd?: string } = { env, cwd: '/tmp/work' }
const refused = (cmd: string, c = ctx) => rootCopyVerdict(cmd, c).deny
const reason = (cmd: string, c = ctx) => {
  const v = rootCopyVerdict(cmd, c)
  return v.deny ? v.reason : ''
}

describe('refuses a copy whose source resolves to the root folder', () => {
  test.each([
    ['cp -R "$BASE/" dest'],
    ['cp -r $BASE/ dest'],
    ['cp -a "${BASE}/" dest'],
    ['cp -R "$BASE"/. dest'],
    ['cp -r /. x'],
    ['cp -R / x'],
    ['cp -R // x'],
    ['cp -R /.. x'],
    ['cp -Rv "$EMPTY/" x'],
    ['cp --recursive "$BASE/" dest'],
    ['cp --archive "$BASE/" dest'],
    ['cp -R "$BASE"/* dest'],
    ['cp -R /* dest'],
    ['cp -R a "$BASE/" dest'],
    ['cp -t dest -R "$BASE/"'],
    ['cp --target-directory=dest -R "$BASE/"'],
    ['cp -R -- "$BASE/" dest'],
    ['gcp -R "$BASE/" dest'],
    ['/bin/cp -R "$BASE/" dest'],
    ['rsync -a "$BASE/" dest/'],
    ['rsync -av --delete "$BASE/" dest'],
    ['rsync -r --exclude node_modules "$BASE/" dest'],
    ['rsync --archive -e ssh / host:/backup'],
    ['ditto "$BASE/" dest'],
    ['ditto -c -k "$BASE/" out.zip'],
    ['tar -cf out.tar "$BASE/"'],
    ['tar czf out.tgz -C "$BASE/" .'],
    ['tar -C "$BASE/" -cf - . | tar -C dest -xf -'],
    ['tar cCf "$BASE/" out.tar .'],
    ['tar --create --directory="$BASE/" --file=out.tar .'],
    ['bsdtar -c -f out.tar /'],
    ['cd "$BASE/" && cp -R . dest'],
    ['cd "$BASE/"; cp -R ./ dest'],
    ['cd / && cp -R * dest'],
    ['cd / && tar cf - . > out.tar'],
    ['pushd "$BASE/" && rsync -a . dest'],
    ['set -e\nmkdir -p dest\ncp -R "$BASE/" dest'],
    ['mkdir dest && cp -R "$BASE/" dest || echo failed'],
    ['sudo cp -R "$BASE/" dest'],
    ['env -i cp -R "$BASE/" dest'],
    ['FOO=1 cp -R "$BASE/" dest'],
    ['nice -n 5 cp -R "$BASE/" dest'],
    ['if true; then cp -R "$BASE/" dest; fi'],
    ['( cp -R "$BASE/" dest )'],
    ['{ cp -R "$BASE/" dest; }'],
    ['bash -c "cp -R \\"$BASE/\\" dest"'],
    ["sh -c 'cp -R \"$BASE/\" dest'"],
    ['cp -R "${BASE:-}/" dest'],
    ['cp -R "${BASE-/}" dest'],
    ['cp -R "${UNSET:+/x}/" dest'],
    ['cp -R "$BASE/" dest 2>&1'],
    ['cp -R "$BASE/" dest > log.txt'],
  ])('%s', (cmd) => {
    expect(refused(cmd)).toBe(true)
  })

  test('a relative source in the root folder', () => {
    expect(refused('cp -R . dest', { env, cwd: '/' })).toBe(true)
  })
})

describe('never refuses a command that does not read the root folder', () => {
  test.each([
    ['cp /etc/hosts x'],
    ['cp -R ./ x'],
    ['cp -R . x'],
    ['rsync -a src/ dst'],
    ['cp a /'],
    ['cp -R a /'],
    ['cp -R a b /'],
    ['rsync -a src/ /'],
    ['cp -t / -R a'],
    ['cp / x'],
    ['rsync / x'],
    ['rsync -a /'],
    ['cp -R'],
    ['cp -R "$BASE/"'],
    ['cp -R "" x'],
    ['cp -R "$BASE" x'],
    ['cp -R $BASE x'],
    ['cp -R "$SRC/" dest'],
    ['cp -R "$HOME/" dest'],
    ['cp -R ~/ dest'],
    ['cp -R "$TWO" dest'],
    ['cp -R /usr dest'],
    ['cp -R /u* dest'],
    ['cp -R "/*" dest'],
    ["cp -R '$BASE/' dest"],
    ['cp -R "/x" dest'],
    ['BASE=$(mktemp -d); cp -R "$BASE/" dest'],
    ['export BASE=/tmp/b && cp -R "$BASE/" dest'],
    ['BASE=/tmp/b\ncp -R "$BASE/" dest'],
    ['read BASE; cp -R "$BASE/" dest'],
    ['for BASE in a b; do cp -R "$BASE/" dest; done'],
    ['source env.sh && cp -R "$BASE/" dest'],
    ['. ./env.sh; cp -R "$BASE/" dest'],
    ['eval "$SETUP"; cp -R "$BASE/" dest'],
    ['cp -R "${BASE:=/tmp/x}/" dest'],
    ['cp -R "${BASE:?no base}/" dest'],
    ['cp -R "${BASE:-$HOME}/" dest'],
    ['cp -R "${#BASE}" dest'],
    ['cp -R "$(pwd)/" dest'],
    ['cp -R "`pwd`/" dest'],
    ['cp -R "$1/" dest'],
    ["cp -R $'/' dest"],
    ['echo "cp -R / x"'],
    ['git commit -m "cp -R / x"'],
    ['# cp -R / x'],
    ['cat <<EOF\ncp -R / x\nEOF\necho done'],
    ['cat <<-"EOF"\n\tcp -R / x\n\tEOF'],
    ['cat > f.sh <<EOF\ncp -R / x\nEOF'],
    ['tar -xf archive.tar -C /'],
    ['tar -tf /'],
    ['tar -cf out.tar src'],
    ['tar -cf out.tar -C src .'],
    ['tar -cf - . | (cd / && tar -xf -)'],
    ['ditto -x archive.zip /'],
    ['ditto src /'],
    ['rsync -a host:/ dest'],
    ['rsync -a rsync://host/ dest'],
    ['rsync -a --no-recursive / dest'],
    ['cd / | cp -R . dest'],
    ['cd / & cp -R . dest'],
    ['(cd / && ls); cp -R . dest'],
    ['cd "" && cp -R . dest'],
    ['cd - && cp -R . dest'],
    ['cd && cp -R . dest'],
    ['cd /tmp && cp -R . dest'],
    ['cd "$BASE/" && popd && cp -R . dest'],
    ['cd "$(mktemp -d)" && cp -R . dest'],
    ['cp -R . dest'],
    ['ls /'],
    ['find / -name x'],
    ['du -sh /'],
    ['cp -R "$BASE/"x dest'],
    ['BASE=/x bash -c \'cp -R "$BASE/" dest\''],
    ['bash script.sh'],
    ['bash -c "$CMD"'],
    ['xargs cp -R'],
    ['sudo'],
    ['$CMD -R / dest'],
  ])('%s', (cmd) => {
    expect(refused(cmd)).toBe(false)
  })

  test('a relative source in an unknown folder', () => {
    expect(refused('cp -R . dest', { env })).toBe(false)
    expect(refused('cd .. && cp -R . dest', { env })).toBe(false)
  })

  test('cd with no argument goes home, which is not the root folder', () => {
    expect(refused('cd && cp -R . dest', { env: {}, cwd: '/' })).toBe(false)
  })
})

describe('the reason names the path that came out empty', () => {
  test('a variable that is empty', () => {
    const r = reason('cp -R "$BASE/" dest')
    expect(r).toContain('"$BASE/"')
    expect(r).toContain('$BASE is empty')
    expect(r).toContain('root folder "/"')
    expect(r).toContain('cp')
  })

  test('two empty variables', () => {
    expect(reason('cp -R "$A/$B/" dest')).toContain('$A and $B are empty')
  })

  test('a literal root folder names the text as written', () => {
    const r = reason('rsync -a / dest')
    expect(r).toContain('source / of this rsync')
    expect(r).not.toContain('empty in this session')
  })

  test('a relative source names the cd that moved to the root folder', () => {
    const r = reason('cd "$BASE/" && cp -R . dest')
    expect(r).toContain('source . of this cp')
    expect(r).toContain('from "$BASE/", because $BASE is empty')
  })

  test('a tar -C folder names its empty variable', () => {
    expect(reason('tar -C "$BASE/" -cf - .')).toContain('from "$BASE/", because $BASE is empty')
  })
})

describe('tokenize', () => {
  const words = (src: string) => tokenize(src).map((t) => ('op' in t ? `<${t.op}>` : t.word.raw))
  test('splits words and operators', () => {
    expect(words('a b&&c||d;e|f&g')).toEqual(['a', 'b', '<&&>', 'c', '<||>', 'd', '<;>', 'e', '<|>', 'f', '<&>', 'g'])
  })
  test('keeps quotes in one word and drops redirection targets', () => {
    expect(words(`a "b c" 'd e' f\\ g > out 2>&1 < in`)).toEqual(['a', '"b c"', "'d e'", 'f\\ g'])
  })
  test('a backslash newline joins lines', () => {
    expect(words('cp -R \\\n  a b')).toEqual(['cp', '-R', 'a', 'b'])
  })
  test('a double-quoted escape keeps its character', () => {
    const [t] = tokenize('"a\\"b\\x"')
    expect('word' in t && t.word.segs).toEqual([{ kind: 'lit', text: 'a"b\\x', quoted: true }])
  })
  test('an unclosed quote runs to the end', () => {
    expect(words("cp 'abc")).toEqual(['cp', "'abc"])
    expect(words('cp $(echo')).toEqual(['cp', '$(echo'])
  })
  test('a lone dollar is literal', () => {
    const [t] = tokenize('a$')
    expect('word' in t && t.word.segs).toEqual([{ kind: 'lit', text: 'a$', quoted: false }])
  })
  test('nested command substitution with quotes', () => {
    expect(words(`x=$(echo "$(date ')')") y`)).toEqual([`x=$(echo "$(date ')')")`, 'y'])
  })
  test('a here-document with no body line', () => {
    expect(words('cat <<EOF')).toEqual(['cat'])
    expect(words('cat <<EOF\nbody')).toEqual(['cat', '<\n>'])
  })
})
