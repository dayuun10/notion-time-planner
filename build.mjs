import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('./dist/style.css');
const model = read('./dist/model.mjs').replace(/^export /gm, '');
const app = read('./dist/app.mjs').replace(/^import .*?;\n/, '');
const html = read('./dist/index.html')
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${css}\n</style>`)
  .replace('<script type="module" src="app.mjs"></script>', () => `<script type="module">\n${model}\n${app}\n</script>`);
writeFileSync(new URL('./time-planner.html', import.meta.url), html);
mkdirSync(new URL('./public/', import.meta.url), { recursive: true });
writeFileSync(new URL('./public/index.html', import.meta.url), html);
writeFileSync(new URL('./public/time-planner.html', import.meta.url), html);
console.log('Created standalone HTML and public/index.html');
