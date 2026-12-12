export const zoneLabels = {top:'Top table', main:'Main area', service:'Allergies'};
export const ranks = ['Cdt', 'Cpl', 'Sgt', 'FS', 'Guest'];
export const blank = () => ({title:'Cadet mess dinner',people:[],seats:layout(),assignments:{},avoidOpposite:true});

export function layout(counts = [17, 17, 17], top = 6, endSeats = true) {
 const seats = [];
 const topSpacing = Math.min(115, 800 / top);
 const topStart = 560 - top * topSpacing / 2;
 for (let index = 0; index < top; index++) {
  seats.push({id:`T${index + 1}`, table:'Top table', zone:'top', x:topStart + index * topSpacing, y:42, side:'top', index});
 }
 counts.forEach((count, prong) => {
  const endZone = Array.isArray(endSeats) ? endSeats[prong] : endSeats ? 'service' : '';
  const rows = Math.ceil((count - Number(Boolean(endZone))) / 2);
  for (let place = 0; place < count; place++) {
   const end = Boolean(endZone) && place === count - 1;
   const index = end ? rows : Math.floor(place / 2);
   seats.push({id:`${prong + 1}-${place + 1}`, table:`Prong ${prong + 1}`, zone:end ? endZone : 'main',
    x:100 + prong * 300 + (end ? 80 : (place % 2) * 160), y:220 + index * 85,
    side:end ? 'end' : place % 2 ? 'right' : 'left', index});
  }
 });
 return seats;
}

export function reconfigureSeats(plan, counts, top, endSeats, arrange = candidate => candidate) {
 const seats = layout(counts, top, endSeats);
 const oldTop = plan.seats.filter(seat => seat.side === 'top').sort((a, b) => a.index - b.index);
 const topOrder = oldTop.slice(0, top).map(seat => seat.id);
 const topIds = new Set(topOrder);
 for (let number = 1; topOrder.length < top; number++) {
  if (!topIds.has(`T${number}`)) topOrder.push(`T${number}`);
 }
 const previous = new Map(plan.seats.map(seat => [seat.id, seat]));
 for (const table of ['Prong 1', 'Prong 2', 'Prong 3']) {
  const old = plan.seats.filter(seat => seat.table === table);
  const next = seats.filter(seat => seat.table === table);
  const oldEnd = old.find(seat => seat.side === 'end');
  const nextEnd = next.find(seat => seat.side === 'end');
  const regular = old.filter(seat => seat !== oldEnd || !nextEnd);
  const used = new Set(old.map(seat => seat.id));
  if (nextEnd && oldEnd) nextEnd.id = oldEnd.id;
  const nextRegular = next.filter(seat => seat !== nextEnd || !oldEnd);
  const prefix = table.at(-1);
  let number = 1;
  nextRegular.forEach((seat, index) => {
   if (regular[index]) {
    seat.id = regular[index].id;
    return;
   }
   while (used.has(`${prefix}-${number}`)) number++;
   seat.id = `${prefix}-${number++}`;
  });
 }
 for (const seat of seats) {
  if (seat.side === 'top') seat.id = topOrder[seat.index];
  const old = previous.get(seat.id);
  if (!old || old.side !== seat.side) continue;
  if (seat.side !== 'end') seat.zone = old.zone;
  if (seat.side === 'top' && !old.unit && oldTop.length === top) seat.x = old.x;
  if (old.locked) seat.locked = true;
 }
 const ids = new Set(seats.map(seat => seat.id));
 const assignments = Object.fromEntries(Object.entries(plan.assignments).filter(([id]) => ids.has(id)));
 return arrangeWithLocks(plan, arrange({...plan, seats, assignments}));
}

export function arrangeWithLocks(original, candidate) {
 const byId = new Map(candidate.seats.map(seat => [seat.id, seat]));
 for (const old of original.seats.filter(seat => seat.locked)) {
  const seat = byId.get(old.id);
  if (!seat || seat.side !== old.side || seat.x !== old.x || seat.y !== old.y || seat.unit !== old.unit) {
   throw Error(`Unlock seat ${old.id} before changing its position or removing it.`);
  }
 }
 return setCentreGuests(candidate, candidate.centreGuests || []);
}

