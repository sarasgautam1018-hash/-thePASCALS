/*
  script.js
  - Detects user location (geolocation)
  - Fetches air quality data from Open-Meteo's air-quality endpoint
  - Converts PM2.5 to US EPA AQI (approximate)
  - Updates the UI, animates the circular AQI indicator
  - Handles loading, errors, and provides advice based on AQI

  Notes: Open-Meteo's air-quality API is free and requires no token.
*/

let selectors = null;
let state = { lat: null, lon: null };

// small helpers
function debounce(fn, wait) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":"&#39;"}[c]));
}

function getSelectors() {
  return {
    location: document.getElementById('location'),
    aqiValue: document.getElementById('aqiValue'),
    aqiCategory: document.getElementById('aqiCategory'),
    aqiAdvice: document.getElementById('aqiAdvice'),
    pollutantList: document.getElementById('pollutantList'),
    ring: document.querySelector('.ring'),
    ringValue: document.querySelector('.ring-value'),
    dataSource: document.getElementById('dataSource'),
    tipsList: document.getElementById('tipsList'),
    // Saved-locations UI
    savedList: document.getElementById('savedList'),
    saveName: document.getElementById('saveName'),
    saveBtn: document.getElementById('saveBtn'),
    refreshBtn: document.getElementById('refreshBtn'),
    // new features
    modeToggle: document.getElementById('modeToggle'),
    manualLocation: document.getElementById('manualLocation'),
    suggestions: document.getElementById('suggestions'),
    locSearchBtn: document.getElementById('locSearchBtn'),
    mapEl: document.getElementById('map'),
    trendChartCanvas: document.getElementById('trendChart'),
    exportBtn: document.getElementById('exportBtn'),
    importBtn: document.getElementById('importBtn'),
    importFile: document.getElementById('importFile')
  };
}

function showLoading() {
  if (document.querySelector('.loading-overlay')) return;
  const el = document.createElement('div');
  el.className = 'loading-overlay';
  el.innerHTML = '<div class="loader" aria-hidden="true"></div>';
  document.body.appendChild(el);
}

function hideLoading() {
  const el = document.querySelector('.loading-overlay');
  if (el) el.remove();
}

function showError(msg) {
  hideLoading();
  selectors.location.textContent = msg;
}

// AQI conversion for PM2.5 -> US AQI using breakpoints
// Reference: EPA breakpoints
function pm25ToAQI(pm) {
  if (pm == null || isNaN(pm)) return null;
  const breaks = [
    { cLow: 0.0, cHigh: 12.0, iLow: 0, iHigh: 50 },
    { cLow: 12.1, cHigh: 35.4, iLow: 51, iHigh: 100 },
    { cLow: 35.5, cHigh: 55.4, iLow: 101, iHigh: 150 },
    { cLow: 55.5, cHigh: 150.4, iLow: 151, iHigh: 200 },
    { cLow: 150.5, cHigh: 250.4, iLow: 201, iHigh: 300 },
    { cLow: 250.5, cHigh: 350.4, iLow: 301, iHigh: 400 },
    { cLow: 350.5, cHigh: 500.4, iLow: 401, iHigh: 500 }
  ];
  for (const b of breaks) {
    if (pm >= b.cLow && pm <= b.cHigh) {
      const aqi = ((b.iHigh - b.iLow)/(b.cHigh - b.cLow))*(pm - b.cLow) + b.iLow;
      return Math.round(aqi);
    }
  }
  return 500;
}

