import {build} from 'esbuild';
import {copyFile, cp, mkdir, readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const version = content => createHash('sha256').update(content).digest('hex').slice(0, 12);

await mkdir('dist', {recursive:true});
await cp('src', 'dist/src', {recursive:true,filter:path => path !== 'src/card-pdf.js'});
await copyFile('.nojekyll', 'dist/.nojekyll');

let app = await readFile('src/app.js', 'utf8');
const pdf = await build({entryPoints:['src/card-pdf.js'],bundle:true,format:'esm',minify:true,write:false});
const pdfPath = 'card-pdf.' + version(pdf.outputFiles[0].contents) + '.js';
await writeFile('dist/src/' + pdfPath, pdf.outputFiles[0].contents);
app = app.replace("import('./card-pdf.js')", `import('./${pdfPath}')`);
const imports = [...app.matchAll(/from '(\.\/[^']+\.js)'/g)];
for (const [statement, path] of imports) {
 const hash = version(await readFile(new URL(path, new URL('../src/', import.meta.url))));
 app = app.replace(statement, `from '${path}?v=${hash}'`);
}
await writeFile('dist/src/app.js', app);

const styleHash = version(await readFile('src/style.css'));
const html = (await readFile('index.html', 'utf8'))
 .replace('./src/app.js', `./src/app.js?v=${version(app)}`)
 .replace('./src/style.css', `./src/style.css?v=${styleHash}`);
await writeFile('dist/index.html', html);

console.log('Static build ready with versioned assets.');
