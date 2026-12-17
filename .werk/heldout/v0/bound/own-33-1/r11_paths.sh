#!/bin/sh
# r11_paths.sh <root> <out>: a tsconfig that maps every @werk/* workspace package to its source, for a checkout whose node_modules lacks the workspace links.
root=$1; out=$2
bun -e '
const {readdirSync,readFileSync,existsSync,writeFileSync}=require("fs");const {join}=require("path");
const root=process.argv[1];const paths={};
const dirs=[];for(const g of ["core","ports","adapters","testing"]){const gd=join(root,g);if(!existsSync(gd))continue;for(const a of readdirSync(gd)){const d=join(gd,a);if(existsSync(join(d,"package.json")))dirs.push(d);else if(existsSync(d)&&require("fs").statSync(d).isDirectory())for(const b of readdirSync(d)){const e=join(d,b);if(existsSync(join(e,"package.json")))dirs.push(e)}}}
for(const d of dirs){const p=JSON.parse(readFileSync(join(d,"package.json"),"utf8"));if(!p.name?.startsWith("@werk/"))continue;const ex=p.exports;const main=typeof ex==="string"?ex:ex?.["."]??p.main;if(main)paths[p.name]=[join(d,main)];if(ex&&typeof ex==="object")for(const [k,v] of Object.entries(ex)){if(k===".")continue;paths[p.name+k.slice(1)]=[join(d,v)]}}
writeFileSync(process.argv[2],JSON.stringify({compilerOptions:{baseUrl:"/",paths}}));
' "$root" "$out"