function aqiCategory(aqi) {
  if (aqi == null) return { cat: 'Unknown', color: '#999', advice: 'No data' };
  if (aqi <= 50) return { cat: 'Good', color: '#55A84F', advice: 'Air quality is satisfactory. Enjoy your usual outdoor activities.' };
  if (aqi <= 100) return { cat: 'Moderate', color: '#F0B429', advice: 'Consider reducing prolonged outdoor exertion if you are sensitive.' };
  if (aqi <= 150) return { cat: 'Unhealthy for Sensitive Groups', color: '#FF8C42', advice: 'People with respiratory or heart disease, children and older adults should limit prolonged outdoor exertion.' };
  if (aqi <= 200) return { cat: 'Unhealthy', color: '#FF6B4A', advice: 'Avoid prolonged or heavy outdoor exertion. Consider wearing a mask.' };
  if (aqi <= 300) return { cat: 'Very Unhealthy', color: '#A04DD9', advice: 'Avoid all outdoor exertion. Stay indoors and keep activity levels low.' };
  return { cat: 'Hazardous', color: '#8F3F3F', advice: 'Emergency conditions. Avoid all outdoor activity.' };
}

function updateRing(aqi, color) {
  const ring = selectors.ring;
  const valueEl = selectors.ringValue;
  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  const cap = Math.min(Math.max(aqi, 0), 500);
  const pct = cap / 500; // percent of full
  const dash = circumference * (1 - pct);
  ring.style.strokeDasharray = `${circumference} ${circumference}`;
  ring.style.strokeDashoffset = `${dash}`;
  ring.style.stroke = color;
  valueEl.textContent = isNaN(aqi) ? '—' : aqi;
}

function renderPollutants(obj) {
  // obj expected to have pm2_5, pm10, carbon_monoxide, nitrogen_dioxide, sulphur_dioxide, ozone
  const entries = [];
  if (obj.pm2_5 != null) entries.push(['PM2.5', `${obj.pm2_5.toFixed(1)} µg/m³`]);
  if (obj.pm10 != null) entries.push(['PM10', `${obj.pm10.toFixed(1)} µg/m³`]);
  if (obj.carbon_monoxide != null) entries.push(['CO', `${obj.carbon_monoxide.toFixed(1)} µg/m³`]);
  if (obj.nitrogen_dioxide != null) entries.push(['NO₂', `${obj.nitrogen_dioxide.toFixed(1)} µg/m³`]);
  if (obj.sulphur_dioxide != null) entries.push(['SO₂', `${obj.sulphur_dioxide.toFixed(1)} µg/m³`]);
  if (obj.ozone != null) entries.push(['O₃', `${obj.ozone.toFixed(1)} µg/m³`]);

  selectors.pollutantList.innerHTML = '';
  if (!entries.length) selectors.pollutantList.textContent = 'No pollutant snapshot available.';
  entries.forEach(([k, v]) => {
    const el = document.createElement('div');
    el.className = 'pollutant';
    el.innerHTML = `<div class="pname">${k}</div><div class="pval">${v}</div>`;
    selectors.pollutantList.appendChild(el);
  });
}

async function fetchAirQuality(lat, lon) {
  // Open-Meteo Air Quality API
  const base = 'https://air-quality-api.open-meteo.com/v1/air-quality';
  const params = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    hourly: 'pm2_5,pm10,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone',
    timezone: 'auto'
  });
  const url = `${base}?${params.toString()}`;
  console.debug('[AirSight] fetchAirQuality:', { lat, lon, url });
  selectors.dataSource.textContent = 'Open-Meteo (air-quality)';
  const res = await fetch(url);
  console.debug('[AirSight] fetch response status:', res.status, res.ok);
  if (!res.ok) throw new Error('Air-quality API error');
  const data = await res.json();
  console.debug('[AirSight] fetchAirQuality: data keys', Object.keys(data), 'hourly keys:', data.hourly ? Object.keys(data.hourly) : null);
  return data;
}

function latestHourly(data, key) {
  // find the last non-null value in hourly[key]
  if (!data || !data.hourly || !data.hourly[key]) return null;
  const arr = data.hourly[key];
  for (let i = arr.length - 1; i >= 0; i--) {
    const v = arr[i];
    if (v != null) return v;
  }
  return null;
}

