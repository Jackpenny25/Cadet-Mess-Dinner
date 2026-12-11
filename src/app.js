import {accessMenu} from './access-menu.js';
import {blank, compactPlacement, guestSeat, issues, move, moveToOpenPosition, parseRoster, rankCorrections,
 ranks, recommendation, reconfigureSeats, reservedCentreSeat, rosterNameKey, setCentreGuests, swapTopSeats, zoneLabels} from './planner.js';
import {chairHeight, chairWidth, fitFurniture, fitTopTable, furnitureCounts, joinedRoom, openProngPositions, prongs, roomWidth, tridentDrawing} from './furniture.js';
import {config} from './config.js';
const organiserName = 'FS Penny';
const organiserAccount = 'Jack';
const squadronNumber = '2427';
const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let plan=blank(),version=0,role='',comments=[],invites=[],selected='',paint='',demo=false,dirty=false,busy=false,expiry=null,suggestion=null,rejected='',reviewLink=sessionStorage.getItem('dinner:reviewLink')||'',reviewName=sessionStorage.getItem('dinner:reviewName')||'';
let reviewSession=sessionStorage.getItem('dinner:reviewSession')||'',suggestTimer;
let movingTopSeats = false, firstTopSeat = '';
let savedPlan = plan, saveTimer, savePromise, unconfirmedSave, saveError = '', sessionEpoch = 0;
const undoHistory = [];
const smallScreen = matchMedia('(max-width: 700px)');
const roomResize = new ResizeObserver(([entry]) => positionRoom(entry.target));
let mapView, focusTable = 'Top table', guestsExpanded, issuesExpanded = false;
smallScreen.addEventListener('change', () => { if (role && !$('#dialog')?.open && !$('#room-preview')?.open) render(); });
const hash=new URLSearchParams(location.hash.slice(1));if(hash.has('link')){reviewLink=hash.get('link');reviewSession='';sessionStorage.setItem('dinner:reviewLink',reviewLink);sessionStorage.removeItem('dinner:reviewSession');history.replaceState(null,'',location.pathname+location.search);}
function toast(message){$('#toast').textContent=message;setTimeout(()=>$('#toast').textContent='',6000);}
async function api(path, body) {
 const response = await fetch(config.url + path, {
  method:'POST', headers:{apikey:config.key, 'Content-Type':'application/json'},
  body:JSON.stringify(body), cache:'no-store'
 });
 const data = await response.json();
 if (!response.ok || data.error) {
  const message = data.error || data.message || 'Request failed';
  throw Error(message === `Only ${organiserAccount} can change seating or access`
   ? `Only ${organiserName} can change seating or access` : message);
 }
 return data;
}
async function rpc(action,payload={}){return api('/rest/v1/rpc/dinner_api',{action,payload:{...payload,session:reviewSession,name:payload.name??reviewName}});}
function clear(){reviewSession='';sessionStorage.removeItem('dinner:reviewSession');plan=blank();resetPersistence();comments=[];role='';expiry=null;selected='';suggestion=null;movingTopSeats=false;firstTopSeat='';$('#printout')?.remove();$('#room-preview')?.close();render();}
function login() {
 $('#app').innerHTML = `<main class="welcome">
  <div class="welcome-identity">
   <span class="unit-mark">${squadronNumber}</span>
   <h1>Cadet Mess Dinner</h1>
   <p>Seating planner</p>
   <div class="welcome-plan" aria-hidden="true"><span></span><span></span><span></span></div>
  </div>
  <div class="welcome-access">
   <h2>${reviewLink ? 'Permanent review link' : 'Reviewer access'}</h2>
   <form id="reviewLogin">
    <label>Your name<input name="name" required minlength="2" maxlength="100" autocomplete="name"></label>
    ${reviewLink ? '' : '<label>Your access code<input name="code" required minlength="4" maxlength="64" autocomplete="off"></label>'}
    <p class="muted">${reviewLink ? 'Your name appears on any notes you add.' : 'Your code is single-use. The timer starts when you enter the plan.'}</p>
    <button class="primary">Open seating plan</button>
   </form>
   <details class="owner-access"><summary>Organiser sign-in</summary>
    <form id="ownerLogin">
     <label>Username<input name="username" required autocomplete="username"></label>
     <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
     <button class="primary">Sign in as organiser</button>
    </form>
   </details>
   <button id="demo" class="demo-link">Explore demonstration</button>
  </div>
 </main>`;
 $('#demo').onclick = () => {
  demo = true;
  role = 'owner';
  plan = fitFurniture(blank());
  resetPersistence();
  render();
 };
 async function enter(event, owner) {
  event.preventDefault();
  const form = new FormData(event.target);
  const button = event.target.querySelector('button');
  button.disabled = true;
  const username = String(form.get('username') ?? '').trim();
  const payload = owner ? {username, password:form.get('password')} :
   {name:form.get('name'), code:form.get('code'), link:reviewLink};
  try {
   const data = await rpc(owner ? 'owner_login' : reviewLink ? 'link_login' : 'code_login', payload);
   reviewSession = data.session;
   reviewName = data.name;
   sessionStorage.setItem('dinner:reviewSession', reviewSession);
   sessionStorage.setItem('dinner:reviewName', reviewName);
   await load();
   if (role === 'reviewer') guide();
  } catch (error) {
   toast(error.message);
   button.disabled = false;
  }
 }
 $('#reviewLogin').onsubmit = event => enter(event, false);
 $('#ownerLogin').onsubmit = event => enter(event, true);
}
function loadRoom({provisionalAllergySeats, ...room}) {
 return joinedRoom(room);
}
async function load(){try{if(!reviewSession)return login();const data=await rpc('read');plan=loadRoom(data.plan);version=data.version;role=data.role;comments=data.comments||[];expiry=data.expires;resetPersistence();render();}catch(e){clear();login();toast(e.message);}}
function resetPersistence() {
 clearTimeout(saveTimer);
 sessionEpoch++;
 savedPlan = plan;
 savePromise = undefined;
 unconfirmedSave = undefined;
 undoHistory.length = 0;
 busy = false;
 dirty = false;
 saveError = '';
}

