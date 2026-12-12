const head = 'Top table';
export const prongs = ['Prong 1', 'Prong 2', 'Prong 3'];
export const roomWidth = 1000;
export const chairWidth = 86;
export const chairHeight = 52;
const tableWidth = 86;
const headY = 106;
const headHeight = 62;
const headWidth = 800;

export function joinedRoom(plan) {
 if (!plan.joinedTables || !Array.isArray(plan.tables)) return fitFurniture(plan);
 const headTables = plan.tables.filter(table => table.group === head);
 if (!headTables.length) return fitFurniture(plan);
 const edge = headTables[0].y + headTables[0].height;
 const left = Math.min(...headTables.map(table => table.x));
 const right = Math.max(...headTables.map(table => table.x + table.width));
 const connected = prongs.every(group => {
  const tables = plan.tables.filter(table => table.group === group).sort((a, b) => a.y - b.y);
  if (!tables.length) return !plan.seats.some(seat => seat.table === group);
  return tables.every((table, index) => {
   const previous = tables[index - 1];
   return table.x >= left && table.x + table.width <= right &&
    table.y === (previous ? previous.y + previous.height : edge);
  });
 });
 return connected ? plan : fitFurniture(plan);
}

function tableOptions(places, doubleCapacity, singleCapacity) {
 const options = [];
 for (let doubles = 0; doubles <= Math.ceil(places / doubleCapacity); doubles++) {
  const singles = Math.max(0, Math.ceil((places - doubles * doubleCapacity) / singleCapacity));
  const spare = doubles * doubleCapacity + singles * singleCapacity - places;
  options.push({doubles, singles, spare});
 }
 return options;
}

export function fitFurniture(plan, doubleLimit = plan.doubleLimit ?? null, {alignTips = false} = {}) {
 if (doubleLimit !== null && (!Number.isInteger(doubleLimit) || doubleLimit < 0)) {
  throw Error('Enter a whole number of available double tables, or leave it blank.');
 }
 const top = plan.seats.filter(seat => seat.side === 'top').sort((a, b) => a.index - b.index);
 const groups = prongs.map(prong => plan.seats.filter(seat => seat.table === prong));
 const sideChairs = groups.map(seats => seats.filter(seat => seat.side !== 'end').length);
 const tips = groups.map(seats => seats.some(seat => seat.side === 'end'));
 const options = [tableOptions(Math.max(1, top.length), 2, 1), ...sideChairs.map((count, index) =>
  tableOptions(groups[index].length ? Math.max(1, count) : 0, 4, 2))];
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
     const unusedTipRows = alignTips ? proposal.slice(1).reduce((total, group, index) =>
      total + (tips[index] ? Math.floor(group.spare / 2) : 0), 0) : 0;
     const cost = unusedTipRows * 10000 + singles * 1000 + spare * 10 +
      Math.max(...proposal.slice(1).map(group => group.doubles + group.singles));
     if (cost >= bestCost) continue;
     best = proposal;
     bestCost = cost;
    }
   }
  }
 }

 const {seats, tables} = arrangeTopTable(top, best[0]);
 groups.forEach((group, index) => {
  if (!group.length) return;
  const centre = 200 + 300 * index;
  const end = group.find(seat => seat.side === 'end');
  const sides = group.filter(seat => seat !== end);
  const types = tableTypes(best[index + 1]);
  let row = 0;
  let place = 0;
  let y = headY + headHeight;
  let unit;
  for (const [number, type] of types.entries()) {
   const rows = type === 'double' ? 2 : 1;
   const height = rows * tableWidth;
   unit = `prong-${index + 1}-table-${number + 1}`;
   tables.push({group:prongs[index], id:unit, type, number:number + 1, x:centre - tableWidth / 2,
    y, width:tableWidth, height});
   for (let local = 0; local < rows; local++, row++) {
    const chairY = y + tableWidth * (local + .5) - chairHeight / 2;
    for (const [chair, offset] of [['left', -98], ['right', 98]]) {
     const seat = sides[place++];
     if (seat) seats.push({...seat, unit, chair, row:local, prongRow:row,
      x:centre + offset - chairWidth / 2, y:chairY});
    }
   }
   y += height;
  }
  if (end) seats.push({...end, unit, chair:'south', prongRow:Math.max(0, Math.ceil(sides.length / 2) - 1),
   x:centre - chairWidth / 2, y:y + 37 - chairHeight / 2});
 });
 return {...plan, seats, tables, doubleLimit, joinedTables:true};
}

