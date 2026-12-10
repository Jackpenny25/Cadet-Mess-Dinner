import {accessMenu} from './access-menu.js';
import {blank, guestSeat, issues, move, optimise, parseRoster, rankCorrections,
 ranks, recommendation, reconfigureSeats, reservedCentreSeat, rosterNameKey, setCentreGuests, swapTopSeats, zoneLabels} from './planner.js';
import {chairHeight, chairWidth, fitFurniture, furnitureCounts, joinedRoom, prongs, roomWidth, tridentDrawing} from './furniture.js';
import {config} from './config.js';
const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let plan=blank(),version=0,role='',comments=[],invites=[],selected='',paint='',demo=false,dirty=false,busy=false,expiry=null,suggestion=null,rejected='',reviewLink=sessionStorage.getItem('dinner:reviewLink')||'',reviewName=sessionStorage.getItem('dinner:reviewName')||'';
let reviewSession=sessionStorage.getItem('dinner:reviewSession')||'',suggestTimer;
let movingTopSeats = false, firstTopSeat = '';
const smallScreen = matchMedia('(max-width: 700px)');
let mapView, focusTable = 'Top table', guestsExpanded, issuesExpanded = false;
smallScreen.addEventListener('change', () => { if (role && !$('#dialog')?.open && !$('#room-preview')?.open) render(); });
const hash=new URLSearchParams(location.hash.slice(1));if(hash.has('link')){reviewLink=hash.get('link');reviewSession='';sessionStorage.setItem('dinner:reviewLink',reviewLink);sessionStorage.removeItem('dinner:reviewSession');history.replaceState(null,'',location.pathname+location.search);}
function toast(message){$('#toast').textContent=message;setTimeout(()=>$('#toast').textContent='',6000);}
async function api(path,body){const r=await fetch(config.url+path,{method:'POST',headers:{apikey:config.key,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});const data=await r.json();if(!r.ok||data.error)throw Error(data.error||data.message||'Request failed');return data;}
async function rpc(action,payload={}){return api('/rest/v1/rpc/dinner_api',{action,payload:{...payload,session:reviewSession,name:payload.name??reviewName}});}
function clear(){reviewSession='';sessionStorage.removeItem('dinner:reviewSession');plan=blank();comments=[];role='';expiry=null;selected='';suggestion=null;movingTopSeats=false;firstTopSeat='';$('#printout')?.remove();$('#room-preview')?.close();render();}
function login(){
 $('#app').innerHTML=`<main class="welcome"><div class="crest">2427 <span>SEATING STUDIO</span></div><h1>A place for everyone.</h1><p>Plan the mess dinner, resolve seating issues and bring the flights together.</p><h2>${reviewLink?'Permanent review link':'Reviewer access'}</h2><form id="reviewLogin"><label>Your name<input name="name" required minlength="2" maxlength="100" autocomplete="name"></label>${reviewLink?'':'<label>Your access code<input name="code" required minlength="4" maxlength="64" autocomplete="off"></label>'}<p class="muted">${reviewLink?'This link does not expire. Enter your name so comments show who wrote them.':'Your code is single-use. The timer starts when you enter the plan.'}</p><button class="primary">Open seating plan</button></form><details><summary>Organiser sign-in</summary><form id="ownerLogin"><label>Username<input name="username" required autocomplete="username" value="Jack"></label><label>Password<input name="password" type="password" required autocomplete="current-password"></label><button class="primary">Sign in as organiser</button></form></details><p class="muted">Only the organiser can move guests. Reviewers can view and comment.</p><button id="demo">Explore demonstration</button></main>`;
 $('#demo').onclick=()=>{demo=true;role='owner';plan=fitFurniture(blank());render();};
 async function enter(e,owner){e.preventDefault();const f=new FormData(e.target),b=e.target.querySelector('button');b.disabled=true;try{const data=await rpc(owner?'owner_login':reviewLink?'link_login':'code_login',owner?{username:f.get('username'),password:f.get('password')}:{name:f.get('name'),code:f.get('code'),link:reviewLink});reviewSession=data.session;reviewName=data.name;sessionStorage.setItem('dinner:reviewSession',reviewSession);sessionStorage.setItem('dinner:reviewName',reviewName);await load();if(role==='reviewer')guide();}catch(err){toast(err.message);b.disabled=false;}}
 $('#reviewLogin').onsubmit=e=>enter(e,false);$('#ownerLogin').onsubmit=e=>enter(e,true);
}
async function load(){try{if(!reviewSession)return login();const data=await rpc('read');plan=joinedRoom(data.plan);version=data.version;role=data.role;comments=data.comments||[];expiry=data.expires;dirty=false;render();}catch(e){clear();login();toast(e.message);}}
function update(next){plan=next;dirty=true;rejected='';suggestion=null;render();clearTimeout(suggestTimer);suggestTimer=setTimeout(()=>{if(role==='owner'&&issues(plan).length){suggestion=recommendation(plan);if(suggestion)toast('A seating improvement is available. Select Suggest a move to review it.');}},500);}
function personLabel(p){return `${p.rank==='Cdt'?'':p.rank+' '}${p.name}`;}
function seatMarkup(seat, person, flagged, owner, position) {
 const fixedCentre = reservedCentreSeat(plan, seat.id);
 const locked = seat.locked || fixedCentre;
 const active = movingTopSeats ? firstTopSeat === seat.id : Boolean(person && person.id === selected);
 const label = person ? personLabel(person) : `Empty chair ${seat.id}`;
 const flight = person?.flight && person.flight !== 'HQ'
  ? `<span class="flight f${esc(person.flight)}" aria-hidden="true"></span>` : '';
 return `<button class="seat ${seat.zone === 'service' ? 'allergy-seat' : ''} ${person ? 'occupied' : 'empty-seat'} ${flagged ? 'invalid' : ''} ${active ? 'selected' : ''} ${position?.alignment || ''}${owner && locked ? ' fixed-chair' : ''}"
  ${position ? `style="left:${position.x / 10}%;top:${position.y}px;--chair-limit:${position.limit / 10}%"` : ''} id="seat-${esc(seat.id)}" data-seat="${esc(seat.id)}" aria-label="${esc(label)}" title="${esc(label)}"
  ${person && owner && !locked && !movingTopSeats ? 'draggable="true"' : ''}>
  ${person ? `${flight}<strong class="rank-${esc(person.rank)}">${esc(label)}</strong>` : '<span>Empty</span>'}
  ${owner && locked ? '<span class="seat-lock" title="Fixed chair" aria-label="Fixed chair">🔒</span>' : ''}
 </button>`;
}

function roomHeight(room) {
 return Math.max(260, ...room.seats.map(seat => seat.y + 110), ...room.tables.map(table => table.y + table.height + 45));
}

function drawTables(room, showTypes = false) {
 const {outline, seams, labels} = tridentDrawing(room.tables);
 return `<g class="table-drawing">
  <path d="${outline}" fill="#d8e3e9" stroke="#7c95a4"/>
  ${seams.map(([x1, y1, x2, y2]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#a8bfcd"/>`).join('')}
  ${labels.map(label => `<text x="${label.x}" y="${label.y}" text-anchor="middle" dominant-baseline="central"
   font-weight="600" font-size="${label.text === 'Top table' ? 17 : 13}">${esc(label.text)}</text>`).join('')}
  ${showTypes ? room.tables.map(table => {
   const x = Number(table.x) + Number(table.width) / 2;
   const y = Number(table.y) + Number(table.height) * (table.id === 'head' ? .78 : .66);
   return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="12">
    ${table.type === 'double' ? 'Double' : 'Single'}</text>`;
  }).join('') : ''}
 </g>`;
}

function roomMarkup(room, chairMarkup) {
 const height = roomHeight(room);
 const verticalScale = .8;
 const tables = new Map(room.tables.map(table => [table.id, table]));
 const topXs = room.seats.filter(seat => seat.side === 'top').map(seat => seat.x).sort((a, b) => a - b);
 const topWidth = Math.min(128, ...topXs.slice(1).map((x, index) => x - topXs[index] - 5));
 return `<div class="map-scroll" tabindex="0" aria-label="Room map, scroll to see all tables">
  <div class="map room-map" style="height:${Math.ceil(height * verticalScale)}px">
   <svg class="room-tables" viewBox="0 0 ${roomWidth} ${height}" preserveAspectRatio="none" aria-hidden="true">${drawTables(room)}</svg>
   ${room.seats.map(seat => {
    const table = tables.get(seat.unit);
    const left = seat.chair === 'left';
    const right = seat.chair === 'right';
    const x = left ? table.x - 4 : right ? table.x + table.width + 4 : seat.x + chairWidth / 2;
    return chairMarkup(seat, {x, y:(seat.y + chairHeight / 2) * verticalScale,
     alignment:left ? 'left-chair' : right ? 'right-chair' : '',
     limit:seat.side === 'top' ? topWidth : 100});
   }).join('')}
  </div>
 </div>`;
}

function tableMarkup(room, chairMarkup) {
 const groups = ['Top table', ...prongs].filter(group => room.seats.some(seat => seat.table === group));
 if (!groups.includes(focusTable)) focusTable = groups[0];
 const seats = room.seats.filter(seat => seat.table === focusTable);
 const units = [...new Set(seats.map(seat => seat.unit))];
 return `<div class="tables-view">
  <label class="table-picker">Table<select id="table-picker">${groups.map(group =>
   `<option ${group === focusTable ? 'selected' : ''}>${group}</option>`).join('')}</select></label>
  ${units.map(unit => {
   const table = room.tables.find(table => table.id === unit);
   const chairs = seats.filter(seat => seat.unit === unit);
   return `<section class="table-card">
    <h3>${unit === 'head' ? 'Top table' : `Table ${table.number}`}</h3>
    <div class="chair-list ${unit === 'head' ? 'head-chairs' : ''}">${chairs.map(seat => chairMarkup(seat)).join('')}</div>
   </section>`;
  }).join('')}
 </div>`;
}

function render() {
 if (!role) return login();
 const owner = role === 'owner';
 const warnings = issues(plan);
 const flagged = new Set(warnings.flatMap(warning => [warning.person, warning.other]).filter(Boolean));
 const people = new Map(plan.people.map(person => [person.id, person]));
 if (!people.has(selected)) selected = '';
 const room = joinedRoom(plan);
 const showRoom = mapView === 'room' || (!mapView && !smallScreen.matches);
 const mapScroll = $('.map-scroll');
 const mapOffset = [mapScroll?.scrollLeft || 0, mapScroll?.scrollTop || 0];
 const guestFilter = $('#search')?.value || '';
 const chairMarkup = (seat, position) => {
  const person = people.get(plan.assignments[seat.id]);
  return seatMarkup(seat, person, flagged.has(person?.id), owner, position);
 };
 $('#app').innerHTML = `<header>
  <a class="brand" href="./">Mess dinner</a>
  <div class="header-right"><span class="badge">${demo ? 'Demo' : owner ? 'Organiser' : 'NCO review'}</span>
   <span id="timer"></span><button id="help">Guide</button><button id="logout">Sign out</button>
  </div></header>
 <main class="studio">
  <div class="title-row">
   <div><h1>${esc(plan.title)}</h1><p class="muted">${Object.keys(plan.assignments).length} of ${plan.people.length} seated · ${plan.seats.length} chairs</p></div>
   <div class="actions">
    ${owner ? `<button id="save" class="primary" ${busy ? 'disabled' : ''}>${demo ? 'Demo changes only' : dirty ? 'Save changes' : 'Saved'}</button>
     <button id="auto">Auto place</button>` : ''}
    <button id="private-layout">Layout only</button>
    <details class="more-actions"><summary>More</summary><div class="more-menu">
     <button id="print">Print seating plan</button>
     ${owner ? '<button id="placards">Print name cards</button><button id="share">Manage access</button>' : ''}
    </div></details>
   </div>
  </div>
  <div class="status ${warnings.length ? 'attention' : 'good'}">
   <strong>${warnings.length ? `${warnings.length} seating issue${warnings.length === 1 ? '' : 's'}` : 'Seating checks clear'}</strong>
   <span>${dirty ? 'Unsaved changes' : ''}</span>
   <button id="warnings" ${warnings.length ? '' : 'hidden'}>View issues</button>${owner ? '<button id="recommend">Suggest a move</button>' : ''}
  </div>
  <div class="workspace">
   <aside>
    <details class="panel sidebar-panel" id="guest-panel" ${(guestsExpanded ?? !smallScreen.matches) ? 'open' : ''}>
     <summary>Guests <span>${plan.people.length}</span></summary>
     <input id="search" aria-label="Search guests" placeholder="Find a guest…" value="${esc(guestFilter)}">
     ${owner ? '<div class="actions"><button id="add">Add guest</button><button id="import">Import CSV</button></div>' : ''}
     <div id="guests">${plan.people.map(person => `<button data-person="${esc(person.id)}" class="guest"
      ${owner && !guestSeat(plan, person.id)?.locked && !plan.centreGuests?.includes(person.id) && !movingTopSeats ? 'draggable="true"' : ''}>
      <span class="flight f${esc(person.flight)}" aria-hidden="true"></span>
      <strong class="rank-${esc(person.rank)}">${esc(personLabel(person))}</strong></button>`).join('') || '<p class="empty">Add guests or import a roster.</p>'}</div>
    </details>
    <details class="panel sidebar-panel" id="general-panel" ${issuesExpanded ? 'open' : ''}>
     <summary>General issues <span>${comments.filter(comment => !comment.person).length}</span></summary>
     ${comments.filter(comment => !comment.person).map(commentMarkup).join('') || '<p class="muted">No issues raised yet.</p>'}
     <form id="general"><textarea name="body" required maxlength="2000" placeholder="Add an issue…" aria-label="General issue"></textarea><button>Add note</button></form>
    </details>
   </aside>
   <section class="map-panel" aria-label="Seating plan">
    <div class="map-toolbar">
     <h2>Seating plan</h2>
     <div class="actions"><button id="view-mode">${showRoom ? 'Table view' : 'Room map'}</button>
      ${owner ? '<button id="layout">Table layout</button>' : ''}
     </div>
    </div>
    ${owner ? `<div class="chair-toolbar">
     <button id="move-seats" aria-pressed="${movingTopSeats}">Move top-table chairs</button>
     <label>Paint seats<select id="paint"><option value="">Off</option>${areaOptions(paint)}</select></label>
     ${movingTopSeats ? '<p class="muted">Select two top-table chairs to swap their positions.</p>' :
      selected ? `<p class="muted">Choose a chair for ${esc(personLabel(people.get(selected)))}. <button id="cancel-placement">Cancel</button></p>` : ''}
    </div>` : ''}
    ${showRoom ? roomMarkup(room, chairMarkup) : tableMarkup(room, chairMarkup)}
   </section>
  </div>
 </main><dialog id="dialog"></dialog>`;

 const scroll = $('.map-scroll');
 if (scroll) [scroll.scrollLeft, scroll.scrollTop] = mapOffset;
 $('#view-mode').onclick = () => {
  mapView = showRoom ? 'tables' : 'room';
  render();
  $('#view-mode').focus();
 };
 if ($('#table-picker')) $('#table-picker').onchange = event => {
  focusTable = event.target.value;
  render();
  $('#table-picker').focus();
 };
 $('#guest-panel').ontoggle = event => { guestsExpanded = event.target.open; };
 $('#general-panel').ontoggle = event => { issuesExpanded = event.target.open; };
 $('#logout').onclick = signOut;
 $('#help').onclick = guide;
 $('#print').onclick = () => printView(false);
 $('#private-layout').onclick = openRoomPreview;
 $('#warnings').onclick = () => dialog('Seating checks', `<ul>${warnings.map(warning =>
  `<li>${esc(warning.text)}</li>`).join('') || '<li>All guests are seated and the rules are satisfied.</li>'}</ul>`);
 $('#search').oninput = filterGuests;
 if (guestFilter) filterGuests();
 if (owner) {
  $('#save').onclick = save;
  $('#auto').onclick = autoPlace;
  $('#share').onclick = share;
  $('#placards').onclick = () => printView(true);
  $('#add').onclick = () => details();
  $('#import').onclick = importCSV;
  $('#layout').onclick = editLayout;
  $('#recommend').onclick = suggest;
  $('#paint').onchange = event => {
   paint = event.target.value;
   if (!paint) return;
   movingTopSeats = false;
   firstTopSeat = '';
   selected = '';
   render();
   $('#paint').focus();
  };
  $('#move-seats').onclick = () => {
   movingTopSeats = !movingTopSeats;
   firstTopSeat = '';
   focusTable = 'Top table';
   if (movingTopSeats) {
    selected = '';
    paint = '';
   }
   render();
   $('#move-seats').focus();
  };
  if ($('#cancel-placement')) $('#cancel-placement').onclick = () => {
   selected = '';
   render();
  };
 }
 document.querySelectorAll('[data-person]').forEach(element => {
  element.onclick = () => details(element.dataset.person);
  element.ondragstart = event => event.dataTransfer.setData('text/plain', element.dataset.person);
 });
 document.querySelectorAll('[data-seat]').forEach(element => {
  const seat = plan.seats.find(place => place.id === element.dataset.seat);
  const person = plan.assignments[seat.id];
  element.onclick = () => {
   if (owner && movingTopSeats) selectTopSeat(seat);
   else if (owner && paint) {
    const seats = plan.seats.map(place => place.id === seat.id ? {...place, zone:paint} : place);
    update({...plan, seats});
   } else if (owner && selected && selected !== person) placeGuest(selected, seat.id);
   else if (person) details(person);
   else if (owner) emptyChair(seat);
  };
  if (owner && !movingTopSeats) {
   element.ondragstart = event => event.dataTransfer.setData('text/plain', person || '');
   element.ondragover = event => event.preventDefault();
   element.ondrop = event => {
    event.preventDefault();
    const id = event.dataTransfer.getData('text/plain');
    if (people.has(id)) placeGuest(id, seat.id);
   };
  }
 });
 $('#general').onsubmit = event => {
  event.preventDefault();
  addNote(null, new FormData(event.target).get('body'));
 };
 tick();
}

async function signOut() {
 if (dirty && !confirm('Discard unsaved changes?')) return;
 if (!demo) {
  try { await rpc('logout'); } catch { }
 }
 ['dinner:reviewSession', 'dinner:reviewName', 'dinner:reviewLink'].forEach(key => sessionStorage.removeItem(key));
 reviewLink = '';
 demo = false;
 clear();
}

function filterGuests() {
 const query = rosterNameKey($('#search').value);
 document.querySelectorAll('.guest').forEach(guest => {
  guest.hidden = !rosterNameKey(guest.textContent).includes(query);
 });
}

function emptyChair(seat) {
 dialog('Empty chair', `<p>${esc(seat.table)} · ${esc(seat.id)} · ${esc(zoneLabels[seat.zone])}</p>
  <button id="remove-chair">Remove chair</button>`);
 $('#remove-chair').onclick = () => {
  const top = plan.seats.filter(place => place.side === 'top');
  if (seat.side === 'top' && top.length <= (plan.centreGuests?.length || 1)) {
   return toast('Keep enough top-table chairs for the current layout.');
  }
  if (plan.assignments[seat.id] || seat.locked || reservedCentreSeat(plan, seat.id)) return;
  const next = {...plan, seats:plan.seats.filter(place => place.id !== seat.id)};
  try {
   update(setCentreGuests(next, next.centreGuests || []));
  } catch (error) {
   toast(error.message);
  }
 };
}

function placeGuest(person, seatId) {
 const next = move(plan, person, seatId);
 if (next === plan) {
  if (plan.centreGuests?.includes(person) || reservedCentreSeat(plan, seatId)) return toast('Change the centre pair in Table layout first.');
  return toast('Unlock the chair before moving its guest.');
 }
 selected = '';
 update(next);
}

function selectTopSeat(seat) {
 if (seat.side !== 'top') return toast('Choose a chair at the top table.');
 if (reservedCentreSeat(plan, seat.id)) return toast('Change the centre pair in Table layout first.');
 if (seat.locked) return toast('Unlock this chair before moving it.');
 if (!firstTopSeat || firstTopSeat === seat.id) {
  firstTopSeat = firstTopSeat ? '' : seat.id;
  render();
 } else {
  const next = swapTopSeats(plan, firstTopSeat, seat.id);
  firstTopSeat = '';
  update(next);
 }
 document.getElementById(`seat-${seat.id}`)?.focus({preventScroll:true});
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
 const fixedCentre = plan.centreGuests?.includes(id);
 const separation = new Set(person.avoid || []);
 const seatInfo = seat ? `<p class="muted">${esc(seat.table)} · ${esc(seat.id)} · ${esc(zoneLabels[seat.zone])}</p>` : '';
 dialog(id ? personLabel(person) : 'Add guest', `${seatInfo}${owner ? `<form id="personForm">
  <label>Name<input name="name" required maxlength="120" value="${esc(person.name)}"></label>
  <div class="form-row">
   <label>Rank<select name="rank">${ranks.map(rank => `<option ${person.rank === rank ? 'selected' : ''}>${rank}</option>`).join('')}</select></label>
   <label>Flight<select name="flight">${['', '1', '2', '3', '4', 'HQ'].map(flight => `<option value="${flight}" ${person.flight === flight ? 'selected' : ''}>${flight || 'Unassigned'}</option>`).join('')}</select></label>
   <label>Required area<select name="area">${areaOptions(person.area)}</select></label>
  </div>
  <label>Dietary / serving note<input name="allergy" maxlength="500" value="${esc(person.allergy)}"></label>
  <label>Organiser note<textarea name="note" maxlength="2000">${esc(person.note)}</textarea></label>
  <fieldset class="separation-picker">
   <legend>Keep separate from</legend>
   <p class="muted">Auto placement tries to mix flights. Named separations take priority.</p>
   <div id="separation-selected"></div>
   <label>Find a guest to keep apart<input id="separation-search" type="search" autocomplete="off" placeholder="Type a name"></label>
   <div id="separation-results"></div>
  </fieldset>
  ${seat ? `<label><input type="checkbox" name="seatLocked" ${seat.locked ? 'checked' : ''}> Lock to seat ${esc(seat.id)}</label>` : ''}
  <button class="primary">Save guest</button>
  ${id && !seat?.locked && !fixedCentre ? `<button type="button" id="choose">Move guest</button>
   ${seat ? '<button type="button" id="unseat">Unseat</button>' : ''}
   <button type="button" id="delete">Remove guest</button>` : ''}
 </form>` : `<p>${esc(zoneLabels[person.area])} seating · ${esc(person.flight ? person.flight + ' Flight' : 'HQ / guest')}</p>
 <p>Dietary: ${esc(person.allergy || 'None recorded')}</p><p>${esc(person.note)}</p>`}
 <h3>Review notes</h3>
 ${comments.filter(comment => comment.person === person.id).map(commentMarkup).join('') || '<p class="muted">No review notes yet.</p>'}
 ${id ? '<form id="personNote"><textarea name="body" required maxlength="2000" placeholder="Add your observation…" aria-label="Guest note"></textarea><button>Add note</button></form>' : ''}`);

 if (owner) {
  bindSeparationPicker(person.id, separation);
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
   const value = {...person, ...Object.fromEntries(data), avoid:[...separation]};
   if (fixedCentre && value.area !== 'top') return toast('Change the centre pair in Table layout first.');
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
   $('.chair-toolbar')?.scrollIntoView({block:'nearest'});
  };
  if ($('#unseat')) $('#unseat').onclick = () => placeGuest(id, null);
  if ($('#delete')) $('#delete').onclick = () => {
   if (!confirm(`Remove ${person.name}?`)) return;
   const next = move(plan, id, null);
   if (next === plan) return toast('Unlock the seat before removing its guest.');
   next.people = next.people.filter(guest => guest.id !== id).map(guest => ({...guest,
    avoid:(guest.avoid || []).filter(other => other !== id)}));
   if (selected === id) selected = '';
   update(next);
  };
 }
 if (id) $('#personNote').onsubmit = event => {
  event.preventDefault();
  addNote(id, new FormData(event.target).get('body'));
 };
}
function bindSeparationPicker(personId, selectedGuests) {
 const search = $('#separation-search');
 const selected = $('#separation-selected');
 const results = $('#separation-results');
 const guests = plan.people.filter(person => person.id !== personId)
  .sort((first, second) => first.name.localeCompare(second.name, 'en-GB'));
 function addGuest(id) {
  selectedGuests.add(id);
  search.value = '';
  refresh();
  search.focus();
 }
 function refresh() {
  selected.innerHTML = guests.filter(person => selectedGuests.has(person.id)).map(person =>
   `<button type="button" data-separation-remove="${esc(person.id)}" aria-label="Remove ${esc(personLabel(person))}">${esc(personLabel(person))} ×</button>`).join('');
  const query = rosterNameKey(search.value);
  const matches = query ? guests.filter(person => !selectedGuests.has(person.id) &&
   query.split(' ').every(term => rosterNameKey(personLabel(person)).includes(term))).slice(0, 8) : [];
  results.innerHTML = matches.map(person =>
   `<button type="button" data-separation-add="${esc(person.id)}">Add ${esc(personLabel(person))}</button>`).join('')
   || (query ? '<p class="muted">No matching guests.</p>' : '');
  selected.querySelectorAll('button').forEach(button => {
   button.onclick = () => {
    selectedGuests.delete(button.dataset.separationRemove);
    refresh();
    search.focus();
   };
  });
  results.querySelectorAll('button').forEach(button => {
   button.onclick = () => addGuest(button.dataset.separationAdd);
  });
 }
 search.oninput = refresh;
 search.onkeydown = event => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  const matches = results.querySelectorAll('button');
  if (matches.length === 1) addGuest(matches[0].dataset.separationAdd);
  else matches[0]?.focus();
 };
 refresh();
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
 const centreOptions = selectedId => '<option value="">No fixed guest</option>' +
  plan.people.filter(person => person.area === 'top').map(person =>
   `<option value="${esc(person.id)}" ${selectedId === person.id ? 'selected' : ''}>${esc(personLabel(person))}</option>`).join('');
 dialog('Table layout', `<form id="layoutForm">
  <label>Dinner title<input name="title" required maxlength="120" value="${esc(plan.title)}"></label>
  <div class="form-row">
   <label>Top-table chairs<input name="top" type="number" min="1" max="10" value="${plan.seats.filter(seat => seat.side === 'top').length}"></label>
   <label>Available double tables<input name="doubles" type="number" min="0" max="40" placeholder="No limit" value="${esc(plan.doubleLimit ?? '')}"></label>
  </div>
  <p class="muted">The tables join in a trident. Each double has room for two chairs per side and each square has room for one per side. Chairs at the tips are optional.</p>
  <div class="form-row">
   <label>Centre left<select name="centreLeft">${centreOptions(plan.centreGuests?.[0])}</select></label>
   <label>Centre right<select name="centreRight">${centreOptions(plan.centreGuests?.[1])}</select></label>
  </div>
  ${[1, 2, 3].map(number => {
   const seats = plan.seats.filter(seat => seat.table === `Prong ${number}`);
   const endZone = seats.find(seat => seat.side === 'end')?.zone ?? '';
   return `<div class="form-row">
    <label>Prong ${number} chairs<input name="p${number}" type="number" min="0" max="41" value="${seats.length}"></label>
    <label>Prong ${number} last chair<select name="end${number}">
     <option value="" ${!endZone ? 'selected' : ''}>No end chair</option>
     <option value="main" ${endZone === 'main' ? 'selected' : ''}>Regular chair</option>
     <option value="service" ${endZone === 'service' ? 'selected' : ''}>Allergies</option>
     ${endZone === 'top' ? '<option value="top" selected>Top table</option>' : ''}
    </select></label>
   </div>`;
  }).join('')}
  <label><input name="opposite" type="checkbox" ${plan.avoidOpposite ? 'checked' : ''}> Include opposite chairs in proximity rules</label>
  <button class="primary">Apply layout</button>
 </form>`);
 $('#layoutForm').onsubmit = event => {
  event.preventDefault();
  const data = new FormData(event.target);
  const counts = [1, 2, 3].map(number => Number(data.get(`p${number}`)));
  const endSeats = [1, 2, 3].map(number => data.get(`end${number}`));
  const centreGuests = [data.get('centreLeft'), data.get('centreRight')].filter(Boolean);
  const doubleLimit = data.get('doubles') === '' ? null : Number(data.get('doubles'));
  try {
   const next = reconfigureSeats({...plan, centreGuests}, counts, Number(data.get('top')), endSeats,
    candidate => fitFurniture(candidate, doubleLimit));
   const unseated = Object.keys(plan.assignments).length - Object.keys(next.assignments).length;
   if (unseated && !confirm(`This change removes chairs for ${unseated} guests. Apply anyway?`)) return;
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
function autoPlace() {
 if (!plan.people.length) return toast('Add guests first.');
 proposal('Automatic placement', optimise(plan));
}

function proposal(title, candidate) {
 const people = new Map(plan.people.map(person => [person.id, person.name]));
 const changed = candidate.seats.filter(seat => candidate.assignments[seat.id] !== plan.assignments[seat.id]);
 const changes = changed.map(seat => `<li>${esc(seat.table)} · ${esc(seat.id)} ${esc(people.get(plan.assignments[seat.id]) || 'Empty')}
  → ${esc(people.get(candidate.assignments[seat.id]) || 'Empty')}</li>`).join('');
 dialog(title, `
  <p>${issues(plan).length} current issues → ${issues(candidate).length} proposed issues.</p>
  ${changes ? `<details><summary>Review ${changed.length} chair changes</summary><ul>${changes}</ul></details>` : ''}
  <p class="muted">Named separations come first. The planner also respects seating areas and tries to mix flights.</p>
  <button id="accept" class="primary">Accept placement</button><button id="reject">Reject</button>`);
 $('#accept').onclick = () => update(candidate);
 $('#reject').onclick = () => {
  rejected = JSON.stringify(plan);
  $('#dialog').close();
 };
}

function suggest() {
 if (rejected === JSON.stringify(plan)) return toast('Suggestion rejected. Make a change to check again.');
 suggestion = recommendation(plan);
 if (!suggestion) return toast('No improving single move found. Try auto place for a wider search.');
 proposal('Suggested seating change', suggestion.plan);
}

async function share(){return accessMenu({rpc,dialog,toast,esc,demo,dirty});}
function guide(){dialog('NCO quick guide','<ol><li>Enter your name and the code Jack gave you, or open the permanent review link and enter your name. Codes are single-use and timed; permanent links have no expiry.</li><li>Click a guest to see their area, dietary requirements and notes.</li><li>Add observations under that guest, or use General issues for wider questions. Your name and time appear on each note.</li><li>The organiser controls seating. Red cards indicate a seating rule to resolve.</li><li>A timed session closes when its duration ends. Ask Jack for a new code if needed. Permanent links continue to work unless Jack revokes them.</li></ol>');}
function layoutGraphic(room, named = false) {
 const people = named ? new Map(room.people.map(person => [person.id, person])) : null;
 const chairs = room.seats.map(seat => {
  const person = people?.get(room.assignments[seat.id]);
  const label = person ? personLabel(person) : 'Empty';
  const words = label.split(' ');
  const lines = words.reduce((lines, word) => {
   const last = lines.at(-1);
   if (last && (last + ' ' + word).length <= 12) lines[lines.length - 1] = last + ' ' + word;
   else lines.push(word);
   return lines;
  }, []);
  return `<g transform="translate(${Number(seat.x)},${Number(seat.y)})">
   <rect width="${chairWidth}" height="${chairHeight}" rx="7" fill="white" stroke="#8299a6"/>
   ${named ? lines.slice(0, 3).map((line, index) => `<text x="${chairWidth / 2}" y="${18 + 12 * index}" text-anchor="middle" font-size="11">${esc(line)}</text>`).join('') : ''}
  </g>`;
 }).join('');
 return `<svg class="layout-graphic" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${roomWidth} ${roomHeight(room)}"
  role="img" aria-label="${named ? 'Seating plan' : 'Table and chair layout without names'}" font-family="Arial, sans-serif" font-size="14" fill="#233d4c">
  ${drawTables(room, !named)}
  ${chairs}
 </svg>`;
}

function openRoomPreview() {
 const room = joinedRoom(plan);
 const preview = document.createElement('dialog');
 preview.id = 'room-preview';
 preview.setAttribute('aria-labelledby', 'room-preview-title');
 preview.innerHTML = `<section class="layout-presentation">
  <div class="layout-preview-header"><div><h2 id="room-preview-title">Table layout</h2>
   <p class="muted">${esc(furnitureCounts(room.tables))} · ${room.seats.length} chairs</p></div>
   <div class="actions"><button id="room-fullscreen">Full screen</button>
    <button id="room-print" class="primary">Print layout</button>
    <button id="room-close">Close</button></div>
  </div>
  <div class="layout-preview-map">${layoutGraphic(room)}</div>
 </section>`;
 document.body.append(preview);
 const surface = preview.firstElementChild;
 const updateFullscreen = () => {
  if (!preview.isConnected) return;
  preview.querySelector('#room-fullscreen').textContent = document.fullscreenElement === surface ? 'Exit full screen' : 'Full screen';
 };
 $('#room-fullscreen').hidden = !document.fullscreenEnabled || !surface.requestFullscreen;
 $('#room-fullscreen').onclick = async () => {
  try {
   if (document.fullscreenElement === surface) await document.exitFullscreen();
   else await surface.requestFullscreen();
  } catch {
   // The preview already fills the viewport when fullscreen is unavailable.
   $('#room-fullscreen').hidden = true;
  }
 };
 $('#room-print').onclick = async () => {
  if (document.fullscreenElement === surface) await document.exitFullscreen();
  printView(false, true);
 };
 $('#room-close').onclick = () => preview.close();
 document.addEventListener('fullscreenchange', updateFullscreen);
 preview.addEventListener('close', () => {
  document.removeEventListener('fullscreenchange', updateFullscreen);
  preview.remove();
  $('#private-layout')?.focus();
 }, {once:true});
 preview.showModal();
}

function printView(cards, layoutOnly = false) {
 $('#printout')?.remove();
 const section = document.createElement('section');
 section.id = 'printout';
 const room = joinedRoom(plan);
 if (cards) {
  const top = room.seats.filter(seat => seat.side === 'top').sort((a, b) => a.index - b.index);
  const prongs = room.seats.filter(seat => seat.side !== 'top');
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
  const title = layoutOnly ? 'Table layout' : plan.title;
  const summary = layoutOnly ? `${furnitureCounts(room.tables)} · ${room.seats.length} chairs` :
   `${Object.keys(plan.assignments).length} seated`;
  section.innerHTML = `<h1>${esc(title)}</h1><p>${esc(summary)}</p>${layoutGraphic(room, !layoutOnly)}`;
 }
 document.body.append(section);
 window.print();
}
window.addEventListener('afterprint', () => $('#printout')?.remove());

function nameCardFace(person, orientation) {
 return `<div class="card-face ${orientation}">
  <span class="card-ornament" aria-hidden="true">✦ ❄ ✦</span>
  <strong class="rank-${esc(person.rank)}">${esc(`${person.rank} ${person.name}`)}</strong>
 </div>`;
}
function tick(){if(!expiry||demo)return;const seconds=Math.ceil((new Date(expiry)-Date.now())/1000);if(seconds<=0){clear();login();toast('Your review session has ended. Ask Jack for a new code.');return;}if($('#timer'))$('#timer').textContent=`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')} remaining`;}
setInterval(tick, 1000);
setInterval(async () => {
 if (!role || demo || dirty || busy || $('#dialog')?.open || movingTopSeats || $('#room-preview')?.open) return;
 const session = reviewSession;
 const canRefresh = () => session === reviewSession && !demo && !dirty && !busy && !$('#dialog')?.open && !movingTopSeats && !$('#room-preview')?.open;
 try {
  const data = await rpc('read');
  if (!canRefresh()) return;
  plan = joinedRoom(data.plan);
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
