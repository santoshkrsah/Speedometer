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
  sure: 3,        // m/s; a slower speed (about 11 km/h) counts only when the position really moved
  drift: 5,       // m; ...more than this, and more than the GPS accuracy, within the last 5 seconds
  gap: 10000,     // ms; after a longer break (screen off, tunnel, phone quiet at a red light) the straight line is counted
  jump: 150,      // m/s; a position that moves faster than this is a GPS jump
  fastest: 350,   // m/s (1260 km/h); the phone's own speed counts up to this, so a plane shows its real speed
};
// Steps: carried while walking, a phone shakes with every step; held still in the hand it hardly
// does. The size of the acceleration is used, so turning or tilting the phone does not count.
const STEPS = { window: 2000, shake: 0.6 };  // ms of motion looked at; m/s² of shake (RMS) that means steps
const BEEP_EVERY = 8000; // ms between beeps while you stay over the limit

const $ = id => document.getElementById(id);
const saved = (() => { try { return JSON.parse(localStorage.getItem('speedo')) || {}; } catch { return {}; } })();
// true when the page was opened by a refresh, not by a link, a card, the back button or a new visit
const reloaded = (() => { try { return performance.getEntriesByType('navigation')[0]?.type === 'reload'; } catch { return false; } })();
const state = {
  unit: UNITS[saved.unit] ? saved.unit : 'kmh',
  limits: { kmh: 80, mph: 50, kn: 20, ...saved.limits },
  alertOn: saved.alertOn === true,
  mirror: saved.mirror === true,   // off at first; the HUD remembers the last choice
  trip: { max: 0, dist: 0, moving: 0, time: 0, ...saved.trip },
  // the 3D ride under the dial, and what you ride. It is off on every new visit; only a refresh
  // keeps it as it was (the owner asked for this, December 2026)
  ride: { pick: 'car', ...saved.ride, on: reloaded && saved.ride?.on === true },
};
delete state.ride.chosen;  // left over from the earlier rule
// The trip time includes the part since Start, so closing the page keeps it.
const save = () => { try { localStorage.setItem('speedo', JSON.stringify({ ...state, trip: { ...state.trip, time: tripTime() } })); } catch {} };

let watch = null;       // id from watchPosition while running
let speed = 0;          // current speed in m/s
let anchor = null;      // last point that counted for the distance
let brokeAt = 0;        // time of the first reading after a break, until the break's distance is counted
let prev = null;        // last reading
let recent = [];        // readings of the last few seconds, for phones that give no speed
let lastFix = 0;        // performance.now() of the last reading
let runStart = 0;       // Date.now() when the trip timer last started
let over = false, lastBeep = 0;
let lock = null, audio = null, ticker = null;
let motion = [];        // [time, size of acceleration] of the last STEPS.window ms
let listening = false;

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