function withAllergies(plan, allergyIds) {
 const allergyGuests = new Set(allergyIds);
 const centre = new Set(plan.centreGuests || []);
 const people = plan.people.map(person => {
  if (person.area === 'top' && (centre.has(person.id) || !allergyGuests.has(person.id))) return person;
  const area = allergyGuests.has(person.id) ? 'service' : 'main';
  return area === person.area ? person : {...person, area};
 });
 return {...plan, people};
}

export function autoPlacement(plan, allergyIds, mode, arrange, random = Math.random) {
 const active = {...plan, people:plan.people.filter(person => !person.absent)};
 let candidate;
 if (mode === 'compact') {
  candidate = compactPlacement(active, allergyIds, arrange, random, true);
 } else {
  const room = withAllergies(active, allergyIds);
  const currentService = room.seats.filter(seat => seat.zone === 'service').length;
  const desired = room.people.filter(person => person.area === 'service').length;
  const seats = currentService === desired ? room.seats : serviceZones(room, true);
  candidate = optimise({...room, seats}, random, mode === 'minimal');
 }
 const people = new Map(candidate.people.map(person => [person.id, person]));
 return {...candidate, people:plan.people.map(person => people.get(person.id) || person)};
}

export function compactPlacement(plan, allergyIds, arrange, random = Math.random, preserve = false) {
 const {people} = withAllergies(plan, allergyIds);
 const guestsById = new Map(people.map(person => [person.id, person]));
 const top = people.filter(person => person.area === 'top').length;
 if (top > 10) throw Error('The top table can fit up to ten chairs.');

 const prongs = ['Prong 1', 'Prong 2', 'Prong 3'];
 const prongGuests = people.length - top;
 const serviceCount = people.filter(person => person.area === 'service').length;
 const locked = plan.seats.filter(seat => seat.locked);
 const lockedService = new Set(locked.filter(seat =>
  guestsById.get(plan.assignments[seat.id])?.area === 'service').map(seat => seat.id));
 let tipsNeeded = serviceCount - lockedService.size;
 const ends = prongs.map(table => {
  const tip = locked.find(seat => seat.table === table && seat.side === 'end');
  if (tip) return lockedService.has(tip.id) ? 'service' : 'main';
  if (tipsNeeded <= 0) return '';
  tipsNeeded--;
  return 'service';
 });
 const requiredEndCount = ends.filter(Boolean).length;
 if ((prongGuests - requiredEndCount) % 2 && requiredEndCount < prongs.length) {
  ends[ends.indexOf('')] = 'main';
 }
 const sideTotal = prongGuests - ends.filter(Boolean).length;
 const targets = prongs.map(table => plan.seats.filter(seat => seat.table === table && plan.assignments[seat.id]).length);
 const minimum = prongs.map(table => Math.max(0, ...locked.filter(seat =>
  seat.table === table && seat.side !== 'end').map(seat =>
  (seat.prongRow ?? seat.index) * 2 + (seat.side === 'right' ? 2 : 1))));
 let counts;
 let bestCost = Infinity;
 for (let left = minimum[0]; left <= 40; left++) {
  for (let middle = minimum[1]; middle <= 40; middle++) {
   const right = sideTotal - left - middle;
   if (right < minimum[2] || right > 40) continue;
   const sides = [left, middle, right];
   const totals = sides.map((count, index) => count + Number(Boolean(ends[index])));
   const gaps = sides.reduce((total, count) => total + count % 2, 0);
   const isolated = totals.filter(count => count === 1).length;
   const moved = totals.reduce((total, count, index) => total + Math.abs(count - targets[index]), 0);
   const balance = Math.max(...totals) - Math.min(...totals);
   const cost = isolated * 10000 + gaps * 1000 + moved * 50 + balance;
   if (cost < bestCost) {
    counts = totals;
    bestCost = cost;
   }
  }
 }
 if (!counts) throw Error('The roster cannot fit this layout with the current chair locks.');

 const room = reconfigureSeats({...plan, people}, counts, top, ends, arrange);
 return optimise({...room, seats:serviceZones(room, false)}, random, preserve);
}

