import {mkdirSync, readFileSync, writeFileSync} from "node:fs";
mkdirSync('dist/server',{recursive:true});
const page = readFileSync('worker/page.html','utf8');
const sample = readFileSync('worker/sample.jpg').toString('base64');
const api = readFileSync('worker/api.mjs','utf8');
writeFileSync('dist/server/index.js','const PAGE = ' + JSON.stringify(page) + ';\nconst SAMPLE = ' + JSON.stringify(sample) + ';\n' + api);
