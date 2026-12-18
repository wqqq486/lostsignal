// Make a portable browser demo. Only explicit public assets enter this file.
import { readFile, writeFile } from 'node:fs/promises';
const load = name => readFile(new URL(name, import.meta.url), 'utf8');
async function uri(name, type) {
  const blob = await readFile(new URL(name, import.meta.url));
  return 'data:' + type + ';base64,' + blob.toString('base64');
}
const png = await uri('public/assets/lostsignal-key-visual.png', 'image/png');
const icon = await uri('public/assets/favicon.svg', 'image/svg+xml');
const notes = await uri('README.md', 'text/markdown');
const style = await load('public/style.css');
const logic = (await load('public/story.js')) + '\n' + (await load('public/app.js'));
const page = (await load('public/index.html'))
  .replace('<html lang="en">', '<html lang="en" data-offline>')
  .replace(/ *<meta property="og:image".*\n/, '')
  .replace('./assets/favicon.svg', icon)
  .replace('src="./assets/lostsignal-key-visual.png"', 'src="' + png + '"')
  .replace('<link rel="stylesheet" href="./style.css">', () => '<style>\n' + style + '\n</style>')
  .replace(/ *<script src="\.\/(story|app)\.js" defer><\/script>\n/g, '')
  .replaceAll('href="/README.md"', 'download="LostSignal-README.md" href="' + notes + '"')
  .replace('</body>', () => '<script>\n' + logic.replace(/<\/script/gi, '<\\/script') + '\n</script>\n</body>');
if (/<(?:link|script|img)\b[^>]*(src|href)="(?!data:)/i.test(page) || /url\(['"]?\.?\//.test(page)) {
  throw new Error('Standalone build has an external asset');
}
await writeFile(new URL('LostSignal.html', import.meta.url), page);
console.log('Portable game ready · LostSignal.html');
