import {accessMenu} from './access-menu.js';
import {blank, guestSeat, issues, move, optimise, parseRoster, rankCorrections, ranks,
 recommendation, reconfigureSeats, rosterNameKey, swapTopSeats, zoneLabels} from './planner.js';
import {config} from './config.js';
const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let plan=blank(),version=0,role='',comments=[],invites=[],selected='',paint='',demo=false,dirty=false,busy=false,expiry=null,suggestion=null,rejected='',reviewLink=sessionStorage.getItem('dinner:reviewLink')||'',reviewName=sessionStorage.getItem('dinner:reviewName')||'';
let reviewSession=sessionStorage.getItem('dinner:reviewSession')||'',suggestTimer;
let movingTopSeats = false, firstTopSeat = '';
const hash=new URLSearchParams(location.hash.slice(1));if(hash.has('link')){reviewLink=hash.get('link');reviewSession='';sessionStorage.setItem('dinner:reviewLink',reviewLink);sessionStorage.removeItem('dinner:reviewSession');history.replaceState(null,'',location.pathname+location.search);}
function toast(message){$('#toast').textContent=message;setTimeout(()=>$('#toast').textContent='',6000);}
async function api(path,body){const r=await fetch(config.url+path,{method:'POST',headers:{apikey:config.key,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});const data=await r.json();if(!r.ok||data.error)throw Error(data.error||data.message||'Request failed');return data;}
async function rpc(action,payload={}){return api('/rest/v1/rpc/dinner_api',{action,payload:{...payload,session:reviewSession,name:payload.name??reviewName}});}
function clear(){reviewSession='';sessionStorage.removeItem('dinner:reviewSession');plan=blank();comments=[];role='';expiry=null;selected='';suggestion=null;movingTopSeats=false;firstTopSeat='';document.querySelector('#printout')?.remove();render();}
function login(){
 $('#app').innerHTML=`<main class="welcome"><div class="crest">2427 <span>SEATING STUDIO</span></div><h1>A place for everyone.</h1><p>Plan the mess dinner, resolve seating issues and bring the flights together.</p><h2>${reviewLink?'Permanent review link':'Reviewer access'}</h2><form id="reviewLogin"><label>Your name<input name="name" required minlength="2" maxlength="100" autocomplete="name"></label>${reviewLink?'':'<label>Your access code<input name="code" required minlength="4" maxlength="64" autocomplete="off"></label>'}<p class="muted">${reviewLink?'This link does not expire. Enter your name so comments show who wrote them.':'Your code is single-use. The timer starts when you enter the plan.'}</p><button class="primary">Open seating plan</button></form><details><summary>Organiser sign-in</summary><form id="ownerLogin"><label>Username<input name="username" required autocomplete="username" value="Jack"></label><label>Password<input name="password" type="password" required autocomplete="current-password"></label><button class="primary">Sign in as organiser</button></form></details><p class="muted">Only the organiser can move guests. Reviewers can view and comment.</p><button id="demo">Explore demonstration</button></main>`;
 $('#demo').onclick=()=>{demo=true;role='owner';plan=blank();render();};
 async function enter(e,owner){e.preventDefault();const f=new FormData(e.target),b=e.target.querySelector('button');b.disabled=true;try{const data=await rpc(owner?'owner_login':reviewLink?'link_login':'code_login',owner?{username:f.get('username'),password:f.get('password')}:{name:f.get('name'),code:f.get('code'),link:reviewLink});reviewSession=data.session;reviewName=data.name;sessionStorage.setItem('dinner:reviewSession',reviewSession);sessionStorage.setItem('dinner:reviewName',reviewName);await load();if(role==='reviewer')guide();}catch(err){toast(err.message);b.disabled=false;}}
 $('#reviewLogin').onsubmit=e=>enter(e,false);$('#ownerLogin').onsubmit=e=>enter(e,true);
}
async function load(){try{if(!reviewSession)return login();const data=await rpc('read');plan=data.plan;version=data.version;role=data.role;comments=data.comments||[];expiry=data.expires;dirty=false;render();}catch(e){clear();login();toast(e.message);}}
function update(next){plan=next;dirty=true;rejected='';suggestion=null;render();clearTimeout(suggestTimer);suggestTimer=setTimeout(()=>{if(role==='owner'&&issues(plan).length){suggestion=recommendation(plan);if(suggestion)toast('A seating improvement is available. Select Suggest a move to review it.');}},500);}
function personLabel(p){return `${p.rank==='Cdt'?'':p.rank+' '}${p.name}`;}
function topSeatWidth() {
 return Math.min(108, 797 / plan.seats.filter(seat => seat.side === 'top').length);
}

function seatMarkup(seat, warnings, owner) {
 const person = plan.people.find(guest => guest.id === plan.assignments[seat.id]);
 const invalid = warnings.some(warning => warning.person === person?.id || warning.other === person?.id);
 const active = movingTopSeats ? firstTopSeat === seat.id : Boolean(person && person.id === selected);
 const label = `${seat.id} · ${zoneLabels[seat.zone]}`;
 const locked = owner && seat.locked;
 const topWidth = seat.side === 'top' ? `;width:min(108px, ${topSeatWidth() / 10}%)` : '';
 return `<button class="seat zone-${seat.zone} ${person ? 'occupied' : ''} ${invalid ? 'invalid' : ''} ${active ? 'selected' : ''}"
  style="left:${seat.x / 10}%;top:${seat.y}px${topWidth}" id="seat-${esc(seat.id)}" data-seat="${esc(seat.id)}"
  ${person && owner && !locked && !movingTopSeats ? 'draggable="true"' : ''} title="${esc(locked ? `${label} · Locked` : label)}">
  <small>${esc(label)}${locked ? ' <span class="seat-lock" aria-label="Locked">🔒</span>' : ''}</small>
  ${person ? `<span class="flight f${esc(person.flight)}"></span><strong class="rank-${esc(person.rank)}">${esc(personLabel(person))}</strong>
   <small>${person.flight ? esc(`${person.flight} flight`) : ''} ${person.allergy ? '◆ Dietary' : ''} ${person.note || comments.some(comment => comment.person === person.id) ? '● Note' : ''}</small>` : '<span>Empty seat</span>'}</button>`;
}
function render(){if(!role)return login();const owner=role==='owner',warnings=issues(plan),height=Math.max(...plan.seats.map(s=>s.y),800)+100;
 $('#app').innerHTML=`<header><a class="brand" href="./">2427 <span>MESS DINNER</span></a><div class="header-right"><span class="badge">${demo?'DEMONSTRATION':owner?'Organiser':'NCO review'}</span><span id="timer"></span><button id="help">Quick guide</button><button id="logout">Sign out</button></div></header><main class="studio"><div class="title-row"><div><p class="eyebrow">SEATING STUDIO</p><h1>${esc(plan.title)}</h1><p class="muted">${plan.people.length} guests · ${plan.seats.length} places · ${plan.people.length-warnings.filter(x=>x.text.endsWith('is unseated')).length} seated</p></div><div class="actions">${owner?`<button id="save" class="primary" ${busy?'disabled':''}>${demo?'Demo changes only':dirty?'Save changes':'Saved'}</button><button id="auto">Auto place</button><button id="share">Manage access</button>`:''}<button id="print">Print seating plan</button>${owner?'<button id="placards">Print name cards</button>':''}</div></div><div class="status ${warnings.length?'attention':'good'}"><strong>${warnings.length?'⚠ '+warnings.length+' seating issues':'✓ Seating checks clear'}</strong><span>${dirty?'Unsaved changes':demo?'Changes stay in this tab':'Current saved plan'}</span><button id="warnings">View issues</button>${owner?'<button id="recommend">Suggest a move</button>':''}</div><div class="workspace"><aside><div class="panel"><h2>Guests <span>${plan.people.length}</span></h2><input id="search" aria-label="Search guests" placeholder="Find a guest…"><div class="legend"><span class="f1">1 Flight</span><span class="f2">2 Flight</span><span class="f3">3 Flight</span><span class="f4">4 Flight</span></div><div class="legend rank-legend"><span class="rank-Cdt">Cdt</span><span class="rank-Cpl">Cpl</span><span class="rank-Sgt">Sgt</span><span class="rank-FS">FS</span></div>${owner?'<div class="actions"><button id="add">Add guest</button><button id="import">Import CSV</button><button id="layout">Table layout</button></div>':''}<div id="guests">${plan.people.map(p=>`<button data-person="${esc(p.id)}" class="guest" ${owner && !guestSeat(plan, p.id)?.locked && !movingTopSeats ? 'draggable="true"' : ''}><span class="flight f${esc(p.flight)}"></span><span><strong class="rank-${esc(p.rank)}">${esc(personLabel(p))}</strong><small>${esc(p.flight?p.flight+' Flight':'HQ / guest')} · ${esc(zoneLabels[p.area])} ${p.allergy?'◆':''}</small></span></button>`).join('')||'<p class="empty">Add guests or import a roster to begin.</p>'}</div></div><div class="panel"><h2>General issues</h2><p class="muted">Questions and observations for the organiser.</p><div>${comments.filter(c=>!c.person).map(commentMarkup).join('')||'<p class="muted">No issues raised yet.</p>'}</div><form id="general"><textarea name="body" required maxlength="2000" placeholder="Add an issue…" aria-label="General issue"></textarea><button>Add note</button></form></div></aside><section class="map-panel"><div class="map-toolbar"><div><h2>The seating plan</h2><p class="muted">${owner ? movingTopSeats ? 'Select two unlocked top-table seats to swap their positions.' : 'Drag guests, or select a guest then an empty place. Click an occupied place to open their details.' : 'Click a guest to read or add notes.'}</p></div>${owner?`<div class="actions"><label>Paint seats<select id="paint"><option value="">Off</option>${areaOptions(paint)}</select></label><button id="move-seats" aria-pressed="${movingTopSeats}">Move top-table seats</button></div>`:''}</div><div class="map-scroll"><div class="map" style="height:${height}px"><div class="top-table">TOP TABLE</div>${[0,1,2].map(t=>`<div class="prong" style="left:${(220+t*300)/10}%;height:${Math.max(...plan.seats.filter(s=>s.table===`Prong ${t+1}`).map(s=>s.y),220)-155}px">PRONG ${t+1}</div>`).join('')}${plan.seats.map(seat => seatMarkup(seat, warnings, owner)).join('')}</div></div></section></div></main><dialog id="dialog"></dialog>`;
 $('#logout').onclick=async()=>{if(dirty&&!confirm('Discard unsaved changes?'))return;if(!demo)try{await rpc('logout');}catch{}['dinner:reviewSession','dinner:reviewName','dinner:reviewLink'].forEach(k=>sessionStorage.removeItem(k));reviewLink='';demo=false;clear();};$('#help').onclick=guide;$('#print').onclick=()=>printView(false);if(owner){$('#save').onclick=save;$('#auto').onclick=()=>{if(!plan.people.length)return toast('Add guests first.');const candidate=optimise(plan);suggestion={plan:candidate};proposal('Automatic placement',candidate);};$('#share').onclick=share;$('#placards').onclick=()=>printView(true);$('#add').onclick=()=>details();$('#import').onclick=importCSV;$('#layout').onclick=editLayout;$('#paint').onchange = event => {
   paint = event.target.value;
   if (paint && movingTopSeats) {
    movingTopSeats = false;
    firstTopSeat = '';
    render();
    $('#paint').focus();
   }
  };
  $('#move-seats').onclick = () => {
   movingTopSeats = !movingTopSeats;
   firstTopSeat = '';
   if (movingTopSeats) {
    paint = '';
    selected = '';
   }
   render();
   $('#move-seats').focus();
  };
  $('#recommend').onclick=suggest;}
 $('#warnings').onclick=()=>dialog('Seating checks',`<ul>${warnings.map(i=>`<li>${esc(i.text)}</li>`).join('')||'<li>All guests are seated in the right area and separation rules are satisfied.</li>'}</ul>`);
 $('#search').oninput=e=>{const q=e.target.value.toLowerCase();document.querySelectorAll('.guest').forEach(el=>el.hidden=!el.textContent.toLowerCase().includes(q));};
 document.querySelectorAll('[data-person]').forEach(element => {
  element.onclick = () => details(element.dataset.person);
  element.ondragstart = event => event.dataTransfer.setData('text/plain', element.dataset.person);
 });
 document.querySelectorAll('[data-seat]').forEach(element => {
  const seat = plan.seats.find(place => place.id === element.dataset.seat);
  const person = plan.assignments[seat.id];
  element.onclick = () => {
   if (owner && movingTopSeats) {
    selectTopSeat(seat);
   } else if (owner && paint) {
    const next = structuredClone(plan);
    next.seats.find(place => place.id === seat.id).zone = paint;
    update(next);
   } else if (owner && selected && !person) {
    placeGuest(selected, seat.id);
   } else if (person) {
    details(person);
   }
  };
  if (owner && !movingTopSeats) {
   element.ondragstart = event => event.dataTransfer.setData('text/plain', person || '');
   element.ondragover = event => event.preventDefault();
   element.ondrop = event => {
    event.preventDefault();
    const id = event.dataTransfer.getData('text/plain');
    if (plan.people.some(guest => guest.id === id)) placeGuest(id, seat.id);
   };
  }
 });
 $('#general').onsubmit=e=>{e.preventDefault();addNote(null,new FormData(e.target).get('body'));};tick();
}
function placeGuest(person, seatId) {
 const next = move(plan, person, seatId);
 if (next === plan) return toast('Unlock the seat before moving its guest.');
 selected = '';
 update(next);
}

function selectTopSeat(seat) {
 if (seat.side !== 'top') return;
 if (seat.locked) return toast('Unlock this seat before moving it.');
 if (!firstTopSeat || firstTopSeat === seat.id) {
  firstTopSeat = firstTopSeat ? '' : seat.id;
  render();
 } else {
  const next = swapTopSeats(plan, firstTopSeat, seat.id);
  firstTopSeat = '';
  update(next);
 }
 document.getElementById(`seat-${seat.id}`).focus();
}

function areaOptions(selectedArea) {
 return Object.entries(zoneLabels).map(([value, label]) =>
  `<option value="${value}" ${selectedArea === value ? 'selected' : ''}>${label}</option>`).join('');
}

function commentMarkup(c){return `<article class="comment"><strong>${esc(c.author)}</strong><small>${esc(new Date(c.created).toLocaleString('en-GB'))}</small><p>${esc(c.body)}</p></article>`;}
function dialog(title,body){$('#dialog').innerHTML=`<div class="dialog-head"><h2>${esc(title)}</h2><button id="close" aria-label="Close">×</button></div>${body}`;$('#close').onclick=()=>$('#dialog').close();$('#dialog').showModal();}
function details(id) {
 const owner = role === 'owner';
 const person = plan.people.find(guest => guest.id === id)
  || {id:crypto.randomUUID(), name:'', rank:'Cdt', flight:'', area:'main', allergy:'', note:'', avoid:[]};
 const seat = id ? guestSeat(plan, id) : undefined;
 dialog(id ? personLabel(person) : 'Add guest', `${owner ? `<form id="personForm">
  <label>Name<input name="name" required maxlength="120" value="${esc(person.name)}"></label>
  <div class="form-row">
   <label>Rank<select name="rank">${ranks.map(rank => `<option ${person.rank === rank ? 'selected' : ''}>${rank}</option>`).join('')}</select></label>
   <label>Flight<select name="flight">${['', '1', '2', '3', '4', 'HQ'].map(flight => `<option value="${flight}" ${person.flight === flight ? 'selected' : ''}>${flight || 'Unassigned'}</option>`).join('')}</select></label>
   <label>Required area<select name="area">${areaOptions(person.area)}</select></label>
  </div>
  <label>Dietary / serving note<input name="allergy" maxlength="500" value="${esc(person.allergy)}"></label>
  <label>Organiser note<textarea name="note" maxlength="2000">${esc(person.note)}</textarea></label>
  <label>Keep separate from<select name="avoid" multiple size="5">${plan.people.filter(guest => guest.id !== person.id).map(guest => `<option value="${esc(guest.id)}" ${person.avoid?.includes(guest.id) ? 'selected' : ''}>${esc(guest.name)}</option>`).join('')}</select></label>
  <p class="muted">Select several names with Ctrl / Command. Rules apply in either direction.</p>
  ${seat ? `<label><input type="checkbox" name="seatLocked" ${seat.locked ? 'checked' : ''}> Lock to seat ${esc(seat.id)}</label>` : ''}
  <button class="primary">Save guest</button>
  ${id && !seat?.locked ? `<button type="button" id="choose">Select to place</button>
   ${seat ? '<button type="button" id="unseat">Unseat</button>' : ''}
   <button type="button" id="delete">Remove guest</button>` : ''}
 </form>` : `<p>${esc(zoneLabels[person.area])} seating · ${esc(person.flight ? person.flight + ' Flight' : 'HQ / guest')}</p>
 <p>Dietary: ${esc(person.allergy || 'None recorded')}</p><p>${esc(person.note)}</p>`}
 <h3>Review notes</h3>
 ${comments.filter(comment => comment.person === person.id).map(commentMarkup).join('') || '<p class="muted">No review notes yet.</p>'}
 ${id ? '<form id="personNote"><textarea name="body" required maxlength="2000" placeholder="Add your observation…" aria-label="Guest note"></textarea><button>Add note</button></form>' : ''}`);

 if (owner) {
  $('#personForm').onsubmit = event => {
   event.preventDefault();
   const data = new FormData(event.target);
   const next = structuredClone(plan);
   const locked = data.has('seatLocked');
   if (seat) {
    const nextSeat = next.seats.find(place => place.id === seat.id);
    if (locked) nextSeat.locked = true;
    else delete nextSeat.locked;
   }
   data.delete('seatLocked');
   const value = {...person, ...Object.fromEntries(data), avoid:data.getAll('avoid')};
   next.people = id ? next.people.map(guest => guest.id === id ? value : guest) : [...next.people, value];
   if (locked && selected === id) selected = '';
   update(next);
  };
  if ($('#choose')) $('#choose').onclick = () => {
   selected = id;
   movingTopSeats = false;
   firstTopSeat = '';
   paint = '';
   render();
   toast('Select an empty seat, or drag onto an occupied seat to swap.');
  };
  if ($('#unseat')) $('#unseat').onclick = () => placeGuest(id, null);
  if ($('#delete')) $('#delete').onclick = () => {
   if (!confirm(`Remove ${person.name}?`)) return;
   const next = move(plan, id, null);
   if (next === plan) return toast('Unlock the seat before removing its guest.');
   next.people = next.people.filter(guest => guest.id !== id);
   next.people.forEach(guest => guest.avoid = guest.avoid.filter(other => other !== id));
   if (selected === id) selected = '';
   update(next);
  };
 }
 if (id) $('#personNote').onsubmit = event => {
  event.preventDefault();
  addNote(id, new FormData(event.target).get('body'));
 };
}
async function addNote(person,body){if(!body.trim())return;if(demo){comments.push({person,body,author:'Demo organiser',created:new Date().toISOString()});render();return;}try{await rpc('note',{person,body});if(dirty){const data=await rpc('read');comments=data.comments;render();}else await load();toast('Note added.');}catch(e){toast(e.message);}}
async function save() {
 if (demo) return toast('Demonstration changes are temporary.');
 if (busy) return;
 const savedPlan = plan;
 const session = reviewSession;
 busy = true;
 $('#save').disabled = true;
 try {
  const data = await rpc('save', {plan:savedPlan, version});
  if (session !== reviewSession) return;
  version = data.version;
  dirty = plan !== savedPlan;
  toast(dirty ? 'Saved. There are newer unsaved changes.' : 'Saved securely.');
 } catch (error) {
  toast(error.message);
 } finally {
  busy = false;
  if ($('#dialog')?.open) {
   $('#save').disabled = false;
   $('#save').textContent = dirty ? 'Save changes' : 'Saved';
  } else if (role) render();
 }
}

function editLayout() {
 dialog('Table layout', `<form id="layoutForm">
  <label>Dinner title<input name="title" required maxlength="120" value="${esc(plan.title)}"></label>
  <label>Top-table seats<input name="top" type="number" min="1" max="10" value="${plan.seats.filter(seat => seat.side === 'top').length}"></label>
  ${[1, 2, 3].map(number => {
   const seats = plan.seats.filter(seat => seat.table === `Prong ${number}`);
   const end = seats.find(seat => seat.side === 'end');
   const endZone = end?.zone ?? '';
   return `<div class="form-row">
    <label>Prong ${number} places<input name="p${number}" type="number" min="3" max="41" value="${seats.length}"></label>
    <label>Prong ${number} end seat<select name="end${number}">
     <option value="" ${!endZone ? 'selected' : ''}>No end seat</option>
     <option value="main" ${endZone === 'main' ? 'selected' : ''}>Regular seat</option>
     <option value="service" ${endZone === 'service' ? 'selected' : ''}>Allergies</option>
     ${endZone === 'top' ? '<option value="top" selected>Top table</option>' : ''}
    </select></label>
   </div>`;
  }).join('')}
  <p class="muted">Each total includes the end seat if enabled. Use Paint seats to mark other seats for allergies.</p>
  <label><input name="opposite" type="checkbox" ${plan.avoidOpposite ? 'checked' : ''}> Separation includes opposite seats</label>
  <button class="primary">Apply layout</button>
 </form>`);
 $('#layoutForm').onsubmit = event => {
  event.preventDefault();
  const data = new FormData(event.target);
  const counts = [1, 2, 3].map(number => Number(data.get(`p${number}`)));
  const endSeats = [1, 2, 3].map(number => data.get(`end${number}`));
  try {
   const next = reconfigureSeats(plan, counts, Number(data.get('top')), endSeats);
   next.title = data.get('title');
   next.avoidOpposite = data.has('opposite');
   firstTopSeat = '';
   update(next);
  } catch (error) {
   toast(error.message);
  }
 };
}

function importCSV() {
 dialog('Import guest roster', `<label>Import mode<select id="import-mode">
  <option value="guests">Add guests</option>
  <option value="ranks">Update existing ranks</option>
 </select></label>
 <p id="csv-help" class="muted"></p>
 <label>Roster CSV<input id="csv" type="file" accept=".csv,text/csv"></label>
 <div id="csvPreview"></div>`);
 const mode = $('#import-mode');
 const input = $('#csv');
 const preview = $('#csvPreview');
 function showHelp() {
  $('#csv-help').textContent = mode.value === 'ranks'
   ? 'Use name and rank columns, or put the rank before the name. Ranks update only for a unique matching name.'
   : 'Use name, rank, flight, area, allergy and note columns. Only name is required. Area can be top, main or allergies.';
 }
 async function showPreview() {
  preview.replaceChildren();
  const file = input.files[0];
  if (!file) return;
  const importMode = mode.value;
  try {
   if (file.size > 200000) throw Error('Roster file is too large.');
   const text = await file.text();
   if (!preview.isConnected || input.files[0] !== file || mode.value !== importMode) return;
   if (importMode === 'ranks') previewRanks(preview, text);
   else previewNewGuests(preview, text);
  } catch (error) {
   toast(error.message);
  }
 }
 showHelp();
 mode.onchange = () => {
  showHelp();
  showPreview();
 };
 input.onchange = showPreview;
}

function previewRanks(preview, text) {
 const {changes, skipped} = rankCorrections(text, plan.people);
 preview.innerHTML = `<p>${changes.length ? `${changes.length} rank changes ready.` : 'No matching rank changes.'}</p>
  ${changes.length ? `<ul>${changes.map(change => `<li>${esc(change.name)} · ${esc(change.previous)} → ${esc(change.rank)}</li>`).join('')}</ul>` : ''}
  ${skipped.length ? `<p>Skipped rows</p><ul>${skipped.map(row => `<li>${esc(row.name)} · ${esc(row.reason)}</li>`).join('')}</ul>` : ''}
  ${changes.length ? '<button id="confirmImport" class="primary">Apply rank changes</button>' : ''}`;
 if (!changes.length) return;
 $('#confirmImport').onclick = () => {
  const updatedRanks = new Map(changes.map(change => [change.id, change.rank]));
  const people = plan.people.map(person => updatedRanks.has(person.id)
   ? {...person, rank:updatedRanks.get(person.id)} : person);
  update({...plan, people});
 };
}

function previewNewGuests(preview, text) {
 const people = parseRoster(text);
 const names = new Set(plan.people.map(person => rosterNameKey(person.name)));
 for (const person of people) {
  const key = rosterNameKey(person.name);
  if (names.has(key)) throw Error(`Duplicate guest: ${person.name}. To correct a rank, select Update existing ranks.`);
  names.add(key);
 }
 if (!people.length) throw Error('The CSV has no guest rows.');
 if (plan.people.length + people.length > 200) throw Error('The plan can hold up to 200 guests.');
 preview.innerHTML = `<p>${people.length} guests ready.</p><ul>${people.map(person =>
  `<li>${esc(person.name)} · ${esc(person.rank)} · ${esc(person.flight)} · ${esc(zoneLabels[person.area])}</li>`).join('')}</ul>
  <button id="confirmImport" class="primary">Add these guests</button>`;
 $('#confirmImport').onclick = () => update({...plan, people:[...plan.people, ...people]});
}
function proposal(title,candidate){dialog(title,`<ul>${candidate.seats.filter(s=>candidate.assignments[s.id]!==plan.assignments[s.id]).map(s=>`<li>${esc(s.id)}: ${esc(plan.people.find(p=>p.id===plan.assignments[s.id])?.name||"Empty")} → ${esc(candidate.people.find(p=>p.id===candidate.assignments[s.id])?.name||"Empty")}</li>`).join("")}</ul><p>${issues(plan).length} current issues → ${issues(candidate).length} proposed issues.</p><p>Flight mixing is a preference. Area and separation issues take priority. If the rules cannot all be met, remaining issues stay visible.</p><button id="accept" class="primary">Accept placement</button><button id="reject">Reject</button>`);$('#accept').onclick=()=>update(candidate);$('#reject').onclick=()=>{rejected=JSON.stringify(plan);$('#dialog').close();};}
function suggest(){if(rejected===JSON.stringify(plan))return toast('Suggestion rejected. Make a change to check again.');suggestion=recommendation(plan);if(!suggestion)return toast('No improving single move found. Try auto place for a wider search.');proposal('Suggested seating change',suggestion.plan);}
async function share(){return accessMenu({rpc,dialog,toast,esc,demo,dirty});}
function guide(){dialog('NCO quick guide','<ol><li>Enter your name and the code Jack gave you, or open the permanent review link and enter your name. Codes are single-use and timed; permanent links have no expiry.</li><li>Click a guest to see their area, dietary requirements and notes.</li><li>Add observations under that guest, or use General issues for wider questions. Your name and time appear on each note.</li><li>The organiser controls seating. Red cards indicate a seating rule to resolve.</li><li>A timed session closes when its duration ends. Ask Jack for a new code if needed. Permanent links continue to work unless Jack revokes them.</li></ol>');}
function printView(cards) {
 document.querySelector('#printout')?.remove();
 const section = document.createElement('section');
 section.id = 'printout';
 if (cards) {
  const top = plan.seats.filter(seat => seat.side === 'top').sort((a, b) => a.index - b.index);
  const prongs = plan.seats.filter(seat => seat.side !== 'top');
  const byId = new Map(plan.people.map(person => [person.id, person]));
  const seated = [...top, ...prongs].map(seat => byId.get(plan.assignments[seat.id])).filter(Boolean);
  if (!seated.length) return toast('Seat guests before printing name cards.');
  section.className = 'cards';
  const sheets = [];
  for (let start = 0; start < seated.length; start += 6) {
   const cards = seated.slice(start, start + 6).map(person => `<article class="card">
    ${nameCardFace(person, 'upside')}${nameCardFace(person, '')}
   </article>`).join('');
   sheets.push(`<div class="card-sheet">${cards}</div>`);
  }
  section.innerHTML = sheets.join('');
 } else {
  const people = new Map(plan.people.map(person => [person.id, person]));
  const height = Math.max(...plan.seats.map(seat => seat.y)) + 110;
  section.innerHTML = `<h1>${esc(plan.title)}</h1><p>Find your name and seat number · ${Object.keys(plan.assignments).length} seated</p>
   <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 ${height}" role="img" aria-label="Printable seating plan">
    <rect x="160" y="130" width="800" height="45" rx="8" fill="#dce7ed"/>
    ${[1, 2, 3].map(prong => `<rect x="${220 + (prong - 1) * 300}" y="165" width="40" height="${Math.max(...plan.seats.filter(seat => seat.table === `Prong ${prong}`).map(seat => seat.y), 220) - 155}" fill="#dce7ed"/>`).join('')}
    ${plan.seats.map(seat => {
     const person = people.get(plan.assignments[seat.id]);
     const width = seat.side === 'top' ? topSeatWidth() : 112;
     return `<g transform="translate(${seat.x},${seat.y})">
      <rect width="${width}" height="67" rx="6" fill="white" stroke="#78909c"/>
      <text x="5" y="18" font-size="12" fill="#506575">${esc(seat.id)}</text>
      <text x="5" y="39" font-size="13" font-family="Arial">${esc(person ? personLabel(person) : 'Empty')}</text>
      <text x="5" y="57" font-size="11">${esc(person?.flight ? person.flight + ' Flight' : '')}</text>
     </g>`;
    }).join('')}
   </svg>`;
 }
 document.body.append(section);
 window.print();
}

function nameCardFace(person, orientation) {
 return `<div class="card-face ${orientation}">
  <span class="card-ornament" aria-hidden="true">✦ ❄ ✦</span>
  <strong class="rank-${esc(person.rank)}">${esc(`${person.rank} ${person.name}`)}</strong>
 </div>`;
}
function tick(){if(!expiry||demo)return;const seconds=Math.ceil((new Date(expiry)-Date.now())/1000);if(seconds<=0){clear();login();toast('Your review session has ended. Ask Jack for a new code.');return;}if($('#timer'))$('#timer').textContent=`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')} remaining`;}
setInterval(tick, 1000);
setInterval(async () => {
 if (!role || demo || dirty || busy || $('#dialog')?.open || movingTopSeats) return;
 const session = reviewSession;
 const canRefresh = () => session === reviewSession && !demo && !dirty && !busy && !$('#dialog')?.open && !movingTopSeats;
 try {
  const data = await rpc('read');
  if (!canRefresh()) return;
  plan = data.plan;
  version = data.version;
  comments = data.comments;
  expiry = data.expires;
  render();
 } catch {
  if (!canRefresh()) return;
  clear();
  toast('Access ended or the connection could not be verified. Sign in to retry.');
 }
}, 20000);
window.addEventListener('beforeunload',e=>{if(dirty&&!demo){e.preventDefault();e.returnValue='';}});
if(reviewSession&&config.url)load();else login();
