import * as ml from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import './twin.css';
import { facades } from './twin-facades.js';
import { createGreeneryLayer } from './greenery-layer.js';
import { createTrafficLayer } from './traffic-layer.js';

ml.setWorkerUrl(workerUrl);
const $ = selector => document.querySelector(selector);
const greek = localStorage.getItem('kifisia-language') !== 'en';
document.documentElement.lang = greek ? 'el' : 'en';
if (greek) {
  for (const element of document.querySelectorAll('[data-el]')) element.textContent = element.dataset.el;
  $('#language').textContent = 'EN';
}
$('#language').onclick = () => {
  localStorage.setItem('kifisia-language', greek ? 'en' : 'el');
  location.reload();
};
$('#info').onclick = () => $('dialog').showModal();

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const places = [[23.812,38.073], [23.81736,38.08821], [23.84256,38.10684]];
const presets = document.querySelectorAll('nav button:not(#mobility)');
const controls = document.querySelectorAll('#model [aria-pressed]');
controls.forEach(b => b.disabled = true);
const notice = $('output');
const failure = () => {
  notice.hidden = false;
  notice.textContent = greek ? 'Αδυναμία φόρτωσης του χάρτη. Δοκιμάστε ανανέωση.' : 'Map unavailable. Try reloading the page.';
};
async function data(name) {
  const response = await fetch(`${import.meta.env.BASE_URL}data/kifisia-${name}.geojson`);
  if (!response.ok) throw Error(name);
  return response.json();
}

