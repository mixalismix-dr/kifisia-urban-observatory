const api = 'https://transit.haroldpoi.dev';
const normalize = (value) => value.toLocaleLowerCase('el').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ς/g, 'σ');

export function transitIntent(question) {
  const text = normalize(question.trim());
  if (/μετρο|ησαπ|συρμ|γραμμη 1|metro|train|line 1|\bm1\b/.test(text)) return { type: 'metro' };
  const bus = text.match(/(?:^|[^a-z0-9α-ω])([a-zα-ω]\d{1,3}|\d{2,3})(?=$|[^a-z0-9α-ω])/);
  return bus ? { type: 'bus', line: bus[1].toUpperCase() } : { type: 'unknown' };
}

export function findMetroStop(line, question) {
  const text = normalize(question);
  const words = text.split(/[^a-z0-9α-ω]+/);
  return Object.values(line.stops || {}).find((stop) => [stop.name, stop.name_en].some((name) => {
    const key = normalize(name || '');
    return key.length > 3 ? text.includes(key) : words.includes(key);
  }));
}

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export function initTransitAssistant(map, maplibregl) {
  const root = document.querySelector('#transit-assistant');
  const panel = document.querySelector('#transit-panel');
  const launcher = document.querySelector('#transit-launcher');
  const answer = document.querySelector('#transit-answer');
  const input = document.querySelector('#transit-query');
  const submit = document.querySelector('#transit-submit');
  const greek = () => document.documentElement.lang === 'el';
  const tr = (en, el) => greek() ? el : en;
  let result;
  let request = 0;
  let metroLine;
  let marker;
  let panelOpen = false;
  let panelAnimation;
  let shownResult;
  const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function setLabels() {
    root.setAttribute('aria-label', tr('Transit help', 'Βοήθεια για τις συγκοινωνίες'));
    document.querySelector('#transit-eyebrow').textContent = tr('PUBLIC TRANSPORT', 'ΔΗΜΟΣΙΕΣ ΣΥΓΚΟΙΝΩΝΙΕΣ');
    document.querySelector('#transit-title').textContent = tr('Transit help', 'Συγκοινωνίες');
    document.querySelector('#transit-intro').textContent = tr('Ask about Line 1 departures or where a bus was last reported.', 'Ρωτήστε για αναχωρήσεις της Γραμμής 1 ή για την τελευταία αναφερόμενη θέση ενός λεωφορείου.');
    document.querySelector('#transit-close').setAttribute('aria-label', tr('Close transit help', 'Κλείσιμο βοήθειας συγκοινωνιών'));
    document.querySelector('.transit-assistant__examples').setAttribute('aria-label', tr('Example questions', 'Ενδεικτικές ερωτήσεις'));
    document.querySelector('[data-transit-example="metro"]').textContent = tr('Next train from Kifissia', 'Επόμενος συρμός από Κηφισιά');
    document.querySelector('[data-transit-example="bus"]').textContent = tr('Where is bus 721?', 'Πού είναι το 721;');
    document.querySelector('#transit-question-label').textContent = tr('Your question', 'Η ερώτησή σας');
    input.placeholder = tr('e.g. Where is bus 721?', 'π.χ. Πού είναι το 721;');
    submit.textContent = tr('Ask', 'Ρωτήστε');
    document.querySelector('.transit-assistant__source').textContent = tr('Source: Athens Transit API ↗', 'Πηγή: Athens Transit API ↗');
    launcher.querySelector('span').textContent = !panelOpen && result ? tr('Back to answer', 'Πίσω στην απάντηση') : tr('Transit help', 'Συγκοινωνίες');
    renderAnswer();
  }

  function openPanel() {
    panelOpen = true;
    panelAnimation?.cancel();
    panel.hidden = false;
    panel.inert = false;
    panel.removeAttribute('aria-hidden');
    launcher.setAttribute('aria-expanded', 'true');
    setLabels();
    if (!reducedMotion()) panelAnimation = panel.animate([
      { opacity: 0, transform: 'translateY(9px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' });
    input.focus();
  }

  function closePanel() {
    if (!panelOpen) return;
    panelOpen = false;
    panelAnimation?.cancel();
    panel.inert = true;
    panel.setAttribute('aria-hidden', 'true');
    launcher.setAttribute('aria-expanded', 'false');
    setLabels();
    launcher.focus();
    if (reducedMotion()) { panel.hidden = true; return; }
    panelAnimation = panel.animate([
      { opacity: 1, transform: 'translateY(0)' },
      { opacity: 0, transform: 'translateY(9px)' },
    ], { duration: 160, easing: 'ease-in' });
    panelAnimation.finished.then(() => { if (!panelOpen) panel.hidden = true; }).catch(() => {});
  }

  function showOnMap(point, label, note) {
    if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) return;
    marker?.remove();
    const pin = document.createElement('span');
    pin.className = 'transit-map-marker';
    pin.textContent = label;
    marker = new maplibregl.Marker({ element: pin, anchor: 'bottom' })
      .setLngLat(point)
      .setPopup(new maplibregl.Popup({ className: 'transit-map-popup', offset: 18 }).setText(note))
      .addTo(map);
    closePanel();
    map.flyTo({ center: point, zoom: 16, pitch: 45, duration: reducedMotion() ? 0 : 900 });
    marker.togglePopup();
  }

  function addText(parent, tag, className, value) {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = value;
    parent.append(element);
    return element;
  }

  function mapButton(parent, point, label, note, positionAt) {
    const button = addText(parent, 'button', 'transit-assistant__map', tr('Show on map ↗', 'Δείξε στον χάρτη ↗'));
    button.type = 'button';
    button.setAttribute('aria-label', `${tr('Show on map', 'Δείξε στον χάρτη')}: ${label}`);
    button.addEventListener('click', () => {
      if (positionAt && Date.now() / 1000 - positionAt > 300) {
        result = { type: 'expired' };
        renderAnswer();
        return;
      }
      showOnMap(point, label, note);
    });
  }

  function renderAnswer() {
    const changed = shownResult !== result;
    shownResult = result;
    answer.replaceChildren();
    if (!result) return;
    if (result.type === 'loading') {
      addText(answer, 'p', 'transit-assistant__message', tr('Checking the transit feed…', 'Έλεγχος δεδομένων συγκοινωνιών…'));
    } else if (result.type === 'unknown') {
      addText(answer, 'p', 'transit-assistant__message', tr('Ask about a Line 1 station or a bus line number.', 'Ρωτήστε για έναν σταθμό της Γραμμής 1 ή για έναν αριθμό λεωφορειακής γραμμής.'));
    } else if (result.type === 'error') {
      addText(answer, 'p', 'transit-assistant__message', tr('Transit information is unavailable right now. Please try again shortly.', 'Οι πληροφορίες συγκοινωνιών δεν είναι διαθέσιμες αυτή τη στιγμή. Δοκιμάστε ξανά σε λίγο.'));
    } else if (result.type === 'expired') {
      addText(answer, 'p', 'transit-assistant__message', tr('The reported bus position is now over five minutes old. Ask again for a fresh location.', 'Η αναφερόμενη θέση του λεωφορείου είναι πλέον παλαιότερη των πέντε λεπτών. Ρωτήστε ξανά για νέα θέση.'));
    } else if (result.type === 'station-needed') {
      addText(answer, 'p', 'transit-assistant__message', tr('Name a Line 1 station, for example Kifissia or Marousi.', 'Γράψτε έναν σταθμό της Γραμμής 1, για παράδειγμα Κηφισιά ή Μαρούσι.'));
    } else if (result.type === 'metro') {
      const { stop, arrivals, indicative, line } = result;
      const name = greek() ? stop.name : stop.name_en || stop.name;
      addText(answer, 'strong', 'transit-assistant__result-title', `${tr('Line 1', 'Γραμμή 1')} · ${name}`);
      if (arrivals.length) {
        const list = addText(answer, 'ul', 'transit-assistant__departures', '');
        for (const arrival of arrivals) {
          const item = document.createElement('li');
          const time = new Date(arrival.at * 1000).toLocaleTimeString(greek() ? 'el-GR' : 'en-GB', { timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
          const namedStop = Object.values(line.stops).find((candidate) => normalize(candidate.name || '') === normalize(arrival.headsign));
          const destination = greek() ? `Προορισμός: ${namedStop?.name || arrival.headsign}` : `to ${namedStop?.name_en || arrival.headsign}`;
          addText(item, 'b', '', time);
          addText(item, 'span', '', destination);
          list.append(item);
        }
      } else addText(answer, 'p', 'transit-assistant__message', tr('No upcoming departures are listed.', 'Δεν εμφανίζονται προσεχείς αναχωρήσεις.'));
      addText(answer, 'p', 'transit-assistant__caveat', indicative
        ? tr('Indicative timetable: the STASY feed has expired. These are not live arrivals.', 'Ενδεικτικό πρόγραμμα: η ισχύς των δεδομένων ΣΤΑΣΥ έχει λήξει. Δεν πρόκειται για αφίξεις πραγματικού χρόνου.')
        : tr('Scheduled times, not live train arrivals.', 'Προγραμματισμένες ώρες, όχι αφίξεις πραγματικού χρόνου.'));
      mapButton(answer, [stop.lon, stop.lat], `M1 ${name}`, `${name} · ${tr('Line 1 station', 'Σταθμός Γραμμής 1')}`);
    } else if (result.type === 'bus') {
      addText(answer, 'strong', 'transit-assistant__result-title', `${tr('Bus', 'Λεωφορείο')} ${result.line}`);
      if (!result.vehicles.length) {
        addText(answer, 'p', 'transit-assistant__message', tr('No recently reported vehicles on this line.', 'Δεν υπάρχουν πρόσφατα αναφερόμενα οχήματα σε αυτή τη γραμμή.'));
      } else {
        addText(answer, 'p', 'transit-assistant__caveat', tr('Last reported GPS positions. Choose a vehicle to locate it on the map.', 'Τελευταίες αναφερόμενες θέσεις GPS. Επιλέξτε όχημα για να το εντοπίσετε στον χάρτη.'));
        const list = addText(answer, 'ul', 'transit-assistant__vehicles', '');
        for (const vehicle of result.vehicles) {
          const item = document.createElement('li');
          const age = Math.max(0, Math.round((Date.now() / 1000 - vehicle.position_at) / 60));
          const direction = vehicle.trip_label?.replace(/^\d{1,2}:\d{2}\s*/, '') || tr('Direction unavailable', 'Κατεύθυνση μη διαθέσιμη');
          addText(item, 'b', '', direction);
          addText(item, 'small', '', `${tr('Vehicle', 'Όχημα')} ${vehicle.id} · ${age === 0 ? tr('reported just now', 'μόλις αναφέρθηκε') : tr(`reported ${age} min ago`, `θέση πριν από ${age} λεπτά`)}`);
          const reported = new Date(vehicle.position_at * 1000).toLocaleTimeString(greek() ? 'el-GR' : 'en-GB', { timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
          mapButton(item, [vehicle.lon, vehicle.lat], `${result.line} · ${vehicle.id}`, `${tr('Bus', 'Λεωφορείο')} ${result.line} · ${tr('last reported', 'τελευταία αναφορά')} ${reported}`, vehicle.position_at);
          list.append(item);
        }
        if (result.total > result.vehicles.length) addText(answer, 'p', 'transit-assistant__caveat', tr(`Showing ${result.vehicles.length} of ${result.total} recent vehicles, nearest Kifissia first.`, `Εμφανίζονται ${result.vehicles.length} από ${result.total} πρόσφατα οχήματα, με πρώτο το πλησιέστερο στην Κηφισιά.`));
      }
    }
    if (changed && !reducedMotion()) answer.animate([
      { opacity: 0, transform: 'translateY(5px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 170, easing: 'ease-out' });
  }

  async function ask(question) {
    const id = ++request;
    marker?.remove();
    marker = null;
    const intent = transitIntent(question);
    if (intent.type === 'unknown') { result = intent; renderAnswer(); return; }
    result = { type: 'loading' };
    renderAnswer();
    submit.disabled = true;
    try {
      if (intent.type === 'bus') {
        const data = await getJson(`${api}/v1/lines/${encodeURIComponent(intent.line)}`);
        if (!Array.isArray(data.vehicles) || typeof data.line !== 'string') throw new Error('Invalid bus data');
        const now = Date.now() / 1000;
        const vehicles = data.vehicles.filter((vehicle) => Number.isFinite(vehicle.lat) && Number.isFinite(vehicle.lon)
          && vehicle.lat >= 37.5 && vehicle.lat <= 38.5 && vehicle.lon >= 22.9 && vehicle.lon <= 24.5
          && Number.isFinite(vehicle.position_at) && vehicle.position_at <= now + 30 && now - vehicle.position_at <= 300)
          .sort((a, b) => Math.hypot(a.lon - 23.8082, a.lat - 38.0736) - Math.hypot(b.lon - 23.8082, b.lat - 38.0736));
        if (id === request) result = { type: 'bus', line: intent.line, vehicles: vehicles.slice(0, 8), total: vehicles.length };
      } else {
        if (!metroLine) metroLine = getJson(`${api}/v2/lines/stasy%3AM1`).catch((error) => { metroLine = null; throw error; });
        const line = await metroLine;
        if (line.line?.id !== 'stasy:M1' || !line.stops) throw new Error('Invalid metro data');
        const stop = findMetroStop(line, question);
        if (!stop) { if (id === request) result = { type: 'station-needed' }; }
        else {
          const data = await getJson(`${api}/v2/stops/${encodeURIComponent(stop.id)}`);
          if (data.stop?.id !== stop.id || !Array.isArray(data.arrivals)) throw new Error('Invalid departures');
          const arrivals = data.arrivals.filter((arrival) => arrival.line === 'stasy:M1' && Number.isFinite(arrival.at) && arrival.at >= Date.now() / 1000).slice(0, 4);
          const indicative = data.sources?.some((source) => source.id === 'stasy' && source.state === 'indicative');
          if (id === request) result = { type: 'metro', line, stop, arrivals, indicative };
        }
      }
    } catch {
      if (id === request) result = { type: 'error' };
    } finally {
      if (id === request) { submit.disabled = false; setLabels(); }
    }
  }

  launcher.addEventListener('click', () => panelOpen ? closePanel() : openPanel());
  document.querySelector('#transit-close').addEventListener('click', closePanel);
  document.querySelector('#transit-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (question) void ask(question);
  });
  root.querySelectorAll('[data-transit-example]').forEach((button) => button.addEventListener('click', () => {
    input.value = button.dataset.transitExample === 'metro'
      ? tr('When is the next train from Kifissia?', 'Πότε φεύγει ο επόμενος συρμός από την Κηφισιά;')
      : tr('Where is bus 721?', 'Πού είναι το 721;');
    void ask(input.value);
  }));
  root.addEventListener('keydown', (event) => { if (event.key === 'Escape' && panelOpen) closePanel(); });
  document.querySelector('#language-select').addEventListener('change', setLabels);
  setLabels();
}