function serviceZones(room, preferExisting) {
 const serviceGuests = new Set(room.people.filter(person => person.area === 'service').map(person => person.id));
 const reserved = new Set(room.seats.filter(seat => seat.locked && serviceGuests.has(room.assignments[seat.id])).map(seat => seat.id));
 const lastRow = new Map();
 for (const seat of room.seats) {
  if (seat.side !== 'end') lastRow.set(seat.table, Math.max(lastRow.get(seat.table) || 0, seat.prongRow ?? seat.index));
 }
 const priority = seat => {
  if (preferExisting && seat.zone === 'service') return -2;
  return seat.side === 'end' ? -1 : lastRow.get(seat.table) - (seat.prongRow ?? seat.index);
 };
 const available = room.seats.filter(seat => seat.side !== 'top' && !seat.locked)
  .sort((a, b) => priority(a) - priority(b) || a.table.localeCompare(b.table) || a.index - b.index);
 for (const seat of available.slice(0, Math.max(0, serviceGuests.size - reserved.size))) reserved.add(seat.id);
 return room.seats.map(seat => ({...seat,
  zone:seat.side === 'top' ? 'top' : reserved.has(seat.id) ? 'service' : 'main'}));
}

export function centreSeats(plan) {
 const seats = plan.seats.filter(seat => seat.side === 'top').sort((a, b) => a.index - b.index);
 const middle = Math.max(0, Math.floor((seats.length - 2) / 2));
 return seats.slice(middle, middle + 2);
}

export function reservedCentreSeat(plan, seatId) {
 return Boolean(plan.centreGuests?.length && centreSeats(plan).some(seat => seat.id === seatId));
}

export function setCentreGuests(plan, guestIds) {
 if (!guestIds.length) {
  if (!plan.centreGuests?.length) return plan;
  const next = {...plan};
  delete next.centreGuests;
  return next;
 }
 const seats = centreSeats(plan);
 const people = new Map(plan.people.map(person => [person.id, person]));
 if (seats.length !== 2 || guestIds.length !== 2 || guestIds[0] === guestIds[1] ||
     guestIds.some(id => people.get(id)?.area !== 'top')) {
  throw Error('Choose two different top-table guests and keep at least two top-table chairs.');
 }
 let next = {...plan, centreGuests:guestIds};
 seats.forEach((seat, index) => {
  const person = guestIds[index];
  if (next.assignments[seat.id] === person) return;
  if (seat.locked || guestSeat(next, person)?.locked) throw Error('Unlock the affected chairs before changing the centre pair.');
  next = {...next, assignments:moveAssignments(next.assignments, person, seat.id)};
 });
 return next;
}

export function swapTopSeats(plan, firstId, secondId) {
 const first = plan.seats.find(seat => seat.id === firstId && seat.side === 'top');
 const second = plan.seats.find(seat => seat.id === secondId && seat.side === 'top');
 if (!first || !second || first === second || first.locked || second.locked ||
     reservedCentreSeat(plan, firstId) || reservedCentreSeat(plan, secondId)) return plan;
 const seats = plan.seats.map(seat => {
  if (seat === first) return {...seat, x:second.x, index:second.index};
  if (seat === second) return {...seat, x:first.x, index:first.index};
  return seat;
 });
 return {...plan, seats};
}

