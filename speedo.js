'use strict';
// Speedometer: reads the phone's GPS through the browser and shows the speed.
// Nothing leaves the device; the trip and the settings are kept in localStorage.

// Each unit: how many of it make one metre per second, its distance unit, and the dial.
const UNITS = {
  kmh: { label: 'km/h', perMs: 3.6, dist: 'km', metres: 1000, dial: 200, step: 20, limit: 80 },
  mph: { label: 'mph', perMs: 2.236936, dist: 'mi', metres: 1609.344, dial: 120, step: 20, limit: 50 },
  kn: { label: 'knots', perMs: 1.943844, dist: 'nmi', metres: 1852, dial: 60, step: 10, limit: 20 },
};
const GPS = {
  good: 15,       // accuracy in metres up to which the signal is called good
  fair: 50,       // up to this it is still used for distance and top speed
  still: 0.6,     // m/s; below this (about 2 km/h) you are standing still
  lost: 6000,     // ms without a new reading before the speed counts as lost (or 0 when slow)
  moving: 2,      // m/s; without readings, a last speed under this (about 7 km/h) becomes 0
  gap: 10000,     // ms; a longer break (screen was off) is not counted
  jump: 150,      // m/s; a position that moves faster than this is a GPS jump
};
const BEEP_EVERY = 8000; // ms between beeps while you stay over the limit

const $ = id => document.getElementById(id);
const saved = (() => { try { return JSON.parse(localStorage.getItem('speedo')) || {}; } catch { return {}; } })();
const state = {
  unit: UNITS[saved.unit] ? saved.unit : 'kmh',
  limits: { kmh: 80, mph: 50, kn: 20, ...saved.limits },
  alertOn: saved.alertOn === true,
  mirror: saved.mirror === true,   // off at first; the HUD remembers the last choice
  trip: { max: 0, dist: 0, moving: 0, time: 0, ...saved.trip },
};
// The trip time includes the part since Start, so closing the page keeps it.
const save = () => { try { localStorage.setItem('speedo', JSON.stringify({ ...state, trip: { ...state.trip, time: tripTime() } })); } catch {} };

let watch = null;       // id from watchPosition while running
let speed = 0;          // current speed in m/s
let anchor = null;      // last point that counted for the distance
let prev = null;        // last reading
let recent = [];        // readings of the last few seconds, for phones that give no speed
let lastFix = 0;        // performance.now() of the last reading
let runStart = 0;       // Date.now() when the trip timer last started
let over = false, lastBeep = 0;
let lock = null, audio = null, ticker = null;

const unit = () => UNITS[state.unit];
const show = ms => Math.round(ms * unit().perMs);