async function updateForLocation(lat, lon) {
  console.debug('[AirSight] updateForLocation called with', { lat, lon });
  showLoading();
  try {
    const data = await fetchAirQuality(lat, lon);
    hideLoading();
    // read latest pm2_5
    const pm25 = latestHourly(data, 'pm2_5');
    const pm10 = latestHourly(data, 'pm10');
    const co = latestHourly(data, 'carbon_monoxide');
    const no2 = latestHourly(data, 'nitrogen_dioxide');
    const so2 = latestHourly(data, 'sulphur_dioxide');
    const o3 = latestHourly(data, 'ozone');

    const aqi = pm25ToAQI(pm25);
    const cat = aqiCategory(aqi);
    console.debug('[AirSight] computed values', { pm25, pm10, aqi, category: cat.cat, advice: cat.advice });

    selectors.aqiValue.textContent = isNaN(aqi) ? '—' : aqi;
    selectors.aqiCategory.textContent = cat.cat;
    selectors.aqiAdvice.textContent = cat.advice;
    selectors.location.textContent = `Lat ${lat.toFixed(3)}, Lon ${lon.toFixed(3)}`;
    renderPollutants({ pm2_5: pm25, pm10, carbon_monoxide: co, nitrogen_dioxide: no2, sulphur_dioxide: so2, ozone: o3 });

    // animate ring
    updateRing(aqi, cat.color);

    // update map and chart if available
    if (typeof setMapLocation === 'function') {
      try { setMapLocation(lat, lon, `${cat.cat} · ${aqi}`); } catch (e){}
    }
    if (window.myChart && typeof updateChart === 'function') {
      updateChart(data);
    }
  } catch (err) {
    hideLoading();
    showError('Unable to fetch AQI data. Try again later.');
    console.error(err);
  }
}

function promptLocationError(err) {
  console.warn('Geolocation error', err);
  if (err && err.code === 1) {
    showError('Location permission denied. Enable location or refresh.');
  } else {
    showError('Unable to detect location. Please refresh.');
  }
}

function detectLocationAndUpdate() {
  showLoading();
  if (!navigator.geolocation) {
    hideLoading();
    showError('Geolocation is not supported by your browser.');
    return;
  }
  navigator.geolocation.getCurrentPosition((pos) => {
    const lat = pos.coords.latitude;
    const lon = pos.coords.longitude;
    console.debug('[AirSight] geolocation success', { lat, lon, accuracy: pos.coords.accuracy });
    state.lat = lat; state.lon = lon;
    updateForLocation(lat, lon);
  }, (err) => {
    hideLoading();
    promptLocationError(err);
  }, { enableHighAccuracy: true, timeout: 20000 });
}

// NOTE: UI wiring is done inside init() after DOMContentLoaded to avoid null selectors.

// --- Saved locations (CRUD using localStorage) ---
const LS_KEY = 'airsight.savedLocations';

function getSavedLocations() {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || '[]');
  } catch (e) {
    return [];
  }
}

function persistSavedLocations(list) {
  localStorage.setItem(LS_KEY, JSON.stringify(list || []));
}

function saveLocationObj(obj) {
  const list = getSavedLocations();
  if (obj.id) {
    const i = list.findIndex(x => x.id === obj.id);
    if (i !== -1) list[i] = obj;
    else list.push(obj);
  } else {
    obj.id = Date.now().toString();
    list.push(obj);
  }
  persistSavedLocations(list);
  renderSavedLocations();
}

function deleteLocation(id) {
  const list = getSavedLocations().filter(x => x.id !== id);
  persistSavedLocations(list);
  renderSavedLocations();
}

