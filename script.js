/* ═══════════════════════════════════════════════════════
 *  DeskClock Dashboard — JavaScript Controller
 *  Connects to ESP8266 via REST API
 *
 *  Features:
 *    - Auto-polls /api/status every 5 seconds
 *    - Saves alarm settings via POST /api/alarm
 *    - Saves location/API settings via POST /api/location
 *    - Demo mode when ESP is not reachable
 *    - Smooth UI transitions
 * ═══════════════════════════════════════════════════════ */

// ═══════════════════════════════════════════════════════
//  STATE
// ═══════════════════════════════════════════════════════
let espBaseUrl = '';
let isConnected = false;
let alarmEnabled = false;
let pollTimer = null;

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ═══════════════════════════════════════════════════════
//  HELPERS
// ═══════════════════════════════════════════════════════
function pad(n) { return n < 10 ? '0' + n : '' + n; }

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2500);
}

function getWeatherEmoji(desc) {
  const d = (desc || '').toLowerCase();
  if (d.includes('clear')) return '☀️';
  if (d.includes('few cloud')) return '🌤';
  if (d.includes('cloud') || d.includes('overcast')) return '☁️';
  if (d.includes('drizzle')) return '🌦';
  if (d.includes('rain')) return '🌧';
  if (d.includes('thunder') || d.includes('storm')) return '⛈';
  if (d.includes('snow')) return '❄️';
  if (d.includes('mist') || d.includes('fog') || d.includes('haze')) return '🌫';
  return '🌤';
}

// ═══════════════════════════════════════════════════════
//  CONNECT TO ESP
// ═══════════════════════════════════════════════════════
function connectESP() {
  const ipInput = document.getElementById('espIpInput');
  let ip = ipInput.value.trim();

  if (!ip) {
    // Try deskclock.local
    ip = 'deskclock.local';
  }

  // Ensure protocol
  if (!ip.startsWith('http')) {
    ip = 'http://' + ip;
  }

  espBaseUrl = ip;
  localStorage.setItem('deskclock_esp_url', espBaseUrl);
  toast('Connecting to ' + espBaseUrl);
  pollStatus();
}

// ═══════════════════════════════════════════════════════
//  AUTO-DETECT ON PAGE LOAD
// ═══════════════════════════════════════════════════════
function autoConnect() {
  // Try saved URL first
  const saved = localStorage.getItem('deskclock_esp_url');
  if (saved) {
    espBaseUrl = saved;
    document.getElementById('espIpInput').value = saved.replace('http://', '');
    pollStatus();
    return;
  }

  // Try same origin (if served from ESP)
  if (window.location.hostname && window.location.hostname !== 'localhost' &&
      !window.location.hostname.includes('127.0.0.1') &&
      !window.location.protocol.startsWith('file')) {
    espBaseUrl = window.location.origin;
    pollStatus();
    return;
  }

  // Demo mode — show with fake data
  runDemoMode();
}

