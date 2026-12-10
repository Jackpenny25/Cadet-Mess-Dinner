export const zones = ['top','main','service'];
export const blank = () => ({title:'Cadet mess dinner',people:[],seats:layout(),assignments:{},avoidOpposite:true});
export function layout(counts=[17,17,17],top=6,endCaps=true){
 const seats=[];
 for(let i=0;i<top;i++) seats.push({id:`T${i+1}`,table:'Top table',zone:'top',x:190+i*110,y:42,side:'top',index:i});
 counts.forEach((n,t)=>{const rows=Math.ceil((n-(endCaps?1:0))/2);for(let i=0;i<n;i++){const end=endCaps&&i===n-1; seats.push({id:`${t+1}-${i+1}`,table:`Prong ${t+1}`,zone:end?'service':'main',x:100+t*300+(end?80:(i%2)*160),y:end?220+rows*85:220+Math.floor(i/2)*85,side:end?'end':i%2?'right':'left',index:end?rows:Math.floor(i/2)});}});
 return seats;
}
export function neighbours(a,b,opposite=true){
 if(!a||!b||a.table!==b.table||a.id===b.id)return false;
 if(a.side==='top')return Math.abs(a.index-b.index)===1;
 if(a.side==='end'||b.side==='end')return Math.abs(a.index-b.index)===1;
 return a.side===b.side?Math.abs(a.index-b.index)===1:opposite&&a.index===b.index;
}
export function issues(plan){
 const out=[], byId=new Map(plan.people.map(p=>[p.id,p]));
 for(const p of plan.people){const s=plan.seats.find(s=>plan.assignments[s.id]===p.id);
 if(!s){out.push({person:p.id,text:`${p.name} is unseated`});continue;}
 if(s.zone!==p.area)out.push({person:p.id,text:`${p.name} needs ${p.area==='service'?'serving-end':p.area} seating`});
 for(const b of plan.seats){const q=byId.get(plan.assignments[b.id]);if(q&&p.id<q.id&&neighbours(s,b,plan.avoidOpposite)&&((p.avoid||[]).includes(q.id)||(q.avoid||[]).includes(p.id)))out.push({person:p.id,other:q.id,text:`Separate ${p.name} and ${q.name}`});}
 }return out;
}
export function move(plan,person,seat){
 const next=structuredClone(plan),old=Object.keys(next.assignments).find(k=>next.assignments[k]===person),displaced=next.assignments[seat];
 if(old)delete next.assignments[old]; if(seat){next.assignments[seat]=person;if(old&&displaced&&displaced!==person)next.assignments[old]=displaced;}return next;
}
export function score(p){let value=issues(p).length*10000;const byId=new Map(p.people.map(x=>[x.id,x]));
 p.seats.forEach((a,i)=>p.seats.slice(i+1).forEach(b=>{if(neighbours(a,b,true)){const x=byId.get(p.assignments[a.id]),y=byId.get(p.assignments[b.id]);if(x&&y&&x.flight&&x.flight===y.flight)value+=x.flight==='4'?5:3;}}));return value;
}
export function optimise(plan,random=Math.random){
 let best=structuredClone(plan);best.assignments={};const used=new Set();
 for(const p of [...best.people].sort((a,b)=>(b.avoid?.length||0)-(a.avoid?.length||0))){const available=best.seats.filter(s=>!used.has(s.id));const s=available.find(s=>s.zone===p.area)||available[0];if(s){best.assignments[s.id]=p.id;used.add(s.id);}}
 let cost=score(best); const n=best.seats.length;
 for(let i=0;i<12000&&n>1;i++){const a=best.seats[Math.floor(random()*n)].id,b=best.seats[Math.floor(random()*n)].id;if(a===b)continue;const x=best.assignments[a],y=best.assignments[b];if(!x&&!y)continue;
 best.assignments[a]=y;best.assignments[b]=x;const next=score(best);if(next<=cost)cost=next;else{best.assignments[a]=x;best.assignments[b]=y;}}
 best.assignments=Object.fromEntries(Object.entries(best.assignments).filter(([,v])=>v));return best;
}
export function recommendation(plan){const before=score(plan);let best=plan,cost=before;
 for(const p of plan.people)for(const s of plan.seats){const candidate=move(plan,p.id,s.id),c=score(candidate);if(c<cost){cost=c;best=candidate;}}
 return best===plan?null:{plan:best,improvement:before-cost};
}
export function parseRoster(text){
 const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);if(!lines.length)return [];
 const split=line=>{const cells=[];let cell='',quote=false;for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'){if(quote&&line[i+1]==='"'){cell+='"';i++;}else quote=!quote;}else if(c===','&&!quote){cells.push(cell.trim());cell='';}else cell+=c;}if(quote)throw Error('Unclosed CSV quote');cells.push(cell.trim());return cells;};
 const headers=split(lines.shift()).map(x=>x.toLowerCase());if(!headers.includes('name'))throw Error('CSV needs a name column');
 return lines.filter(x=>x.trim()).map(line=>{const row=Object.fromEntries(split(line).map((v,i)=>[headers[i],v]));if(!row.name)throw Error('Every row needs a name');const rank=row.rank||'Cdt',flight=row.flight||'',area=row.area||'main';if(!['Cdt','Cpl','Sgt','FS','Guest'].includes(rank)||!['','1','2','3','4','HQ'].includes(flight)||!zones.includes(area))throw Error(`Invalid rank, flight or area for ${row.name}`);return {id:crypto.randomUUID(),name:row.name,rank,flight,area,allergy:row.allergy||'',note:row.note||'',avoid:[]};});
}