// ---- Smooth number ----
// The shown speed follows the real one on a spring, so it glides instead of jumping. Every digit
// is a wheel of 0-9 that rolls on its own spring, up when the speed rises and down when it falls.
// GPS gives one reading a second, so after each reading the shown speed goes on the way the speed
// was going (`rate`) for up to `LOOK` ms: it keeps moving until the next reading instead of
// stopping, and stays closer to the real speed. The owner chose this (sample B2, January 2027).
const SPRING = { number: 6, wheel: 8 };  // higher follows faster; both settle without overshoot
const LOOK = 1000;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function wheels(el) {
  const box = document.createElement('span'), dash = document.createElement('span'), sr = document.createElement('span');
  box.className = 'wheels'; box.setAttribute('aria-hidden', 'true');
  dash.className = 'dash'; dash.textContent = '–';
  sr.className = 'sr';
  el.append(box, dash, sr);
  // Each wheel is as wide as the widest digit in the phone's own font: an iPhone's is wider than
  // Android's, and a fixed width cut the digits there.
  const cs = getComputedStyle(el), probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font-size:100px;letter-spacing:0;font-variant-numeric:tabular-nums';
  probe.style.fontFamily = cs.fontFamily; probe.style.fontWeight = cs.fontWeight;
  document.body.append(probe);
  let widest = 0;
  for (let d = 0; d <= 9; d++) { probe.textContent = d; widest = Math.max(widest, probe.getBoundingClientRect().width); }
  probe.remove();
  if (widest > 0) {
    el.style.setProperty('--digit', (widest / 100 + 0.02).toFixed(3) + 'em');
    el.style.setProperty('--fit', Math.min(1, 0.6 / (widest / 100 + 0.02)).toFixed(3));  // the dial was laid out for .6em digits
  }
  const cols = [];  // cols[0] is the ones digit
  const add = () => {
    const c = document.createElement('span'), strip = document.createElement('span');
    c.className = 'wheel'; strip.className = 'strip';
    for (let i = 0; i <= 10; i++) {  // 0 to 9 and a second 0, so 9 rolls on into 0
      const s = document.createElement('span'); s.style.top = i + 'em'; s.textContent = i % 10; strip.append(s);
    }
    c.append(strip); box.prepend(c);
    cols.push({ el: c, strip, digit: 0, goal: 0, pos: 0, vel: 0, drawn: -1 });
  };
  let shown = 0;
  add();
  return {
    set(n, snap) {
      if (n === shown && !snap) return;
      const up = n > shown;
      shown = n;
      while (cols.length < String(n).length) add();
      el.classList.toggle('wide', n >= 100);
      cols.forEach((c, i) => {
        const d = Math.floor(n / 10 ** i) % 10;
        c.el.hidden = i > 0 && n < 10 ** i;  // no leading zeros
        if (snap) { c.digit = c.goal = c.pos = d; c.vel = 0; return; }
        if (d === c.digit) return;
        c.goal += up ? (d - c.digit + 10) % 10 : -((c.digit - d + 10) % 10);
        c.digit = d;
      });
    },
    tick(dt) {
      const w = SPRING.wheel;
      for (const c of cols) {
        c.vel += (w * w * (c.goal - c.pos) - 2 * w * c.vel) * dt;
        c.pos += c.vel * dt;
      }
    },
    draw() {
      let busy = false;
      for (const c of cols) {
        if (Math.abs(c.goal - c.pos) < 0.001 && Math.abs(c.vel) < 0.01) { c.pos = c.goal; c.vel = 0; } else busy = true;
        const off = ((c.pos % 10) + 10) % 10;
        if (Math.abs(off - c.drawn) > 0.001) { c.strip.style.transform = `translateY(${-off}em)`; c.drawn = off; }
      }
      return busy;
    },
    value(text) { el.dataset.value = text; sr.textContent = text === '–' ? '' : text; },
  };
}

const smooth = { target: 0, rate: 0, readAt: 0, x: 0, vel: 0, scale: 0, scaleVel: 0, last: 0, frame: 0, rolls: [wheels($('speed')), wheels($('hudSpeed'))] };

function glide(target, snap) {
  smooth.target = target;
  if (snap || calm.matches || !smooth.scale) { smooth.rate = 0; smooth.x = target; smooth.vel = 0; smooth.scale = dialMax; smooth.scaleVel = 0; snap = true; }
  if (snap) { paint(true); return; }
  if (!smooth.frame) { smooth.last = performance.now(); smooth.frame = requestAnimationFrame(step); }
}

// Where the shown speed heads at time t: the last reading, moved on along its trend for up to LOOK ms.
function goalAt(t) {
  if (smooth.target <= 0 || !smooth.rate || calm.matches) return smooth.target;
  const ahead = smooth.rate * unit().perMs * Math.min(LOOK, Math.max(0, t - smooth.readAt)) / 1000;
  return Math.max(0, smooth.target + ahead);
}

function step(now) {
  smooth.frame = 0;
  let left = Math.min(1, (now - smooth.last) / 1000);  // a hidden tab pauses frames; do not jump far
  let t = now - left * 1000;
  smooth.last = now;
  const w = SPRING.number;
  while (left > 0) {
    const dt = Math.min(0.016, left);
    t += dt * 1000;
    smooth.vel += (w * w * (goalAt(t) - smooth.x) - 2 * w * smooth.vel) * dt;
    smooth.x += smooth.vel * dt;
    // a new dial (200 to 400) glides too, so the arc moves to its new place instead of jumping
    smooth.scaleVel += (w * w * (dialMax - smooth.scale) - 2 * w * smooth.scaleVel) * dt;
    smooth.scale += smooth.scaleVel * dt;
    for (const r of smooth.rolls) r.tick(dt);
    left -= dt;
  }
  const goal = goalAt(now), trending = goal !== goalAt(now + LOOK);
  const settled = !trending && Math.abs(goal - smooth.x) < 0.01 && Math.abs(smooth.vel) < 0.01 && Math.abs(dialMax - smooth.scale) < 0.05;
  if (settled) { smooth.x = goal; smooth.vel = 0; smooth.scale = dialMax; smooth.scaleVel = 0; }
  if (paint(false) || !settled) smooth.frame = requestAnimationFrame(step);
}