function renderSavedLocations() {
  const container = selectors.savedList;
  const list = getSavedLocations();
  container.innerHTML = '';
  if (!list.length) {
    container.textContent = 'No saved locations';
    return;
  }
  list.forEach(loc => {
    const el = document.createElement('div');
    el.className = 'saved-item';
    el.innerHTML = `
      <div class="meta">
        <div class="name">${loc.name}</div>
        <div class="coords">${loc.lat.toFixed(3)}, ${loc.lon.toFixed(3)}</div>
      </div>
      <div class="actions">
        <button class="btn use" data-id="${loc.id}">Use</button>
        <button class="btn delete" data-id="${loc.id}">Delete</button>
      </div>
    `;
    container.appendChild(el);
  });

  // attach handlers
  container.querySelectorAll('button.use').forEach(b => b.addEventListener('click', e => {
    const id = e.target.dataset.id;
    const loc = getSavedLocations().find(x => x.id === id);
    if (loc) {
      state.lat = loc.lat; state.lon = loc.lon;
      updateForLocation(loc.lat, loc.lon);
    }
  }));
  container.querySelectorAll('button.delete').forEach(b => b.addEventListener('click', e => {
    const id = e.target.dataset.id;
    deleteLocation(id);
  }));
}


// initial render of saved locations is handled in init() after selectors are available

// Initialize ring stroke length
function initRing() {
  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  selectors.ring.style.strokeDasharray = `${circumference} ${circumference}`;
  selectors.ring.style.strokeDashoffset = `${circumference}`;
}