export function guestSeat(plan, person) {
 return plan.seats.find(seat => plan.assignments[seat.id] === person);
}
export function neighbours(a, b, opposite = true) {
 if (!a || !b || a.table !== b.table || a.id === b.id) return false;
 if (a.side === 'top') return Math.abs(a.index - b.index) === 1;
 if (Number.isInteger(a.prongRow) && Number.isInteger(b.prongRow)) {
  const distance = Math.abs(a.prongRow - b.prongRow);
  if (a.chair === 'south' || b.chair === 'south') return distance === 0;
  return a.chair === b.chair ? distance === 1 : opposite && distance === 0;
 }
 if (a.unit && b.unit) {
  if (a.unit !== b.unit) return false;
  if (a.chair === 'north' || b.chair === 'north') return a.row === 0 && b.row === 0;
  if (a.chair === 'south' || b.chair === 'south') return a.row === b.row;
  return a.chair === b.chair ? Math.abs(a.row - b.row) === 1 : opposite && a.row === b.row;
 }
 if (a.side === 'end' || b.side === 'end') return Math.abs(a.index - b.index) === 1;
 return a.side === b.side ? Math.abs(a.index - b.index) === 1 : opposite && a.index === b.index;
}

export function acrossAisle(a, b) {
 if (!a || !b || !Number.isInteger(a.prongRow) || a.prongRow !== b.prongRow) return false;
 const [left, right] = a.x < b.x ? [a, b] : [b, a];
 return left.chair === 'right' && right.chair === 'left' &&
  Number(right.table.at(-1)) - Number(left.table.at(-1)) === 1;
}

export function separationRules(plan) {
 const separate = new Map(plan.people.map(person => [person.id, new Set(person.avoid || [])]));
 for (const group of plan.separationGroups || []) {
  for (const id of group) for (const other of group) {
   if (id !== other) separate.get(id)?.add(other);
  }
 }
 return separate;
}

function explicitConflict(a, b, opposite) {
 return (a.unit && b.unit && a.unit !== 'head' && a.unit === b.unit) || neighbours(a, b, opposite) || acrossAisle(a, b);
}

export function issues(plan) {
 const warnings = [];
 const seatsByGuest = new Map(plan.seats.map(seat => [plan.assignments[seat.id], seat]));
 const people = new Map(plan.people.map(person => [person.id, person]));
 const seen = new Set();
 const rules = separationRules(plan);
 for (const person of plan.people) {
  if (person.absent) continue;
  const seat = seatsByGuest.get(person.id);
  if (!seat) {
   warnings.push({type:'unseated', person:person.id, text:`${person.name} is unseated`});
   continue;
  }
  if (seat.zone !== person.area) {
   warnings.push({type:'area', person:person.id, text:`${person.name} needs ${zoneLabels[person.area].toLowerCase()} seating`});
  }
  for (const id of rules.get(person.id)) {
   const other = people.get(id);
   const otherSeat = seatsByGuest.get(id);
   const key = JSON.stringify([person.id, id].sort());
   if (!other || !otherSeat || seen.has(key) || !explicitConflict(seat, otherSeat, plan.avoidOpposite)) continue;
   seen.add(key);
   warnings.push({type:'separation', person:person.id, other:id, text:`Separate ${person.name} and ${other.name}${acrossAisle(seat, otherSeat) ? " (across the aisle)" : ""}`});
  }
 }
 return warnings;
}

function moveAssignments(assignments, person, seat) {
 const next = {...assignments};
 const old = Object.keys(next).find(id => next[id] === person);
 const displaced = next[seat];
 if (old) delete next[old];
 if (seat) {
  next[seat] = person;
  if (old && displaced && displaced !== person) next[old] = displaced;
 }
 return next;
}

export function move(plan, person, seat) {
 const from = guestSeat(plan, person);
 if (plan.people.some(guest => guest.id === person && guest.absent)) return plan;
 if (from?.locked || reservedCentreSeat(plan, from?.id) || reservedCentreSeat(plan, seat) ||
     plan.seats.some(place => place.id === seat && place.locked)) return plan;
 return {...plan, assignments:moveAssignments(plan.assignments, person, seat)};
}