async function start() {
  const map = new ml.Map({
    container: 'map', center: places[0], zoom: reduced ? 17.5 : 16.4, pitch: reduced ? 58 : 36,
    bearing: -25, maxPitch: 72, maxZoom: 21, canvasContextAttributes: { antialias: true },
    attributionControl: false,
    style: { version: 8, sources: {}, layers: [{ id: 'ground', type: 'background', paint: { 'background-color': '#d9dbc9' } }] },
  });
  map.addControl(new ml.NavigationControl({ visualizePitch: true }));
  map.addControl(new ml.AttributionControl({ compact: true }));
  const credits = $('.maplibregl-ctrl-attrib');
  new ResizeObserver(() => {
    $('footer').style.bottom = `calc(${credits.offsetHeight + 20}px + env(safe-area-inset-bottom))`;
    document.documentElement.style.setProperty('--credit-height', `${credits.offsetHeight + 18}px`);
  }).observe(credits);
  const [, buildings, roads, trees, parks, links, rail] = await Promise.all([
    new Promise(resolve => map.once('load', resolve)), data('twin-buildings'), data('traffic-roads'), data('twin-trees'), data('parks'),
    data('twin-paths'), data('metro-line1'),
  ]);
  map.addSource('parks', { type: 'geojson', data: parks, attribution: 'Athens GIS' });
  map.addLayer({ id: 'parks', source: 'parks', type: 'fill', paint: { 'fill-color': '#98b786' } });
  map.addSource('cover', { type: 'image', url: `${import.meta.env.BASE_URL}data/kifisia-tree-cover.png`,
    coordinates: [[23.7677541,38.1225421],[23.8844901,38.1225421],[23.8844901,38.0604421],[23.7677541,38.0604421]] });
  map.addLayer({ id: 'cover', type: 'raster', source: 'cover', paint: { 'raster-opacity': .32 } });
  map.addSource('links', { type: 'geojson', data: links });
  const pathWidth = ['match',['get','highway'],'service',3.3,'pedestrian',5,['footway','steps','path','cycleway'],1.6,5];
  map.addLayer({ id: 'links', source: 'links', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['match',['get','highway'],['footway','steps','path','cycleway','pedestrian'],'#fbf2da','#a7aeaa'],
      'line-width': ['interpolate',['exponential',2],['zoom'],12,['*',pathWidth,.066],21,['*',pathWidth,34]] } });
  map.addSource('rail', { type: 'geojson', data: rail });
  map.addLayer({ id: 'rail', source: 'rail', type: 'line', paint: { 'line-color': '#5c6061',
    'line-width': ['interpolate',['exponential',2],['zoom'],12,.35,21,180] } });
  map.addLayer({ id: 'sleepers', source: 'rail', type: 'line', paint: { 'line-color': '#cac5bc',
    'line-width': ['interpolate',['exponential',2],['zoom'],12,.24,21,125], 'line-dasharray': [.3,.3] } });
  map.addSource('roads', { type: 'geojson', data: roads, attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>' });
  const width = ['match', ['get','highway'], ['primary','motorway','trunk'], 11, 'secondary', 8, 5];
  for (const [id, tint, border] of [['paving','#f8f2de',3], ['road','#909c99',0]]) {
    const size = ['+', width, border];
    map.addLayer({ id, source: 'roads', type: 'line', layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': tint, 'line-width': ['interpolate',['exponential',2],['zoom'],12,['*',size,.066],21,['*',size,34]] } });
  }
  map.addLayer({ id: 'lanes', source: 'roads', type: 'line', minzoom: 16,
    filter: ['in','highway','primary','secondary','trunk','motorway'],
    paint: { 'line-color': '#ede8ce', 'line-dasharray': [6,5], 'line-width': 1.4 } });
  map.addSource('blocks', { type: 'geojson', data: buildings, tolerance: 0, generateId: true,
    attribution: '<a href="https://docs.overturemaps.org/attribution/">Overture Maps · Microsoft</a> · Copernicus · Meta / WRI CHMv2 <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>' });
  map.addLayer({ id: 'shade', source: 'blocks', type: 'fill', filter: ['has','height_m'], paint: {
    'fill-color': '#364932', 'fill-opacity': .21,
    'fill-translate': ['interpolate',['exponential',2],['zoom'],12,['literal',[.4,.6]],20,['literal',[102,154]]],
  } });
  const walls = ['match', ['%', ['id'], 4], 0, '#f2dfc2', 1, '#e1c29f', 2, '#fff3da', '#e3d9c8'];
  map.addLayer({ id: 'buildings', source: 'blocks', type: 'fill-extrusion', filter: ['has','height_m'],
    paint: { 'fill-extrusion-height': ['get','height_m'], 'fill-extrusion-color': walls,
      'fill-extrusion-base': ['match',['get','kind'],['roof','carport'],['-', ['get','height_m'],.35],0] } });
  await new Promise(resolve => map.once('idle', resolve));
  const heightSource = {
    osm: greek ? 'Ύψος από το OpenStreetMap' : 'OpenStreetMap height',
    levels: greek ? 'Όροφοι από το OpenStreetMap × 3,2 μ.' : 'OpenStreetMap floors × 3.2 m',
    grid: greek ? 'Εκτίμηση Copernicus 2021 · κάνναβος 10 μ.' : 'Copernicus 2021 estimate · 10 m grid',
    assumed: greek ? 'Παραδοχή ύψους' : 'Assumed height',
  };
  map.on('click', ['buildings','reference-hit'], event => {
    if (!$('#rides').hidden) return;
    const { height_m, basis, ml: detected } = event.features[0].properties;
    const footprint = detected ? (greek ? 'Αυτόματη ανίχνευση · Microsoft / Overture' : 'Machine-detected · Microsoft / Overture') : 'OpenStreetMap';
    const height = basis === 'unknown' ? (greek ? 'Άγνωστο ύψος · Μόνο στη σύγκριση' : 'Unknown height · Comparison only')
      : `${heightSource[basis]} · ${height_m} m`;
    new ml.Popup({ maxWidth: '230px' }).setLngLat(event.lngLat)
      .setText(`${greek ? 'Περίγραμμα' : 'Footprint'} · ${footprint}\n${height}`).addTo(map);
  });
  const details = facades(map, buildings.features);
  map.addLayer(details);
  const greenery = createGreeneryLayer(map, trees.features);
  map.addLayer(greenery);
  const cars = createTrafficLayer(map, { trueScale: true });
  map.addLayer(cars);
  cars.visible = !reduced;
  cars.setRoads(roads);
  $('#cars').setAttribute('aria-pressed', cars.visible);
  map.addSource('esri', { type: 'raster', tileSize: 256, maxzoom: 19,
    tiles: ['https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Esri, Maxar, Earthstar Geographics, and the GIS User Community' });
  const hidden = { visibility: 'none' };
  map.addLayer({ id: 'imagery', type: 'raster', source: 'esri', layout: hidden });
  map.addLayer({ id: 'reference-hit', type: 'fill', source: 'blocks', layout: hidden, paint: { 'fill-opacity': 0 } });
  map.addLayer({ id: 'outlines', type: 'line', source: 'blocks', layout: hidden, paint: {
    'line-width': 1.6, 'line-color': ['case',['has','ml'],'#ffcc58','#73faff'] } });
  let pose;
  const compare = $('#compare');
  map.on('error', event => {
    if (event.sourceId !== 'esri' || compare.getAttribute('aria-pressed') !== 'true') return;
    notice.textContent = greek ? 'Ορισμένες εικόνες Esri δεν φορτώθηκαν.' : 'Some Esri tiles could not load.';
    notice.hidden = false;
  });
  compare.disabled = false;
  compare.onclick = () => {
    notice.hidden = true;
    const on = compare.getAttribute('aria-pressed') !== 'true';
    compare.setAttribute('aria-pressed', on);
    compare.textContent = on ? (greek ? 'Επιστροφή στο 3D' : 'Return to 3D')
      : (greek ? compare.dataset.el : 'Compare with Esri imagery');
    if (on) pose = { pitch: map.getPitch(), bearing: map.getBearing() };
    for (const id of ['imagery','reference-hit','outlines']) map.setLayoutProperty(id,'visibility',on ? 'visible' : 'none');
    for (const id of ['buildings','shade']) map.setLayoutProperty(id,'visibility',on ? 'none' : 'visible');
    controls.forEach(button => button.disabled = on);
    $('#legend').hidden = !on;
    $('#model').hidden = on;
    greenery.visible = !on;
    actions.detail(!on && $('#detail').getAttribute('aria-pressed') === 'true');
    actions.cars(!on && $('#cars').getAttribute('aria-pressed') === 'true');
    map.easeTo({ ...(on ? { pitch: 0, bearing: 0 } : pose), duration: reduced ? 0 : 650 });
  };
  const actions = {
    detail(on) { details.visible = on; details.refresh(); },
    cars(on) { cars.visible = on; cars.refresh(); map.triggerRepaint(); },
    light(on) {
      details.dusk = on;
      details.refresh();
      map.setPaintProperty('buildings','fill-extrusion-color', on ? '#a9999e' : walls);
      map.setPaintProperty('ground','background-color', on ? '#455460' : '#d9dbc9');
      map.setPaintProperty('parks','fill-color', on ? '#344e48' : '#98b786');
      map.setPaintProperty('road','line-color', on ? '#354456' : '#909c99');
      map.setPaintProperty('paving','line-color', on ? '#787e85' : '#f8f2de');
      map.setPaintProperty('links','line-opacity', on ? .38 : 1);
    },
  };
  controls.forEach(button => {
    button.disabled = false;
    button.onclick = () => {
      const on = button.getAttribute('aria-pressed') !== 'true';
      actions[button.id](on);
      button.setAttribute('aria-pressed', on);
    };
  });
  function focus(index) {
    presets.forEach((b,i) => b.setAttribute('aria-pressed', i === index));
    const flat = compare.getAttribute('aria-pressed') === 'true';
    map.flyTo({ center: places[index], zoom: 17.5, pitch: flat ? 0 : 58, bearing: flat ? 0 : -25, duration: reduced ? 0 : 1550 });
  }
  presets.forEach((button,i) => button.onclick = () => focus(i));
  map.on('dragstart', () => presets.forEach(b => b.setAttribute('aria-pressed', false)));
  notice.hidden = true;
  focus(0);
  const mobility = $('#mobility');
  let rides;
  mobility.onclick = async () => {
    if (rides && !$('#rides').hidden) return rides.close();
    mobility.disabled = true;
    try {
      if (!rides) {
        const { initMobility } = await import('./mobility.js');
        rides = initMobility(map, { greek, reduced, cars, details, greenery });
      }
      if (compare.getAttribute('aria-pressed') === 'true') compare.click();
      rides.open();
    } finally { mobility.disabled = false; }
  };
  mobility.disabled = false;
  if (location.hash.startsWith('#trip=') || location.hash === '#mobility') mobility.click();
}
start().catch(error => { console.error(error); failure(); });
