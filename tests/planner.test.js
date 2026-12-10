import test from 'node:test';import assert from 'node:assert/strict';
import {blank,layout,neighbours,issues,move,score,optimise,recommendation,parseRoster,
 rankCorrections,reconfigureSeats,swapTopSeats} from '../src/planner.js';
const person=(id,area='main',flight='1',avoid=[])=>({id,name:`Test ${id}`,rank:'Cdt',flight,area,avoid});
test('57 unique seats with six outer top-table seats and three prongs',()=>{const seats=layout();assert.equal(seats.length,57);assert.equal(new Set(seats.map(s=>s.id)).size,57);assert.equal(seats.filter(s=>s.zone==='top').length,6);assert.equal(seats.filter(s=>s.zone==='service').length,3);assert.equal(new Set(seats.filter(s=>s.zone==='top').map(s=>s.y)).size,1);});
test('adjacency handles same-side, opposite, top and serving-end seats',()=>{const s=layout();const get=id=>s.find(s=>s.id===id);assert(neighbours(get('1-1'),get('1-3')));assert(neighbours(get('1-1'),get('1-2')));assert(!neighbours(get('1-1'),get('1-2'),false));assert(!neighbours(get('1-1'),get('2-1')));assert(neighbours(get('T1'),get('T2')));assert(!neighbours(get('T1'),get('T3')));assert(neighbours(get('1-16'),get('1-17')));});
test('area errors, missing seats and symmetric separation stay visible',()=>{const p=blank();p.people=[person('a','top','1',['b']),person('b'),person('c')];p.assignments={'1-1':'a','1-3':'b'};assert.equal(issues(p).length,3);assert(issues(p).some(i=>i.text.startsWith('Separate')));p.people[0].avoid=[];p.people[1].avoid=['a'];assert(issues(p).some(i=>i.text.startsWith('Separate')));});
test('moving onto an occupied seat swaps without losing or duplicating guests',()=>{const p=blank();p.people=[person('a'),person('b')];p.assignments={'1-1':'a','1-2':'b'};const n=move(p,'a','1-2');assert.deepEqual(n.assignments,{'1-1':'b','1-2':'a'});assert.equal(p.assignments['1-1'],'a');const u=move(n,'a',null);assert.deepEqual(u.assignments,{'1-1':'b'});});
test('unseated guest displaces a seated guest into the unseated pool',()=>{const p=blank();p.people=[person('a'),person('b')];p.assignments={'1-1':'b'};assert.deepEqual(move(p,'a','1-1').assignments,{'1-1':'a'});});
test('optimisation satisfies feasible area and separation rules and mixes flights',()=>{const p=blank();p.people=Array.from({length:57},(_,i)=>person(String(i),i<6?'top':i<9?'service':'main',String(i%4+1)));p.people[10].avoid=['11'];let seed=31;const rng=()=>((seed=(seed*16807)%2147483647)/2147483647);const n=optimise(p,rng);assert.equal(issues(n).length,0);assert.equal(new Set(Object.values(n.assignments)).size,57);assert.equal(Object.keys(p.assignments).length,0);});
test('over-capacity and impossible constraints are reported',()=>{const p=blank();p.people=Array.from({length:60},(_,i)=>person(String(i),'top'));const n=optimise(p,()=>.5);assert(issues(n).length>0);assert.equal(new Set(Object.values(n.assignments)).size,57);});
test('recommendations improve scoring without changing the plan',()=>{const p=blank();p.people=[person('a','top')];p.assignments={'1-1':'a'};const r=recommendation(p);assert(r);assert(score(r.plan)<score(p));assert.equal(p.assignments['1-1'],'a');});
test('CSV handles quoted commas, BOM, rank and area validation',()=>{const r=parseRoster('\uFEFFname,rank,flight,area,note\n"Test, One",Sgt,4,service,"Needs a quiet spot"');assert.equal(r[0].name,'Test, One');assert.equal(r[0].rank,'Sgt');assert.throws(()=>parseRoster('name,rank\nTest,Commander'));assert.throws(()=>parseRoster('rank\nSgt'));assert.throws(()=>parseRoster('name\n"Unfinished'));});

