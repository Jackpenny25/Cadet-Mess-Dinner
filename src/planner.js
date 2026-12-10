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

export function reconfigureSeats(plan, counts, top, endSeats) {
 const seats = layout(counts, top, endSeats);
 const oldTop = plan.seats.filter(seat => seat.side === 'top').sort((a, b) => a.index - b.index);
 const topIds = new Set(seats.slice(0, top).map(seat => seat.id));
 const topOrder = oldTop.filter(seat => topIds.delete(seat.id)).map(seat => seat.id).concat([...topIds]);
 const previous = new Map(plan.seats.map(seat => [seat.id, seat]));
 for (const seat of seats) {
  if (seat.side === 'top') seat.id = topOrder[seat.index];
  const old = previous.get(seat.id);
  if (!old || old.side !== seat.side) continue;
  if (seat.side !== 'end') seat.zone = old.zone;
  if (seat.side === 'top' && oldTop.length === top) seat.x = old.x;
  if (old.locked) seat.locked = true;
 }
 const byId = new Map(seats.map(seat => [seat.id, seat]));
 for (const old of plan.seats) {
  if (!old.locked) continue;
  const seat = byId.get(old.id);
  if (!seat || seat.side !== old.side || seat.x !== old.x || seat.y !== old.y) {
   throw Error(`Unlock seat ${old.id} before changing its position or removing it.`);
  }
 }
 const assignments = Object.fromEntries(Object.entries(plan.assignments).filter(([id]) => byId.has(id)));
 return {...plan, seats, assignments};
}

export function swapTopSeats(plan, firstId, secondId) {
 const first = plan.seats.find(seat => seat.id === firstId && seat.side === 'top');
 const second = plan.seats.find(seat => seat.id === secondId && seat.side === 'top');
 if (!first || !second || first === second || first.locked || second.locked) return plan;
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
export function neighbours(a,b,opposite=true){
 if(!a||!b||a.table!==b.table||a.id===b.id)return false;
 if(a.side==='top')return Math.abs(a.index-b.index)===1;
 if(a.side==='end'||b.side==='end')return Math.abs(a.index-b.index)===1;
 return a.side===b.side?Math.abs(a.index-b.index)===1:opposite&&a.index===b.index;
}
export function issues(plan){
 const out=[], byId=new Map(plan.people.map(p=>[p.id,p]));
 for(const p of plan.people){const s=guestSeat(plan,p.id);
 if(!s){out.push({person:p.id,text:`${p.name} is unseated`});continue;}
 if(s.zone!==p.area)out.push({person:p.id,text:`${p.name} needs ${zoneLabels[p.area].toLowerCase()} seating`});
 for(const b of plan.seats){const q=byId.get(plan.assignments[b.id]);if(q&&p.id<q.id&&neighbours(s,b,plan.avoidOpposite)&&((p.avoid||[]).includes(q.id)||(q.avoid||[]).includes(p.id)))out.push({person:p.id,other:q.id,text:`Separate ${p.name} and ${q.name}`});}
 }return out;
}
export function move(plan,person,seat){
 if (guestSeat(plan, person)?.locked || plan.seats.some(place => place.id === seat && place.locked)) return plan;
 const next=structuredClone(plan),old=Object.keys(next.assignments).find(k=>next.assignments[k]===person),displaced=next.assignments[seat];
 if(old)delete next.assignments[old]; if(seat){next.assignments[seat]=person;if(old&&displaced&&displaced!==person)next.assignments[old]=displaced;}return next;
}
export function score(p){let value=issues(p).length*10000;const byId=new Map(p.people.map(x=>[x.id,x]));
 p.seats.forEach((a,i)=>p.seats.slice(i+1).forEach(b=>{if(neighbours(a,b,true)){const x=byId.get(p.assignments[a.id]),y=byId.get(p.assignments[b.id]);if(x&&y&&x.flight&&x.flight===y.flight)value+=x.flight==='4'?5:3;}}));return value;
}
export function optimise(plan,random=Math.random){
 const best = structuredClone(plan);
 const movable = best.seats.filter(seat => !seat.locked);
 best.assignments = Object.fromEntries(best.seats.filter(seat => seat.locked && plan.assignments[seat.id])
  .map(seat => [seat.id, plan.assignments[seat.id]]));
 const lockedGuests = new Set(Object.values(best.assignments));
 for(const p of best.people.filter(person => !lockedGuests.has(person.id)).sort((a,b)=>(b.avoid?.length||0)-(a.avoid?.length||0))){const available=movable.filter(s=>!best.assignments[s.id]);const s=available.find(s=>s.zone===p.area)||available[0];if(s)best.assignments[s.id]=p.id;}
 let cost=score(best); const n=movable.length;
 for(let i=0;i<12000&&n>1;i++){const a=movable[Math.floor(random()*n)].id,b=movable[Math.floor(random()*n)].id;if(a===b)continue;const x=best.assignments[a],y=best.assignments[b];if(!x&&!y)continue;
 best.assignments[a]=y;best.assignments[b]=x;const next=score(best);if(next<=cost)cost=next;else{best.assignments[a]=x;best.assignments[b]=y;}}
 best.assignments=Object.fromEntries(Object.entries(best.assignments).filter(([,v])=>v));return best;
}
export function recommendation(plan){const before=score(plan);let best=plan,cost=before;
 const lockedGuests = new Set(plan.seats.filter(seat => seat.locked).map(seat => plan.assignments[seat.id]));
 const movable = plan.seats.filter(seat => !seat.locked);
 for(const p of plan.people.filter(person => !lockedGuests.has(person.id)))for(const s of movable){const candidate=move(plan,p.id,s.id),c=score(candidate);if(c<cost){cost=c;best=candidate;}}
 return best===plan?null:{plan:best,improvement:before-cost};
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
