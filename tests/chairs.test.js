import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,layout,issues,moveToOpenPosition,placeChair,removeChair,setServiceSeat} from '../src/planner.js';
import {fitFurniture,openProngPositions} from '../src/furniture.js';

function room() {
 const plan = fitFurniture({...blank(),seats:layout([5,5,4],0,['main','service',''])});
 for (const seat of plan.seats) {
  const id = 'person-' + seat.id;
  plan.people.push({id,area:seat.zone,avoid:[],note:'Preserve this'});
  plan.assignments[seat.id] = id;
 }
 return plan;
}

test('Service assignment synchronises a locked chair and guest without changing other seats', () => {
 const plan = room();
 plan.seats[0].locked = true;
 const changed = setServiceSeat(plan,'1-1',true);
 assert.equal(changed.people[0].area,'service');
 assert.equal(changed.seats[0].zone,'service');
 assert.ok(changed.seats[0].locked);
 assert.deepEqual(changed.assignments,plan.assignments);
 assert.deepEqual(setServiceSeat(changed,'1-1',false),plan);
 assert.deepEqual(issues(changed),[]);
});

test('Move an occupied middle tip to the right as one chair with its lock and service status', () => {
 const plan = room();
 const source = plan.seats.find(s => s.id === '2-5');
 source.locked = true;
 const available = openProngPositions(plan);
 assert.equal(available.length,1);
 const [tip] = available;
 assert.equal(tip.table,'Prong 3');
 assert.equal(tip.chair,'south');
 assert.equal(moveToOpenPosition(plan,plan.assignments[source.id],tip),plan);
 assert.throws(() => removeChair(plan,source.id));
 const result = placeChair(plan,tip,source.id);
 const dest = result.seats.find(s => s.table === 'Prong 3' && s.side === 'end');
 assert.equal(result.assignments[dest.id],plan.assignments[source.id]);
 assert.equal(dest.zone,'service');
 assert.ok(dest.locked);
 assert.equal(result.seats.length,plan.seats.length);
 assert.equal(result.tables,plan.tables);
 assert.equal(openProngPositions(result)[0].table,'Prong 2');
 assert.deepEqual(issues(result),[]);
 assert.throws(() => placeChair(result,tip));
});

test('Removing a chair unseats its guest and exposes the exact position for re-adding', () => {
 const plan = room();
 const removed = removeChair(plan,'1-2');
 assert.deepEqual(removed.people,plan.people);
 assert.equal(issues(removed)[0].type,'unseated');
 const open = openProngPositions(removed).find(s=>s.table === 'Prong 1');
 const result = placeChair(removed,open);
 assert.equal(result.seats.length,plan.seats.length);
 assert.equal(result.assignments['1-2'],undefined);
 assert.deepEqual(result.seats,plan.seats);
 assert.deepEqual(moveToOpenPosition(removed,plan.assignments['1-2'],open),plan);
});

test('A vacant tip can be added from a side chair and undo leaves the original intact', () => {
 const plan = room();
 const [tip] = openProngPositions(plan);
 const result = moveToOpenPosition(plan,plan.assignments['3-1'],tip);
 assert.equal(result.seats.at(-1).chair,'south');
 assert.equal(result.assignments[result.seats.at(-1).id],'person-3-1');
 assert.equal(plan.assignments['3-1'],'person-3-1');
 assert.equal(result.seats.length,plan.seats.length);
});
