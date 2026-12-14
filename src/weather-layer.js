import * as maplibregl from 'maplibre-gl';
import * as THREE from 'three';

const origin = maplibregl.MercatorCoordinate.fromLngLat([23.8082, 38.0736]);
const metres = origin.meterInMercatorCoordinateUnits();
const anchors = [[23.8082, 38.0736], [23.8174, 38.0882], [23.8426, 38.1068]].map((point) => {
  const coordinate = maplibregl.MercatorCoordinate.fromLngLat(point);
  return [(coordinate.x - origin.x) / metres, (coordinate.y - origin.y) / metres];
});
const weatherUrl = 'https://api.open-meteo.com/v1/forecast?latitude=38.0736&longitude=23.8082&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,is_day&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Europe%2FAthens&forecast_days=5';

export function weatherKind(code) {
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snow';
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 97, 99].includes(code)) return 'rain';
  if ([2, 3, 45, 48].includes(code)) return 'cloud';
  return 'clear';
}

function condition(code, greek) {
  const descriptions = {
    clear: ['Clear sky', 'Αίθριος ουρανός'],
    cloud: ['Cloudy', 'Νεφώσεις'],
    rain: ['Rain or showers', 'Βροχή ή όμβροι'],
    snow: ['Snow', 'Χιονόπτωση'],
  };
  if ([45, 48].includes(code)) return greek ? 'Ομίχλη' : 'Fog';
  if ([95, 96, 97, 99].includes(code)) return greek ? 'Καταιγίδα' : 'Thunderstorm';
  if (code === 1) return greek ? 'Σχεδόν αίθριος' : 'Mainly clear';
  if (code === 2) return greek ? 'Λίγες νεφώσεις' : 'Partly cloudy';
  return descriptions[weatherKind(code)][greek ? 1 : 0];
}

function weatherIcon(code, isDay = true) {
  const kind = weatherKind(code);
  return kind === 'snow' ? '❄' : kind === 'rain' ? '☂' : kind === 'cloud' ? '☁' : isDay ? '☀' : '☾';
}

export function forecastPeriods(data, view) {
  const series = view === 'daily' ? data.daily : data.hourly;
  const start = view === 'daily' ? 0 : series.time.findIndex((time) => time > data.current.time);
  if (start < 0) return [];
  return series.time.slice(start, start + (view === 'daily' ? 5 : 4)).map((time, index) => {
    const i = start + index;
    return {
      time, code: series.weather_code[i],
      temperature: view === 'daily' ? series.temperature_2m_max[i] : series.temperature_2m[i],
      minimum: view === 'daily' ? series.temperature_2m_min[i] : null,
      rain: view === 'daily' ? series.precipitation_probability_max[i] : series.precipitation_probability[i],
    };
  });
}

function createWeatherLayer(map) {
  return {
    id: 'illustrative-weather-3d', type: 'custom', renderingMode: '3d', visible: false,
    onAdd(_, gl) {
      this.scene = new THREE.Scene();
      this.camera = new THREE.Camera();
      this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl });
      this.renderer.autoClear = false;
      this.group = new THREE.Group();
      this.scene.add(this.group);
      this.cloudGeometry = new THREE.SphereGeometry(1, 10, 7);
      this.cloudMaterial = new THREE.MeshBasicMaterial({ color: '#e8eef0', transparent: true, opacity: 0.24, depthWrite: false });
      this.rainMaterial = new THREE.LineBasicMaterial({ color: '#a8d7e5', transparent: true, opacity: 0.55, depthWrite: false });
      this.snowMaterial = new THREE.PointsMaterial({ color: '#ffffff', size: 5, sizeAttenuation: false, transparent: true, opacity: 0.82, depthWrite: false });
      this.precipitation = null;
      this.positions = null;
    },
    setWeather(current) {
      if (!this.group) return;
      this.group.clear();
      this.precipitation?.geometry.dispose();
      this.precipitation = null;
      this.positions = null;
      const kind = weatherKind(current.weather_code);
      const cloudsPerAnchor = kind === 'clear' ? (current.cloud_cover > 20 ? 1 : 0) : 3;
      for (const [cx, cy] of anchors) {
        for (let i = 0; i < cloudsPerAnchor; i++) {
          const x = cx + (i - 1) * 280;
          const y = cy + (i % 2) * 220;
          for (let lobe = 0; lobe < 3; lobe++) {
            const mesh = new THREE.Mesh(this.cloudGeometry, this.cloudMaterial);
            mesh.position.set(x + (lobe - 1) * 48, y + (lobe % 2) * 18, 175 + (lobe % 2) * 18);
            mesh.scale.set(125, 75, 32);
            this.group.add(mesh);
          }
        }
      }
      if (kind === 'rain' || kind === 'snow') {
        const count = kind === 'rain' ? 180 : 120;
        const stride = kind === 'rain' ? 6 : 3;
        this.positions = new Float32Array(count * stride);
        for (let i = 0; i < count; i++) {
          const [cx, cy] = anchors[i % anchors.length];
          const x = cx + Math.sin(i * 19.7) * 420;
          const y = cy + Math.sin(i * 8.3) * 420;
          const z = 35 + (i * 43 % 130);
          const j = i * stride;
          this.positions.set([x, y, z], j);
          if (stride === 6) this.positions.set([x + 4, y + 2, z - 13], j + 3);
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
        this.precipitation = kind === 'rain'
          ? new THREE.LineSegments(geometry, this.rainMaterial)
          : new THREE.Points(geometry, this.snowMaterial);
        this.group.add(this.precipitation);
      }
      map.triggerRepaint();
    },
    render(_, args) {
      if (!this.visible || map.getZoom() < 12.5 || !this.group.children.length) return;
      if (this.positions && !matchMedia('(prefers-reduced-motion: reduce)').matches && !document.hidden) {
        const stride = this.precipitation.isLineSegments ? 6 : 3;
        for (let j = 0; j < this.positions.length; j += stride) {
          let z = this.positions[j + 2] - (stride === 6 ? 1.5 : 0.45);
          if (z < 25) z = 165;
          this.positions[j + 2] = z;
          if (stride === 6) this.positions[j + 5] = z - 13;
        }
        this.precipitation.geometry.attributes.position.needsUpdate = true;
      }
      const projection = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix);
      const local = new THREE.Matrix4().makeTranslation(origin.x, origin.y, 0).scale(new THREE.Vector3(metres, metres, metres));
      this.camera.projectionMatrix.copy(projection.multiply(local));
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
      this.renderer.resetState();
      this.renderer.render(this.scene, this.camera);
    },
    onRemove() {
      this.precipitation?.geometry.dispose();
      this.cloudGeometry.dispose();
      this.cloudMaterial.dispose();
      this.rainMaterial.dispose();
      this.snowMaterial.dispose();
      this.renderer.dispose();
    },
  };
}