// Initialize when DOM is ready to avoid timing issues
function init() {
  selectors = getSelectors();

  // basic guard: ensure required elements are present
  if (!selectors || !selectors.location || !selectors.aqiValue || !selectors.ring) {
    console.error('Required DOM elements missing — aborting init', selectors);
    return;
  }

  // Wire up UI safely
  if (selectors.refreshBtn) {
    selectors.refreshBtn.addEventListener('click', () => {
      if (state.lat && state.lon) updateForLocation(state.lat, state.lon);
      else detectLocationAndUpdate();
    });
  }

    // Dark mode toggle
    if (selectors.modeToggle) {
      const pref = localStorage.getItem('airsight.dark');
      if (pref === '1') document.body.classList.add('dark');
      selectors.modeToggle.addEventListener('click', () => {
        const isDark = document.body.classList.toggle('dark');
        selectors.modeToggle.setAttribute('aria-pressed', isDark ? 'true' : 'false');
        localStorage.setItem('airsight.dark', isDark ? '1' : '0');
      });
    }

    // Manual search
    if (selectors.locSearchBtn) {
      selectors.locSearchBtn.addEventListener('click', async () => {
        const q = (selectors.manualLocation && selectors.manualLocation.value || '').trim();
        if (!q) return;
        showLoading();
        try {
          const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`;
          const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
          const items = await res.json();
          hideLoading();
          if (items && items.length) {
            const it = items[0];
            const lat = parseFloat(it.lat);
            const lon = parseFloat(it.lon);
            state.lat = lat; state.lon = lon;
            updateForLocation(lat, lon);
          } else {
            alert('Location not found. Try a different query.');
          }
        } catch (e) {
          hideLoading();
          alert('Geocoding failed.');
          console.error(e);
        }
      });
    }

    // Export / Import saved locations
    if (selectors.exportBtn) {
      selectors.exportBtn.addEventListener('click', () => {
        const data = JSON.stringify(getSavedLocations(), null, 2);
        const blob = new Blob([data], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = 'airsight-saved-locations.json';
        document.body.appendChild(a); a.click(); a.remove();
        URL.revokeObjectURL(url);
      });
    }
    if (selectors.importBtn && selectors.importFile) {
      selectors.importBtn.addEventListener('click', () => selectors.importFile.click());
      selectors.importFile.addEventListener('change', async (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          const txt = await f.text();
          const arr = JSON.parse(txt);
          if (!Array.isArray(arr)) throw new Error('Invalid format');
          const existing = getSavedLocations();
          // merge by lat/lon
          const merged = existing.slice();
          arr.forEach(it => {
            if (!merged.find(x => x.lat === it.lat && x.lon === it.lon && x.name === it.name)) merged.push(it);
          });
          persistSavedLocations(merged);
          renderSavedLocations();
          alert('Imported locations.');
        } catch (err) {
          alert('Import failed: invalid file');
          console.error(err);
        }
      });
    }

  // Hook up save button if available (saved locations)
  if (selectors.saveBtn) {
    selectors.saveBtn.addEventListener('click', () => {
      const name = (selectors.saveName.value || '').trim() || `Location ${new Date().toLocaleString()}`;
      if (!state.lat || !state.lon) return alert('No current location detected to save.');
      saveLocationObj({ name, lat: state.lat, lon: state.lon });
      selectors.saveName.value = '';
    });
  }

  // Autocomplete suggestions for manualLocation
  if (selectors.manualLocation && selectors.suggestions) {
    const suggEl = selectors.suggestions;
    let activeIndex = -1;
    let currentItems = [];

    const debounced = debounce(async (q) => {
      if (!q) { renderSuggestions([]); return; }
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&addressdetails=0&q=${encodeURIComponent(q)}`;
        const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
        const items = await res.json();
        currentItems = items || [];
        renderSuggestions(currentItems);
      } catch (e) {
        console.error('Suggestion fetch failed', e);
        renderSuggestions([]);
      }
    }, 300);

    selectors.manualLocation.addEventListener('input', (e) => {
      const q = (e.target.value || '').trim();
      activeIndex = -1;
      debounced(q);
    });

    selectors.manualLocation.addEventListener('keydown', (e) => {
      const items = suggEl.querySelectorAll('.suggestion');
      if (!items.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault(); activeIndex = Math.min(activeIndex + 1, items.length - 1); updateSelection();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault(); activeIndex = Math.max(activeIndex - 1, 0); updateSelection();
      } else if (e.key === 'Enter') {
        e.preventDefault(); if (activeIndex >= 0 && currentItems[activeIndex]) selectSuggestion(currentItems[activeIndex]);
      } else if (e.key === 'Escape') {
        hideSuggestions();
      }
    });

    // hide on blur (with timeout to allow click)
    selectors.manualLocation.addEventListener('blur', () => setTimeout(hideSuggestions, 200));

    function renderSuggestions(items) {
      suggEl.innerHTML = '';
      if (!items || !items.length) { suggEl.hidden = true; return; }
      items.forEach((it, idx) => {
        const node = document.createElement('div');
        node.className = 'suggestion';
        node.setAttribute('role', 'option');
        node.innerHTML = `<div class="title">${escapeHtml(it.display_name.split(',')[0])}</div><div class="meta">${escapeHtml(it.display_name)}</div>`;
        node.addEventListener('click', () => selectSuggestion(it));
        node.addEventListener('mousedown', (ev) => ev.preventDefault()); // prevent blur
        suggEl.appendChild(node);
      });
      suggEl.hidden = false;
      activeIndex = -1;
    }

    function updateSelection() {
      const items = suggEl.querySelectorAll('.suggestion');
      items.forEach((n, i) => n.setAttribute('aria-selected', i === activeIndex ? 'true' : 'false'));
      if (activeIndex >= 0 && items[activeIndex]) items[activeIndex].scrollIntoView({ block: 'nearest' });
    }

    function hideSuggestions() {
      suggEl.innerHTML = '';
      suggEl.hidden = true;
      activeIndex = -1;
      currentItems = [];
    }

    async function selectSuggestion(item) {
      if (!item) return;
      selectors.manualLocation.value = item.display_name.split(',')[0];
      hideSuggestions();
      const lat = parseFloat(item.lat);
      const lon = parseFloat(item.lon);
      state.lat = lat; state.lon = lon;
      updateForLocation(lat, lon);
    }
  }

  // Init debug overlay to help diagnose responsiveness
  initDebug();

  initRing();
  renderSavedLocations();
  // Initialize map and chart if libraries available
  initMap();
  initChart();
  detectLocationAndUpdate();
}

window.addEventListener('DOMContentLoaded', init);