function update(next, {remember = true} = {}) {
 if (next === plan) return;
 if (remember) {
  undoHistory.push(plan);
  if (undoHistory.length > 20) undoHistory.shift();
 }
 plan = next;
 dirty = plan !== savedPlan || Boolean(unconfirmedSave);
 rejected = '';
 suggestion = null;
 render();
 scheduleSave();
 clearTimeout(suggestTimer);
 suggestTimer = setTimeout(() => {
  if (role === 'owner' && issues(plan).length) {
   suggestion = recommendation(plan);
   if (suggestion) toast('A seating improvement is available. Select Suggest a move to review it.');
  }
 }, 500);
}

function undo() {
 const previous = undoHistory.pop();
 if (previous) update(previous, {remember:false});
}

function scheduleSave() {
 clearTimeout(saveTimer);
 if (role === 'owner' && !demo && dirty && !busy && !saveError) {
  saveTimer = setTimeout(save, 650);
 }
}

function updateSaveStatus() {
 const status = $('#save-status');
 if (!status) return;
 status.textContent = demo ? 'Changes stay in this demo' : busy ? 'Saving…' :
  saveError ? saveError : dirty ? 'Waiting to save…' : 'Saved';
 $('#retry-save').hidden = !saveError || busy;
}

function personLabel(p){return `${p.rank==='Cdt'?'':p.rank+' '}${p.name}`;}
const notesIcon = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 2.5h6.2l3 3v8H3.5zM9.5 2.8v3h2.9M5.7 8h4.9m-4.9 2.4h4.9"/></svg>';
const lockIcon = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.2"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2M8 9.8v1"/></svg>';

function guestInfoLabels(owner) {
 const reviewNotes = new Set(comments.filter(comment => comment.person && comment.body?.trim()).map(comment => comment.person));
 const separated = new Set(owner ? plan.people.flatMap(person => person.avoid?.length ? [person.id, ...person.avoid] : []) : []);
 return new Map(plan.people.map(person => {
  const details = [];
  if (person.note?.trim()) details.push('Organiser note');
  if (reviewNotes.has(person.id)) details.push('Review notes');
  if (person.area === 'service' || person.allergy?.trim()) details.push('Dietary details');
  if (separated.has(person.id)) details.push('Seating restrictions');
  return [person.id, details.join(' · ')];
 }));
}

function guestName(person, info) {
 return `<span class="guest-name"><strong class="rank-${esc(person.rank)}">${esc(personLabel(person))}</strong>
  ${info ? `<span class="guest-note-mark" title="${esc(info)}" aria-hidden="true">${notesIcon}</span>` : ''}</span>`;
}

function flightLabel(flight) {
 return /^[1-4]$/.test(flight) ? `${flight} Flight` : flight === 'HQ' ? 'HQ' : '';
}

function seatMarkup(seat, person, flagged, owner, info) {
 const fixedCentre = reservedCentreSeat(plan, seat.id);
 const locked = seat.locked || fixedCentre;
 const active = movingTopSeats ? firstTopSeat === seat.id : Boolean(person && person.id === selected);
 const label = person ? personLabel(person) : `Empty chair ${seat.id}`;
 const lockLabel = owner && locked ? fixedCentre ? 'Fixed centre seat' : 'Locked seat' : '';
 const flight = flightLabel(person?.flight);
 const accessibleLabel = [label, flight, info, lockLabel].filter(Boolean).join(' · ');
 const rail = flight && person.flight !== 'HQ' ? `<span class="flight-rail f${esc(person.flight)}" aria-hidden="true"></span>` : '';
 return `<button class="seat ${seat.zone === 'service' ? 'allergy-seat' : ''}
  ${person ? 'occupied' : 'empty-seat'} ${flagged ? 'invalid' : ''} ${active ? 'selected' : ''}${lockLabel ? ' fixed-chair' : ''}"
  id="seat-${esc(seat.id)}" data-seat="${esc(seat.id)}" aria-label="${esc(accessibleLabel)}" title="${esc(accessibleLabel)}"
  ${person && owner && !locked && !movingTopSeats ? 'draggable="true"' : ''}>
  ${person ? `${rail}${guestName(person, info)}` : '<span>Empty</span>'}
  ${lockLabel ? `<span class="seat-lock" title="${lockLabel}" aria-hidden="true">${lockIcon}</span>` : ''}
 </button>`;
}

function roomHeight(room) {
 return Math.max(260, ...room.seats.map(seat => seat.y + 110), ...room.tables.map(table => table.y + table.height + 45));
}

