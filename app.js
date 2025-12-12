// app.js — AirSight full project
// Config: add your API keys here if you have them (optional)
const CONFIG = {
  waqiToken: "YOUR_WAQI_TOKEN_HERE", // optional (waqi.info) — set to null to skip
  openaqBase: "https://api.openaq.org/v2"
};

// DOM refs
const aqiValueEl = document.getElementById('aqiValue');
const aqiCategoryEl = document.getElementById('aqiCategory');
const aqiNoteEl = document.getElementById('aqiNote');
const locationEl = document.getElementById('location');
const pollutantList = document.getElementById('pollutantList');
const dataSourceEl = document.getElementById('dataSource');
const refreshBtn = document.getElementById('refreshBtn');
const modeToggle = document.getElementById('modeToggle');

// Map
let map, marker, circle;
function initMap(){
  map = L.map('map', {attributionControl:false}).setView([0,0], 2);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18
  }).addTo(map);
}

// AQI bands (based on US EPA for PM2.5)
const AQI_BANDS = [
  {idxLow:0, idxHigh:50, cLow:0.0, cHigh:12.0, label:'Good', color:'var(--good)', tips:['Enjoy outdoor activities.']},
  {idxLow:51, idxHigh:100, cLow:12.1, cHigh:35.4, label:'Moderate', color:'var(--mod)', tips:['Sensitive people: limit prolonged outdoor exertion.']},
  {idxLow:101, idxHigh:150, cLow:35.5, cHigh:55.4, label:'Unhealthy for Sensitive', color:'var(--ufsg)', tips:['Limit prolonged outdoor exertion.']},
  {idxLow:151, idxHigh:200, cLow:55.5, cHigh:150.4, label:'Unhealthy', color:'var(--unhealthy)', tips:['Limit outdoor activities; consider masks.']},
  {idxLow:201, idxHigh:300, cLow:150.5, cHigh:250.4, label:'Very Unhealthy', color:'var(--vun)', tips:['Avoid outdoor activities.']},
  {idxLow:301, idxHigh:500, cLow:250.5, cHigh:500.0, label:'Hazardous', color:'var(--haz)', tips:['Stay indoors; close windows.']}
];

function computeAqiFromPm25(pm25){
  // pm25 in µg/m3
  for(const b of AQI_BANDS){
    if(pm25 >= b.cLow && pm25 <= b.cHigh){
      const {idxLow, idxHigh, cLow, cHigh} = b;
      const aqi = Math.round(((idxHigh - idxLow)/(cHigh - cLow))*(pm25 - cLow) + idxLow);
      return {aqi, band: b};
    }
  }
  // if above last band
  const last = AQI_BANDS[AQI_BANDS.length-1];
  const aqi = Math.round(((last.idxHigh - last.idxLow)/(last.cHigh - last.cLow))*(Math.min(pm25,last.cHigh) - last.cLow) + last.idxLow);
  return {aqi, band: last};
}

// Render UI
function render(data){
  // data: {aqi (optional), pm25, pm10, no2, o3, co, so2, city, source, trend:[]}
  const pm25 = data.pm25 ?? null;
  let aqiInfo;
  if(data.aqi) aqiInfo = {aqi: Math.round(data.aqi), band: null};
  else if(pm25 !== null) aqiInfo = computeAqiFromPm25(pm25);
  else aqiInfo = {aqi: '--', band: {label:'Unknown', color:'transparent', tips:['Data not available.']}};

  aqiValueEl.textContent = aqiInfo.aqi;
  aqiCategoryEl.textContent = aqiInfo.band ? aqiInfo.band.label : '—';
  aqiNoteEl.textContent = data.updated ? `Last updated: ${new Date(data.updated).toLocaleString()}` : '—';
  if(aqiInfo.band && aqiInfo.band.color) document.querySelector('.aqi-badge').style.background = getComputedStyle(document.documentElement).getPropertyValue(aqiInfo.band.color.replace('var(','').replace(')','').trim()) || aqiInfo.band.color;

  locationEl.textContent = data.city || 'Unknown location';
  dataSourceEl.textContent = data.source || 'OpenAQ / WAQI';

  // Pollutants
  pollutantList.innerHTML = '';
  const pollutants = [
    {key:'pm25', label:'PM2.5', unit:'µg/m³'},
    {key:'pm10', label:'PM10', unit:'µg/m³'},
    {key:'no2', label:'NO₂', unit:'µg/m³'},
    {key:'o3', label:'O₃', unit:'µg/m³'},
    {key:'co', label:'CO', unit:'mg/m³'},
    {key:'so2', label:'SO₂', unit:'µg/m³'}
  ];
  pollutants.forEach(p => {
    const val = data[p.key];
    const div = document.createElement('div');
    div.className = 'pollutant';
    div.innerHTML = `<strong>${p.label}</strong><div class="val">${val!=null? val : '—'}</div><div class="unit">${p.unit}</div>`;
    pollutantList.appendChild(div);
  });

  // Tips
  const tipsList = document.getElementById('tipsList');
  tipsList.innerHTML = '';
  const tips = (aqiInfo.band && aqiInfo.band.tips) || ['Data not available.'];
  tips.forEach(t => { const li = document.createElement('li'); li.textContent = t; tipsList.appendChild(li); });

  // Trend chart
  drawTrend(data.trend || []);
}

// Draw trend using Chart.js
let trendChart = null;
function drawTrend(arr){
  const ctx = document.getElementById('trendChart').getContext('2d');
  const labels = arr.map((_,i)=>`${i}h`);
  if(trendChart) trendChart.destroy();
  trendChart = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets:[{label:'PM2.5', data: arr, fill:true, tension:0.3}] },
    options: { plugins:{legend:{display:false}}, scales:{y:{beginAtZero:true}} }
  });
}

// Fetch data from WAQI (if token) or OpenAQ
async function fetchFromWaqi(lat, lon){
  if(!CONFIG.waqiToken) throw new Error('WAQI token not configured');
  const url = `https://api.waqi.info/feed/geo:${lat};${lon}/?token=${CONFIG.waqiToken}`;
  const res = await fetch(url);
  const json = await res.json();
  if(json.status !== 'ok') throw new Error('WAQI returned no data');}
 