// --- Debugging helpers ---
function initDebug() {
  const panel = document.getElementById('debugPanel');
  if (!panel) return;

  function update() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = window.devicePixelRatio || 1;
    const m1 = window.matchMedia('(max-width:839px)').matches ? 'mobile/tablet' : 'desktop';
    const m2 = window.matchMedia('(max-width:480px)').matches ? 'small' : '';
    panel.textContent = `Viewport: ${w}×${h} · DPR: ${dpr.toFixed(1)} · Mode: ${m1}${m2 ? ' · '+m2 : ''}`;
  }

  // Toggle visual outlines on click (helpful to see layout boxes)
  let outlined = false;
  panel.style.cursor = 'pointer';
  panel.title = 'Click to toggle debug outlines';
  panel.addEventListener('click', () => {
    outlined = !outlined;
    if (outlined) document.body.classList.add('debug-outline');
    else document.body.classList.remove('debug-outline');
  });

  window.addEventListener('resize', update);
  update();
}

/* Map and Chart integration */
// Map (Leaflet) integration — initialize when the Leaflet library is available
let myMap = null;
let myMarker = null;
function initMap() {
  if (!selectors || !selectors.mapEl) return;
  let attempts = 0;
  const maxAttempts = 8;
  const tryInit = () => {
    attempts++;
    if (typeof L === 'undefined') {
      if (attempts < maxAttempts) {
        setTimeout(tryInit, 300);
        return;
      }
      // Leaflet never loaded — show a minimal fallback message
      try { selectors.mapEl.innerHTML = `<div style="padding:18px;color:var(--muted)">Map not available (network or CDN blocked).</div>`; } catch(e){}
      return;
    }

    try {
      myMap = L.map('map', { zoomControl: true, attributionControl: false }).setView([0,0], 2);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(myMap);
      myMarker = L.marker([0,0]).addTo(myMap);
      myMap.whenReady(() => { try { myMap.invalidateSize(); } catch (e) {} });
      window.addEventListener('resize', () => { if (myMap) try { myMap.invalidateSize(); } catch(e){} });
      window.myMap = myMap;
    } catch (e) {
      console.warn('Leaflet init failed', e);
      if (attempts < maxAttempts) setTimeout(tryInit, 300);
    }
  };
  tryInit();
}

function setMapLocation(lat, lon, label) {
  if (!myMap) return;
  try {
    myMap.setView([lat, lon], 12);
    if (!myMarker) myMarker = L.marker([lat, lon]).addTo(myMap);
    else myMarker.setLatLng([lat, lon]);
    if (label) myMarker.bindPopup(label).openPopup();
    myMap.invalidateSize();
  } catch (e) { /* ignore */ }
}

// Chart.js integration
let chartInstance = null;
function initChart() {
  if (!selectors || !selectors.trendChartCanvas) return;
  if (typeof Chart === 'undefined') return;
  const ctx = selectors.trendChartCanvas.getContext('2d');
  chartInstance = new Chart(ctx, {
    type: 'line',
    data: { labels: [], datasets: [{ label: 'PM2.5 (µg/m³)', data: [], borderColor: 'rgba(15,122,94,0.9)', backgroundColor: 'rgba(42,168,121,0.12)', tension: 0.3, fill: true }] },
    options: { responsive: true, maintainAspectRatio: false, scales: { x: { display: true }, y: { beginAtZero: true } } }
  });
  window.myChart = chartInstance;
}

function updateChart(data) {
  if (!chartInstance || !data || !data.hourly) return;
  const times = data.hourly.time || [];
  const pm = data.hourly.pm2_5 || [];
  // take last 24 points
  const len = Math.min(24, pm.length);
  const labels = times.slice(-len).map(t => t.replace('T',' '));
  const values = pm.slice(-len);
  chartInstance.data.labels = labels;
  chartInstance.data.datasets[0].data = values;
  chartInstance.update();
}