test('prong ends are independently configurable and preserve other painted areas', () => {
 const plan = blank();
 plan.seats.find(seat => seat.id === '1-1').zone = 'service';
 const next = reconfigureSeats(plan, [17, 17, 17], 6, ['service', 'main', '']);
 assert.deepEqual(next.seats.filter(seat => seat.side === 'end').map(seat => [seat.id, seat.zone]),
  [['1-17', 'service'], ['2-17', 'main']]);
 assert.equal(next.seats.find(seat => seat.id === '1-1').zone, 'service');
 assert.equal(next.seats.length, 57);
});

test('top-table seat position changes carry assignments, update neighbours and survive layout edits', () => {
 const plan = blank();
 plan.people = [person('a', 'top')];
 plan.assignments = {T1:'a'};
 const reordered = swapTopSeats(plan, 'T1', 'T3');
 const first = reordered.seats.find(seat => seat.id === 'T1');
 const second = reordered.seats.find(seat => seat.id === 'T4');
 assert.equal(first.index, 2);
 assert.equal(reordered.assignments.T1, 'a');
 assert.equal(neighbours(first, second), true);
 const resized = reconfigureSeats(reordered, [17, 17, 17], 8, ['', 'main', 'service']);
 assert.equal(resized.seats.find(seat => seat.id === 'T1').index, 2);
 assert.equal(resized.assignments.T1, 'a');
 assert.equal(plan.seats[0].index, 0);
});

test('locked assignments survive both placement algorithms and block direct moves and layout removal', () => {
 const plan = blank();
 plan.seats = layout([3, 3, 3]);
 plan.seats.find(seat => seat.id === 'T1').locked = true;
 plan.seats.find(seat => seat.id === '1-3').locked = true;
 plan.people = [person('a', 'top'), person('b', 'top'), person('c', 'service')];
 plan.assignments = {T1:'a', '1-1':'b', '1-3':'c'};
 assert.equal(move(plan, 'a', 'T2'), plan);
 assert.equal(move(plan, 'a', null), plan);
 assert.equal(move(plan, 'b', 'T1'), plan);
 assert.equal(swapTopSeats(plan, 'T1', 'T2'), plan);
 assert.throws(() => reconfigureSeats(plan, [3, 3, 3], 6, ['', 'main', 'service']), /Unlock seat 1-3/);
 const automatic = optimise(plan, () => .5);
 const suggested = recommendation(plan).plan;
 for (const candidate of [automatic, suggested]) {
  assert.equal(candidate.assignments.T1, 'a');
  assert.equal(candidate.assignments['1-3'], 'c');
  assert.equal(issues(candidate).length, 0);
 }
});

test('rank imports accept long and prefixed ranks without guessing unconfirmed matches', () => {
 const newGuests = parseRoster('name,rank,area\nCpl Avery,,Allergies\nJordan,flight sergeant,top');
 assert.deepEqual(newGuests.map(guest => [guest.name, guest.rank, guest.area]),
  [['Avery', 'Cpl', 'service'], ['Jordan', 'FS', 'top']]);
 const people = [{id:'a', name:'Avery', rank:'Cdt'}, {id:'b', name:'Jordan', rank:'FS'},
  {id:'c', name:'Sam', rank:'Cdt'}, {id:'d', name:'SAM', rank:'Cdt'}];
 const result = rankCorrections('name,rank\n avery ,Corporal\nJordan,\nSgt Sam,\nMissing,Sgt', people);
 assert.deepEqual(result.changes, [{id:'a', name:'Avery', previous:'Cdt', rank:'Cpl'}]);
 assert.deepEqual(result.skipped.map(row => row.name), ['Sam', 'Missing']);
 assert.throws(() => rankCorrections('name,rank\nAvery,Cpl\navery,Sgt', people), /Duplicate name/);
});
