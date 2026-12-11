import test from 'node:test';
import assert from 'node:assert/strict';
import {acrossAisle, autoPlacement, blank, issues, layout, separationRules} from '../src/planner.js';
import {fitFurniture} from '../src/furniture.js';
import {cutStacks, reverseSheet, walkingOrder} from '../src/placards.js';

function example(counts = [5,5,5]) {
 const room = fitFurniture({...blank(), seats:layout(counts,2)});
 for (const seat of room.seats) {
  room.people.push({id:seat.id,name:seat.id,area:seat.zone,avoid:[]});
  room.assignments[seat.id] = seat.id;
 }
 return room;
}

test('Cut stacks recover walking order and long-edge duplex matches every slot, including blanks', () => {
 for (let size = 0; size <= 125; size++) {
  const guests = Array.from({length:size},(_,i) => i+1);
  const {sheets} = cutStacks(guests);
  assert.equal(sheets.length,Math.ceil(size/6));
  const result = [];
  for (let slot=0; slot<6; slot++) {
   for (const sheet of sheets) {
    const back = reverseSheet(sheet);
    assert.equal(back[slot ^ 1],sheet[slot]);
    if (sheet[slot]) result.push(sheet[slot]);
   }
  }
  assert.deepEqual(result,guests);
 }
});

test('Placards follow the physical room, down each left side and back up the right', () => {
 const plan = example();
 plan.seats.reverse();
 delete plan.assignments['2-1'];
 plan.people.find(person => person.id === '3-5').absent = true;
 assert.deepEqual(walkingOrder(plan).map(p => p.id),[
  'T1','T2','1-1','1-3','1-5','1-4','1-2','2-3','2-5','2-4','2-2','3-1','3-3','3-4','3-2'
 ]);
});

test('Four guests generate six unique mutual rules and catch matching back-to-back seats', () => {
 const room = example([5,5,9]);
 const group = ['1-2','2-1','1-3','3-4'];
 room.separationGroups = [group];
 const rules = separationRules(room);
 for (const id of group) assert.deepEqual([...rules.get(id)],group.filter(other => other !== id));
 const seat = id => room.seats.find(place => place.id === id);
 assert.ok(acrossAisle(seat('1-2'),seat('2-1')));
 assert.ok(acrossAisle(seat('2-1'),seat('1-2')));
 for (const other of ['2-3','2-2','3-1','1-1']) assert.ok(!acrossAisle(seat('1-2'),seat(other)));
 const warnings = issues(room).filter(issue => issue.type === 'separation');
 assert.equal(warnings.length,2);
 assert.equal(warnings.filter(warning => warning.text.includes('aisle')).length,1);
 const proposal = autoPlacement(room,['1-5','2-5','3-9'],'minimal',fitFurniture);
 assert.deepEqual(issues(proposal),[]);
 assert.equal(Object.keys(proposal.assignments).filter(id=>proposal.assignments[id]!==id).length,2);
});

test('Minimal placement leaves a valid plan in place and all modes retain absent guests off the map', () => {
 const plan = example();
 const service = ['1-5','2-5','3-5'];
 plan.people.push({id:'away',area:'main',absent:true});
 plan.seats[0].locked = true;
 const minimal = autoPlacement(plan,service,'minimal',fitFurniture);
 assert.deepEqual(minimal.assignments,plan.assignments);
 for (const mode of ['minimal','shuffle','compact']) {
  for (const ids of [[],service,[...service,'1-3','2-3']]) {
   const candidate = autoPlacement(plan,ids,mode,fitFurniture);
   assert.equal(candidate.seats.filter(s=>s.zone==='service').length,ids.length);
   assert.equal(candidate.assignments.T1,'T1');
   assert.equal(candidate.people.at(-1).absent,true);
   assert.ok(!Object.values(candidate.assignments).includes('away'));
   assert.equal(issues(candidate).length,0);
  }
 }
});