function arrangeTopTable(top, mix) {
 const tables = [];
 const step = Math.min(104, headWidth / top.length);
 const headCapacity = mix.doubles * 2 + mix.singles;
 let x = (roomWidth - headWidth) / 2;
 for (const type of tableTypes(mix)) {
  const width = headWidth * (type === 'double' ? 2 : 1) / headCapacity;
  tables.push({group:head, id:'head', type, x, y:headY, width, height:headHeight});
  x += width;
 }
 const seats = top.map((seat, index) => ({
  ...seat, index, unit:'head', chair:'top', row:index,
  x:roomWidth / 2 + (index - (top.length - 1) / 2) * step - chairWidth / 2, y:38
 }));
 return {seats, tables};
}

export function fitTopTable(candidate, previous) {
 const prongTables = previous.tables.filter(table => table.group !== head);
 const prongSeats = previous.seats.filter(seat => seat.side !== 'top');
 const topSeats = candidate.seats.filter(seat => seat.side === 'top').sort((a, b) => a.index - b.index);
 const maxDoubles = Math.ceil(Math.max(1, topSeats.length) / 2);
 const remainingDoubles = previous.doubleLimit == null ? maxDoubles :
  Math.max(0, previous.doubleLimit - prongTables.filter(table => table.type === 'double').length);
 const doubles = Math.min(maxDoubles, remainingDoubles);
 const singles = Math.max(0, Math.max(1, topSeats.length) - 2 * doubles);
 const {seats, tables} = arrangeTopTable(topSeats, {doubles, singles});
 return {...candidate, seats:[...seats, ...prongSeats], tables:[...tables, ...prongTables], joinedTables:true};
}

export function openProngPositions(room) {
 const occupied = new Set(room.seats.map(seat => `${seat.unit}/${seat.row}/${seat.chair}`));
 return prongs.flatMap(group => {
  let prongRow = 0;
  const tables = room.tables.filter(table => table.group === group).sort((a,b) => a.y-b.y);
  const positions = tables.flatMap(table => {
   const rows = table.type === 'double' ? 2 : 1;
   return Array.from({length:rows}, (_, row) => {
    const index = prongRow++;
    return [['left', -98], ['right', 98]].flatMap(([side, offset]) => {
     const key = `${table.id}/${row}/${side}`;
     if (occupied.has(key)) return [];
     return [{key, table:group, unit:table.id, side, chair:side, row, index, prongRow:index,
      x:table.x + table.width / 2 + offset - chairWidth / 2,
      y:table.y + table.height / rows * (row + .5) - chairHeight / 2}];
    });
   }).flat();
  });
  const last = tables.at(-1);
  if (last && !room.seats.some(seat => seat.table === group && seat.side === 'end')) {
   positions.push({key:last.id+'/tip', table:group, unit:last.id, side:'end', chair:'south',
    index:prongRow, prongRow:prongRow-1, x:last.x+last.width/2-chairWidth/2,
    y:last.y+last.height+37-chairHeight/2});
  }
  return positions;
 });
}

export function tridentDrawing(tables) {
 const top = tables.filter(table => table.group === head);
 const left = Number(top[0].x);
 const right = Math.round(Number(top.at(-1).x) + Number(top.at(-1).width));
 const y = Number(top[0].y);
 const join = y + Number(top[0].height);
 const branches = prongs.map(group => tables.filter(table => table.group === group));
 const seams = top.slice(1).map(table => [Number(table.x), y, Number(table.x), join]);
 const labels = [{text:head, x:(left + right) / 2, y:(y + join) / 2}];
 let outline = `M${left} ${y} H${right} V${join}`;
 for (const branch of branches.reverse()) {
  if (!branch.length) continue;
  const first = branch[0];
  const start = Number(first.x);
  const end = start + Number(first.width);
  const bottom = Number(branch.at(-1).y) + Number(branch.at(-1).height);
  outline += ` H${end} V${bottom} H${start} V${join}`;
  seams.push(...branch.slice(1).map(table => [start, Number(table.y), end, Number(table.y)]));
  labels.push({text:first.group, x:(start + end) / 2, y:join + Math.min(35, (bottom - join) / 2)});
 }
 return {outline:`${outline} H${left} Z`, seams, labels};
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
