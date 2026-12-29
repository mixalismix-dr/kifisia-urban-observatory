import * as ml from 'maplibre-gl';
import * as THREE from 'three';
import { busModel } from './bus-layer.js';
import { createTrainLayer } from './train-layer.js';
import { distance, mix, pathPoints, turn, validPoint, vehiclePose } from './ride-motion.js';
import './mobility.css';

const $ = s => document.querySelector(s);
const now = () => Date.now()/1000;
const clock = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Athens',hour:'2-digit',minute:'2-digit'});
const time = t => t ? clock.format(t*1000) : '–';
const lineName = id => id.split(':').at(-1);
const centre = [23.80822,38.0734];
const nearby = p => p.lon>=23.76 && p.lon<=23.89 && p.lat>=38.06 && p.lat<=38.13;
const empty = {type:'FeatureCollection',features:[]};
const fresh = v => v?.position && validPoint([v.position.lon,v.position.lat]) &&
  now()-v.position.at<150 && v.position.at<=now()+30;
const el = (tag,text,cls) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent=text;
  if (cls) node.className=cls;
  return node;
};
function button(label,fn,cls) {
  const b=el('button',label,cls);
  b.onclick=fn;
  return b;
}

export function initMobility(map,{greek,reduced,cars,details,greenery}) {
  const t=(en,gr)=>greek?gr:en;
  const panel=$('#rides'), body=$('#ride-body'), title=$('#ride-title'), status=$('#ride-status');
  const opener=$('#mobility'), fold=$('#fold');
  const compact=matchMedia('(max-width: 760px), (orientation: portrait)');
  const bus=busModel();
  const models=createTrainLayer(map,bus);
  map.addLayer(models);
  const previews=new Map();
  function preview(metro) {
    if(!previews.has(metro)) {
      const renderer=new THREE.WebGLRenderer({alpha:true,antialias:true});
      renderer.setSize(520,144);
      const scene=new THREE.Scene();
      const model=(metro?models.template:bus).clone();
      const camera=new THREE.OrthographicCamera(-8,8,2.22,-2.22,.1,100);
      camera.up.set(0,0,1);
      camera.position.set(13,-8,3.8);
      camera.lookAt(0,0,0);
      model.scale.setScalar(metro ? .57 : 1.12);
      model.position.z=metro?-.95:-1.7;
      const light=new THREE.DirectionalLight(0xfffaf0,2.3);
      light.position.set(8,-6,9);
      scene.add(model,light,new THREE.AmbientLight(0xffffff,1.35));
      renderer.render(scene,camera);
      previews.set(metro,renderer.domElement.toDataURL());
      renderer.dispose();
      renderer.forceContextLoss();
    }
    const img=el('img',null,'ride-preview');
    img.src=previews.get(metro);
    img.alt='';
    return img;
  }
  map.addSource('journey',{type:'geojson',data:empty});
  map.addLayer({id:'ride-line',source:'journey',type:'line',filter:['==','$type','LineString'],
    layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':'#006e70','line-width':6}},'shade');
  map.addLayer({id:'ride-stops',source:'journey',type:'circle',filter:['==','$type','Point'],
    paint:{'circle-radius':6,'circle-color':'#fffce7','circle-stroke-width':2,'circle-stroke-color':'#006e70'}});
  map.addSource('local-stops',{type:'geojson',data:import.meta.env.BASE_URL+'data/kifisia-bus-stops.geojson'});
  map.addLayer({id:'boarding',source:'local-stops',type:'circle',minzoom:14,layout:{visibility:'none'},
    paint:{'circle-color':'#105081','circle-radius':5,'circle-stroke-color':'white','circle-stroke-width':2}});
  const fleet=new Map(), lines=new Map(), timers=new Set();
  let active, session, frame, lastFrame=0, home, focusPin, following=false, angle='rear', cameraAt=0, lastRefresh;
  let busFeed=[],metroFeed=[], busError=false,metroError=false;
  const sourceName=v=>v.position.kind==='gps'?'GPS':t('Estimated','Εκτίμηση');
  const stopName=s=>s && ((!greek && s.name_en)||s.name);
  const keyOf=v=>v.run||v.id;
  const request=async path=>{
    const r=await fetch('https://transit.haroldpoi.dev/v2/'+path,{
      signal:AbortSignal.any([session.signal,AbortSignal.timeout(12000)])});
    if(!r.ok) throw Error(String(r.status));
    return r.json();
  };
  function later(fn,ms) {
    const id=setTimeout(()=>{ timers.delete(id); fn(); },ms);
    timers.add(id);
  }
  function hash(run) {
    history.replaceState(null,'',location.pathname+location.search+(run?'#trip='+encodeURIComponent(run):'#mobility'));
  }
  function expand(on) {
    panel.classList.toggle('folded',!on);
    fold.setAttribute('aria-expanded',on);
    fold.textContent=on?t('Collapse','Σύμπτυξη'):t('Expand','Ανάπτυξη');
  }
  fold.onclick=()=>expand(panel.classList.contains('folded'));
  function padding() {
    const rect=panel.getBoundingClientRect();
    return compact.matches ? {top:144,left:22,right:56,bottom:innerHeight-rect.top+16}
      : {top:144,left:rect.right+16,right:60,bottom:70};
  }
  function fly(coordinate,zoom=17) {
    if(!validPoint(coordinate)) return;
    const pad=padding();
    map.flyTo({center:coordinate,zoom,pitch:40,bearing:-18,duration:reduced?0:900,
      offset:[(pad.left-pad.right)/2,(pad.top-pad.bottom)/2]});
  }
  function focusStop(stop,collapse=true) {
    stopFollow();
    if(compact.matches && collapse) expand(false);
    const xy=[stop.lon,stop.lat];
    focusPin?.remove();
    focusPin=new ml.Marker({color:'#ed974e'}).setLngLat(xy).addTo(map);
    fly(xy,17.7);
  }
  function stopFollow() {
    following=false;
    for (const b of document.querySelectorAll('.angles button')) b.setAttribute('aria-pressed','false');
    const b=$('#follow');
    if(b) {b.textContent=t('Follow','Παρακολούθηση'); b.setAttribute('aria-pressed','false');}
  }
  for(const name of ['dragstart','rotatestart','zoomstart','pitchstart']) map.on(name,e=>{
    if(e.originalEvent) stopFollow();
  });
  document.querySelectorAll('nav button:not(#mobility)').forEach(b=>b.addEventListener('click',stopFollow));
  function camera(track,initial=false) {
    if(!initial && track.cameraPoint && distance(track.cameraPoint,track.draw.coordinate)<.25
        && track.viewport===innerWidth+':'+innerHeight+':'+panel.offsetHeight) return;
    track.cameraPoint=track.draw.coordinate;
    track.viewport=innerWidth+':'+innerHeight+':'+panel.offsetHeight;
    const p=padding(), above=angle==='above';
    const target=track.draw.coordinate, heading=track.draw.bearing;
    const yaw=heading+(angle==='side'?90:0);
    const bearing=initial||above? (above?0:yaw):turn(map.getBearing(),yaw,.35);
    const zoom=above?16.8:18.5;
    const offset=[(p.left-p.right)/2,(p.top-p.bottom)/2+30];
    map.easeTo({center:target,zoom,pitch:above?0:60,bearing,offset,
      duration:reduced?0:initial?850:240,easeId:'ride',easing:x=>x});
    cameraAt=performance.now()+(initial?850:reduced?2000:130);
    if(!lastRefresh||distance(lastRefresh,target)>130) {
      lastRefresh=target;
      details.refresh(); greenery.updateVisible();
    }
  }
  function follow(view) {
    const track=fleet.get(active?.key);
    if(!track?.draw) return;
    if(!view && following) {map.stop();stopFollow();return;}
    angle=view||angle;
    following=true;
    focusPin?.remove();
    $('#follow').textContent=t('Release','Αποδέσμευση');
    $('#follow').setAttribute('aria-pressed','true');
    for(const b of document.querySelectorAll('.angles button')) b.setAttribute('aria-pressed',b.value===angle);
    if(compact.matches) expand(false);
    camera(track,true);
  }
  function animate(ms) {
    if(panel.hidden) return;
    frame=requestAnimationFrame(animate);
    if(ms-lastFrame<(reduced?1000:45)) return;
    lastFrame=ms;
    const drawn=[], bounds=map.getBounds(), stamp=now();
    for(const [key,track] of fleet) {
      const v=track.vehicle;
      if(!fresh(v)) {
        track.marker.remove(); fleet.delete(key);
        if(key===active?.key) offline();
        continue;
      }
      const pose=vehiclePose(v,stamp);
      if(track.previous && ms-track.changed<1800) {
        const f=(ms-track.changed)/1800;
        pose.coordinate=mix(track.previous.coordinate,pose.coordinate,f);
        pose.bearing=turn(track.previous.bearing,pose.bearing,f);
      }
      track.draw=pose;
      const selected=key===active?.key;
      if(selected && active.loaded && ms-(active.statsAt||0)>1000) {
        active.statsAt=ms;
        const speed=body.querySelector('.ride-stats strong');
        if(speed) speed.textContent=pose.speed==null?'–':Math.round(pose.speed*3.6)+' km/h';
      }
      if(selected && following && ms>=cameraAt) camera(track);
      const visible=bounds.contains(pose.coordinate) && (!active?.key || map.getZoom()>=14);
      if(visible || selected) {
        track.marker.setLngLat(pose.coordinate);
        if(!track.attached) {track.marker.addTo(map);track.attached=true;}
        track.badge.classList.toggle('picked',selected);
        if(map.getZoom()>=14) drawn.push({...pose,id:v.id,bus:v.mode!=='metro'});
      } else if(track.attached) {track.marker.remove();track.attached=false;}
    }
    models.setTrains(drawn);
  }
  function sync(includeKey) {
    const incoming=[...busFeed,...metroFeed].filter(v=>fresh(v)&&(nearby(v.position)||keyOf(v)===(includeKey||active?.key)));
    const keys=new Set(incoming.map(keyOf));
    for(const [key,track] of fleet) if(!keys.has(key)) {track.marker.remove();fleet.delete(key);}
    for(const v of incoming) {
      const key=keyOf(v);
      let track=fleet.get(key);
      if(!track) {
        const badge=button(lineName(v.line),event=>{event.stopPropagation();select(key);},'vehicle-badge '+(v.mode==='metro'?'rail-badge':''));
        badge.title=v.headsign||v.line;
        const marker=new ml.Marker({element:badge,anchor:'bottom',offset:[0,-10]});
        track={marker,badge,draw:vehiclePose(v,now())};
        fleet.set(key,track);
      }
      if(track.vehicle?.position.at!==v.position.at) {
        track.changed=performance.now();
        track.previous=distance(track.draw.coordinate,[v.position.lon,v.position.lat])<220?track.draw:null;
      }
      track.vehicle=v;
    }
    if(includeKey) return;
    if(!active) list();
    else if(active.key) {
      const current=fleet.get(active.key);
      if(current) {
        if(!active.v && !active.located) {
          active.located=true;
          if(active.deepLink) fly(current.draw.coordinate,17.8);
        }
        active.v=current.vehicle;
        if(!active.loaded && !active.pending) loadTrip(active);
        else updateStats();
      } else if(active.v) offline();
    }
  }
  async function poll(metro) {
    const token=session;
    let wait=30000;
    try {
      const feed=await request(metro?'lines/stasy%3AM1/vehicles':'vehicles');
      if(session!==token) return;
      if(!Array.isArray(feed.vehicles)||Math.abs(now()-feed.updated_at)>150) throw Error('Stale');
      wait=Math.min(60000,Math.max(15000,(feed.next_update_at-now())*1000||30000));
      if(metro) {metroFeed=feed.vehicles;metroError=false;}
      else {busFeed=feed.vehicles;busError=false;}
    } catch {
      if(session!==token) return;
      if(metro) metroError=true; else busError=true;
    }
    later(()=>poll(metro),wait);
    sync();
  }
  function clear() {
    stopFollow();
    active=null;
    focusPin?.remove();
    map.getSource('journey').setData(empty);
    body.replaceChildren(); title.replaceChildren(); status.textContent='';
    expand(true);
  }
  function directory() {
    clear(); hash();
    title.textContent=t('Find a ride','Επιλογή διαδρομής');
    const input=el('input'); input.type='search';
    input.placeholder=t('Line or destination','Γραμμή ή προορισμός');
    input.setAttribute('aria-label',input.placeholder);
    input.oninput=list;
    const boards=el('div',null,'ride-row');
    boards.append(button('M1 · '+t('Kifisia','Κηφισιά'),()=>board('stasy:κηφισια-metro')),
      button(t('Bus station','Στάση λεωφορείων'),()=>board('oasa:10207')));
    body.append(input,boards,el('div',null,'ride-list')); list();
  }
  function list() {
    const rows=body.querySelector('.ride-list');
    if(!rows) return;
    const query=body.querySelector('input').value.trim().toLocaleLowerCase();
    const vehicles=[...busFeed,...metroFeed].filter(v=>fresh(v)&&(nearby(v.position)||
      (query && lineName(v.line).toLocaleLowerCase()===query)))
      .sort((a,b)=>a.line.localeCompare(b.line,'en',{numeric:true}));
    const scroll=rows.scrollTop;
    rows.replaceChildren();
    for(const v of vehicles) {
      if(!(v.line+' '+v.headsign).toLocaleLowerCase().includes(query)) continue;
      const row=button('',()=>select(keyOf(v),v),'ride-item');
      const label=el('span',v.headsign||v.line);
      label.append(el('small',[(v.label?'#'+v.label:''),time(v.position.at),nearby(v.position)?'':t('Outside area','Εκτός περιοχής')].filter(Boolean).join(' · ')));
      row.append(el('b',lineName(v.line)),label,el('em',sourceName(v)));
      rows.append(row);
    }
    if(!rows.childElementCount) rows.textContent=t('No matching vehicles','Δεν βρέθηκαν οχήματα');
    rows.scrollTop=scroll;
    status.textContent=busError||metroError?t('Some feeds unavailable · retrying','Μερική διακοπή δεδομένων · νέα προσπάθεια'):
      t('Athens Transit · GPS buses · estimated M1','Athens Transit · GPS λεωφορείων · εκτίμηση Μ1');
  }
  function back() {
    return button(t('‹ Vehicles','‹ Οχήματα'),directory,'back');
  }
  async function board(id) {
    clear(); hash();
    const view=active={id};
    title.append(back(),el('strong',t('Departures','Αναχωρήσεις')));
    body.textContent=t('Loading…','Φόρτωση…');
    async function refresh() {
      if(active!==view) return;
      try {
        const result=await request('stops/'+encodeURIComponent(id));
        if(active!==view) return;
        if(!view.loaded) focusStop(result.stop,false);
        view.loaded=true;
        title.lastChild.textContent=stopName(result.stop);
        const rows=el('div',null,'ride-list');
        for(const a of result.arrivals||[]) {
          if(a.at<now()-30) continue;
          const row=button('',()=>select(a.run),'ride-item');
          row.disabled=!a.run;
          row.append(el('b',lineName(a.line)),el('span',a.headsign),el('em',time(a.at)+' · '+(a.source==='live'?t('ETA','Εκτ.'):t('Plan','Πρ.'))));
          rows.append(row);
        }
        if(!rows.childElementCount) rows.textContent=t('No departures reported','Δεν υπάρχουν διαθέσιμες αναχωρήσεις');
        body.replaceChildren(rows);
        status.textContent=t('Athens Transit · Athens local time','Athens Transit · ώρα Αθήνας');
      } catch {
        if(active!==view) return;
        body.textContent=t('Departures unavailable. Retrying…','Οι αναχωρήσεις δεν είναι διαθέσιμες. Νέα προσπάθεια…');
      }
      later(refresh,30000);
    }
    refresh();
  }
  function select(key,vehicle,deepLink=false) {
    clear();
    if(vehicle && !fleet.has(key)) sync(key);
    const track=fleet.get(key);
    const v=track?.vehicle;
    const run=v?v.run:key;
    const view=active={key,run,v,located:!!v,deepLink};
    hash(run);
    title.append(back(),el('strong',v?lineName(v.line)+' · '+v.headsign:t('Trip','Δρομολόγιο')));
    body.textContent=t('Loading trip…','Φόρτωση δρομολογίου…');
    if(track) fly(track.draw.coordinate,17.8);
    loadTrip(view);
  }
  async function loadTrip(view) {
    if(active!==view || view.pending) return;
    view.pending=true;
    try {
      const run=view.run?(await request('runs/'+encodeURIComponent(view.run))).run:null;
      if(active!==view) return;
      const line=run?.line||view.v?.line;
      if(!line) throw Error('Trip missing');
      if(!lines.has(line)) lines.set(line,await request('lines/'+encodeURIComponent(line)));
      if(active!==view) return;
      const data=lines.get(line);
      const pattern=data.patterns.find(p=>p.id===run?.pattern)||
        data.patterns.find(p=>p.direction===view.v?.direction && p.stops.includes(view.v?.next_stop));
      const stops=run?.stops||pattern?.stops.map(stop=>({stop}))||[];
      const next=run?stops.findIndex(s=>!s.passed):stops.findIndex(s=>s.stop===view.v?.next_stop);
      const points=stops.map(s=>data.stops[s.stop]);
      const shape=pathPoints(pattern?.shape);
      const features=points.flatMap((s,i)=>s&&validPoint([s.lon,s.lat])?[{type:'Feature',
        geometry:{type:'Point',coordinates:[s.lon,s.lat]},properties:{index:i}}]:[]);
      if(shape.length>1) features.push({type:'Feature',geometry:{type:'LineString',coordinates:shape},properties:{}});
      map.getSource('journey').setData({type:'FeatureCollection',features});
      const initial=!view.loaded;
      const previous=view.next;
      Object.assign(view,{line,points,stops,next,shape,loaded:true});
      title.querySelector('strong').textContent=lineName(line)+' · '+(run?.headsign||view.v?.headsign||'');
      if(initial) {
        body.replaceChildren();
        const stats=el('div',null,'ride-stats');
        for(const label of [t('Speed est.','Εκτ. ταχύτητα'),t('Arrival','Άφιξη'),t('Schedule','Απόκλιση')]) {
          const cell=el('span',label);
          cell.append(el('strong'));stats.append(cell);
        }
        const actions=el('div',null,'ride-row');
        const followButton=button(t('Follow','Παρακολούθηση'),()=>follow());
        followButton.id='follow';
        actions.append(followButton,button(t('Route','Διαδρομή'),()=>fit(view)));
        if(view.run) actions.append(button(t('Share','Κοινοποίηση'),async()=>{
          try {
            await navigator.clipboard.writeText(location.href);
            if(active===view) status.textContent=t('Trip link copied','Ο σύνδεσμος αντιγράφηκε');
          } catch { window.prompt(t('Copy trip link','Αντιγραφή συνδέσμου'),location.href); }
        }));
        const angles=el('div',null,'angles');
        for(const [id,en,gr] of [['rear','Behind','Πίσω'],['side','Side','Πλάι'],['above','Above','Κάτοψη']]) {
          const b=button(t(en,gr),()=>follow(id));b.value=id;angles.append(b);
        }
        const progress=el('input');
        progress.type='range'; progress.min=0;
        progress.setAttribute('aria-label',t('Select a stop','Επιλογή στάσης'));
        progress.oninput=()=>{
          const i=Number(progress.value);
          const row=body.querySelector('.ride-list').children[i];
          if(row) row.parentNode.scrollTop=row.offsetTop;
          progress.setAttribute('aria-valuetext',stopName(view.points[i])||String(i+1));
        };
        progress.onchange=()=>{
          const point=view.points[Number(progress.value)];
          if(point) focusStop(point);
        };
        const nextLabel=el('strong',null,'next-label');
        title.append(nextLabel);
        if(!compact.matches && innerHeight>=840) {
          try { body.append(preview(line==='stasy:M1')); } catch { /* The trip remains usable without the thumbnail. */ }
        }
        body.append(progress,stats,actions,angles,el('div',null,'ride-list'));
      }
      const progress=body.querySelector('input');
      progress.max=Math.max(0,stops.length-1);
      progress.disabled=stops.length<2;
      if(initial || previous!==next) {
        progress.value=next>=0?next:stops.length-1;
        progress.setAttribute('aria-valuetext',stopName(points[progress.value])||'');
      }
      const rows=body.querySelector('.ride-list'), scroll=rows.scrollTop;
      rows.replaceChildren();
      stops.forEach((s,i)=>{
        const row=button('',()=>focusStop(points[i]),'ride-item');
        row.disabled=!points[i];
        if(i===next) row.setAttribute('aria-current','step');
        if(s.passed) row.classList.add('passed');
        row.append(el('b',i+1),el('span',stopName(points[i])||s.stop),el('em',time(s.at||s.scheduled_at)));
        rows.append(row);
      });
      if((initial || previous!==next) && next>=0) rows.scrollTop=rows.children[next].offsetTop;
      else rows.scrollTop=scroll;
      updateStats();
      if(initial && !view.v && shape.length) fit(view,false);
    } catch {
      if(active!==view) return;
      if(!view.loaded) {
        body.replaceChildren(el('p',t('Trip details unavailable or expired.','Το δρομολόγιο έληξε ή δεν υπάρχουν διαθέσιμα στοιχεία.')),
          button(t('Retry','Επανάληψη'),()=>select(view.key)));
      }
      status.textContent=t('Unable to refresh times','Δεν ενημερώθηκαν οι χρόνοι');
    } finally {view.pending=false;}
    if(active===view && view.run && view.loaded) later(()=>loadTrip(view),30000);
  }
  function updateStats() {
    const view=active, v=fleet.get(view.key)?.vehicle;
    if(!view.loaded) return;
    const {stops,next,points}=view;
    const nextStop=stops[next];
    const basis=nextStop?.source==='timetable'?t('Timetable','Ωράριο'):
      v?.position.kind==='gps'?'GPS':t('Estimate','Εκτίμηση');
    $('.next-label').textContent=nextStop?basis+t(' · Next · ',' · Επόμενη · ')+(stopName(points[next])||nextStop.stop):'';
    const speed=fleet.get(view.key)?.draw.speed;
    const delay=nextStop?.source==='timetable'?null:v?.delay_s??nextStop?.delay_s;
    const values=[speed==null?'–':Math.round(speed*3.6)+' km/h',time(nextStop?.at||nextStop?.scheduled_at),
      delay==null?'–':Math.abs(delay)<30?t('On time','Στην ώρα του'):
        Math.round(Math.abs(delay)/60)+(delay<0?t(' min early',' λεπ. νωρίτερα'):t(' min late',' λεπ. αργότερα'))];
    body.querySelectorAll('.ride-stats strong').forEach((b,i)=>b.textContent=values[i]);
    body.querySelectorAll('#follow,.angles button').forEach(b=>b.disabled=!v);
    body.querySelector('.angles').hidden=!v;
    body.querySelector('#follow').hidden=!v;
    status.textContent=v?(v.position.kind==='gps'?t('GPS + estimated motion','GPS + εκτίμηση κίνησης'):t('Timetable estimate','Εκτίμηση βάσει ωραρίου'))+' · '+time(v.position.at)+' · Athens Transit'
      :t('No current position · Athens Transit','Χωρίς τρέχουσα θέση · Athens Transit');
    if(nextStop?.source==='timetable') status.textContent+=t(' · Scheduled times',' · Προγραμματισμένοι χρόνοι');
  }
  function offline() {
    stopFollow();
    active.v=null;
    updateStats();
  }
  function fit(view,collapse=true) {
    stopFollow();
    const coords=view.shape.length?view.shape:view.points.filter(Boolean).map(s=>[s.lon,s.lat]);
    if(!coords.length) return;
    if(compact.matches && collapse) expand(false);
    const bounds=new ml.LngLatBounds();
    coords.forEach(c=>bounds.extend(c));
    map.fitBounds(bounds,{padding:padding(),maxZoom:17,duration:reduced?0:900});
  }
  map.on('click','boarding',e=>{
    if(panel.hidden||map.queryRenderedFeatures(e.point,{layers:['ride-stops']}).length) return;
    board('oasa:'+e.features[0].properties.stop_id);
  });
  map.on('click','ride-stops',e=>{
    const stop=active?.points?.[e.features[0].properties.index];
    if(stop) board(stop.id);
  });
  function close() {
    if(panel.hidden) return;
    session.abort();session=null;
    for(const timer of timers) clearTimeout(timer);
    timers.clear();
    cancelAnimationFrame(frame);
    clear();
    for(const track of fleet.values()) track.marker.remove();
    fleet.clear();busFeed=[];metroFeed=[];
    models.setTrains([]);
    map.setLayoutProperty('boarding','visibility','none');
    map.setLayoutProperty('imagery','visibility','none');
    map.moveLayer('imagery','reference-hit');
    panel.hidden=true;
    $('footer').hidden=false;
    opener.setAttribute('aria-expanded','false');
    cars.visible=home.cars;cars.refresh();
    history.replaceState(null,'',location.pathname+location.search);
    map.flyTo({...home.camera,duration:reduced?0:850});
    opener.focus();
  }
  $('#leave').onclick=close;
  document.addEventListener('keydown',e=>{
    if(!panel.hidden && e.key==='Escape') {
      if(following) stopFollow(); else if(active) directory(); else close();
    }
  });
  function open() {
    session=new AbortController();
    busError=metroError=false;
    home={camera:{center:map.getCenter(),zoom:map.getZoom(),pitch:map.getPitch(),bearing:map.getBearing()},cars:cars.visible};
    cars.visible=false;
    $('footer').hidden=true;panel.hidden=false;
    opener.setAttribute('aria-expanded','true');
    map.setLayoutProperty('boarding','visibility','visible');
    map.moveLayer('imagery','parks');
    map.setLayoutProperty('imagery','visibility','visible');
    const run=new URLSearchParams(location.hash.slice(1)).get('trip');
    if(run && /^(oasa|stasy):run:[\w:@.-]{1,140}$/.test(run)) select(run,null,true);
    else {
      directory();
      fly(centre,15.2);
    }
    poll(false);poll(true);
    frame=requestAnimationFrame(animate);
  }
  return {open,close};
}
