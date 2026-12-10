export const prongs = ['Prong 1', 'Prong 2', 'Prong 3'];
export const roomWidth = 1000;
export const chairWidth = 86;
export const chairHeight = 52;

function tableOptions(places, doubleCapacity, singleCapacity) {
 const options = [];
 for (let doubles = 0; doubles <= Math.ceil(places / doubleCapacity); doubles++) {
  const singles = Math.max(0, Math.ceil((places - doubles * doubleCapacity) / singleCapacity));
  const spare = doubles * doubleCapacity + singles * singleCapacity - places;
  options.push({doubles, singles, spare});
 }
 return options;
}

export function fitFurniture(plan, doubleLimit = plan.doubleLimit ?? null) {
 if (doubleLimit !== null && (!Number.isInteger(doubleLimit) || doubleLimit < 0)) {
  throw Error('Enter a whole number of available double tables, or leave it blank.');
 }
 const top = plan.seats.filter(seat => seat.side === 'top').sort((a, b) => a.index - b.index);
 const groups = prongs.map(prong => plan.seats.filter(seat => seat.table === prong));
 const needs = [top.length, ...groups.map(seats => seats.length && seats.length + Number(!seats.some(seat => seat.side === 'end')))];
 const options = needs.map((places, index) => index === 0 ? tableOptions(places, 2, 1) : tableOptions(places, 6, 4));
 let best;
 let bestCost = Infinity;
 for (const head of options[0]) {
  for (const left of options[1]) {
   for (const centre of options[2]) {
    for (const right of options[3]) {
     const proposal = [head, left, centre, right];
     const doubles = proposal.reduce((total, group) => total + group.doubles, 0);
     if (doubleLimit !== null && doubles > doubleLimit) continue;
     const singles = proposal.reduce((total, group) => total + group.singles, 0);
     const spare = proposal.reduce((total, group) => total + group.spare, 0);
     const cost = singles * 1000 + spare * 10 + Math.max(...proposal.slice(1).map(group => group.doubles + group.singles));
     if (cost >= bestCost) continue;
     best = proposal;
     bestCost = cost;
    }
   }
  }
 }

 const tables = [];
 const step = Math.min(104, 880 / top.length);
 const surfaceWidth = (best[0].doubles * 2 + best[0].singles) * step;
 let x = (roomWidth - surfaceWidth) / 2;
 for (const type of tableTypes(best[0])) {
  const width = step * (type === 'double' ? 2 : 1);
  tables.push({group:'Top table', id:'head', type, x, y:106, width, height:62});
  x += width;
 }
 const seats = top.map((seat, index) => ({
  ...seat, index, unit:'head', chair:'top', row:index,
  x:roomWidth / 2 + (index - (top.length - 1) / 2) * step - chairWidth / 2, y:38
 }));
 groups.forEach((group, index) => {
  const centre = 200 + 300 * index;
  const end = group.find(seat => seat.side === 'end');
  const types = tableTypes(best[index + 1]);
  const capacity = types.map(type => type === 'double' ? 6 : 4);
  if (capacity.length && !end) capacity[capacity.length - 1]--;
  const occupied = capacity.map(() => 0);
  for (let remaining = group.length; remaining > 0;) {
   capacity.forEach((places, table) => {
    if (remaining && occupied[table] < places) {
     occupied[table]++;
     remaining--;
    }
   });
  }
  const slots = [];
  let distal;
  let y = 270;
  for (const [number, type] of types.entries()) {
   const height = type === 'double' ? 146 : 86;
   const unit = `prong-${index + 1}-table-${number + 1}`;
   tables.push({group:prongs[index], id:unit, type, number:number + 1, x:centre - 43, y, width:86, height});
   const chair = (position, row, centreX, centreY) =>
    ({unit, chair:position, row, x:centreX - chairWidth / 2, y:centreY - chairHeight / 2});
   const north = chair('north', 0, centre, y - 37);
   const rows = type === 'double' ? 2 : 1;
   const sides = [];
   for (let row = 0; row < rows; row++) {
    const centreY = y + height * (row + .5) / rows;
    sides.push(chair('left', row, centre - 98, centreY), chair('right', row, centre + 98, centreY));
   }
   const south = chair('south', rows - 1, centre, y + height + 37);
   const last = number === types.length - 1;
   const selected = new Set([...sides, north, ...(!last ? [south] : [])].slice(0, occupied[number] - Number(last && Boolean(end))));
   slots.push(...[north, ...sides, south].filter(slot => selected.has(slot)));
   if (last) distal = south;
   y += height + 158;
  }
  group.filter(seat => seat !== end).forEach((seat, index) => seats.push({...seat, ...slots[index]}));
  if (end) seats.push({...end, ...distal});
 });
 return {...plan, seats, tables, doubleLimit};
}

function tableTypes({doubles, singles}) {
 return [...Array(doubles).fill('double'), ...Array(singles).fill('single')];
}

export function furnitureCounts(tables) {
 const doubles = tables.filter(table => table.type === 'double').length;
 const singles = tables.length - doubles;
 return [doubles && `${doubles} double${doubles === 1 ? '' : 's'}`,
  singles && `${singles} single${singles === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
}
