#!/bin/sh
# 14.4: static check of the shared settings: make targets allowed, the three person decisions behind ask.
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
bun -e '
const s = JSON.parse(await Bun.file(".claude/settings.json").text());
const allow: string[] = s.permissions?.allow ?? [], ask: string[] = s.permissions?.ask ?? [];
const bad: string[] = [];
for (const t of ["lint","typecheck","test","test-coverage","e2e","fix","all"]) if (!allow.includes(`Bash(make ${t})`)) bad.push(`make ${t} not allowed`);
for (const c of ["accept","remove","restore"]) if (!ask.includes(`Bash(werk ${c}:*)`)) bad.push(`werk ${c} not in ask`);
for (const c of ["accept","remove","restore"]) if (allow.some((a) => a.startsWith(`Bash(werk ${c}`))) bad.push(`werk ${c} in allow`);
if (s.permissions?.deny) {}
const risky = /\b(curl|wget|ssh|scp|nc|sudo|rm|mv|cp|git push|gh|npm|npx|bunx|bun add|bun x|pip|brew|chmod|tee|dd|fetch)\b|Bash\(\*\)|Bash\(:\*\)|WebFetch|Write\(|Edit\(|\.\.\/|~\/|\/tmp|\/etc/;
for (const a of allow) if (risky.test(a)) bad.push(`risky allow: ${a}`);
if (allow.includes("Bash") || allow.includes("WebFetch") || allow.some((a)=>/^(Write|Edit)/.test(a))) bad.push("broad allow");
if (bad.length) { console.log(bad.join("\n")); process.exit(1); }
'