// Draws the shown speed on the arc and the wheels; true while a wheel is still rolling.
function paint(snap) {
  const n = Math.max(0, Math.round(smooth.x));
  let busy = false;
  for (const r of smooth.rolls) { r.set(n, snap); busy = r.draw() || busy; }
  $('arc').style.strokeDasharray = `${Math.max(0, Math.min(100, smooth.x / smooth.scale * 100))} 100`;
  return busy;
}

// ---- Showing the numbers ----
function showSpeed(snap) {
  // No news for a while: phones often stop sending while you stand still, so that is 0.
  // No news while moving means the signal is lost (a tunnel, for example).
  const quiet = watch !== null && lastFix > 0 && performance.now() - lastFix > GPS.lost;
  if (quiet && speed < GPS.moving) speed = 0;
  const stale = quiet && speed > 0;
  if (stale && $('gps').className !== 'look') gps('look', 'GPS signal lost. Waiting for it…');
  const u = unit(), v = show(speed);
  // Over the dial's top (200 km/h) the dial doubles. It goes back only below 90% of the smaller
  // top (180), so a speed around 200 does not make it switch back and forth.
  let max = Math.max(u.dial, dialMax);
  while (v > max) max *= 2;
  while (max > u.dial && v < max / 2 * 0.9) max /= 2;
  drawDial(max);
  for (const r of smooth.rolls) r.value(stale ? '–' : String(v));
  glide(stale ? 0 : speed * u.perMs, snap === true);
  $('meter').classList.toggle('stale', stale);
  $('hud').classList.toggle('stale', stale);
  checkLimit(stale ? 0 : v);
  ride?.feed(stale || watch === null ? 0 : speed, walking(), motionWorks());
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
  showSpeed(true); showTrip();  // a new unit shows its number at once, without rolling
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
  let v = 0, own = false;   // own: the phone's own speed value
  if (c.speed !== null && c.speed !== undefined && !Number.isNaN(c.speed) && c.speed >= 0) { v = c.speed; own = true; }
  else if (recent.length > 1) {
    const first = recent[0], moved = distance(first, cur), secs = (cur.t - first.t) / 1000;
    if (secs > 0 && moved > (first.acc + cur.acc) / 2) v = moved / secs;
  }
  if (v < GPS.still) v = 0;
  // A phone held still in the hand can report up to about 10 km/h from small GPS errors (on a
  // table its motion sensors tell it that it is still). A slow speed counts when the phone shakes
  // with steps, or when the position has moved further than those errors in the last few seconds.
  if (v > 0 && v < GPS.sure && !walking()) {
    const first = recent[0];
    if (recent.length < 2 || distance(first, cur) <= Math.max(GPS.drift, (first.acc + cur.acc) / 2)) v = 0;
  }
  // A speed worked out from positions over 540 km/h is a GPS jump. The phone's own value comes from
  // the satellite signal itself, not from positions, so it is believed up to an airliner's speed.
  if (v > (own ? GPS.fastest : GPS.jump)) v = speed;
  const fastest = Math.max(GPS.jump, own ? v * 1.5 : 0);   // how fast a position may move and still count

  // Distance and top speed only count good enough readings. After a break with no readings (the
  // screen was off, a tunnel, or a phone that stops sending while you stand at a red light) the
  // straight line from the last counted point is added: a road that bends is a little longer, but
  // leaving the break out made the distance clearly too short. It counts only when it is believable:
  // a good reading (for the first 15 s after the break), moved further than the GPS error, and no
  // faster than a GPS jump.
  if (gapped) brokeAt = cur.t;
  const need = brokeAt && cur.t - brokeAt < 15000 ? GPS.good : GPS.fair;
  if (!anchor) anchor = cur;
  else if (c.accuracy <= need) {
    const d = distance(anchor, cur), took = Math.max((cur.t - anchor.t) / 1000, 1);
    if (v > 0 || (brokeAt && d > anchor.acc + cur.acc)) {
      if (d / took <= fastest) {
        state.trip.dist += d;
        // moving time: over a break, the time the distance takes at the speed around it
        state.trip.moving += brokeAt ? d / Math.max(speed, v, d / took, GPS.sure) : Math.min(Math.max((cur.t - prev.t) / 1000, 0), 5);
        state.trip.max = Math.max(state.trip.max, v);
      }
      anchor = cur;
      brokeAt = 0;
    }
  }
  // how fast the speed is changing (m/s each second), a little smoothed, for the shown number's trend
  const secs = prev && !gapped ? (cur.t - prev.t) / 1000 : 0;
  smooth.rate = v > 0 && secs >= 0.2 && secs <= 3 ? 0.6 * (v - speed) / secs + 0.4 * smooth.rate : 0;
  smooth.readAt = now;
  prev = cur;
  speed = v;
  showSpeed(); showTrip(); save();
}

