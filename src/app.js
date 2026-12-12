import {cutStacks, walkingOrder} from './placards.js';
import {accessMenu} from './access-menu.js';
import {blank, autoPlacement, acrossAisle, neighbours, separationRules, guestSeat, issues, move, moveToOpenPosition, parseRoster, rankCorrections,
 ranks, recommendation, reconfigureSeats, reservedCentreSeat, rosterNameKey, placeChair, removeChair, setServiceSeat, swapTopSeats, zoneLabels} from './planner.js';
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
let mapView = 'room', enlarged = false, focusTable = 'Top table', guestsExpanded = false, inspected = '', colourFlights = true, editingRoom = false;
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
function clear(){mapView='room';enlarged=false;inspected="";guestsExpanded=false;editingRoom=false;paint="";demoVersions=[];reviewSession='';sessionStorage.removeItem('dinner:reviewSession');plan=blank();resetPersistence();comments=[];role='';expiry=null;selected='';suggestion=null;movingTopSeats=false;firstTopSeat='';$('#printout')?.remove();$('#room-preview')?.close();render();}
function login() {
 $('#app').innerHTML = `<main class="welcome">
  <div class="welcome-identity">
   <span class="unit-mark"><i class="roundel"></i>${squadronNumber}</span>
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
 if (next === plan || plan.finalised || role !== 'owner') return;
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
  if (role === 'owner' && !plan.finalised && issues(plan).length) {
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
 const separated = new Set(owner ? [...separationRules(plan)].flatMap(([id,others]) => others.size ? [id,...others] : []) : []);
 return new Map(plan.people.map(person => {
  const details = [];
  if (owner && person.note?.trim()) details.push('Organiser note');
  if (reviewNotes.has(person.id)) details.push('Review notes');
  if (person.area === 'service' || person.specialService || person.allergy?.trim()) details.push('Special service');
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
  id="seat-${esc(seat.id)}" data-side="${esc(seat.chair)}" data-seat="${esc(seat.id)}" aria-label="${esc(accessibleLabel)}" title="${esc(accessibleLabel)}"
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
 const height = Math.max(...positions.map(s => s.y + 66), ...room.tables.map(t => t.y+t.height+10));
 const verticalScale = .55;
 const tables = new Map(room.tables.map(table => [table.id, table]));
 const topXs = room.seats.filter(seat => seat.side === 'top').map(seat => seat.x).sort((a, b) => a - b);
 const topWidth = Math.min(128, ...topXs.slice(1).map((x, index) => x - topXs[index] - 5));
 const {labels} = tridentDrawing(room.tables);
 return `<div class="map-scroll" tabindex="0" aria-label="Room map, scroll to see all tables">
  <div class="map room-map ${enlarged ? 'enlarged' : 'fit-room'}" style="height:${Math.ceil(height * verticalScale)}px">
   <svg class="room-tables" viewBox="0 0 ${roomWidth} ${height}" preserveAspectRatio="none" aria-hidden="true">${drawTables(room, {showLabels:false})}</svg>
   ${labels.map(label => `<span class="room-label" data-room-x="${label.x}" data-room-width="${label.text === 'Top table' ? 132 : 86}"
    style="top:${Math.round(label.y * verticalScale) - 11}px">${esc(roomNames[label.text] || label.text)}</span>`).join('')}
   ${positions.map(seat => {
    const table = tables.get(seat.unit);
    const left = seat.chair === 'left';
    const right = seat.chair === 'right';
    const x = left ? table.x - 4 : right ? table.x + table.width + 4 : seat.x + chairWidth / 2;
    const y = Math.round((seat.y + chairHeight / 2) * verticalScale);
    return `<div class="room-place" data-room-x="${x}" data-room-width="${seat.side === 'top' ? topWidth : 100}"
     data-anchor="${left ? 'left' : right ? 'right' : 'centre'}" style="top:${y - 21}px">${chairMarkup(seat)}</div>`;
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
   `<option value="${group}" ${group === focusTable ? 'selected' : ''}>${roomNames[group]}</option>`).join('')}</select></label>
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

document.addEventListener('click', event => {
 for (const menu of document.querySelectorAll('.more-actions[open]')) {
  if (!menu.contains(event.target)) menu.open = false;
 }
 const matches = $('#matches');
 if (matches && !event.target.closest('.finder')) matches.hidden = true;
});

function render() {
 roomResize.disconnect();
 if (!role) return login();
 const owner = role === 'owner' && !plan.finalised;
 if (!owner) {
  selected = '';
  paint = '';
  movingTopSeats = false;
  editingRoom = false;
 }
 const warnings = issues(plan);
 const flagged = new Set(warnings.flatMap(warning => [warning.person, warning.other]).filter(Boolean));
 const people = new Map(plan.people.map(person => [person.id, person]));
 const infoById = guestInfoLabels(owner);
 if (!people.has(selected)) selected = '';
 const room = joinedRoom(plan);
 const editingChairs = owner && editingRoom && !movingTopSeats && !paint && !selected;
 const open = owner && (selected || editingChairs) ? openProngPositions(room) : [];
 const openByKey = new Map(open.map(position => [position.key, position]));
 const positions = [...room.seats, ...open];
 const showRoom = mapView === 'room';
 const mapScroll = $('.map-scroll');
 const mapOffset = [mapScroll?.scrollLeft || 0, mapScroll?.scrollTop || 0];
 const guestFilter = $('#search')?.value || '';
 const chairMarkup = seat => {
  if (seat.key) {
   const label = `Open position · ${locationLabel(seat)}`;
   return `<button class="seat open-position" data-side="${esc(seat.chair)}" data-open-position="${esc(seat.key)}" aria-label="${esc(label)}" title="${esc(label)}">${selected ? '+ Place' : seat.side === 'end' ? '+ Add tip' : '+ Add'}</button>`;
  }
  const person = people.get(plan.assignments[seat.id]);
  return seatMarkup(seat, person, flagged.has(person?.id), owner, infoById.get(person?.id));
 };
 const current = people.get(inspected);
 const activeCount = plan.people.filter(person => !person.absent).length;
 const reviewCount = comments.filter(note => !note.resolved).length;
 const canManage = role === 'owner';
 const toolsOpen = editingRoom || movingTopSeats || paint;
 const tools = owner && toolsOpen ? `<div class="chair-toolbar">
  <button id="layout">Table layout</button>
  <button id="move-seats" aria-pressed="${movingTopSeats}">Move top-table chairs</button>
  <label>Mark chairs<select id="paint"><option value="">Off</option>
   <option value="main" ${paint === 'main' ? 'selected' : ''}>Main area</option>
   <option value="service" ${paint === 'service' ? 'selected' : ''}>Allergies</option>
  </select></label>
  <button id="finish-layout">Done</button>
  ${editingChairs ? `<p class="muted"><strong>${open.length} free ${open.length === 1 ? 'position' : 'positions'}</strong> · Tap + Add for a chair. Tap a chair to move, remove or mark it for allergies. Use Table layout for more tables or top chairs.</p>` : ''}
  ${movingTopSeats ? '<p class="muted">Select two top-table chairs to swap their positions.</p>' : ''}
 </div>` : '';
 const directory = `<aside class="panel directory">
  <div class="row-head"><h2>Guests · ${plan.people.length}</h2><button data-dismiss aria-label="Close guests">×</button></div>
  ${owner ? '<div class="actions"><button id="add">Add guest</button><button id="import">Import CSV</button><button id="groups">Keep a group apart</button></div>' : ''}
  <div id="guests">${plan.people.map(person => {
   const info = infoById.get(person.id);
   return `<button data-person="${esc(person.id)}" class="guest"
    ${owner && !person.absent && !guestSeat(plan, person.id)?.locked && !plan.centreGuests?.includes(person.id) ? 'draggable="true"' : ''}>
    <span class="flight-badge f${esc(person.flight)}">${esc(person.flight || '·')}</span>
    ${guestName(person, info)}${person.absent ? '<small>Absent</small>' : guestSeat(plan,person.id) ? '' : '<small>Unseated</small>'}</button>`;
  }).join('') || '<p>Add guests or import a roster.</p>'}</div>
 </aside>`;
 const nearby = current ? nearbySeats(room, current.id) : [];
 const panel = current ? personPanel(current, nearby, people, owner) : guestsExpanded ? directory : '';
 const search = `<div class="finder"><input type="search" id="search" placeholder="Find a guest…" aria-label="Search guests" autocomplete="off" value="${esc(guestFilter)}"><div id="matches" hidden></div></div>`;
 $('#app').innerHTML = `<header>
  <button id="home" class="brand"><i class="roundel"></i>${squadronNumber} Mess Dinner</button>
  <nav><button id="directory">Guests</button><button id="review">Review${reviewCount ? ' · '+reviewCount : ''}</button></nav>
  ${search}
  <span class="badge">${demo ? 'Demo' : canManage ? 'Organiser' : 'NCO review'}</span><span id="timer"></span>
  <details class="more-actions"><summary aria-label="More">More</summary><div class="more-menu">
   <button id="flights">Flight mixing</button>
   <button id="setup">Room setup</button>
   <button id="private-layout">Layout only</button>
   ${canManage ? `<button id="history">Saved versions</button>
    <button id="finalise">${plan.finalised ? 'Reopen seating' : 'Finalise seating'}</button>
    <button id="share">Manage access</button>` : ''}
   <button id="help">Guide</button><button id="logout">Sign out</button>
  </div></details>
 </header>
 <main class="studio ${colourFlights ? 'coloured' : ''}">
  <div class="title-row">
   <h1>${esc(plan.title)}</h1>
   ${plan.finalised ? '<strong class="final-status">Finalised</strong>' : ''}
   <div class="actions">
    ${owner ? `<button id="undo" ${undoHistory.length ? '' : 'disabled'}>Undo</button>
     <button id="edit-room" aria-pressed="${Boolean(toolsOpen)}">Edit layout</button>` : ''}
    <details class="more-actions"><summary>Print</summary><div class="more-menu">
     <button id="print">Print seating plan</button>
     ${canManage ? '<button id="placards">Print name cards</button>' : ''}
    </div></details>
    ${owner ? '<button id="auto" class="primary">Auto place</button>' : ''}
   </div>
  </div>
  <div class="workspace ${panel ? 'with-panel' : ''}">
   <section class="map-panel" aria-label="Seating plan">
    ${tools}
    ${selected ? `<div class="chair-toolbar">Choose a chair or search for someone to swap with ${esc(personLabel(people.get(selected)))}. <button id="cancel-placement">Cancel</button></div>` : ''}
    <div class="orientation"><span>← Staff entrance</span>⚑ Battle flag
     <button id="view-mode">${showRoom ? 'Table view' : 'Room map'}</button></div>
    ${showRoom ? roomMarkup(room, chairMarkup, positions) : tableMarkup(room, chairMarkup, positions)}
    <div class="entrance">↓ Main entrance
     ${showRoom ? `<button id="zoom-room" aria-pressed="${enlarged}">${enlarged ? 'Fit room' : 'Zoom in'}</button>` : ''}
    </div>
    <div class="status ${warnings.length ? 'attention' : 'good'}">
     <strong>${Object.keys(plan.assignments).length} of ${activeCount} seated</strong>
     ${canManage ? '<span id="save-status" role="status"></span><button id="retry-save" hidden>Retry save</button>' : ''}
     <button id="warnings" ${warnings.length ? '' : 'hidden'}>${warnings.length} issues</button>
     ${owner ? '<button id="recommend">Suggest a move</button>' : ''}
     <button id="mix-summary" aria-label="Flight mixing overview">${['1','2','3','4'].map(f => `<span class="flight-badge f${f}">${f}</span>`).join('')}</button>
     <button id="colour">${colourFlights ? 'Hide' : 'Show'} flights</button>
    </div>
   </section>
   ${panel}
  </div>
 </main><dialog id="dialog"></dialog>`;
 for (const {seat, kind} of nearby) {
  document.getElementById('seat-'+seat.id)?.classList.add(kind);
 }
 if (current) document.getElementById('seat-'+guestSeat(plan,current.id)?.id)?.classList.add('focused');
 document.querySelectorAll('.more-menu button').forEach(button => button.addEventListener('click', () => {
  button.closest('details').open = false;
 }));
 $('#home').onclick = () => { inspected = ''; guestsExpanded = false; selected = ''; render(); };
 $('#directory').onclick = () => { inspected = ''; guestsExpanded = !guestsExpanded; render(); };
 $('#review').onclick = () => reviewCentre();
 $('#setup').onclick = roomSetup;
 $('#colour').onclick = () => { colourFlights = !colourFlights; render(); };
 $('#flights').onclick = flightOverview;
 $('#mix-summary').onclick = flightOverview;
 if (canManage) {
  $('#retry-save').onclick = save;
  updateSaveStatus();
  $('#share').onclick = share;
  $('#history').onclick = versions;
  $('#finalise').onclick = toggleFinal;
  $('#placards').onclick = () => cardOptions();
 }
 if (current) bindPanel(current, owner);
 if ($('[data-dismiss]')) $('[data-dismiss]').onclick = () => { inspected = ''; guestsExpanded = false; render(); };
 const interactiveRoom = $('.room-map');
 if (interactiveRoom) {
  positionRoom(interactiveRoom);
  roomResize.observe(interactiveRoom);
 }
 const scroll = $('.map-scroll');
 if (scroll) [scroll.scrollLeft, scroll.scrollTop] = mapOffset;
 if ($('#zoom-room')) $('#zoom-room').onclick = () => {
  enlarged = !enlarged;
  render();
  const map = $('.map-scroll');
  const guest = $('.room-map .focused') || $('.room-map .selected');
  const centre = guest ? guest.parentElement.offsetLeft + guest.offsetWidth/2 : map.scrollWidth/2;
  map.scrollLeft = centre - map.clientWidth/2;
  $('#zoom-room').focus({preventScroll:true});
 };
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
 $('#logout').onclick = signOut;
 $('#help').onclick = guide;
 $('#print').onclick = () => printView(false);
 $('#private-layout').onclick = openRoomPreview;
 $('#warnings').onclick = () => dialog('Seating checks', `<ul>${warnings.map(warning =>
  `<li>${esc(warning.text)}</li>`).join('') || '<li>All guests are seated and the rules are satisfied.</li>'}</ul>`);
 $('#search').oninput = filterGuests;
 $('#search').onkeydown = event => {
  if (event.key === 'Enter') $('#matches button')?.click();
  if (event.key === 'Escape') $('#matches').hidden = true;
 };
 if (guestFilter) filterGuests();
 if (owner) {
  $('#undo').onclick = undo;
  $('#auto').onclick = autoPlace;
  $('#edit-room').onclick = () => {
   editingRoom = !toolsOpen;
   if (editingRoom && !showRoom) focusTable = openProngPositions(room)[0]?.table || focusTable;
   inspected = '';
   guestsExpanded = false;
   paint = '';
   selected = '';
   firstTopSeat = '';
   movingTopSeats = false;
   render();
  };
  if ($('#add')) {
   $('#add').onclick = () => details();
   $('#import').onclick = importCSV;
   $('#groups').onclick = () => editGroups();
  }
  $('#recommend').onclick = suggest;
  if ($('#cancel-placement')) $('#cancel-placement').onclick = () => { selected = ''; render(); };
 }
 if (owner && toolsOpen) {
  $('#layout').onclick = editLayout;
  $('#finish-layout').onclick = () => $('#edit-room').click();
  $('#paint').onchange = event => {
   paint = event.target.value;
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
 }
 document.querySelectorAll('[data-person]').forEach(element => {
  element.onclick = () => inspectGuest(element.dataset.person);
  element.ondragstart = event => event.dataTransfer.setData('text/plain', element.dataset.person);
 });
 document.querySelectorAll('[data-seat]').forEach(element => {
  const seat = plan.seats.find(place => place.id === element.dataset.seat);
  const person = plan.assignments[seat.id];
  element.onclick = () => {
   if (owner && movingTopSeats) selectTopSeat(seat);
   else if (owner && paint) {
    if (seat.side === 'top') return toast('Choose a prong chair.');
    if (person) return editChair(seat);
    update(setServiceSeat(plan,seat.id,paint === 'service'));
   } else if (editingChairs) editChair(seat);
   else if (owner && selected && selected !== person) placeGuest(selected, seat.id);
   else if (person) inspectGuest(person);
   else if (owner) editChair(seat);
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
    if (editingChairs) return update(placeChair(plan,position));
    const next = moveToOpenPosition(plan, selected, position);
    if (next === plan) return toast('This guest or position is unavailable.');
    confirmMove(next, selected);
   } catch (error) {
    toast(error.message);
   }
  };
 });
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

const roomNames = {'Top table':'Top table', 'Prong 1':'Left prong', 'Prong 2':'Centre prong', 'Prong 3':'Right prong'};
function locationLabel(seat) {
 if (!seat) return 'Unseated';
 if (seat.side === 'top') return `Top table · Chair ${seat.index + 1}`;
 if (seat.side === 'end') return roomNames[seat.table] + ' · Tip';
 return `${roomNames[seat.table]} · ${seat.chair} side · Row ${seat.prongRow + 1} from flag`;
}

function nearbySeats(room, person) {
 const origin = guestSeat(room, person);
 if (!origin) return [];
 const nearby = [];
 for (const seat of room.seats) {
  if (seat.id === origin.id) continue;
  if (acrossAisle(origin,seat)) nearby.push({seat,kind:'aisle',label:'Across aisle'});
  else if (neighbours(origin,seat,false)) {
   const direction = seat.side === 'top' ? (seat.x < origin.x ? 'Left' : 'Right') :
    origin.side === 'end' ? seat.chair + ' side' : seat.y < origin.y ? 'towards flag' : 'towards door';
   nearby.push({seat,kind:'beside',label:'Beside · '+direction});
  } else if (neighbours(origin,seat)) nearby.push({seat,kind:'opposite',label:'Opposite'});
  else if (seat.unit === origin.unit) nearby.push({seat,kind:'same-unit',label:'Same table'});
 }
 return nearby;
}

function nearbyRows(origin, people) {
 if (!smallScreen.matches || !Number.isInteger(origin?.prongRow)) return '';
 const seats = plan.seats.filter(seat => seat.table === origin.table && Math.abs(seat.prongRow - origin.prongRow) <= 1);
 const rows = [...new Set(seats.map(seat => seat.prongRow))].sort((a,b) => a-b);
 const chair = seat => {
  if (!seat) return '<span></span>';
  const guest = people.get(plan.assignments[seat.id]);
  return `<button ${seat === origin ? 'aria-current="true"' : ''} ${guest ? `data-person="${esc(guest.id)}"` : 'disabled'}>
    ${guest ? esc(personLabel(guest)) : 'Empty'}</button>`;
 };
 const tip = seats.find(seat => seat.side === 'end');
 return `<div class="nearby-rows" aria-label="Rows from the battle flag">
  ${rows.map(row => {
   const side = name => seats.find(seat => seat.prongRow === row && seat.chair === name);
   return chair(side('left')) + `<span>${row+1}</span>` + chair(side('right'));
  }).join('')}
  ${tip ? `<div>Tip ${chair(tip)}</div>` : ''}
 </div>`;
}

function personPanel(person, nearby, people, owner) {
 const seat = guestSeat(plan,person.id);
 const fixed = plan.centreGuests?.includes(person.id);
 const links = items => items.map(({seat,kind,label}) => {
  const guest = people.get(plan.assignments[seat.id]);
  return `<button class="near-row ${kind}" ${guest ? `data-person="${esc(guest.id)}"` : 'disabled'}>
   <span>${esc(label)}</span>${guest ? esc(personLabel(guest)) : 'Empty'}</button>`;
 }).join('');
 const rows = nearbyRows(seat,people);
 const rest = nearby.filter(item => item.kind === 'same-unit');
 return `<aside class="panel person-panel">
  <div class="row-head"><h2>${esc(personLabel(person))}</h2><button data-dismiss aria-label="Close guest">×</button></div>
  <p class="muted">${esc(flightLabel(person.flight) || 'Guest')} · ${person.absent ? 'Absent' : esc(locationLabel(seat))}</p>
  ${person.area === 'service' || person.specialService || person.allergy?.trim() ? '<p class="service-marker">Special service</p>' : ''}
  ${seat ? `<h3>Nearby</h3>${rows}${links(nearby.filter(item => rows ? item.kind === 'aisle' : item.kind !== 'same-unit'))}
   ${rest.length ? `<details><summary>Whole table</summary>${links(rest)}</details>` : ''}` : ''}
  <div class="panel-actions">
   ${owner && !person.absent && !fixed && !seat?.locked ? '<button class="primary" id="start-move">Move or swap</button>' : ''}
   <button id="edit-person">${owner ? 'Edit guest & notes' : 'Guest & notes'}</button>
   ${owner && seat && seat.side !== 'top' ? '<button id="edit-chair">Edit chair & allergy seating</button>' : ''}
   ${owner && seat && !fixed ? `<button id="lock-guest">${seat.locked ? 'Unlock' : 'Lock'} seat</button>` : ''}
   ${owner && !fixed && !seat?.locked ? `<button id="attendance">${person.absent ? 'Mark attending' : 'Mark absent'}</button>` : ''}
   ${role === 'owner' ? '<button id="reprint">Reprint card</button>' : ''}
  </div>
  <h3>Review notes</h3>${commentList(comments.filter(note => note.person === person.id),'No review notes yet.')}
  <button id="note-guest">Add note</button>
 </aside>`;
}

function inspectGuest(id) {
 $('#search').value = '';
 $('#matches').hidden = true;
 const seat = guestSeat(plan,id);
 if (selected && selected !== id && seat) return placeGuest(selected,seat.id);
 inspected = id;
 editingRoom = false;
 movingTopSeats = false;
 paint = '';
 guestsExpanded = false;
 if (seat) focusTable = seat.table;
 render();
 const target = document.getElementById('seat-'+seat?.id);
 if (smallScreen.matches && $('.person-panel')) $('.person-panel').scrollIntoView({block:'start'});
 else target?.scrollIntoView({block:'nearest',inline:'nearest'});
}

function startMove(id) {
 editingRoom = false;
 selected = id;
 inspected = '';
 guestsExpanded = false;
 movingTopSeats = false;
 firstTopSeat = '';
 paint = '';
 render();
 $('.chair-toolbar')?.scrollIntoView({block:'nearest'});
}

function bindPanel(person,owner) {
 $('#edit-person').onclick = () => details(person.id);
 $('#note-guest').onclick = () => {
  details(person.id);
  $('#personNote textarea').focus();
 };
 if ($('#reprint')) $('#reprint').onclick = () => cardOptions(person.id);
 if (!owner) return;
 if ($('#start-move')) $('#start-move').onclick = () => startMove(person.id);
 if ($('#edit-chair')) $('#edit-chair').onclick = () => editChair(guestSeat(plan,person.id));
 if ($('#lock-guest')) $('#lock-guest').onclick = () => {
  const seat = guestSeat(plan,person.id);
  update({...plan,seats:plan.seats.map(place => place === seat ? {...place, locked:!place.locked} : place)});
 };
 if ($('#attendance')) $('#attendance').onclick = () => {
  const next = person.absent ? {...plan} : move(plan,person.id,null);
  next.people = plan.people.map(p => p.id === person.id ? {...p, absent:!person.absent} : p);
  update(next);
 };
}

function filterGuests() {
 const query = rosterNameKey($('#search').value);
 const matches = $('#matches');
 const guests = plan.people.filter(person => query.split(' ').every(word => rosterNameKey(personLabel(person)).includes(word)));
 matches.hidden = !query;
 matches.innerHTML = guests.slice(0,10).map(person => `<button data-result="${esc(person.id)}">${esc(personLabel(person))}
  <small>${person.absent ? 'Absent' : esc(locationLabel(guestSeat(plan,person.id)))}</small></button>`).join('') || '<p>No matching guests</p>';
 matches.querySelectorAll('button').forEach(button => button.onclick = () => inspectGuest(button.dataset.result));
 const ids = new Set(guests.map(person => person.id));
 document.querySelectorAll('.guest').forEach(guest => guest.hidden = !ids.has(guest.dataset.person));
}

function editChair(seat) {
 const occupant = plan.people.find(person => person.id === plan.assignments[seat.id]);
 const top = seat.side === 'top';
 const fixed = reservedCentreSeat(plan,seat.id);
 const available = top ? [] : openProngPositions(plan);
 const service = seat.zone === 'service';
 const enableService = paint ? paint === 'service' : !service || (occupant && occupant.area !== seat.zone);
 const heading = occupant ? personLabel(occupant) : 'Empty chair';
 dialog(heading,`
  <p>${esc(locationLabel(seat))} · ${esc(zoneLabels[seat.zone])}${seat.locked || fixed ? ' · Locked' : ''}</p>
  ${top ? '' : `<button id="set-service" class="primary">${enableService ? 'Make allergy seat' : 'Return to main seating'}</button>
   <p class="muted">Updates the chair${occupant ? ' and its guest' : ''} together. Dietary notes and chair locks stay in place.</p>`}
  ${available.length ? `<form id="relocate">
   <label>Move this chair${occupant ? ' and guest' : ''} to<select id="destination" required>
    <option value="">Choose a free position…</option>
    ${available.map((position,i) => `<option value="${i}">${esc(locationLabel(position))}</option>`).join('')}
   </select></label>
   <button>Move chair${seat.locked ? ' and keep lock' : ''}</button>
  </form>` : ''}
  <div class="actions chair-actions">
   ${occupant && !fixed && !seat.locked ? '<button id="move-occupant">Move or swap guest</button>' : ''}
   ${fixed ? '<p>Change the centre pair in Table layout first.</p>' :
    seat.locked ? '<button id="unlock-chair">Unlock chair</button>' : '<button id="remove-chair">Remove chair</button>'}
  </div><p id="chair-error" role="alert"></p>`);
 if ($('#set-service')) $('#set-service').onclick = () => update(setServiceSeat(plan,seat.id,enableService));
 if ($('#move-occupant')) $('#move-occupant').onclick = () => startMove(occupant.id);
 if ($('#unlock-chair')) $('#unlock-chair').onclick = () =>
  update({...plan,seats:plan.seats.map(item => item === seat ? {...item,locked:false} : item)});
 if ($('#relocate')) $('#relocate').onsubmit = event => {
  event.preventDefault();
  const destination = available[Number($('#destination').value)];
  if (seat.locked && !confirm(`Move this locked chair to ${locationLabel(destination)} and keep it locked there?`)) return;
  try {
   const next = placeChair(plan,destination,seat.id);
   focusTable = destination.table;
   if (occupant) confirmMove(next,occupant.id,() => editChair(seat));
   else update(next);
  } catch (error) { $('#chair-error').textContent = error.message; }
 };
 if ($('#remove-chair')) $('#remove-chair').onclick = () => {
  if (occupant && !confirm(`Remove this chair? ${heading} will stay on the guest list as unseated.`)) return;
  try {
   update(removeChair(plan,seat.id));
  } catch (error) { $('#chair-error').textContent = error.message; }
 };
}

function placeGuest(person, seatId) {
 const next = move(plan, person, seatId);
 if (next === plan) {
  if (plan.centreGuests?.includes(person) || reservedCentreSeat(plan, seatId)) return toast('Change the centre pair in Table layout first.');
  return toast('Unlock the chair before moving its guest.');
 }
 confirmMove(next,person);
}

function confirmMove(next,id,chooseAgain = () => startMove(id)) {
 const key = issue => JSON.stringify([issue.person,issue.other].sort());
 const before = new Set(issues(plan).filter(issue => issue.type === 'separation').map(key));
 const conflicts = issues(next).filter(issue => issue.type === 'separation' && !before.has(key(issue)));
 const apply = () => {
  selected = '';
  inspected = editingRoom ? '' : id;
  focusTable = guestSeat(next,id)?.table || focusTable;
  update(next);
  if (smallScreen.matches) $('.person-panel')?.scrollIntoView({block:'start'});
 };
 if (!conflicts.length) return apply();
 const changes = changedPlaces(next);
 dialog('Check this move', `<ul>${changes.join('')}</ul><div class="notice"><h3>Separation conflict</h3>
  ${conflicts.map(issue => `<p>${esc(issue.text)}</p>`).join('')}</div>
  <div class="actions"><button id="different" class="primary">Choose another seat</button>
   <button id="override">Move anyway</button><button id="cancel-swap">Cancel</button></div>`);
 $('#different').onclick = chooseAgain;
 $('#override').onclick = apply;
 $('#cancel-swap').onclick = () => { selected = ''; render(); };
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
  const guest = plan.assignments[firstTopSeat] || plan.assignments[seat.id];
  firstTopSeat = '';
  if (guest) confirmMove(next,guest);
  else update(next);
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
   <p>${esc(note.body)}</p>${note.resolved ? '<small>Resolved</small>' : ''}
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
  if ($('#review-filter')) {
   const filter = $('#review-filter').value;
   render();
   return reviewCentre(filter);
  }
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
 const owner = role === 'owner' && !plan.finalised;
 const person = plan.people.find(guest => guest.id === id)
  || {id:crypto.randomUUID(), name:'', rank:'Cdt', flight:'', area:'main', allergy:'', note:'', avoid:[]};
 const seat = id ? guestSeat(plan, id) : undefined;
 const fixedCentre = plan.centreGuests?.includes(id);
 const separation = new Set(person.avoid || []);
 const zone = zoneLabels[seat?.zone];
 const seatInfo = seat ? `<p class="muted">${esc(seat.table)} · ${esc(seat.id)} · ${esc(role === 'reviewer' && seat.zone === 'service' ? 'Special service' : zone)}</p>` : '';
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
  ${id && !seat?.locked && !fixedCentre && !person.absent ? `<button type="button" id="choose">Move guest</button>
   ${seat ? '<button type="button" id="unseat">Unseat</button>' : ''}
   <button type="button" id="delete">Remove guest</button>` : ''}
 </form>` : `<p>${esc(role === 'reviewer' && person.area === 'service' ? 'Special service' : zoneLabels[person.area])} seating · ${esc(person.flight ? person.flight + ' Flight' : 'HQ / guest')}</p>
 ${role === 'owner' ? `<p>Dietary details · ${esc(person.allergy || 'None recorded')}</p><p>${esc(person.note)}</p>` : ''}`}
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
  if ($('#choose')) $('#choose').onclick = () => startMove(id);
  if ($('#unseat')) $('#unseat').onclick = () => placeGuest(id, null);
  if ($('#delete')) $('#delete').onclick = () => {
   if (!confirm(`Remove ${person.name}?`)) return;
   const next = move(plan, id, null);
   if (next === plan) return toast('Unlock the seat before removing its guest.');
   next.people = next.people.filter(guest => guest.id !== id).map(guest => ({...guest,
    avoid:(guest.avoid || []).filter(other => other !== id)}));
   next.separationGroups = (plan.separationGroups || []).map(group => group.filter(member => member !== id)).filter(group => group.length > 1);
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
  return true;
 }
 const epoch = sessionEpoch;
 try {
  await rpc('note', {person, body});
  const data = await rpc('read');
  if (epoch !== sessionEpoch) return;
  comments = data.comments || [];
  render();
  toast('Note added.');
  return true;
 } catch (error) {
  if (epoch === sessionEpoch) toast(error.message);
 }
}

function canonicalPlan(document) {
 return JSON.stringify({finalised:false,...document}, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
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
  plan.people.filter(person => person.area === 'top' && !person.absent).map(person =>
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
let demoVersions = [];

async function versions() {
 const epoch = sessionEpoch;
 try {
  const history = demo ? demoVersions : (await rpc('versions')).versions;
  if (epoch !== sessionEpoch) return;
  dialog('Saved versions', `
   <form id="checkpoint"><label>Version name<input name="label" required maxlength="80" placeholder="Before the NCO review"></label>
    <button class="primary">Save version</button></form>
   <p class="muted">${demo ? 'Demo versions last until sign-out.' : 'Named versions and the last 30 automatic saves are available across devices.'}
    Restoring replaces the seating plan and roster. Review comments stay with the dinner.</p>
   ${plan.finalised ? '<p>Reopen seating to restore a version.</p>' : ''}
   ${history.map(item => `<article class="version-row">
    <div><strong>${esc(item.label || 'Autosave')}</strong>
    <small>${esc(new Date(item.created).toLocaleString('en-GB'))} · ${item.guests} guests · ${item.chairs} chairs</small></div>
    <button data-version="${esc(item.id)}">Preview</button></article>`).join('') || '<p>No versions yet.</p>'}
   <p id="version-error" role="alert"></p>`);
  $('#checkpoint').onsubmit = async event => {
   event.preventDefault();
   const label = new FormData(event.target).get('label').trim();
   if (!label) return;
   const button = event.target.querySelector('button');
   button.disabled = true;
   try {
    if (demo) demoVersions.unshift({id:crypto.randomUUID(),label,created:new Date(),plan,guests:plan.people.length,chairs:plan.seats.length});
    else {
     if (!await save() || dirty || epoch !== sessionEpoch) throw Error('Save the current changes first.');
     await rpc('checkpoint',{version,label});
    }
    if (epoch === sessionEpoch) await versions();
   } catch (error) {
    if ($('#version-error')) $('#version-error').textContent = error.message;
   } finally { button.disabled = false; }
  };
  document.querySelectorAll('[data-version]').forEach(button => button.onclick = async () => {
   const id = button.dataset.version;
   try {
    const data = demo ? history.find(item => item.id === id) : await rpc('snapshot',{id});
    if (epoch !== sessionEpoch) return;
    const candidate = loadRoom({...data.plan,finalised:false});
    dialog('Preview version', `<p>${esc(candidate.title)} · ${candidate.people.length} guests · ${candidate.seats.length} chairs</p>
     <div class="proposal-map">${layoutGraphic(candidate,true)}</div>
     <div class="actions"><button id="versions-back">Back</button>
      <button class="primary" id="restore" ${plan.finalised ? 'disabled' : ''}>Restore this version</button></div>`);
    $('#versions-back').onclick = versions;
    $('#restore').onclick = async event => {
     if (!confirm('Replace the current roster and seating with this version?')) return;
     event.currentTarget.disabled = true;
     if (!await save() || epoch !== sessionEpoch || dirty) {
      if (epoch === sessionEpoch) { render(); toast('Save your changes before restoring.'); }
      return;
     }
     inspected = selected = '';
     update(candidate);
     await save();
    };
   } catch (error) {
    if ($('#version-error')) $('#version-error').textContent = error.message;
   }
  });
 } catch (error) { toast(error.message); }
}

function toggleFinal() {
 const finalised = !plan.finalised;
 const epoch = sessionEpoch;
 const warnings = issues(plan);
 dialog(finalised ? 'Finalise seating' : 'Reopen seating', `
  <p>${finalised ? 'Lock seating and the guest list across devices. You can still print, review comments and reopen the plan.' :
   'Allow the organiser to edit the seating and guest list again.'}</p>
  ${finalised ? `<p>${Object.keys(plan.assignments).length} of ${plan.people.filter(p => !p.absent).length} attending guests seated · ${comments.filter(note => !note.resolved).length} outstanding review notes</p>` : ''}
  ${finalised && warnings.length ? `<p class="notice">${warnings.length} seating issues remain.</p>` : ''}
  <button id="confirm-final" class="primary">${finalised ? 'Confirm final seating' : 'Reopen for editing'}</button>
  <p role="alert" id="final-error"></p>`);
 $('#confirm-final').onclick = async event => {
  const modal = $('#dialog');
  modal.oncancel = event => event.preventDefault();
  $('#close').disabled = true;
  const button = event.currentTarget;
  button.disabled = true;
  try {
   if (!demo) {
    if (!await save() || dirty || epoch !== sessionEpoch) throw Error('Save your changes before continuing.');
    const data = await rpc('finalise',{version,finalised});
    if (epoch !== sessionEpoch) return;
    version = data.version;
   }
   plan = {...plan,finalised};
   resetPersistence();
   render();
  } catch (error) {
   modal.oncancel = null;
   if ($('#close')) $('#close').disabled = false;
   if ($('#final-error')) $('#final-error').textContent = error.message;
   button.disabled = false;
  }
 };
}

function reviewCentre(filter = 'open') {
 const people = new Map(plan.people.map(person => [person.id,person]));
 const notes = comments.filter(note => filter === 'all' || Boolean(note.resolved) === (filter === 'resolved'));
 dialog('Review', `<label>Show notes<select id="review-filter"><option value="open">Outstanding</option>
  <option value="resolved">Resolved</option><option value="all">All notes</option></select></label>
  <form id="general"><textarea name="body" required maxlength="2000" placeholder="Add a general issue…" aria-label="General issue"></textarea><button>Add note</button></form>
  ${notes.map(note => {
   const person = people.get(note.person);
   return `<div class="review-item">
    ${person ? `<button data-review-person="${esc(person.id)}">${esc(personLabel(person))}</button>` :
     `<strong>${note.person ? 'Former guest' : 'General issue'}</strong>`}
    ${commentList([note],'')}
    ${role === 'owner' ? `<button data-resolve="${esc(note.id)}">${note.resolved ? 'Reopen' : 'Mark resolved'}</button>` : ''}
   </div>`;
  }).join('') || '<p>No matching notes.</p>'}
  <p id="review-error" role="alert"></p>`);
 $('#review-filter').value = filter;
 $('#review-filter').onchange = event => reviewCentre(event.target.value);
 $('#general').onsubmit = async event => {
  event.preventDefault();
  if (await addNote(null, new FormData(event.target).get('body'))) reviewCentre();
 };
 document.querySelectorAll('[data-review-person]').forEach(button => button.onclick = () => {
  selected = '';
  inspectGuest(button.dataset.reviewPerson);
 });
 document.querySelectorAll('[data-resolve]').forEach(button => button.onclick = async () => {
  const note = comments.find(item => item.id === button.dataset.resolve);
  const resolved = !note.resolved;
  const epoch = sessionEpoch;
  button.disabled = true;
  try {
   if (!demo) await rpc('resolve_note',{id:note.id,resolved});
   if (epoch !== sessionEpoch) return;
   note.resolved = resolved;
   render();
   reviewCentre(filter);
  } catch (error) {
   if ($('#review-error')) $('#review-error').textContent = error.message;
   button.disabled = false;
  }
 });
}

function editGroups(index = -1) {
 const groups = plan.separationGroups || [];
 const members = new Set(groups[index] || []);
 const people = new Map(plan.people.map(person => [person.id,person]));
 const others = groups.filter((_,i) => i !== index);
 dialog('Keep a group apart', `
  <p>Each member should sit separately from everyone else in the group. Checks include the same physical table, neighbours and the closest seat across the aisle.</p>
  <div id="group-selected" class="guest-picker-selected"></div>
  <label>Find a guest<input type="search" id="group-search" autocomplete="off"></label>
  <div id="group-results" class="guest-picker-results"></div>
  <p id="pair-count"></p><div id="pair-issues"></div>
  <div class="actions"><button class="primary" id="save-group">Save group rule</button>
  ${index >= 0 ? '<button id="remove-group">Remove group</button><button id="new-group">New group</button>' : ''}</div>
  ${groups.length ? '<h3>Saved groups</h3>' : ''}
  ${groups.map((group,i) => `<button class="group-link" data-group="${i}">${group.map(id => esc(people.get(id)?.name)).join(' · ')}</button>`).join('')}`);
 bindGuestPicker('group',plan.people,members,{updateCount(count) {
  $('#save-group').disabled = count < 2;
  $('#pair-count').textContent = `${count} guests · ${count * (count-1)/2} pairs checked`;
  $('#pair-issues').innerHTML = issues({...plan,separationGroups:[[...members]]})
   .filter(issue => issue.type === 'separation' && members.has(issue.person) && members.has(issue.other))
   .map(issue => `<p class="notice">${esc(issue.text)}</p>`).join('');
 }});
 $('#save-group').onclick = () => update({...plan,separationGroups:[...others,[...members]]});
 if (index >= 0) {
  $('#remove-group').onclick = () => update({...plan,separationGroups:others});
  $('#new-group').onclick = () => editGroups();
 }
 document.querySelectorAll('[data-group]').forEach(button => button.onclick = () => editGroups(Number(button.dataset.group)));
}

function flightOverview() {
 const people = new Map(plan.people.map(person => [person.id,person]));
 const flights = ['1','2','3','4'];
 const pairs = [];
 plan.seats.forEach((seat,i) => {
  const guest = people.get(plan.assignments[seat.id]);
  if (!flights.includes(guest?.flight)) return;
  for (const other of plan.seats.slice(i+1)) {
   const neighbour = people.get(plan.assignments[other.id]);
   if (neighbour?.flight === guest.flight && neighbours(seat,other)) pairs.push([guest,neighbour]);
  }
 });
 dialog('Flight mixing', `<p>Seated cadets by flight. HQ and unassigned guests are excluded.</p>
  <table class="mix"><thead><tr><th>Area</th>${flights.map(f => `<th><span class="flight-badge f${f}">${f}</span></th>`).join('')}</tr></thead>
  <tbody>${Object.entries(roomNames).map(([key,name]) => `<tr><th>${name}</th>${flights.map(flight =>
   `<td>${plan.seats.filter(seat => seat.table === key && people.get(plan.assignments[seat.id])?.flight === flight).length}</td>`).join('')}</tr>`).join('')}</tbody></table>
  <h3>Same flight beside or opposite · ${pairs.length}</h3>
  ${pairs.sort(([a],[b]) => Number(b.flight)-Number(a.flight)).map(([a,b]) =>
   `<button class="group-link" data-pair="${esc(a.id)}"><span class="flight-badge f${a.flight}">${a.flight}</span> ${esc(a.name)} · ${esc(b.name)}</button>`).join('')}`);
 document.querySelectorAll('[data-pair]').forEach(button => button.onclick = () => { selected = ''; inspectGuest(button.dataset.pair); });
}

function roomSetup() {
 const room = joinedRoom(plan);
 dialog('Room setup', `<p>${furnitureCounts(room.tables)} · ${room.seats.length} chairs</p>
  <p>Face the battle flag from the main entrance. The staff entrance is on the left.</p>
  ${Object.entries(roomNames).map(([key,name]) => {
   const tables = room.tables.filter(table => table.group === key);
   const seats = room.seats.filter(seat => seat.table === key);
   if (!tables.length) return '';
   const id = 'setup-' + key + '-' + JSON.stringify([tables.map(t => t.type),seats.map(s => [s.x,s.y])]);
   return `<label class="setup-row"><input type="checkbox" data-setup="${esc(id)}" ${sessionStorage.getItem(id) ? 'checked' : ''}> ${name} · ${furnitureCounts(tables)} · ${seats.length} chairs</label>`;
  }).join('')}
  <p class="muted">Ticks last for this tab. A layout change resets the affected area.</p>
  <button id="setup-layout">View layout without names</button>`);
 document.querySelectorAll('[data-setup]').forEach(input => input.onchange = () => {
  if (input.checked) sessionStorage.setItem(input.dataset.setup,'1');
  else sessionStorage.removeItem(input.dataset.setup);
 });
 $('#setup-layout').onclick = () => { $('#dialog').close(); openRoomPreview(); };
}

function autoPlace() {
 if (!plan.people.some(person => !person.absent)) return toast('Add attending guests first.');
 const eligible = plan.people.filter(person => !person.absent && !plan.centreGuests?.includes(person.id));
 const selectedGuests = new Set(eligible.filter(person => person.area === 'service').map(person => person.id));
 chooseAllergyGuests(eligible, selectedGuests);
}

function chooseAllergyGuests(eligible, selectedGuests, mode = 'minimal') {
 dialog('Auto place · Allergy seating', `
  <form id="allergy-form">
   <label>Placement style<select id="placement-style">
    <option value="minimal">Minimal changes · keep seats where possible</option>
    <option value="compact">Improve layout · compact the room</option>
    <option value="shuffle">Full reshuffle · keep locked seats</option>
   </select></label>
   <p>Select the guests who need allergy seating in the prongs. You can preview with any number selected, or leave the selection empty.</p>
   <p id="allergy-count" role="status"></p>
   <div id="dietary-check"></div>
   <div id="allergy-selected" class="guest-picker-selected"></div>
   <label>Find a guest<input id="allergy-search" type="search" autocomplete="off" placeholder="Type a name"></label>
   <div id="allergy-results" class="guest-picker-results"></div>
   <p id="allergy-error" role="alert"></p>
   <button class="primary">Preview placement</button>
  </form>`);
 $('#placement-style').value = mode;
 bindGuestPicker('allergy', eligible, selectedGuests, {
  updateCount(count) {
   const unselected = eligible.filter(person => person.allergy?.trim() && !selectedGuests.has(person.id));
   $('#dietary-check').innerHTML = unselected.length ? `<p class="notice">Dietary or serving note, without special seating selected · ${unselected.map(person => esc(personLabel(person))).join(', ')}. Check before accepting.</p>` : '';
   $('#allergy-count').textContent = `${count} ${count === 1 ? 'guest' : 'guests'} selected`;
  }
 });
 $('#allergy-form').onsubmit = event => {
  event.preventDefault();
  try {
   mode = $('#placement-style').value;
   const candidate = autoPlacement(plan, [...selectedGuests], mode,
    layout => fitFurniture(layout, layout.doubleLimit, {alignTips:true}));
   proposal('Automatic placement preview', candidate, () => chooseAllergyGuests(eligible, selectedGuests, mode));
  } catch (error) {
   $('#allergy-error').textContent = error.message;
  }
 };
}

function changedPlaces(candidate) {
 return plan.people.flatMap(person => {
  const from = locationLabel(guestSeat(plan, person.id));
  const to = locationLabel(guestSeat(candidate, person.id));
  return from === to ? [] : [`<li>${esc(personLabel(person))} · ${esc(from)} → ${esc(to)}</li>`];
 });
}

function proposal(title, candidate, goBack) {
 const changes = changedPlaces(candidate);
 const allergyChairs = candidate.seats.filter(seat => seat.zone === 'service');
 dialog(title, `
  ${goBack ? `<p>${Object.keys(candidate.assignments).length} seated · ${candidate.seats.length} chairs · ${allergyChairs.length} allergy places</p>
   <div class="proposal-map">${layoutGraphic(candidate, true, {showAllergies:true})}</div>` : ''}
  <p>${issues(plan).length} current issues → ${issues(candidate).length} proposed issues.</p>
  <p>${furnitureCounts(plan.tables)} → ${furnitureCounts(candidate.tables)}</p>
  ${changes.length ? `<details><summary>Review ${changes.length} guest ${changes.length === 1 ? 'move' : 'moves'}</summary><ul>${changes.join('')}</ul></details>` : '<p>No guest moves needed.</p>'}
  ${issues(candidate).map(issue => `<p class="error">${esc(issue.text)}</p>`).join('')}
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
 if (role === 'owner') return dialog('Organiser guide', `<ol class="guide-steps">
  <li>Find a guest by name. Choose <strong>Move or swap</strong>, then search for another guest or tap a chair. You can undo the last 20 changes in this session.</li>
  <li>In <strong>Edit layout</strong>, tap a dashed position to add a chair, or tap a chair to move it with its guest, change allergy seating or remove it.</li>
  <li>Open <strong>Guests</strong> to add names or keep a group apart. Mark a guest absent from their panel to keep their details and free their seat.</li>
  <li>Check special service and seating conflicts in the Auto place preview. Start with minimal changes to keep the current layout.</li>
  <li>Use <strong>More</strong> to check flight mixing, save a named version and finalise seating. Reopen the plan there to make changes.</li>
  <li>Use <strong>Print</strong> for the seating plan and name cards. Choose Create A4 PDF, open the file and print at actual size. For fines, test pages 1 and 2 on one sheet before printing the rest.</li>
  <li>Reviewers can see special-service markers and review comments. Keep private information in organiser and dietary notes.</li>
 </ol>`);
 dialog('NCO quick guide', `<ol class="guide-steps">
  <li>Enter your name and the code ${organiserName} gave you. If you have a permanent review link, open it and enter your name.</li>
  <li>Search for a guest or tap a seat to see nearby guests and add a note. The note icon beside a name shows there are details to check.</li>
  <li>Use <strong>Review</strong> for anything about the whole plan. Your name and the time appear on each note.</li>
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
  printView(true);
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

function cardOptions(initialId) {
 const all = walkingOrder(joinedRoom(plan));
 const selection = new Set(initialId ? [initialId] : []);
 const custom = [];
 dialog('Print name cards', `
  <form id="card-form">
   <label>Cards to print<select id="card-mode">
    <option value="all">All seated guests in walking order (${all.length})</option>
    <option value="selected">Reprint or add custom cards</option>
   </select></label>
   <div id="card-selection">
    <div id="cards-selected" class="guest-picker-selected"></div>
    <label>Find a guest<input id="cards-search" type="search" placeholder="Name or rank"></label>
    <div id="cards-results" class="guest-picker-results"></div>
    <label>Custom name, including rank if needed<input id="custom-name" maxlength="120" placeholder="Exactly as it should print"></label>
    <button type="button" id="add-custom">Add custom card</button>
    <div id="custom-cards" class="guest-picker-selected"></div>
   </div>
   <label>A4 sheet layout<select id="card-size">
    <option value="6">6 folded cards · 2 across, 3 down</option>
    <option value="3">3 wide cards · 6 printed faces</option>
   </select></label>
   <label><input type="checkbox" id="fines"> Print a fines form on the reverse</label>
   <p id="duplex-info" class="muted" hidden>Print double-sided on A4, flip on the long edge, at 100% scale. Front and back pages alternate. Each back has space for the fine reason and suggested forfeit, without names. Test pages 1 and 2 on one sheet first.</p>
   <div id="cut-guide"></div>
   <button class="primary" id="print-cards">Create A4 PDF</button>
   <div id="card-output" role="status"></div>
  </form>`);
 const mode = $('#card-mode');
 const capacity = () => Number($('#card-size').value);
 const output = $('#card-output');
 const submit = $('#print-cards');
 let url, revision = 0;
 function resetOutput() {
  revision++;
  if (url) URL.revokeObjectURL(url);
  url = null;
  output.replaceChildren();
  submit.hidden = false;
 }
 $('#dialog').addEventListener('close',resetOutput,{once:true});
 if (initialId || !all.length) mode.value = 'selected';
 const chosen = () => {
  const pending = $('#custom-name').value.trim();
  return mode.value === 'all' ? all : [...plan.people.filter(p => selection.has(p.id)), ...custom,
   ...(pending ? [{name:pending,rank:''}] : [])];
 };
 function refresh() {
  resetOutput();
  $('#card-selection').hidden = mode.value === 'all';
  const count = chosen().length;
  $('#print-cards').disabled = !count;
  $('#duplex-info').hidden = !$('#fines').checked;
  const {sheets, ranges} = cutStacks(chosen(), capacity());
  $('#cut-guide').innerHTML = count ? `<p>${count} cards · ${sheets.length} A4 ${sheets.length === 1 ? 'sheet' : 'sheets'}</p>
   ${mode.value === 'all' ? `<details><summary>Cutting and setup guide</summary>
    <div class="piles ${capacity()===3 ? 'wide' : ''}">${ranges.map((range,i) => `<span>Pile ${i+1}<br>${range}</span>`).join('')}</div>
    <ol><li>Stack the sheets face up in print order, first sheet on top.</li>
    <li>Cut along the solid borders through the stack. Discard blank pieces. Keep pile 1 on top, followed by piles 2 to ${capacity()}.</li>
    <li>Face the battle flag. Start at the top table from left to right. For each prong, starting on the left, walk down its left side, round the tip and back up the right. Fold each card on its dashed line.</li></ol>
   </details>` : ''}` : '';
  $('#custom-cards').innerHTML = custom.map((person,i) =>
   `<button type="button" data-custom="${i}">${esc(person.name)} ×</button>`).join('');
 }
 bindGuestPicker('cards', plan.people, selection, {updateCount:refresh});
 mode.onchange = refresh;
 $('#fines').onchange = refresh;
 $('#card-size').onchange = refresh;
 $('#add-custom').onclick = () => {
  const input = $('#custom-name');
  if (!input.value.trim()) return input.focus();
  custom.push({name:input.value.trim(), rank:''});
  input.value = '';
  refresh();
 };
 $('#custom-name').oninput = refresh;
 $('#custom-name').onkeydown = event => {
  if (event.key === 'Enter') {
   event.preventDefault();
   $('#add-custom').click();
  }
 };
 $('#custom-cards').onclick = event => {
  if (event.target.dataset.custom === undefined) return;
  custom.splice(Number(event.target.dataset.custom), 1);
  refresh();
 };
 $('#card-form').onsubmit = async event => {
  event.preventDefault();
  const guests = chosen();
  if (!guests.length || submit.disabled) return;
  const options = {fines:$('#fines').checked, capacity:capacity()};
  const current = revision;
  submit.disabled = true;
  output.textContent = 'Preparing your cards…';
  try {
   const [{cardPDF},font] = await Promise.all([
    import('./card-pdf.js'),
    fetch(new URL('./fonts/SourceSerif4-Semibold.ttf',import.meta.url))
   ]);
   if (!font.ok) throw Error('Font unavailable');
   const bytes = await cardPDF(guests,options,await font.arrayBuffer());
   if (current !== revision || !output.isConnected) return;
   url = URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
   submit.hidden = true;
   output.innerHTML = `<div class="actions">
    <a class="open-pdf" href="${url}" target="_blank" rel="noopener">Open PDF to print</a>
    <a href="${url}" download="name-cards${options.fines ? '-with-fines' : ''}.pdf">Download PDF</a>
   </div><p>On iPhone, open the PDF and choose Share → Print. Select A4, one PDF page per side${options.fines ? ', double-sided on the long edge' : ', single-sided'}.</p>`;
   output.scrollIntoView({block:'nearest'});
  } catch {
   if (current === revision) output.textContent = 'Could not prepare the PDF. Check your connection and try again.';
  } finally {
   if (current === revision) submit.disabled = false;
  }
 };
 refresh();
}

async function printView(layoutOnly = false) {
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
 if (layoutOnly) {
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
