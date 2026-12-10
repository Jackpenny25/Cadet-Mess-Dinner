import test from 'node:test';
import assert from 'node:assert/strict';
import {arrangeWithLocks, blank, centreSeats, issues, layout, move, optimise, reconfigureSeats,
 score, setCentreGuests, swapTopSeats} from '../src/planner.js';
import {chairWidth, fitFurniture, roomWidth} from '../src/furniture.js';

const guest = (id, area = 'main', flight = '', avoid = []) => ({id, name:id, area, flight, avoid});
const random = () => {
 let seed = 817;
 return () => ((seed = (16807 * seed) % 2147483647) / 2147483647);
};

test('the room planner prefers doubles and fits available tables without losing chairs', () => {
 const plan = blank();
 plan.seats = layout([12, 10, 7], 6, ['service', '', 'main']);
 for (const limit of [null, 3, 0]) {
  const room = fitFurniture(plan, limit);
  const doubles = room.tables.filter(table => table.type === 'double');
  assert.equal(room.seats.length, plan.seats.length);
  assert.deepEqual(new Set(room.seats.map(seat => seat.id)), new Set(plan.seats.map(seat => seat.id)));
  if (limit === null) assert.equal(doubles.length, room.tables.length);
  else assert.equal(doubles.length, limit);
  for (const table of room.tables.filter(table => table.id !== 'head')) {
   const count = room.seats.filter(seat => seat.unit === table.id).length;
   assert.ok(count <= (table.type === 'double' ? 6 : 4));
  }
  assert.equal(room.seats.find(seat => seat.id === '1-12').chair, 'south');
  assert.equal(room.seats.find(seat => seat.id === '1-12').zone, 'service');
 }
});

test('two reserved chairs are centred, keep their guests and block moves through the centre', () => {
 const plan = fitFurniture(blank());
 plan.people = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => guest(id, 'top'));
 plan.assignments = {T1:'a', T2:'c', T3:'e', T4:'d', T5:'f', T6:'b'};
 const centred = setCentreGuests(plan, ['a', 'b']);
 const [left, right] = centreSeats(centred);
 assert.equal((left.x + right.x + chairWidth) / 2, roomWidth / 2);
 assert.equal(centred.assignments[left.id], 'a');
 assert.equal(centred.assignments[right.id], 'b');
 assert.equal(move(centred, 'e', left.id), centred);
 assert.equal(swapTopSeats(centred, 'T2', right.id), centred);
 const rearranged = swapTopSeats(centred, 'T1', 'T2');
 assert.equal(rearranged.assignments.T1, centred.assignments.T1);
 assert.equal(rearranged.seats.find(seat => seat.id === 'T1').index, 1);
 const optimised = optimise(rearranged, random());
 assert.equal(optimised.assignments[left.id], 'a');
 assert.equal(optimised.assignments[right.id], 'b');
});

test('named separations take priority on a physical table while same-flight grouping affects the score', () => {
 const plan = fitFurniture({...blank(), seats:layout([12, 0, 0], 6, ['main', '', ''])});
 plan.people = [guest('a', 'main', '1', ['c']), guest('b', 'main', '1'),
  guest('c', 'main', '2'), guest('d', 'main', '2')];
 const [first, second, third, fourth, fifth, sixth, seventh, eighth] =
  plan.seats.filter(seat => seat.table === 'Prong 1');
 const grouped = {...plan, assignments:{[first.id]:'a', [second.id]:'b', [seventh.id]:'c', [eighth.id]:'d'}};
 const mixed = {...plan, assignments:{[first.id]:'a', [seventh.id]:'b', [eighth.id]:'c', [second.id]:'d'}};
 assert.ok(score(mixed) < score(grouped));
 const conflict = {...plan, assignments:{[first.id]:'a', [sixth.id]:'c', [seventh.id]:'b', [fourth.id]:'d'}};
 assert.equal(issues(conflict).filter(issue => issue.type === 'separation').length, 1);
 const placed = optimise(plan, random());
 assert.deepEqual(issues(placed), []);
 assert.equal(Object.keys(placed.assignments).length, 4);
 assert.ok(third.unit === fifth.unit);
});

test('removed empty chairs stay absent when applying the same counts, including an occupied prong end', () => {
 const plan = fitFurniture(blank());
 plan.people = [guest('a', 'top'), guest('b', 'service')];
 plan.assignments = {T6:'a', '1-17':'b'};
 plan.seats = plan.seats.filter(seat => !['T2', '1-16'].includes(seat.id));
 const updated = reconfigureSeats(plan, [16, 17, 17], 5, ['service', 'service', 'service'], fitFurniture);
 assert.equal(updated.assignments.T6, 'a');
 assert.equal(updated.assignments['1-17'], 'b');
 assert.ok(updated.seats.every(seat => !['T2', '1-16'].includes(seat.id)));
 assert.equal(updated.seats.find(seat => seat.id === '1-17').chair, 'south');
 const locked = {...updated, seats:updated.seats.map(seat => seat.id === '1-17' ? {...seat, locked:true} : seat)};
 assert.throws(() => arrangeWithLocks(locked, fitFurniture(locked, 0)), /Unlock seat 1-17/);
});