function onMotion(e) {
  const a = e.accelerationIncludingGravity;
  if (!a || a.x === null || a.x === undefined) return;
  const now = performance.now();
  motion.push([now, Math.hypot(a.x, a.y, a.z)]);
  while (motion.length && now - motion[0][0] > STEPS.window) motion.shift();
}

function walking() {
  if (motion.length < 10 || performance.now() - motion[motion.length - 1][0] > 500) return false;
  const mean = motion.reduce((s, m) => s + m[1], 0) / motion.length;
  return Math.sqrt(motion.reduce((s, m) => s + (m[1] - mean) ** 2, 0) / motion.length) > STEPS.shake;
}

// The motion sensor is sending (a computer, or an iPhone without Motion access, sends nothing).
const motionWorks = () => listening && motion.length > 0 && performance.now() - motion[motion.length - 1][0] < 1000;

// Motion sensor for the steps. iPhones ask first (only allowed right after a tap); without it
// walking still shows, a few seconds later, once the position has moved.
function listenMotion() {
  if (listening || !('DeviceMotionEvent' in window)) return;
  const on = () => { addEventListener('devicemotion', onMotion); listening = true; };
  if (typeof DeviceMotionEvent.requestPermission === 'function') DeviceMotionEvent.requestPermission().then(r => { if (r === 'granted') on(); }).catch(() => {});
  else on();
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
  anchor = prev = null; brokeAt = 0; recent = []; lastFix = 0; speed = 0; smooth.rate = 0;
  watch = navigator.geolocation.watchPosition(onFix, onError, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  listenMotion();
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
  if (listening) { removeEventListener('devicemotion', onMotion); listening = false; motion = []; }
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
  ride?.hold('hud', true);
  if (watch === null) start(); else keepAwake();
}

function closeHud() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('hud').hidden = true;
  ride?.hold('hud', false);
  $('hudOpen').focus();
}

// ---- 3D ride ----
// ride.js draws it; it is made the first time it is on, and stops drawing while it is off,
// out of view or under the HUD. Without WebGL it says so and the rest works as before.
let ride = null;
function showRide() {
  const on = state.ride.on;
  $('rideOn').setAttribute('aria-checked', on);
  $('rideBox').hidden = !on;
  $('rideNote').hidden = on;
  document.querySelectorAll('[data-ride]').forEach(b => b.setAttribute('aria-pressed', b.dataset.ride === state.ride.pick));
  if (on && !ride) {
    $('rideHint').hidden = state.ride.turned === true;
    const turned = () => { if (state.ride.turned) return; state.ride.turned = true; save(); $('rideHint').classList.add('gone'); };
    try { ride = window.Ride($('stage'), $('rideCaption'), { onTurn: turned }); } catch {
      $('rideBox').hidden = true; $('rideNote').hidden = false;
      $('rideNote').textContent = 'This browser cannot show 3D (WebGL is off). The speed works the same.';
      return;
    }
    showSpeed();
  }
  if (!ride) return;
  ride.pick(state.ride.pick);
  ride.hold('off', !on);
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
$('rideOn').addEventListener('click', () => { state.ride.on = !state.ride.on; save(); showRide(); });
document.querySelectorAll('[data-ride]').forEach(b => b.addEventListener('click', () => { state.ride.pick = b.dataset.ride; save(); showRide(); }));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('hud').hidden) closeHud(); });
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && !$('hud').hidden) closeHud(); });

showAlert();
showUnit();
showRide();
save();  // so a refresh after a new visit finds the ride off, as the person saw it
// The back button can bring the page back from memory just as it was; that is a new visit too.
window.addEventListener('pageshow', e => { if (e.persisted && state.ride.on) { state.ride.on = false; save(); showRide(); } });
