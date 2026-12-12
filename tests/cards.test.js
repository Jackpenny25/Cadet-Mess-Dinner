import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PDFDocument, PageSizes} from 'pdf-lib';
import {cardPDF} from '../src/card-pdf.js';
import {cutStacks, reverseSheet} from '../src/placards.js';

test('Fixed A4 pages pair every six complete folded cards with one fines back, including the partial sheet',async () => {
 const people = Array.from({length:61},(_,i)=>({name:'Sample '+i,rank:'Cdt'}));
 const font = await readFile(new URL('../src/fonts/SourceSerif4-Semibold.ttf',import.meta.url));
 for (const [capacity,fines,count] of [[6,false,11],[6,true,22],[3,true,42]]) {
  const bytes = await cardPDF(people,{capacity,fines},font);
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(),count);
  for (const page of doc.getPages()) assert.deepEqual([page.getWidth(),page.getHeight()],PageSizes.A4);
  const {sheets} = cutStacks(people,capacity);
  assert.equal(sheets.at(-1).filter(Boolean).length,1);
  assert.equal(reverseSheet(sheets.at(-1))[capacity===6 ? 1 : 0],sheets.at(-1)[0]);
 }
});
