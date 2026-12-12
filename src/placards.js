// Face the flag throughout. Walk down each left edge and back up its right edge.
export function walkingOrder(room) {
 const guests = new Map(room.people.map(person => [person.id, person]));
 const order = {left:0, south:1, right:2};
 const chairs = [...room.seats].sort((a, b) => {
  if (a.side === 'top' && b.side === 'top') return a.x - b.x;
  if (a.side === 'top') return -1;
  if (b.side === 'top') return 1;
  return a.table.localeCompare(b.table) || order[a.chair] - order[b.chair] ||
   (a.chair === 'right' ? b.y - a.y : a.y - b.y);
 });
 return chairs.map(seat => guests.get(room.assignments[seat.id])).filter(person => person && !person.absent);
}

export function cutStacks(guests, capacity = 6) {
 if (![3,6].includes(capacity)) throw Error('Choose three or six cards per sheet.');
 const height = Math.ceil(guests.length / capacity);
 const sheets = Array.from({length:height}, () => Array(capacity).fill(null));
 let index = 0;
 const ranges = [];
 for (let column = 0; column < capacity; column++) {
  const start = index;
  const count = Math.floor(guests.length / capacity) + Number(column < guests.length % capacity);
  for (let sheet = 0; sheet < count; sheet++) sheets[sheet][column] = guests[index++];
  ranges.push(count === 0 ? '—' : count === 1 ? String(index) : `${start + 1}–${index}`);
 }
 return {sheets, ranges};
}

// Portrait long-edge duplex reverses columns, including unused positions on the last sheet.
export function reverseSheet(sheet) {
 if (sheet.length === 3) return [...sheet];
 return [sheet[1], sheet[0], sheet[3], sheet[2], sheet[5], sheet[4]];
}