// Keep the physical furniture and every other seat fixed, even when there are gaps.
export function placeChair(plan, {key, ...position}, sourceId) {
 const source = sourceId && plan.seats.find(seat => seat.id === sourceId);
 if (sourceId && (!source || source.side === 'top')) throw Error('Choose a prong chair to move.');
 if (plan.seats.some(seat => seat.table === position.table && seat.chair === position.chair &&
  (position.side === 'end' || seat.prongRow === position.prongRow))) throw Error('Position already occupied.');
 const seats = plan.seats.filter(seat => seat !== source);
 if (seats.length >= 200) throw Error('The plan can hold up to 200 chairs.');
 const ids = new Set(seats.map(seat => seat.id));
 const prefix = position.table.at(-1);
 let number = position.prongRow * 2 + (position.side === 'end' ? 3 : position.side === 'right' ? 2 : 1);
 while (ids.has(`${prefix}-${number}`)) number++;
 const id = `${prefix}-${number}`;
 const seat = {...position, id, zone:source?.zone || 'main'};
 if (source?.locked) seat.locked = true;
 const order = place => place.side === 'end' ? Infinity : place.prongRow*2 + Number(place.chair === 'right');
 const index = seats.findIndex(existing => existing.side !== 'top' &&
  (existing.table > seat.table || (existing.table === seat.table && order(existing) > order(seat))));
 seats.splice(index < 0 ? seats.length : index,0,seat);
 const assignments = {...plan.assignments};
 if (source && assignments[source.id]) {
  const guest = assignments[source.id];
  delete assignments[source.id];
  assignments[id] = guest;
 }
 return {...plan,seats,assignments};
}

export function moveToOpenPosition(plan, personId, position) {
 const person = plan.people.find(guest => guest.id === personId);
 const from = guestSeat(plan, personId);
 if (!person || person.absent || from?.locked || reservedCentreSeat(plan, from?.id)) return plan;
 const next = placeChair(plan,position,from?.side === 'top' ? undefined : from?.id);
 const added = next.seats.find(seat => !plan.seats.includes(seat));
 added.zone = person.area === 'service' ? 'service' : 'main';
 return {...next, assignments:moveAssignments(next.assignments,personId,added.id)};
}

export function removeChair(plan,id) {
 const seat = plan.seats.find(chair => chair.id === id);
 if (!seat || seat.locked || reservedCentreSeat(plan,id)) throw Error('Unlock this chair first.');
 if (plan.seats.length <= 1) throw Error('Keep at least one chair.');
 if (seat.side === 'top' && plan.seats.filter(place => place.side === 'top').length <= (plan.centreGuests?.length || 1)) {
  throw Error('Keep enough top-table chairs for the current layout.');
 }
 const assignments = {...plan.assignments};
 delete assignments[id];
 return setCentreGuests({...plan,seats:plan.seats.filter(place => place !== seat),assignments},plan.centreGuests || []);
}

export function setServiceSeat(plan,id,enabled) {
 const seat = plan.seats.find(place => place.id === id);
 if (!seat || seat.side === 'top') throw Error('Choose a prong chair.');
 const area = enabled ? 'service' : 'main';
 return {...plan,
  seats:plan.seats.map(place => place === seat ? {...place,zone:area} : place),
  people:plan.people.map(person => person.id === plan.assignments[id] ? {...person,area} : person)};
}

function scoring(plan, preserve = false) {
 const people = new Map(plan.people.filter(person => !person.absent).map(person => [person.id, person]));
 const separate = separationRules(plan);
 const hasRules = [...separate.values()].some(ids => ids.size);
 const pairs = [];
 const {seats} = plan;
 seats.forEach((first, index) => {
  for (let i = index + 1; i < seats.length; i++) {
   const second = seats[i];
   const sameTable = first.unit && first.unit === second.unit && first.unit !== 'head';
   const close = neighbours(first, second);
   const conflict = hasRules && explicitConflict(first, second, plan.avoidOpposite);
   if (close || sameTable || conflict) pairs.push({first:first.id, second:second.id, close, sameTable, conflict});
  }
 });
 return assignments => {
  let value = people.size * 10000;
  for (const seat of seats) {
   const guest = people.get(assignments[seat.id]);
   if (guest && guest.area === seat.zone) value -= 10000;
   else if (guest) value -= 1;
   if (preserve && guest && plan.assignments[seat.id] !== guest.id) value += 100;
  }
  for (const {first, second, close, sameTable, conflict} of pairs) {
   const a = people.get(assignments[first]);
   const b = people.get(assignments[second]);
   if (!a || !b) continue;
   if (conflict && (separate.get(a.id).has(b.id) || separate.get(b.id).has(a.id))) value += 10000000;
   if (a.flight && a.flight === b.flight) value += (sameTable ? 2 : 0) + (close ? a.flight === '4' ? 5 : 3 : 0);
  }
  return value;
 };
}