function distance(a, b) {
  const R = 6371008.8, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// ---- Dial ----
const ARC = { cx: 150, cy: 150, r: 120, from: 150, sweep: 240 };
const at = (f, r) => { const a = (ARC.from + ARC.sweep * f) * Math.PI / 180; return [ARC.cx + r * Math.cos(a), ARC.cy + r * Math.sin(a)]; };
let dialMax = 0;

function drawDial(max) {
  if (max === dialMax) return;
  dialMax = max;
  const u = unit(), step = u.step * max / u.dial, svg = 'http://www.w3.org/2000/svg', g = $('ticks');
  g.textContent = '';
  for (let v = 0; v <= max + 1e-9; v += step / 2) {
    const f = v / max, major = Math.round(v / step * 2) % 2 === 0;
    const [x1, y1] = at(f, major ? 98 : 102), [x2, y2] = at(f, 108);
    const line = document.createElementNS(svg, 'line');
    line.setAttribute('x1', x1); line.setAttribute('y1', y1); line.setAttribute('x2', x2); line.setAttribute('y2', y2);
    if (major) line.setAttribute('class', 'major');
    g.append(line);
    if (major) {
      const [tx, ty] = at(f, 84), t = document.createElementNS(svg, 'text');
      t.setAttribute('x', tx); t.setAttribute('y', ty); t.textContent = Math.round(v);
      g.append(t);
    }
  }
  drawLimit();
}

function drawLimit() {
  const mark = $('limitMark'), limit = state.limits[state.unit];
  const off = !state.alertOn || limit > dialMax;
  mark.toggleAttribute('hidden', off);  // an SVG element has no .hidden property
  if (off) return;
  const [x1, y1] = at(limit / dialMax, 129), [x2, y2] = at(limit / dialMax, 111);
  mark.setAttribute('x1', x1); mark.setAttribute('y1', y1); mark.setAttribute('x2', x2); mark.setAttribute('y2', y2);
}

// ---- Showing the numbers ----
function showSpeed() {
  // No news for a while: phones often stop sending while you stand still, so that is 0.
  // No news while moving means the signal is lost (a tunnel, for example).
  const quiet = watch !== null && lastFix > 0 && performance.now() - lastFix > GPS.lost;
  if (quiet && speed < GPS.moving) speed = 0;
  const stale = quiet && speed > 0;
  if (stale && $('gps').className !== 'look') gps('look', 'GPS signal lost. Waiting for it…');
  const u = unit(), v = show(speed);
  let max = u.dial;
  while (v > max) max *= 2;
  drawDial(max);
  $('speed').textContent = stale ? '–' : v;
  $('hudSpeed').textContent = stale ? '–' : v;
  $('arc').style.strokeDasharray = `${stale ? 0 : Math.min(100, v / max * 100)} 100`;
  $('meter').classList.toggle('stale', stale);
  $('hud').classList.toggle('stale', stale);
  checkLimit(stale ? 0 : v);
}

function showTrip() {
  const u = unit(), t = state.trip;
  $('max').textContent = show(t.max);
  $('avg').textContent = t.moving > 0 ? show(t.dist / t.moving) : 0;
  const d = t.dist / u.metres;
  $('dist').textContent = d < 100 ? d.toFixed(2) : d.toFixed(1);
  $('time').textContent = clock(tripTime());
}

const tripTime = () => state.trip.time + (runStart ? Date.now() - runStart : 0);
function clock(ms) {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, pad = n => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

function showUnit() {
  const u = unit();
  document.querySelectorAll('[data-unit]').forEach(b => b.setAttribute('aria-pressed', b.dataset.unit === state.unit));
  for (const el of [$('unitLabel'), $('hudUnit'), $('limitUnit'), ...document.querySelectorAll('.u-speed')]) el.textContent = u.label;
  $('distUnit').textContent = u.dist;
  $('limit').value = state.limits[state.unit];
  dialMax = 0;
  showSpeed(); showTrip();
}

function gps(kind, text) {
  $('gps').className = kind;
  $('gpsText').textContent = text;
}

function message(html) {
  $('message').hidden = !html;
  $('message').innerHTML = html || '';
}

// ---- GPS readings ----
function onFix(p) {
  const c = p.coords, now = performance.now();
  const cur = { lat: c.latitude, lon: c.longitude, t: p.timestamp || Date.now(), acc: c.accuracy };
  const gapped = prev && cur.t - prev.t > GPS.gap;
  lastFix = now;
  message('');

  if (c.accuracy <= GPS.good) gps('good', `GPS good · ±${Math.round(c.accuracy)} m`);
  else if (c.accuracy <= GPS.fair) gps('fair', `GPS fair · ±${Math.round(c.accuracy)} m`);
  else gps('bad', `Weak GPS · ±${Math.round(c.accuracy)} m. Go outside, away from buildings`);

  // Speed: the phone's own value if it gives one, else worked out from the last few seconds.
  recent = recent.filter(r => cur.t - r.t <= 5000 && !gapped);
  recent.push(cur);
  let v = 0;
  if (c.speed !== null && c.speed !== undefined && !Number.isNaN(c.speed) && c.speed >= 0) v = c.speed;
  else if (recent.length > 1) {
    const first = recent[0], moved = distance(first, cur), secs = (cur.t - first.t) / 1000;
    if (secs > 0 && moved > (first.acc + cur.acc) / 2) v = moved / secs;
  }
  if (v < GPS.still) v = 0;
  if (v > GPS.jump) v = speed;

  // Distance and top speed only count good enough readings.
  if (!anchor || gapped || c.accuracy > GPS.fair) {
    if (!anchor || gapped) anchor = cur;
  } else if (v > 0) {
    const d = distance(anchor, cur), secs = (cur.t - prev.t) / 1000;
    if (d / Math.max((cur.t - anchor.t) / 1000, 1) <= GPS.jump) {
      state.trip.dist += d;
      state.trip.moving += Math.min(Math.max(secs, 0), 5);
      state.trip.max = Math.max(state.trip.max, v);
    }
    anchor = cur;
  }
  prev = cur;
  speed = v;
  showSpeed(); showTrip(); save();
}

function onError(e) {
  if (e.code === 1) {
    stop();
    gps('bad', 'Location is blocked');
    message(`<b>Allow location to see your speed.</b><ol>
      <li><b>iPhone:</b> Settings › Privacy &amp; Security › Location Services: turn it on. Then Safari Websites (or your browser): While Using the App, with Precise Location on.</li>
      <li><b>Android:</b> tap the icon left of the address › Permissions › Location › Allow. Also check that Location is on in the quick settings.</li></ol>
      Then tap <b>Start</b> again.`);
  } else if (lastFix > 0) {
    // A short gap after a good reading: showSpeed decides between standing still and lost.
  } else if (e.code === 2) {
    gps('look', 'No GPS signal yet');
    message('No GPS signal yet. Check that Location is on in the phone settings, and go near a window or outside.');
  } else {
    gps('look', 'Still looking for GPS…');
  }
}

// ---- Start and stop ----
function start() {
  if (!window.isSecureContext) return message('Location needs a secure page (an address starting with https).');
  if (!navigator.geolocation) return message('This browser cannot read your location. Try Chrome or Safari on a phone.');
  unlockSound();
  message('');
  gps('look', 'Looking for GPS…');
  anchor = prev = null; recent = []; lastFix = 0; speed = 0;
  watch = navigator.geolocation.watchPosition(onFix, onError, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  runStart = Date.now();
  ticker = setInterval(() => { showTrip(); showSpeed(); save(); }, 1000);
  keepAwake();
  $('start').textContent = 'Stop';
  $('start').classList.add('stop');
  $('startNote').hidden = true;
  showSpeed();
}

function stop() {
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null;
  if (runStart) state.trip.time += Date.now() - runStart;
  runStart = 0;
  clearInterval(ticker);
  lock?.release().catch(() => {}); lock = null;
  speed = 0;
  gps('', 'GPS is off');
  $('start').textContent = 'Start';
  $('start').classList.remove('stop');
  showSpeed(); showTrip(); save();
}

async function keepAwake() {
  if (!('wakeLock' in navigator) || watch === null || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock.request('screen'); if (watch === null) { lock.release(); lock = null; } } catch {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); else save(); });
addEventListener('pagehide', save);

// ---- Speed alert ----
function unlockSound() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
  } catch {}
}