function drawTables(room, {showTypes = false, showLabels = true} = {}) {
 const {outline, seams, labels} = tridentDrawing(room.tables);
 return `<g class="table-drawing">
  <path d="${outline}" fill="#e0e4df" stroke="#88968f"/>
  ${seams.map(([x1, y1, x2, y2]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#aeb9b2"/>`).join('')}
  ${showLabels ? labels.map(label => `<text x="${label.x}" y="${label.y}" text-anchor="middle" dominant-baseline="central"
   font-weight="600" font-size="${label.text === 'Top table' ? 17 : 13}">${esc(label.text)}</text>`).join('') : ''}
  ${showTypes ? room.tables.map(table => {
   const x = Number(table.x) + Number(table.width) / 2;
   const y = Number(table.y) + Number(table.height) * (table.id === 'head' ? .78 : .66);
   return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="12">
    ${table.type === 'double' ? 'Double' : 'Single'}</text>`;
  }).join('') : ''}
 </g>`;
}

function roomMarkup(room, chairMarkup, positions) {
 const height = roomHeight(room);
 const verticalScale = .8;
 const tables = new Map(room.tables.map(table => [table.id, table]));
 const topXs = room.seats.filter(seat => seat.side === 'top').map(seat => seat.x).sort((a, b) => a - b);
 const topWidth = Math.min(128, ...topXs.slice(1).map((x, index) => x - topXs[index] - 5));
 const {labels} = tridentDrawing(room.tables);
 return `<div class="map-scroll" tabindex="0" aria-label="Room map, scroll to see all tables">
  <div class="map room-map" style="height:${Math.ceil(height * verticalScale)}px">
   <svg class="room-tables" viewBox="0 0 ${roomWidth} ${height}" preserveAspectRatio="none" aria-hidden="true">${drawTables(room, {showLabels:false})}</svg>
   ${labels.map(label => `<span class="room-label" data-room-x="${label.x}" data-room-width="${label.text === 'Top table' ? 132 : 86}"
    style="top:${Math.round(label.y * verticalScale) - 11}px">${esc(label.text)}</span>`).join('')}
   ${positions.map(seat => {
    const table = tables.get(seat.unit);
    const left = seat.chair === 'left';
    const right = seat.chair === 'right';
    const x = left ? table.x - 4 : right ? table.x + table.width + 4 : seat.x + chairWidth / 2;
    const y = Math.round((seat.y + chairHeight / 2) * verticalScale);
    return `<div class="room-place" data-room-x="${x}" data-room-width="${seat.side === 'top' ? topWidth : 100}"
     data-anchor="${left ? 'left' : right ? 'right' : 'centre'}" style="top:${y - 30}px">${chairMarkup(seat)}</div>`;
   }).join('')}
  </div>
 </div>`;
}

function positionRoom(room) {
 const scale = room.clientWidth / roomWidth;
 for (const element of room.querySelectorAll('[data-room-x]')) {
  const x = Number(element.dataset.roomX) * scale;
  const width = Number(element.dataset.roomWidth) * scale;
  const offset = element.dataset.anchor === 'left' ? width : element.dataset.anchor === 'right' ? 0 : width / 2;
  element.style.left = `${Math.round(x - offset)}px`;
  element.style.width = `${Math.floor(width)}px`;
 }
}

function tableMarkup(room, chairMarkup, positions) {
 const groups = ['Top table', ...prongs].filter(group => positions.some(seat => seat.table === group));
 if (!groups.includes(focusTable)) focusTable = groups[0];
 const seats = positions.filter(seat => seat.table === focusTable);
 const units = [...new Set(room.tables.filter(table => seats.some(seat => seat.unit === table.id)).map(table => table.id))];
 return `<div class="tables-view">
  <label class="table-picker">Table<select id="table-picker">${groups.map(group =>
   `<option ${group === focusTable ? 'selected' : ''}>${group}</option>`).join('')}</select></label>
  ${units.map(unit => {
   const table = room.tables.find(table => table.id === unit);
   const chairs = seats.filter(seat => seat.unit === unit).sort((a, b) =>
    a.index - b.index || a.chair.localeCompare(b.chair));
   return `<section class="table-card">
    <h3>${unit === 'head' ? 'Top table' : `Table ${table.number}`}</h3>
    <div class="chair-list ${unit === 'head' ? 'head-chairs' : ''}">${chairs.map(seat => chairMarkup(seat)).join('')}</div>
   </section>`;
  }).join('')}
 </div>`;
}

function render() {
 roomResize.disconnect();
 if (!role) return login();
 const owner = role === 'owner';
 const warnings = issues(plan);
 const flagged = new Set(warnings.flatMap(warning => [warning.person, warning.other]).filter(Boolean));
 const people = new Map(plan.people.map(person => [person.id, person]));
 const infoById = guestInfoLabels(owner);
 if (!people.has(selected)) selected = '';
 const room = joinedRoom(plan);
 const open = owner && selected ? openProngPositions(room) : [];
 const openByKey = new Map(open.map(position => [position.key, position]));
 const positions = [...room.seats, ...open];
 const showRoom = mapView === 'room' || (!mapView && !smallScreen.matches);
 const mapScroll = $('.map-scroll');
 const mapOffset = [mapScroll?.scrollLeft || 0, mapScroll?.scrollTop || 0];
 const guestFilter = $('#search')?.value || '';
 const chairMarkup = seat => {
  if (seat.key) {
   const label = `Open position · ${seat.table} · ${seat.chair} side · row ${seat.prongRow + 1}`;
   return `<button class="seat open-position" data-open-position="${esc(seat.key)}" aria-label="${esc(label)}" title="${esc(label)}">+ Place</button>`;
  }
  const person = people.get(plan.assignments[seat.id]);
  return seatMarkup(seat, person, flagged.has(person?.id), owner, infoById.get(person?.id));
 };
 $('#app').innerHTML = `<header>
  <a class="brand" href="./"><span class="unit-mark">${squadronNumber}</span><span>Mess dinner</span></a>
  <div class="header-right"><span class="badge">${demo ? 'Demo' : owner ? 'Organiser' : 'NCO review'}</span>
   <span id="timer"></span><button id="help">Guide</button><button id="logout">Sign out</button>
  </div></header>
 <main class="studio">
  <div class="title-row">
   <div><h1>${esc(plan.title)}</h1><p class="muted">${Object.keys(plan.assignments).length} of ${plan.people.length} seated · ${plan.seats.length} chairs</p></div>
   <div class="actions">
    ${owner ? `<button id="undo" ${undoHistory.length ? '' : 'disabled'}>Undo</button>
     <button id="auto" class="primary">Auto place</button>` : ''}
    <button id="private-layout">Layout only</button>
    <details class="more-actions"><summary>More</summary><div class="more-menu">
     <button id="print">Print seating plan</button>
     ${owner ? '<button id="placards">Print name cards</button><button id="share">Manage access</button>' : ''}
    </div></details>
   </div>
  </div>
  <div class="status ${warnings.length ? 'attention' : 'good'}">
   <strong>${warnings.length ? `${warnings.length} seating issue${warnings.length === 1 ? '' : 's'}` : 'Seating checks clear'}</strong>
   ${owner ? '<span id="save-status" role="status"></span><button id="retry-save" hidden>Retry save</button>' : '<span></span>'}
   <button id="warnings" ${warnings.length ? '' : 'hidden'}>View issues</button>${owner ? '<button id="recommend">Suggest a move</button>' : ''}
  </div>
  <div class="workspace">
   <aside>
    <details class="panel sidebar-panel" id="guest-panel" ${(guestsExpanded ?? !smallScreen.matches) ? 'open' : ''}>
     <summary>Guests <span>${plan.people.length}</span></summary>
     <input id="search" aria-label="Search guests" placeholder="Find a guest…" value="${esc(guestFilter)}">
     ${owner ? '<div class="actions"><button id="add">Add guest</button><button id="import">Import CSV</button></div>' : ''}
     <div id="guests">${plan.people.map(person => {
      const info = infoById.get(person.id);
      const flight = flightLabel(person.flight);
      const label = [personLabel(person), flight, info].filter(Boolean).join(' · ');
      return `<button data-person="${esc(person.id)}" class="guest" aria-label="${esc(label)}"
       ${owner && !guestSeat(plan, person.id)?.locked && !plan.centreGuests?.includes(person.id) && !movingTopSeats ? 'draggable="true"' : ''}>
       <span class="flight-badge ${flight ? `f${esc(person.flight)}` : ''}" title="${esc(flight || 'Unassigned flight')}" aria-hidden="true">${esc(flight ? person.flight : '·')}</span>
       ${guestName(person, info)}</button>`;
     }).join('') || '<p class="empty">Add guests or import a roster.</p>'}</div>
    </details>
    <details class="panel sidebar-panel" id="general-panel" ${issuesExpanded ? 'open' : ''}>
     <summary>General issues <span id="general-note-count">${comments.filter(comment => !comment.person).length}</span></summary>
     ${commentList(comments.filter(comment => !comment.person), 'No issues raised yet.')}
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
      selected ? `<p class="muted">Choose a chair or an open position for ${esc(personLabel(people.get(selected)))}. <button id="cancel-placement">Cancel</button></p>` : ''}
    </div>` : ''}
    ${showRoom ? roomMarkup(room, chairMarkup, positions) : tableMarkup(room, chairMarkup, positions)}
   </section>
  </div>
 </main><dialog id="dialog"></dialog>`;

 const interactiveRoom = $('.room-map');
 if (interactiveRoom) {
  positionRoom(interactiveRoom);
  roomResize.observe(interactiveRoom);
 }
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
  $('#undo').onclick = undo;
  $('#retry-save').onclick = save;
  updateSaveStatus();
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
 document.querySelectorAll('[data-open-position]').forEach(button => {
  button.onclick = () => {
   const position = openByKey.get(button.dataset.openPosition);
   try {
    const next = moveToOpenPosition(plan, selected, position);
    if (next === plan) return toast('This guest or position is unavailable.');
    selected = '';
    update(next);
   } catch (error) {
    toast(error.message);
   }
  };
 });
 $('#general').onsubmit = event => {
  event.preventDefault();
  addNote(null, new FormData(event.target).get('body'));
 };
 tick();
}

async function signOut() {
 const button = $('#logout');
 button.disabled = true;
 try {
  if (!demo && role === 'owner') {
   while (dirty || busy) {
    if (await save()) continue;
    if (!confirm('Changes could not be saved. Sign out and discard them?')) return;
    break;
   }
  }
  if (!demo) {
   try { await rpc('logout'); } catch { }
  }
  ['dinner:reviewSession', 'dinner:reviewName', 'dinner:reviewLink'].forEach(key => sessionStorage.removeItem(key));
  reviewLink = '';
  demo = false;
  clear();
 } finally {
  button.disabled = false;
 }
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

function commentList(notes, emptyText) {
 return `<div class="comment-list" data-empty-text="${esc(emptyText)}">
  ${notes.map(note => `<article class="comment"><strong>${esc(note.author)}</strong>
   <small>${esc(new Date(note.created).toLocaleString('en-GB'))}</small>
   <p>${esc(note.body)}</p>
   ${role === 'owner' && note.id ? `<button type="button" data-delete-note="${esc(note.id)}">Delete note</button>` : ''}</article>`).join('')
   || `<p class="muted">${esc(emptyText)}</p>`}
 </div>`;
}

async function deleteNote(button) {
 const note = comments.find(note => note.id === button.dataset.deleteNote);
 if (role !== 'owner' || !note || !confirm('Permanently delete this note?')) return;
 button.disabled = true;
 const epoch = sessionEpoch;
 try {
  if (!demo) await rpc('delete_note', {id:note.id});
  if (epoch !== sessionEpoch) return;
  comments = comments.filter(comment => comment.id !== note.id);
  const list = button.closest('.comment-list');
  if (list?.isConnected) {
   button.closest('.comment').remove();
   if (!list.querySelector('.comment')) list.innerHTML = `<p class="muted">${esc(list.dataset.emptyText)}</p>`;
  }
  $('#general-note-count').textContent = comments.filter(comment => !comment.person).length;
  const modal = $('#dialog');
  if (modal.open && !modal.dataset.notesChanged) {
   modal.dataset.notesChanged = 'true';
   modal.addEventListener('close', render, {once:true});
  } else if (!modal.open && (note.person || !list?.isConnected)) render();
  toast('Note deleted.');
 } catch (error) {
  if (epoch === sessionEpoch) toast(error.message);
 } finally {
  button.disabled = false;
 }
}

function dialog(title,body){const modal=$('#dialog');modal.innerHTML=`<div class="dialog-head"><h2>${esc(title)}</h2><button id="close" aria-label="Close">×</button></div>${body}`;$('#close').onclick=()=>modal.close();if(!modal.open)modal.showModal();else modal.scrollTop=0;}
function details(id) {
 const owner = role === 'owner';
 const person = plan.people.find(guest => guest.id === id)
  || {id:crypto.randomUUID(), name:'', rank:'Cdt', flight:'', area:'main', allergy:'', note:'', avoid:[]};
 const seat = id ? guestSeat(plan, id) : undefined;
 const fixedCentre = plan.centreGuests?.includes(id);
 const separation = new Set(person.avoid || []);
 const zone = zoneLabels[seat?.zone];
 const seatInfo = seat ? `<p class="muted">${esc(seat.table)} · ${esc(seat.id)} · ${esc(zone)}</p>` : '';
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
 ${commentList(comments.filter(comment => comment.person === person.id), 'No review notes yet.')}
 ${id ? '<form id="personNote"><textarea name="body" required maxlength="2000" placeholder="Add your observation…" aria-label="Guest note"></textarea><button>Add note</button></form>' : ''}`);

 if (owner) {
  bindGuestPicker('separation', plan.people.filter(guest => guest.id !== person.id), separation);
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
function bindGuestPicker(prefix, eligible, selectedGuests, {updateCount = () => {}} = {}) {
 const search = $(`#${prefix}-search`);
 const selected = $(`#${prefix}-selected`);
 const results = $(`#${prefix}-results`);
 const guests = [...eligible].sort((first, second) => first.name.localeCompare(second.name, 'en-GB'));
 function addGuest(id) {
  selectedGuests.add(id);
  search.value = '';
  refresh();
  search.focus();
 }
 function refresh() {
  updateCount(selectedGuests.size);
  selected.innerHTML = guests.filter(person => selectedGuests.has(person.id)).map(person =>
   `<button type="button" data-guest-remove="${esc(person.id)}" aria-label="Remove ${esc(personLabel(person))}">${esc(personLabel(person))} ×</button>`).join('');
  const query = rosterNameKey(search.value);
  const matches = query ? guests.filter(person => !selectedGuests.has(person.id) &&
   query.split(' ').every(term => rosterNameKey(personLabel(person)).includes(term))).slice(0, 8) : [];
  results.innerHTML = matches.map(person =>
   `<button type="button" data-guest-add="${esc(person.id)}">Add ${esc(personLabel(person))}</button>`).join('')
   || (query ? '<p class="muted">No matching guests.</p>' : '');
  selected.querySelectorAll('button').forEach(button => {
   button.onclick = () => {
    selectedGuests.delete(button.dataset.guestRemove);
    refresh();
    search.focus();
   };
  });
  results.querySelectorAll('button').forEach(button => {
   button.onclick = () => addGuest(button.dataset.guestAdd);
  });
 }
 search.oninput = refresh;
 search.onkeydown = event => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  const matches = results.querySelectorAll('button');
  if (matches.length === 1) addGuest(matches[0].dataset.guestAdd);
  else matches[0]?.focus();
 };
 refresh();
}

async function addNote(person, body) {
 if (!body.trim()) return;
 if (demo) {
  comments.push({id:crypto.randomUUID(), person, body, author:'Demo organiser', created:new Date().toISOString()});
  render();
  return;
 }
 const epoch = sessionEpoch;
 try {
  await rpc('note', {person, body});
  const data = await rpc('read');
  if (epoch !== sessionEpoch) return;
  comments = data.comments || [];
  render();
  toast('Note added.');
 } catch (error) {
  if (epoch === sessionEpoch) toast(error.message);
 }
}

function canonicalPlan(document) {
 return JSON.stringify(document, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
}

function save() {
 if (savePromise) return savePromise;
 if (demo || role !== 'owner' || !dirty) return Promise.resolve(true);
 clearTimeout(saveTimer);
 const epoch = sessionEpoch;
 busy = true;
 saveError = '';
 updateSaveStatus();
 savePromise = (async () => {
  try {
   if (unconfirmedSave) {
    const latest = await rpc('read');
    if (epoch !== sessionEpoch) return false;
    if (latest.version !== version) {
     if (latest.version !== version + 1 || canonicalPlan(latest.plan) !== canonicalPlan(unconfirmedSave)) {
      throw Error('The plan changed elsewhere. Reload before saving.');
     }
     version = latest.version;
     savedPlan = unconfirmedSave;
    }
    unconfirmedSave = undefined;
   }
   if (plan === savedPlan) return true;
   const snapshot = plan;
   unconfirmedSave = snapshot;
   const result = await rpc('save', {plan:snapshot, version});
   if (epoch !== sessionEpoch) return false;
   savedPlan = snapshot;
   version = result.version;
   unconfirmedSave = undefined;
   return true;
  } catch (error) {
   if (epoch === sessionEpoch) saveError = `Unsaved changes. ${error.message}`;
   return false;
  } finally {
   if (epoch === sessionEpoch) {
    busy = false;
    savePromise = undefined;
    dirty = plan !== savedPlan || Boolean(unconfirmedSave);
    updateSaveStatus();
    scheduleSave();
   }
  }
 })();
 return savePromise;
}

function editLayout() {
 const centreOptions = selectedId => '<option value="">No fixed guest</option>' +
  plan.people.filter(person => person.area === 'top').map(person =>
   `<option value="${esc(person.id)}" ${selectedId === person.id ? 'selected' : ''}>${esc(personLabel(person))}</option>`).join('');
 dialog('Table layout', `<form id="layoutForm">
  <label>Dinner title<input name="title" required maxlength="120" value="${esc(plan.title)}"></label>
  <div class="form-row">
   <label>Top-table chairs<input name="top" type="number" min="0" max="10" value="${plan.seats.filter(seat => seat.side === 'top').length}"></label>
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
   const top = Number(data.get('top'));
   if (!top && counts.every(count => !count)) throw Error('Keep at least one chair in the layout.');
   const currentRoom = joinedRoom(plan);
   const sameProngs = doubleLimit === (plan.doubleLimit ?? null) && prongs.every((name, index) => {
    const seats = plan.seats.filter(seat => seat.table === name);
    const tip = seats.find(seat => seat.side === 'end');
    return counts[index] === seats.length && endSeats[index] === (tip?.zone ?? '');
   });
   const next = reconfigureSeats({...plan, centreGuests}, counts, top, endSeats,
    candidate => sameProngs ? fitTopTable(candidate, currentRoom) : fitFurniture(candidate, doubleLimit));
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
 const eligible = plan.people.filter(person => !plan.centreGuests?.includes(person.id));
 const selectedGuests = new Set(eligible.filter(person => person.area === 'service').map(person => person.id));
 chooseAllergyGuests(eligible, selectedGuests);
}

function chooseAllergyGuests(eligible, selectedGuests) {
 dialog('Auto place · Allergy seating', `
  <form id="allergy-form">
   <p>Select the guests who need allergy seating in the prongs. You can preview with any number selected, or leave the selection empty.</p>
   <p id="allergy-count" role="status"></p>
   <div id="allergy-selected" class="guest-picker-selected"></div>
   <label>Find a guest<input id="allergy-search" type="search" autocomplete="off" placeholder="Type a name"></label>
   <div id="allergy-results" class="guest-picker-results"></div>
   <p id="allergy-error" role="alert"></p>
   <button class="primary">Preview placement</button>
  </form>`);
 bindGuestPicker('allergy', eligible, selectedGuests, {
  updateCount(count) {
   $('#allergy-count').textContent = `${count} ${count === 1 ? 'guest' : 'guests'} selected`;
  }
 });
 $('#allergy-form').onsubmit = event => {
  event.preventDefault();
  try {
   const candidate = compactPlacement(plan, [...selectedGuests],
    layout => fitFurniture(layout, layout.doubleLimit, {alignTips:true}));
   proposal('Automatic placement preview', candidate, () => chooseAllergyGuests(eligible, selectedGuests));
  } catch (error) {
   $('#allergy-error').textContent = error.message;
  }
 };
}

function proposal(title, candidate, goBack) {
 const people = new Map(plan.people.map(person => [person.id, person.name]));
 const changed = candidate.seats.filter(seat => candidate.assignments[seat.id] !== plan.assignments[seat.id]);
 const changes = changed.map(seat => `<li>${esc(seat.table)} · ${esc(seat.id)} ${esc(people.get(plan.assignments[seat.id]) || 'Empty')}
  → ${esc(people.get(candidate.assignments[seat.id]) || 'Empty')}</li>`).join('');
 const allergyChairs = candidate.seats.filter(seat => seat.zone === 'service');
 dialog(title, `
  ${goBack ? `<p>${Object.keys(candidate.assignments).length} seated · ${candidate.seats.length} chairs · ${allergyChairs.length} allergy places</p>
   <div class="proposal-map">${layoutGraphic(candidate, true, {showAllergies:true})}</div>` : ''}
  <p>${issues(plan).length} current issues → ${issues(candidate).length} proposed issues.</p>
  ${changes ? `<details><summary>Review ${changed.length} chair changes</summary><ul>${changes}</ul></details>` : ''}
  <p class="muted">Named separations come first. The planner also respects seating areas and tries to mix flights.</p>
  <div class="actions">
   <button id="accept" class="primary">Accept placement</button>
   ${goBack ? '<button id="back-to-allergies">Edit allergy selection</button>' : ''}
   <button id="reject">Reject</button>
  </div>`);
 $('#accept').onclick = () => update(candidate);
 if (goBack) $('#back-to-allergies').onclick = goBack;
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
function guide() {
 dialog('NCO quick guide', `<ol class="guide-steps">
  <li>Enter your name and the code ${organiserName} gave you. If you have a permanent review link, open it and enter your name.</li>
  <li>Tap a guest to read their details or leave a note. The note icon beside a name shows there are details to check.</li>
  <li>Use <strong>General issues</strong> for anything about the whole plan. Your name and the time appear on each note.</li>
  <li>${organiserName} manages seating. Highlighted chairs indicate a seating rule to resolve.</li>
  <li>Codes are single-use, and your timer starts when you open the plan. Ask ${organiserName} for a new code if it expires. Permanent links work until ${organiserName} revokes them.</li>
 </ol>`);
}
function layoutGraphic(room, named = false, {showAllergies = false} = {}) {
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
  const allergySeat = showAllergies && seat.zone === 'service';
  return `<g transform="translate(${Number(seat.x)},${Number(seat.y)})">
   <rect width="${chairWidth}" height="${chairHeight}" rx="7" fill="${allergySeat ? '#fff0d4' : 'white'}" stroke="${allergySeat ? '#aa7929' : '#8299a6'}"/>
   ${named ? lines.slice(0, 3).map((line, index) => `<text x="${chairWidth / 2}" y="${18 + 12 * index}" text-anchor="middle" font-size="11">${esc(line)}</text>`).join('') : ''}
  </g>`;
 }).join('');
 return `<svg class="layout-graphic" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${roomWidth} ${roomHeight(room)}"
  role="img" aria-label="${named ? 'Seating plan' : 'Table and chair layout without names'}" font-family="Arial, sans-serif" font-size="14" fill="#233d4c">
  ${drawTables(room, {showTypes:!named})}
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

const printSans = "'Source Sans 3', Arial, sans-serif";
const printSerif = "'Source Serif 4', Georgia, serif";

function printName(label, measure, {width, height, maxSize, family}) {
 const textWidth = text => measure.measureText(text).width;
 const lineHeight = 1.12;
 measure.font = `600 ${maxSize}px ${family}`;
 const singleSize = Math.min(maxSize, maxSize * width / textWidth(label));
 if (singleSize >= maxSize * .9) return {lines:[label], size:singleSize};

 const words = label.split(/\s+/);
 const breaks = [...label.matchAll(/\s+|-/g)].map(match => {
  const after = match.index + match[0].length;
  return [label.slice(0, match[0] === '-' ? after : match.index), label.slice(after)];
 }).filter(lines => lines.every(Boolean));
 for (let size = maxSize; size >= 8; size -= .5) {
  measure.font = `600 ${size}px ${family}`;
  if (textWidth(label) <= width) return {lines:[label], size};
  const splits = breaks.map(lines => ({lines, width:Math.max(...lines.map(textWidth))}))
   .filter(split => split.width <= width).sort((a, b) => a.width - b.width);
  if (splits.length && 2 * size * lineHeight <= height) return {lines:splits[0].lines, size};
  if (3 * size * lineHeight > height || words.some(word => textWidth(word) > width)) continue;
  const lines = [];
  for (const word of words) {
   const joined = lines.length ? `${lines.at(-1)} ${word}` : '';
   if (joined && textWidth(joined) <= width) lines[lines.length - 1] = joined;
   else lines.push(word);
  }
  if (lines.length * size * lineHeight <= height) return {lines, size};
 }

 const lines = [''];
 for (const char of label) {
  if (textWidth(lines.at(-1) + char) <= width) lines[lines.length - 1] += char;
  else lines.push(char);
 }
 return {lines, size:Math.min(8, height / (lines.length * lineHeight))};
}

function namedPrint(room) {
 const measure = document.createElement('canvas').getContext('2d');
 const people = new Map(room.people.map(person => [person.id, person]));
 const topCount = room.seats.filter(seat => seat.side === 'top').length;
 const topWidth = Math.min(100, 800 / Math.max(topCount, 1) - 6);
 const chairs = room.seats.map(seat => {
  const person = people.get(room.assignments[seat.id]);
  const label = person ? personLabel(person) : 'Empty';
  const width = seat.side === 'top' ? topWidth : 100;
  const {lines, size} = printName(label, measure, {
   width:width - 8, height:46, maxSize:20.5, family:printSans
  });
  const centre = chairHeight / 2;
  return `<g class="poster-chair" transform="translate(${seat.x + chairWidth / 2} ${seat.y})">
   <rect x="${-width / 2}" width="${width}" height="${chairHeight}" rx="5" fill="#fff" stroke="#a6aebb" stroke-width="1.15"/>
   <text text-anchor="middle" dominant-baseline="central" fill="#182a3c" font-family="${printSans}" font-size="${size}" font-weight="600" aria-label="${esc(label)}">${lines.map((line, index) =>
    `<tspan x="0" y="${centre + (index - (lines.length - 1) / 2) * size * 1.12}">${esc(line)}</tspan>`).join('')}</text>
  </g>`;
 }).join('');
 const {outline, seams} = tridentDrawing(room.tables);
 const joins = room.tables.filter(table => table.group !== 'Top table' && table.number === 1);
 const lines = [...seams, ...joins.map(table => [table.x, table.y, table.x + table.width, table.y])];
 const top = Math.min(...room.seats.map(seat => seat.y), ...room.tables.map(table => table.y));
 const bottom = Math.max(...room.seats.map(seat => seat.y + chairHeight), ...room.tables.map(table => table.y + table.height));
 const scale = Math.min(1.064, 1042 / (bottom - top));
 const title = room.title.toLocaleUpperCase('en-GB');
 measure.font = `600 21px ${printSans}`;
 const tracking = title.length > 32 ? 1.5 : 4.7;
 const titleWidth = measure.measureText(title).width;
 const titleSize = Math.min(21, (725 - tracking * title.length) / titleWidth * 21);
 return `<div class="named-poster">
  <img class="poster-frame" src="${new URL('./print-frame.webp', import.meta.url)}" alt="">
  <svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1527" viewBox="0 0 1080 1527"
   role="img" aria-labelledby="poster-title">
   <text x="540" y="126" text-anchor="middle" fill="#87364a" font-family="${printSans}"
    font-size="${titleSize}" font-weight="600" letter-spacing="${tracking}">${esc(title)}</text>
   <text id="poster-title" x="540" y="204" text-anchor="middle" fill="#223952" font-family="${printSerif}"
    font-size="70" font-weight="600">Seating Plan</text>
   <path d="M411 247h105m48 0h105M409 1415h103m56 0h103" stroke="#8c9ca9" stroke-width="1.3"/>
   <path d="M540 241.5l4.2 5.5-4.2 5.5-4.2-5.5ZM540 1410l4 5-4 5-4-5Z" fill="#87364a"/>
   <g class="poster-room" transform="translate(540 312) scale(${scale}) translate(${-roomWidth / 2} ${-top})">
    <path d="${outline}" fill="#e6ebf0" stroke="#526a7e" stroke-width="2.4" stroke-linejoin="round"/>
    <g class="poster-seams" stroke="#7e91a4" stroke-width="1.55">${lines.map(([x1, y1, x2, y2]) =>
     `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`).join('')}</g>
    ${chairs}
   </g>
  </svg>
 </div>`;
}

async function printView(cards, layoutOnly = false) {
 $('#printout')?.remove();
 const section = document.createElement('section');
 section.id = 'printout';
 document.body.append(section);
 if (!layoutOnly) {
  await Promise.allSettled([
   document.fonts.load(`600 21px ${printSans}`),
   document.fonts.load(`600 34px ${printSerif}`)
  ]);
  if (!section.isConnected) return;
 }
 const room = joinedRoom(plan);
 if (cards) {
  const top = room.seats.filter(seat => seat.side === 'top').sort((a, b) => a.index - b.index);
  const prongs = room.seats.filter(seat => seat.side !== 'top');
  const byId = new Map(plan.people.map(person => [person.id, person]));
  const seated = [...top, ...prongs].map(seat => byId.get(plan.assignments[seat.id])).filter(Boolean);
  if (!seated.length) {
   section.remove();
   return toast('Seat guests before printing name cards.');
  }
  section.className = 'cards';
  const measure = document.createElement('canvas').getContext('2d');
  const sheets = [];
  for (let start = 0; start < seated.length; start += 6) {
   const cards = seated.slice(start, start + 6).map(person => {
    const label = `${person.rank} ${person.name}`;
    const printLabel = printName(label, measure, {width:329, height:110, maxSize:34, family:printSerif});
    const face = nameCardFace(person.rank, printLabel);
    return `<article class="card">
     <div class="card-face upside" aria-hidden="true">${face}</div>
     <div class="card-face">${face}</div>
    </article>`;
   }).join('');
   sheets.push(`<div class="card-sheet">${cards}</div>`);
  }
  section.innerHTML = sheets.join('');
 } else if (layoutOnly) {
  const summary = `${furnitureCounts(room.tables)} · ${room.seats.length} chairs`;
  section.className = 'print-plan';
  section.innerHTML = `<div class="print-plan-heading">
   <span class="print-star" aria-hidden="true">✦</span>
   <div><h1>Table layout</h1><p>${esc(summary)}</p></div>
   <span class="print-star" aria-hidden="true">✦</span>
  </div><div class="print-plan-diagram">${layoutGraphic(room)}</div>`;
 } else {
  section.className = 'named-print';
  section.innerHTML = namedPrint(room);
 }
 const frame = section.querySelector('.poster-frame');
 if (frame) {
  try {
   await frame.decode();
  } catch {
   frame.remove();
  }
  if (!section.isConnected) return;
 }
 window.print();
}
window.addEventListener('afterprint', () => $('#printout')?.remove());

function nameCardFace(rank, {lines, size}) {
 return `<svg class="card-ornament" viewBox="0 0 48 14" aria-hidden="true">
  <path d="M24 1v12M18.8 4l10.4 6m-10.4 0l10.4-6" fill="none" stroke="#526a7e" stroke-width="1.3" stroke-linecap="round"/>
  <path d="m8 3 3 4-3 4-3-4Zm32 0 3 4-3 4-3-4Z" fill="#87364a"/>
 </svg>
 <strong class="rank-${esc(rank)}" style="font-size:${size}px">${lines.map(line => `<span>${esc(line)}</span>`).join('')}</strong>`;
}
function tick(){if(!expiry||demo)return;const seconds=Math.ceil((new Date(expiry)-Date.now())/1000);if(seconds<=0){clear();login();toast(`Your review session has ended. Ask ${organiserName} for a new code.`);return;}if($('#timer'))$('#timer').textContent=`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')} remaining`;}
setInterval(tick, 1000);
setInterval(async () => {
 const versionAtStart = version;
 const epoch = sessionEpoch;
 const canRefresh = () => Boolean(role) && !demo && !dirty && !busy && version === versionAtStart &&
  epoch === sessionEpoch && !$('#dialog')?.open && !movingTopSeats && !$('#room-preview')?.open;
 if (!canRefresh()) return;
 try {
  const data = await rpc('read');
  if (!canRefresh() || data.version < version) return;
  const nextComments = data.comments || [];
  const changed = data.version !== version || JSON.stringify(nextComments) !== JSON.stringify(comments);
  if (data.version !== version) {
   plan = loadRoom(data.plan);
   savedPlan = plan;
   version = data.version;
   undoHistory.length = 0;
  }
  comments = nextComments;
  expiry = data.expires;
  if (changed) render();
 } catch {
  if (!canRefresh()) return;
  clear();
  toast('Access ended or the connection could not be verified. Sign in to retry.');
 }
}, 20000);
window.addEventListener('beforeunload', event => {
 if (!demo && (dirty || busy)) {
  event.preventDefault();
  event.returnValue = '';
 }
});
$('#app').addEventListener('click', event => {
 const button = event.target.closest('[data-delete-note]');
 if (button) deleteNote(button);
});
if(reviewSession&&config.url)load();else login();
