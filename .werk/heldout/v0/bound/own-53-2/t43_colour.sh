#!/bin/sh
# v0/43 colour check steps: 43.3 (violations named) and 43.4 (role classes only).
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
fail() { echo "FAIL: $1"; echo "$out"; exit 1; }
case "$1" in
43.3)
  mkdir "$dir/f"
  printf 'export const a = 1;\n// two\nexport const hex = "#1a2b3c";\n' > "$dir/f/one.ts"
  printf 'l1\nl2\nl3\nl4\nl5\nl6\nconst c = rgb(1, 2, 3);\n' > "$dir/f/two.ts"
  printf 'l1\nl2\nl3\nl4\nexport const cls = "bg-neutral-100 p-2";\n' > "$dir/f/three.tsx"
  printf ':root {\n  --a: #1a2b3c;\n  --b: rgb(1, 2, 3);\n}\n' > "$dir/f/theme.css"
  out=$(cd "$root" && bun scripts/colour-scan.ts "$dir/f" 2>&1); code=$?
  [ "$code" -ne 0 ] || fail "exit code is zero"
  [ "$(echo "$out" | grep -c .)" = 3 ] || fail "expected exactly 3 output lines"
  echo "$out" | grep -E 'one\.ts:3\b.*#1a2b3c' >/dev/null || fail "hex line missing"
  echo "$out" | grep -E 'two\.ts:7\b.*rgb\(' >/dev/null || fail "rgb line missing"
  echo "$out" | grep -E 'three\.tsx:5\b.*bg-neutral-100' >/dev/null || fail "class line missing"
  echo "$out" | grep 'theme.css' >/dev/null && fail "theme file named"
  echo pass ;;
43.4)
  mkdir "$dir/f"
  printf 'export const cls = "text-fg border-border bg-surface text-muted";\n' > "$dir/f/ok.tsx"
  printf '.x { color: var(--fg); }\n' > "$dir/f/ok.css"
  printf ':root {\n  --a: #1a2b3c;\n  --b: hsl(10 20%% 30%%);\n  --c: oklch(0.5 0.1 200);\n}\n' > "$dir/f/theme.css"
  out=$(cd "$root" && bun scripts/colour-scan.ts "$dir/f" 2>&1); code=$?
  [ "$code" -eq 0 ] || fail "exit code $code"
  [ -z "$out" ] || fail "output not empty"
  echo pass ;;
esac