export function score(plan) {
 return scoring(plan)(plan.assignments);
}

function fixedSeats(plan) {
 const centre = plan.centreGuests?.length ? centreSeats(plan) : [];
 const fixed = new Set(centre.map(seat => seat.id));
 for (const seat of plan.seats) if (seat.locked) fixed.add(seat.id);
 return fixed;
}

export function optimise(plan, random = Math.random, preserve = false) {
 const fixed = fixedSeats(plan);
 const movable = plan.seats.filter(seat => !fixed.has(seat.id));
 const assignments = Object.fromEntries([...fixed].filter(id => plan.assignments[id]).map(id => [id, plan.assignments[id]]));
 if (preserve) {
  for (const seat of movable) {
   if (plan.assignments[seat.id]) assignments[seat.id] = plan.assignments[seat.id];
  }
 }
 const fixedGuests = new Set(Object.values(assignments));
 const guests = plan.people.filter(person => !person.absent && !fixedGuests.has(person.id))
  .sort((first, second) => (second.avoid?.length || 0) - (first.avoid?.length || 0));
 for (const person of guests) {
  const available = movable.filter(seat => !assignments[seat.id]);
  const seat = available.find(seat => seat.zone === person.area) || available[0];
  if (seat) assignments[seat.id] = person.id;
 }
 const costOf = scoring(plan, preserve);
 let cost = costOf(assignments);
 if (preserve) {
  // Apply the best improvement at each step, keeping all equally good seats in place.
  for (let pass = 0; pass < movable.length; pass++) {
   let best;
   for (let i = 0; i < movable.length; i++) {
    for (let j = i + 1; j < movable.length; j++) {
     const a = movable[i].id;
     const b = movable[j].id;
     [assignments[a], assignments[b]] = [assignments[b], assignments[a]];
     const next = costOf(assignments);
     [assignments[a], assignments[b]] = [assignments[b], assignments[a]];
     if (next < cost) {
      cost = next;
      best = [a, b];
     }
    }
   }
   if (!best) break;
   const [a, b] = best;
   [assignments[a], assignments[b]] = [assignments[b], assignments[a]];
  }
 }
 const count = movable.length;
 for (let i = 0; !preserve && i < 12000 && count > 1; i++) {
  const a = movable[Math.floor(random() * count)].id;
  const b = movable[Math.floor(random() * count)].id;
  if (a === b || (!assignments[a] && !assignments[b])) continue;
  const first = assignments[a];
  const second = assignments[b];
  assignments[a] = second;
  assignments[b] = first;
  const next = costOf(assignments);
  if (next <= cost) cost = next;
  else {
   assignments[a] = first;
   assignments[b] = second;
  }
 }
 return {...plan, assignments:Object.fromEntries(Object.entries(assignments).filter(([, person]) => person))};
}