export function initWeather(map, updateLegend) {
  const card = document.querySelector('#weather-card');
  const toggle = document.querySelector('#weather-map-toggle');
  const status = document.querySelector('#weather-status');
  const layer = createWeatherLayer(map);
  map.addLayer(layer);
  const narrowScreen = matchMedia('(max-width: 900px)');
  if (narrowScreen.matches) card.open = false;
  narrowScreen.addEventListener('change', (event) => { if (event.matches) card.open = false; });
  let latest;
  let lastFetch = 0;
  let refreshFailed = false;
  let forecastView = 'hourly';
  const render = () => {
    if (!latest) return;
    const greek = document.documentElement.lang === 'el';
    const current = latest.current;
    const kind = weatherKind(current.weather_code);
    document.querySelector('#weather-icon').textContent = weatherIcon(current.weather_code, current.is_day);
    document.querySelector('#weather-temperature').textContent = `${Math.round(current.temperature_2m)}°`;
    document.querySelector('#weather-condition').textContent = condition(current.weather_code, greek);
    document.querySelector('#weather-feels').textContent = `${Math.round(current.apparent_temperature)} °C`;
    document.querySelector('#weather-humidity').textContent = `${Math.round(current.relative_humidity_2m)}%`;
    const directions = greek ? ['Β', 'ΒΑ', 'Α', 'ΝΑ', 'Ν', 'ΝΔ', 'Δ', 'ΒΔ'] : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const direction = directions[Math.round(current.wind_direction_10m / 45) % 8];
    document.querySelector('#weather-wind').textContent = `${Math.round(current.wind_speed_10m)} km/h ${direction}`;
    document.querySelector('#weather-rain').textContent = `${Number(current.precipitation).toFixed(1)} mm`;
    document.querySelector('#weather-time').textContent = new Date(`${current.time}Z`).toLocaleString(greek ? 'el-GR' : 'en-GB', {
      timeZone: 'UTC', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    });
    const strip = document.querySelector('#weather-forecast');
    card.dataset.forecastView = forecastView;
    strip.replaceChildren();
    document.querySelector('#weather-forecast-caption').textContent = forecastView === 'daily'
      ? (greek ? 'Μέγιστη πιθανότητα υετού ανά ημέρα' : 'Maximum precipitation chance each day')
      : (greek ? 'Πιθανότητα υετού ανά ώρα' : 'Precipitation chance each hour');
    for (const period of forecastPeriods(latest, forecastView)) {
      const item = document.createElement('div');
      item.className = 'weather-card__period';
      const label = document.createElement('span');
      label.textContent = forecastView === 'daily'
        ? new Date(`${period.time}T12:00Z`).toLocaleDateString(greek ? 'el-GR' : 'en-GB', { timeZone: 'UTC', weekday: 'short' })
        : period.time.slice(11, 16);
      const icon = document.createElement('i');
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = weatherIcon(period.code, forecastView === 'daily' || Number(period.time.slice(11, 13)) >= 7 && Number(period.time.slice(11, 13)) < 19);
      const temperature = document.createElement('b');
      temperature.textContent = forecastView === 'daily' ? `${Math.round(period.temperature)}°/${Math.round(period.minimum)}°` : `${Math.round(period.temperature)}°`;
      const rain = document.createElement('small');
      rain.textContent = `${Math.round(period.rain)}%`;
      rain.setAttribute('aria-label', `${greek ? 'Πιθανότητα υετού' : 'Precipitation chance'} ${Math.round(period.rain)}%`);
      item.append(label, icon, temperature, rain);
      strip.append(item);
    }
    const hasEffect = kind !== 'clear' || current.cloud_cover > 20;
    const stale = Date.now() - lastFetch > 2 * 60 * 60 * 1000;
    status.textContent = stale
      ? (greek ? 'Τα στοιχεία καιρού δεν είναι πλέον πρόσφατα.' : 'Weather data are no longer recent.')
      : refreshFailed
        ? (greek ? 'Η ενημέρωση απέτυχε· εμφανίζεται η τελευταία διαθέσιμη πρόγνωση.' : 'Update failed; showing the last available forecast.')
        : hasEffect ? '' : (greek ? 'Αίθριος ουρανός: χωρίς επικάλυψη στον χάρτη.' : 'Clear sky: no map overlay.');
    toggle.disabled = stale || !hasEffect;
    layer.setWeather(current);
    layer.visible = toggle.checked && !toggle.disabled;
    map.triggerRepaint();
    updateLegend();
  };
  async function refresh() {
    if (document.hidden) return;
    try {
      const response = await fetch(weatherUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      const current = data.current;
      if (!Number.isFinite(current?.temperature_2m) || !Number.isFinite(current?.apparent_temperature) ||
          !Number.isFinite(current?.relative_humidity_2m) || !Number.isFinite(current?.wind_speed_10m) ||
          !Number.isFinite(current?.precipitation) || !Number.isFinite(current?.wind_direction_10m) ||
          !Number.isInteger(current?.weather_code) ||
          !Number.isFinite(current?.cloud_cover) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(current?.time) ||
          !Number.isFinite(data.utc_offset_seconds)) throw new Error('Invalid weather response');
      if (!['hourly', 'daily'].every((key) => {
        const series = data[key];
        const fields = key === 'daily' ? ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_probability_max'] : ['weather_code', 'temperature_2m', 'precipitation_probability'];
        return Array.isArray(series?.time) && series.time.length >= 5 && fields.every((field) => Array.isArray(series[field]) && series[field].length === series.time.length && series[field].every(Number.isFinite));
      })) throw new Error('Invalid forecast response');
      const validAt = Date.parse(`${current.time}Z`) - data.utc_offset_seconds * 1000;
      if (Math.abs(Date.now() - validAt) > 2 * 60 * 60 * 1000) throw new Error('Weather model time is stale');
      latest = data;
      lastFetch = Date.now();
      refreshFailed = false;
      render();
    } catch {
      if (!latest) {
        document.querySelector('#weather-condition').textContent = document.documentElement.lang === 'el' ? 'Μη διαθέσιμος' : 'Unavailable';
        status.textContent = document.documentElement.lang === 'el' ? 'Ο καιρός δεν είναι διαθέσιμος τώρα.' : 'Weather is unavailable right now.';
        layer.visible = false;
        toggle.disabled = true;
      } else {
        refreshFailed = true;
        render();
      }
    }
  }
  toggle.addEventListener('change', () => { layer.visible = toggle.checked && !!latest; map.triggerRepaint(); updateLegend(); });
  document.querySelectorAll('[data-weather-view]').forEach((button) => button.addEventListener('click', () => {
    forecastView = button.dataset.weatherView;
    document.querySelectorAll('[data-weather-view]').forEach((option) => { option.setAttribute('aria-pressed', String(option === button)); });
    if (latest) {
      render();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) document.querySelector('#weather-forecast').animate([
        { opacity: 0, transform: 'translateY(4px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ], { duration: 140, easing: 'ease-out' });
    }
  }));
  document.querySelector('#language-select').addEventListener('change', () => queueMicrotask(() => {
    if (latest) render();
    else if (status.textContent) {
      document.querySelector('#weather-condition').textContent = document.documentElement.lang === 'el' ? 'Μη διαθέσιμος' : 'Unavailable';
      status.textContent = document.documentElement.lang === 'el' ? 'Ο καιρός δεν είναι διαθέσιμος τώρα.' : 'Weather is unavailable right now.';
    }
  }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastFetch > 15 * 60 * 1000) void refresh(); });
  setInterval(() => { if (layer.visible && layer.positions && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) map.triggerRepaint(); }, 80);
  setInterval(refresh, 15 * 60 * 1000);
  void refresh();
}
