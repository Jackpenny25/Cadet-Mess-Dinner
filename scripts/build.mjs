import {mkdir,copyFile,cp,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
await mkdir('dist',{recursive:true});
const version=async path=>createHash('sha256').update(await readFile(path)).digest('hex').slice(0,12);
let html=await readFile('index.html','utf8');
html=html.replace('./src/app.js',`./src/app.js?v=${await version('src/app.js')}`).replace('./src/style.css',`./src/style.css?v=${await version('src/style.css')}`);
await writeFile('dist/index.html',html);await cp('src','dist/src',{recursive:true});await copyFile('.nojekyll','dist/.nojekyll');console.log('Static build ready with versioned assets. No private files copied.');