// ═══════════════════════════════════════════════════════
//  POLL STATUS
// ═══════════════════════════════════════════════════════
function pollStatus() {
  if (!espBaseUrl) return;

  fetch(espBaseUrl + '/api/status', { mode: 'cors', cache: 'no-store' })
    .then(r => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(data => {
      isConnected = true;
      updateUI(data);
      updateConnectionStatus(true);
    })
    .catch(err => {
      console.warn('Poll error:', err);
      isConnected = false;
      updateConnectionStatus(false);
    });

  // Schedule next poll
  clearTimeout(pollTimer);
  pollTimer = setTimeout(pollStatus, 5000);
}

// ═══════════════════════════════════════════════════════
//  UPDATE UI FROM DATA
// ═══════════════════════════════════════════════════════
function updateUI(d) {
  // Clock
  document.getElementById('clockTime').textContent = pad(d.hour) + ':' + pad(d.minute);
  document.getElementById('clockSec').textContent = pad(d.second);
  document.getElementById('clockDate').textContent =
    DAYS[d.wday] + ', ' + d.day + ' ' + MONTHS[d.month - 1] + ' ' + d.year;

  // Sensors
  document.getElementById('tempValue').textContent = d.temperature.toFixed(1);
  document.getElementById('humValue').textContent = d.humidity.toFixed(1);

  // Alarm
  document.getElementById('alarmTimeInput').value = pad(d.almHour) + ':' + pad(d.almMinute);
  alarmEnabled = d.almOn;
  updateAlarmToggle();

  // Alarm countdown
  if (d.almOn && d.timeValid) {
    let minsUntil = (d.almHour * 60 + d.almMinute) - (d.hour * 60 + d.minute);
    if (minsUntil <= 0) minsUntil += 1440;
    const h = Math.floor(minsUntil / 60);
    const m = minsUntil % 60;
    document.getElementById('alarmCountdown').textContent = 'Next in ' + h + 'h ' + m + 'm';
  } else {
    document.getElementById('alarmCountdown').textContent = '';
  }

  // Settings
  if (d.city) document.getElementById('settingCity').value = d.city;
  if (d.apiKey) document.getElementById('settingApiKey').value = d.apiKey;
  if (d.timezone !== undefined) document.getElementById('settingTz').value = d.timezone;

  // Weather
  if (d.weatherValid) {
    document.getElementById('weatherTempValue').textContent = d.weatherTemp.toFixed(0);
    document.getElementById('feelsValue').textContent = d.weatherFeels.toFixed(0);
    document.getElementById('weatherDescSub').textContent = d.weatherDesc || '---';
    document.getElementById('cityNameSub').textContent = d.city || '---';

    const emoji = getWeatherEmoji(d.weatherDesc);
    document.getElementById('weatherMiniIcon').textContent = emoji;
    document.getElementById('weatherMiniTemp').textContent = d.weatherTemp.toFixed(0) + '°C';
    document.getElementById('weatherMiniDesc').textContent = d.weatherDesc || '---';

    // Forecast
    updateForecast(1, d.fc1Desc, d.fc1Hi, d.fc1Lo);
    updateForecast(2, d.fc2Desc, d.fc2Hi, d.fc2Lo);
    updateForecast(3, d.fc3Desc, d.fc3Hi, d.fc3Lo);
  }
}

function updateForecast(day, desc, hi, lo) {
  const emoji = getWeatherEmoji(desc);
  document.getElementById('fc' + day + 'Icon').textContent = emoji;
  document.getElementById('fc' + day + 'Desc').textContent = desc || '---';
  document.getElementById('fc' + day + 'Hi').textContent = (hi !== undefined ? hi.toFixed(0) : '--') + '°';
  document.getElementById('fc' + day + 'Lo').textContent = (lo !== undefined ? lo.toFixed(0) : '--') + '°';
}

function updateConnectionStatus(connected) {
  const dot = document.getElementById('statusDot');
  const text = document.getElementById('statusText');
  if (connected) {
    dot.className = 'status-dot online';
    text.textContent = 'Connected';
  } else {
    dot.className = 'status-dot offline';
    text.textContent = 'Disconnected';
  }
}

// ═══════════════════════════════════════════════════════
//  ALARM CONTROLS
// ═══════════════════════════════════════════════════════
function toggleAlarmUI() {
  alarmEnabled = !alarmEnabled;
  updateAlarmToggle();
}

function updateAlarmToggle() {
  const toggle = document.getElementById('alarmToggle');
  const label = document.getElementById('alarmStatusLabel');
  toggle.classList.toggle('active', alarmEnabled);
  label.textContent = alarmEnabled ? 'ON' : 'OFF';
  label.style.color = alarmEnabled ? 'var(--green)' : 'var(--text-dim)';
}

function saveAlarm() {
  const timeVal = document.getElementById('alarmTimeInput').value;
  if (!timeVal) {
    toast('Please set a time');
    return;
  }
  const [h, m] = timeVal.split(':').map(Number);

  if (!espBaseUrl) {
    toast('Alarm set (demo): ' + pad(h) + ':' + pad(m));
    return;
  }

  fetch(espBaseUrl + '/api/alarm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hour: h, minute: m, enabled: alarmEnabled })
  })
    .then(r => r.json())
    .then(d => { toast('Alarm saved! ' + pad(h) + ':' + pad(m)); })
    .catch(e => { toast('Error saving alarm'); console.error(e); });
}

// ═══════════════════════════════════════════════════════
//  SETTINGS CONTROLS
// ═══════════════════════════════════════════════════════
function saveSettings() {
  const city = document.getElementById('settingCity').value.trim();
  const apiKey = document.getElementById('settingApiKey').value.trim();
  const tz = parseInt(document.getElementById('settingTz').value) || 330;

  if (!espBaseUrl) {
    toast('Settings saved (demo)');
    return;
  }

  fetch(espBaseUrl + '/api/location', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ city, apiKey, timezone: tz })
  })
    .then(r => r.json())
    .then(d => { toast('Settings saved!'); })
    .catch(e => { toast('Error saving settings'); console.error(e); });
}

// ═══════════════════════════════════════════════════════
//  DEMO MODE (when ESP not connected)
// ═══════════════════════════════════════════════════════
function runDemoMode() {
  updateConnectionStatus(false);

  function demoTick() {
    const now = new Date();
    document.getElementById('clockTime').textContent = pad(now.getHours()) + ':' + pad(now.getMinutes());
    document.getElementById('clockSec').textContent = pad(now.getSeconds());
    document.getElementById('clockDate').textContent =
      DAYS[now.getDay()] + ', ' + now.getDate() + ' ' + MONTHS[now.getMonth()] + ' ' + now.getFullYear();

    // Demo sensor data with slight variation
    const t = 25.5 + Math.sin(now.getTime() / 30000) * 2;
    const h = 55 + Math.sin(now.getTime() / 25000) * 5;
    document.getElementById('tempValue').textContent = t.toFixed(1);
    document.getElementById('humValue').textContent = h.toFixed(1);

    // Demo weather
    document.getElementById('weatherTempValue').textContent = '28';
    document.getElementById('feelsValue').textContent = '31';
    document.getElementById('weatherDescSub').textContent = 'Partly Cloudy';
    document.getElementById('cityNameSub').textContent = 'Demo City';
    document.getElementById('weatherMiniIcon').textContent = '⛅';
    document.getElementById('weatherMiniTemp').textContent = '28°C';
    document.getElementById('weatherMiniDesc').textContent = 'Partly Cloudy';

    updateForecast(1, 'Clear Sky', 32, 24);
    updateForecast(2, 'Light Rain', 28, 22);
    updateForecast(3, 'Clouds', 30, 23);

    document.getElementById('statusText').textContent = 'Demo Mode';
  }

  demoTick();
  setInterval(demoTick, 1000);
}

// ═══════════════════════════════════════════════════════
//  INIT
// ═══════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', autoConnect);