export function recommendation(plan) {
 const fixed = fixedSeats(plan);
 const movable = plan.seats.filter(seat => !fixed.has(seat.id));
 const assignments = {...plan.assignments};
 const costOf = scoring(plan);
 const before = costOf(assignments);
 let best = null;
 let cost = before;
 const seatsByGuest = new Map(plan.seats.map(seat => [assignments[seat.id], seat.id]));
 for (const person of plan.people) {
  if (person.absent) continue;
  const from = seatsByGuest.get(person.id);
  if (fixed.has(from)) continue;
  for (const seat of movable) {
   if (from === seat.id) continue;
   const displaced = assignments[seat.id];
   assignments[seat.id] = person.id;
   if (from) assignments[from] = displaced;
   const next = costOf(assignments);
   if (next < cost) {
    best = {person:person.id, seat:seat.id};
    cost = next;
   }
   assignments[seat.id] = displaced;
   if (from) assignments[from] = person.id;
  }
 }
 return best ? {plan:move(plan, best.person, best.seat), improvement:before - cost} : null;
}
const rankAliases = new Map([
 ['cdt', 'Cdt'], ['cadet', 'Cdt'], ['cpl', 'Cpl'], ['corporal', 'Cpl'], ['sgt', 'Sgt'],
 ['sergeant', 'Sgt'], ['fs', 'FS'], ['fs sgt', 'FS'], ['fsgt', 'FS'], ['flt sgt', 'FS'],
 ['flight sergeant', 'FS'], ['guest', 'Guest']
]);

function rosterRows(text) {
 const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 const split=line=>{const cells=[];let cell='',quote=false;for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'){if(quote&&line[i+1]==='"'){cell+='"';i++;}else quote=!quote;}else if(c===','&&!quote){cells.push(cell.trim());cell='';}else cell+=c;}if(quote)throw Error('Unclosed CSV quote');cells.push(cell.trim());return cells;};
 const headers=split(lines.shift()).map(x=>x.toLowerCase());if(!headers.includes('name'))throw Error('CSV needs a name column');
 return lines.filter(line => line.trim()).map(line => {
  const row = Object.fromEntries(split(line).map((value, index) => [headers[index], value]));
  if (!row.name) throw Error('Every row needs a name');
  const prefix = row.name.match(/^(Flight Sergeant|Flt\.?\s+Sgt\.?|FS\s+Sgt|F\.?S\.?|Fsgt|Sergeant|Sgt\.?|Corporal|Cpl\.?|Cadet|Cdt\.?)\s+(.+)$/i);
  const name = prefix?.[2] ?? row.name;
  const rankText = row.rank || prefix?.[1];
  const rank = rankText && rankAliases.get(rankText.toLowerCase().replaceAll('.', '').replace(/\s+/g, ' '));
  if (rankText && !rank) throw Error(`Unrecognised rank for ${name}: ${rankText}`);
  return {...row, name, rank};
 });
}

export function rosterNameKey(name) {
 return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function parseRoster(text) {
 return rosterRows(text).map(row => {
  const flight = row.flight || '';
  const inputArea = row.area?.toLowerCase() || 'main';
  const area = ['allergies', 'allergy', 'dietary'].includes(inputArea) ? 'service' : inputArea;
  if (!['', '1', '2', '3', '4', 'HQ'].includes(flight) || !Object.hasOwn(zoneLabels, area)) {
   throw Error(`Invalid flight or area for ${row.name}`);
  }
  return {id:crypto.randomUUID(), name:row.name, rank:row.rank || 'Cdt', flight, area,
   allergy:row.allergy || '', note:row.note || '', avoid:[]};
 });
}

export function rankCorrections(text, people) {
 const changes = [];
 const skipped = [];
 const seen = new Set();
 for (const row of rosterRows(text)) {
  const key = rosterNameKey(row.name);
  if (seen.has(key)) throw Error(`Duplicate name in the CSV: ${row.name}`);
  seen.add(key);
  if (!row.rank) continue;
  const matches = people.filter(person => rosterNameKey(person.name) === key);
  if (matches.length !== 1) {
   skipped.push({name:row.name, reason:matches.length ? 'More than one matching guest' : 'No matching guest'});
   continue;
  }
  const [person] = matches;
  if (row.rank !== person.rank) changes.push({id:person.id, name:person.name, previous:person.rank, rank:row.rank});
 }
 return {changes, skipped};
}
