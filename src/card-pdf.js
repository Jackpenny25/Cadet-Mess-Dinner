import {PDFDocument, PageSizes, degrees, rgb} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {cutStacks, reverseSheet} from './placards.js';

const mm = 72 / 25.4;
const [width, height] = PageSizes.A4;
const inset = 6 * mm;
const gutter = 1 * mm;
const cardHeight = (height - inset * 2 - gutter * 2) / 3;
const ink = rgb(.10,.19,.29);
const blue = rgb(.29,.40,.50);
const cranberry = rgb(.51,.20,.28);
const rule = rgb(.56,.63,.69);
const colours = {FS:cranberry, Sgt:rgb(.19,.37,.28), Cpl:rgb(.17,.33,.47)};

function line(page, x, y, dx, dy, color=rule, dashArray) {
 page.drawLine({start:{x,y},end:{x:x+dx,y:y+dy},thickness:.55,color,dashArray});
}

// Measure using the exact embedded typeface and keep each face inside its own half.
function fitName(text, font, available) {
 for (let size = 26; size >= 7; size--) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
   const next = line ? line + ' ' + word : word;
   if (line && font.widthOfTextAtSize(next,size) > available) {
    lines.push(line);
    line = word;
   } else line = next;
  }
  lines.push(line);
  if (lines.length * size * 1.17 <= cardHeight/2 - 40 &&
      lines.every(row => font.widthOfTextAtSize(row,size) <= available)) return {lines,size};
 }
 // An unusually long name with no spaces.
 const lines = [''];
 for (const char of text) {
  if (font.widthOfTextAtSize(lines.at(-1)+char,7) > available) lines.push('');
  lines[lines.length-1] += char;
 }
 return {lines,size:7};
}

function front(page, person, x, y, w, font) {
 const centre = x+w/2;
 const fold = y+cardHeight/2;
 page.drawRectangle({x,y,width:w,height:cardHeight,borderWidth:.6,borderColor:blue});
 line(page,x,fold,w,0,rule,[3,2]);
 const name = [person.rank,person.name].filter(Boolean).join(' ');
 const {lines,size} = fitName(name,font,w-10*mm);
 for (const sign of [1,-1]) {
  const middle = fold - sign*cardHeight/4;
  const ornament = middle + sign*(lines.length*size*.58 + 4);
  for (const angle of [0,Math.PI/3,-Math.PI/3]) {
   const dx = 4*Math.sin(angle), dy = 4*Math.cos(angle);
   line(page,centre-dx,ornament-dy,dx*2,dy*2,blue);
  }
  for (const offset of [-12,12]) page.drawRectangle({
   x:centre+offset,y:ornament-2.83,width:4,height:4,rotate:degrees(45),color:cranberry
  });
  lines.forEach((text,i) => {
   const baseline = ((lines.length-1)/2-i)*size*1.17 - size*.33 - 6;
   page.drawText(text,{font,size,x:centre-sign*font.widthOfTextAtSize(text,size)/2,
    y:middle+sign*baseline,rotate:degrees(sign===1?0:180),color:colours[person.rank] || ink});
  });
 }
}

function back(page, x, y, w, font) {
 const pad = 7*mm;
 for (const [index,text] of ['Fine reason','Suggested forfeit'].entries()) {
  const top = y+cardHeight-index*cardHeight/2;
  page.drawText(text,{font,size:14,x:x+pad,y:top-30,color:ink});
  for (let row=0;row<4;row++) line(page,x+pad,top-53-row*21,w-2*pad,0);
 }
}

// Each physical sheet has one fixed-size PDF page per side. Printing cannot paginate a card.
export async function cardPDF(guests, {fines, capacity}, fontBytes) {
 const doc = await PDFDocument.create();
 doc.registerFontkit(fontkit);
 const font = await doc.embedFont(fontBytes,{subset:true});
 const columns = capacity/3;
 const w = (width-2*inset-(columns-1)*gutter)/columns;
 for (const sheet of cutStacks(guests,capacity).sheets) {
  for (const reverse of fines ? [false,true] : [false]) {
   const page = doc.addPage(PageSizes.A4);
   const slots = reverse ? reverseSheet(sheet) : sheet;
   slots.forEach((person,i) => {
    if (!person) return;
    const x = inset + i%columns*(w+gutter);
    const y = height-inset-cardHeight-Math.floor(i/columns)*(cardHeight+gutter);
    if (reverse) back(page,x,y,w,font);
    else front(page,person,x,y,w,font);
   });
  }
 }
 return doc.save();
}