function beep() {
  navigator.vibrate?.([200, 100, 200]);
  if (!audio) return;
  const t = audio.currentTime;
  for (const [delay, freq] of [[0, 880], [0.22, 1175]]) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = 'square'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t + delay);
    g.gain.exponentialRampToValueAtTime(0.25, t + delay + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.18);
    o.connect(g).connect(audio.destination);
    o.start(t + delay); o.stop(t + delay + 0.2);
  }
}

function checkLimit(v) {
  const limit = state.limits[state.unit];
  const now = state.alertOn && watch !== null && (over ? v >= limit : v > limit);
  if (now && (!over || Date.now() - lastBeep > BEEP_EVERY)) { beep(); lastBeep = Date.now(); }
  over = now;
  $('meter').classList.toggle('over', over);
  $('hud').classList.toggle('over', over);
  $('overBanner').hidden = !over;
  if (over) $('overBanner').textContent = `Over your limit of ${limit} ${unit().label}`;
}

function setLimit(n) {
  if (!Number.isFinite(n)) n = UNITS[state.unit].limit;
  state.limits[state.unit] = Math.min(400, Math.max(5, Math.round(n)));
  $('limit').value = state.limits[state.unit];
  drawLimit(); showSpeed(); save();
}

function showAlert() {
  $('alertOn').setAttribute('aria-checked', state.alertOn);
  $('alertCard').classList.toggle('off', !state.alertOn);
  drawLimit();
}

// ---- HUD ----
function openHud() {
  const hud = $('hud');
  hud.hidden = false;
  hud.classList.toggle('mirror', state.mirror);
  $('hudMirror').setAttribute('aria-pressed', state.mirror);
  $('hudMirror').textContent = `Mirror: ${state.mirror ? 'on' : 'off'}`;
  $('hudHint').style.opacity = 1;
  setTimeout(() => { $('hudHint').style.opacity = 0; }, 6000);
  try { hud.requestFullscreen?.()?.catch(() => {}); } catch {}
  $('hudClose').focus();
  if (watch === null) start(); else keepAwake();
}

function closeHud() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('hud').hidden = true;
  $('hudOpen').focus();
}

// ---- Buttons ----
$('start').addEventListener('click', () => (watch === null ? start() : stop()));
$('reset').addEventListener('click', () => {
  state.trip = { max: 0, dist: 0, moving: 0, time: 0 };
  if (runStart) runStart = Date.now();
  anchor = null;
  showTrip(); save();
});
document.querySelectorAll('[data-unit]').forEach(b => b.addEventListener('click', () => { state.unit = b.dataset.unit; save(); showUnit(); }));
$('alertOn').addEventListener('click', () => { state.alertOn = !state.alertOn; unlockSound(); showAlert(); showSpeed(); save(); });
$('down').addEventListener('click', () => setLimit(Math.ceil(state.limits[state.unit] / 5) * 5 - 5));
$('up').addEventListener('click', () => setLimit(Math.floor(state.limits[state.unit] / 5) * 5 + 5));
$('limit').addEventListener('change', e => setLimit(parseFloat(e.target.value)));
$('testSound').addEventListener('click', () => { unlockSound(); setTimeout(beep, 50); });
$('hudOpen').addEventListener('click', openHud);
$('hudClose').addEventListener('click', closeHud);
$('hudMirror').addEventListener('click', () => { state.mirror = !state.mirror; save(); openHud(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('hud').hidden) closeHud(); });
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && !$('hud').hidden) closeHud(); });

showAlert();
showUnit();
