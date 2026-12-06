// The wall dashboard: the iPad's start page. Rooms, lights, heating, the front door and the
// scenes come straight from Apple Home (dashboard.* calls, answered by HomeKitService on the
// iPad), events and reminders from the iPad's calendars (calendar.*). The 3D house is one tap
// away and still works as before.
//
// In a plain browser (`vite dev`, ?dashboard=1) it shows sample data, so its layout can be
// worked on without an iPad.

import {
  createElement, House, Thermometer, Zap, LayoutGrid, Box, Calendar, ListChecks, Lock, LockOpen,
  Coffee, Sofa, Moon, LogOut, Sparkles, BedDouble, Bath, Monitor, Lightbulb, DoorClosed, ChevronRight,
  Minus, Plus, X, Check, Droplets, Plug, Users, Trash2, ShieldCheck, Star,
  Car, BatteryCharging, Music, Play, Pause, SkipForward, Airplay, Sun, CloudSun, Cloud, CloudFog, CloudDrizzle, CloudRain, CloudSnow, CloudLightning, MoonStar,
} from 'lucide';
import { h } from '../ui/dom.js';
import { isNative, call, incoming, haptic, post } from '../bridge.js';
import { t, tn, formatNumber, locale, lang } from '../i18n.js';
import './dashboard.css';

const ico = (node, size = 20, stroke = 1.8) =>
  createElement(node, { width: size, height: size, 'stroke-width': stroke, 'aria-hidden': 'true' });

const USERS_KEY = 'house.dashboard.users';
const USER_KEY = 'house.dashboard.user';
const THEME_KEY = 'house.dashboard.theme';
const PLACE_KEY = 'house.dashboard.place';
const IDLE_KEY = 'house.dashboard.idleMinutes';
const CAR_KEY = 'house.dashboard.carPeople';

// Weather from Open-Meteo (open-meteo.com): free, no account or key, CC BY 4.0. WMO weather
// codes → an icon and a word.
function weatherLook(code, day = true) {
  if (code === 0) return [day ? Sun : MoonStar, t('Clear')];
  if (code <= 2) return [CloudSun, t('Partly cloudy')];
  if (code === 3) return [Cloud, t('Cloudy')];
  if (code <= 48) return [CloudFog, t('Fog')];
  if (code <= 57) return [CloudDrizzle, t('Drizzle')];
  if (code <= 67 || (code >= 80 && code <= 82)) return [CloudRain, t('Rain')];
  if (code <= 77 || code === 85 || code === 86) return [CloudSnow, t('Snow')];
  return [CloudLightning, t('Thunderstorm')];
}
async function fetchWeather(place) {
  const q = new URLSearchParams({
    latitude: place.lat, longitude: place.lon, timezone: 'auto', forecast_days: '1',
    current: 'temperature_2m,weather_code,is_day', daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  });
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  const d = await r.json();
  return {
    temp: d.current.temperature_2m, code: d.current.weather_code, day: d.current.is_day === 1,
    max: d.daily.temperature_2m_max[0], min: d.daily.temperature_2m_min[0], rain: d.daily.precipitation_probability_max?.[0],
  };
}
async function findPlace(name) {
  const q = new URLSearchParams({ name, count: '1', language: lang, format: 'json' });
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${q}`);
  const d = await r.json();
  const p = d.results?.[0];
  return p ? { name: p.name, lat: p.latitude, lon: p.longitude } : null;
}
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };

// What a room or scene looks like, guessed from its name in the languages people name them in.
function roomIcon(name) {
  const n = name.toLowerCase();
  if (/k(ü|ue)che|kitchen|cuisine|cocina/.test(n)) return Coffee;
  if (/schlaf|bed|chambre|kinder|gäste|gast/.test(n)) return BedDouble;
  if (/bad|bath|wc|toilet|dusch/.test(n)) return Bath;
  if (/büro|buero|office|arbeit|studio/.test(n)) return Monitor;
  if (/flur|diele|eingang|hall|entr/.test(n)) return DoorClosed;
  if (/abstell|kammer|lager|keller|storage|pantry/.test(n)) return Box;
  if (/wohn|living|lounge|salon|séjour/.test(n)) return Sofa;
  return Lightbulb;
}
function sceneIcon(name) {
  const n = name.toLowerCase();
  if (/morgen|morning|guten tag|aufsteh|wake/.test(n)) return Coffee;
  if (/nacht|night|schlaf|sleep/.test(n)) return Moon;
  if (/geh|weg|leave|away|abwesend|verlass/.test(n)) return LogOut;
  if (/entspann|relax|kino|movie|film|chill|abend/.test(n)) return Sofa;
  return Sparkles;
}

// ——— Sample data for the browser ———
const SAMPLE = {
  connected: true,
  home: 'Zuhause',
  rooms: [
    { id: 'wz', name: 'Wohnzimmer', temperature: 21.4, humidity: 48, climate: { id: 'c1', target: 21, mode: 'heat', on: true },
      lights: [{ id: 'l1', name: 'Decke', on: true, brightness: 0.7 }, { id: 'l2', name: 'Stehlampe', on: true, brightness: 0.4 }, { id: 'o1', name: 'TV', outlet: true, on: false }] },
    { id: 'k', name: 'Küche', temperature: 20.6, humidity: 55, lights: [{ id: 'l3', name: 'Spots', on: true, brightness: 1 }, { id: 'o2', name: 'Kaffee', outlet: true, on: false }] },
    { id: 's', name: 'Schlafzimmer', temperature: 18.9, humidity: 52, climate: { id: 'c2', target: 18, mode: 'heat', on: true }, lights: [{ id: 'l4', name: 'Nachtlicht', on: false, brightness: 0.15 }] },
    { id: 'b', name: 'Bad', temperature: 22.6, humidity: 61, lights: [{ id: 'l5', name: 'Spiegel', on: false }] },
    { id: 'o', name: 'Büro', temperature: 20.1, humidity: 45, lights: [{ id: 'l6', name: 'Schreibtisch', on: false, brightness: 0.8 }, { id: 'o3', name: 'Monitor', outlet: true, on: true }] },
    { id: 'f', name: 'Flur', temperature: 19.7, humidity: 50, lights: [{ id: 'l7', name: 'Decke', on: false }] },
  ],
  locks: [{ id: 'n1', name: 'Haustür', room: 'Flur', state: 'locked', online: true }],
  scenes: [{ id: 's1', name: 'Guten Morgen' }, { id: 's2', name: 'Entspannen' }, { id: 's3', name: 'Gute Nacht' }, { id: 's4', name: 'Ich gehe' }],
};
const SAMPLE_EVENTS = () => {
  const at = (days, hh, mm) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hh, mm, 0, 0); return d.getTime(); };
  return [{ id: 'e1', title: 'Abendessen mit Freunden', start: at(0, 18, 30), end: at(0, 20, 0), calendar: 'Familie', color: '#2f9e5b' },
    { id: 'e2', title: 'Zahnarzt', start: at(1, 8, 15), end: at(1, 9, 0), calendar: 'Christa', color: '#7a5cd6' }];
};
const SAMPLE_CARS = [{ vin: 'sample', name: 'Taycan', engine: 'BEV', battery: 78, range: 312, charging: true, power: 10.5, target: 80, locked: true, mileage: 18420 }];

const SAMPLE_REMINDERS = [
  { id: 'r1', title: 'Milch kaufen', list: 'Einkauf' }, { id: 'r2', title: 'Paket abholen', list: 'Philipp' },
  { id: 'r3', title: 'Filter Dunstabzug wechseln', list: 'Christa' },
];

export function mountDashboard(root, { onOpen3D, onSettings }) {
  let home = null;
  let events = [];
  let reminders = [];
  let users = read(USERS_KEY, []);
  let user = read(USER_KEY, users[0] || null);
  let theme = read(THEME_KEY, 'system');
  let place = read(PLACE_KEY, null);
  let idleMinutes = read(IDLE_KEY, 5);
  let weather = null;
  // People who see My Porsche on the dashboard (it is their account), and what it said last.
  let carPeople = read(CAR_KEY, []);
  let porsche = null; // { signedIn, cars, error }
  let music = null; // { playing, title, artist, output } | { denied }
  let resting = false; // the screensaver's clock is showing
  let pendingUnlock = 0;
  let sheet = null; // { kind: 'room', id } | { kind: 'events' } | { kind: 'reminders' } | { kind: 'people' }

  const el = h('div.dash');
  root.append(el);

  const others = () => users.filter((u) => u !== user);

  async function load() {
    if (!isNative) { home = home || structuredClone(SAMPLE); render(); return; }
    try { home = await call('dashboard.snapshot'); } catch (e) { home = { connected: false, error: e.message }; }
    render();
  }
  async function loadCalendar() {
    if (!isNative) {
      const hidden = others();
      const shown = (x) => !hidden.some((o) => (x.calendar || x.list || '').toLowerCase().includes(o.toLowerCase()));
      events = SAMPLE_EVENTS().filter(shown);
      reminders = reminders.length ? reminders : SAMPLE_REMINDERS.map((r) => ({ ...r }));
      reminders.forEach((r) => { r.hidden = !shown(r); });
      render();
      return;
    }
    try {
      await call('calendar.access');
      const [e, r] = await Promise.all([call('calendar.events', { hide: others() }), call('calendar.reminders', { hide: others() })]);
      events = e.events || [];
      reminders = r.reminders || [];
    } catch { /* no access: the tiles say so */ }
    render();
  }

  // ——— Actions ———
  async function send(id, patch) {
    if (!isNative) return;
    try { await call('dashboard.send', { id, patch }); } catch (e) { toast(e.message); haptic('error'); load(); }
  }
  function setLight(room, light, on) {
    light.on = on;
    haptic('light');
    render();
    send(light.id, { on });
  }
  function setRoom(room, on) {
    haptic('medium');
    room.lights.forEach((l) => { l.on = on; });
    render();
    room.lights.forEach((l) => send(l.id, { on }));
  }
  function setBrightness(light, value) {
    light.brightness = value;
    light.on = value > 0;
    send(light.id, value > 0 ? { on: true, brightness: value } : { on: false });
  }
  function setTarget(climate, delta) {
    climate.target = Math.round(((climate.target ?? 20) + delta) * 2) / 2;
    haptic('tick');
    render();
    send(climate.id, { target: climate.target });
  }
  async function runScene(scene) {
    haptic('medium');
    if (!isNative) { toast(t('“{name}” started', { name: scene.name })); return; }
    try { await call('dashboard.scene', { id: scene.id }); toast(t('“{name}” started', { name: scene.name })); } catch (e) { toast(e.message); haptic('error'); }
  }
  function tapLock(lock) {
    if (lock.state === 'locked') {
      // Opening the front door from the wall takes a second tap, so a brush against it does nothing.
      if (Date.now() - pendingUnlock > 3000) { pendingUnlock = Date.now(); haptic('light'); render(); setTimeout(render, 3100); return; }
      pendingUnlock = 0;
      lock.state = 'unlocked';
      send(lock.id, { locked: false });
    } else {
      lock.state = 'locked';
      send(lock.id, { locked: true });
    }
    haptic('medium');
    render();
  }
  async function completeReminder(r) {
    r.done = !r.done;
    haptic('light');
    render();
    if (isNative) {
      try { await call('calendar.complete', { id: r.id, done: r.done }); } catch (e) { toast(e.message); }
    }
  }
  const showsCar = () => Boolean(user) && carPeople.includes(user);
  async function loadCar() {
    if (!showsCar()) { render(); return; }
    if (!isNative) { porsche = { signedIn: true, cars: SAMPLE_CARS }; render(); return; }
    try { porsche = await call('porsche.status'); } catch (e) { porsche = { signedIn: true, error: e.message }; }
    render();
  }
  function toggleCarPerson(name) {
    carPeople = carPeople.includes(name) ? carPeople.filter((p) => p !== name) : [...carPeople, name];
    write(CAR_KEY, carPeople);
    loadCar();
  }
  async function loadMusic() {
    if (!isNative) { music = { playing: true, title: 'Sunday Morning', artist: 'Maroon 5', output: 'HomePod Wohnzimmer' }; render(); return; }
    try { music = await call('music.nowPlaying'); } catch { music = null; }
    render();
  }
  function musicCommand(command) {
    haptic('light');
    if (!isNative) { if (music) music.playing = command === 'play' ? true : command === 'pause' ? false : music.playing; render(); return; }
    post('music.command', { command });
    // The player's notification brings the new state; ask too in case it does not come.
    setTimeout(loadMusic, 600);
  }
  async function loadWeather() {
    if (!place) { weather = null; return; }
    try { weather = await fetchWeather(place); } catch { /* keep the last one */ }
    render();
  }
  function rest() {
    if (resting || sheet?.kind === 'people') return;
    resting = true;
    sheet = null;
    if (users.length && user !== users[0]) { user = users[0]; write(USER_KEY, user); loadCalendar(); loadCar(); }
    render();
  }
  function wake() { resting = false; render(); }
  let idleTimer;
  const touched = () => {
    clearTimeout(idleTimer);
    if (idleMinutes > 0) idleTimer = setTimeout(rest, idleMinutes * 60000);
  };
  el.addEventListener('pointerdown', touched, { capture: true });

  function pickUser(name) {
    user = name;
    write(USER_KEY, user);
    haptic('light');
    loadCalendar();
    loadCar();
  }
  function setTheme(next) {
    theme = next;
    write(THEME_KEY, theme);
    render();
  }

  // ——— Pieces ———
  let toastTimer;
  const toastEl = h('div.dash-toast', { role: 'status' });
  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add('shown');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('shown'), 2600);
  }

  const time = (ms) => new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const dayLabel = (ms) => {
    const d = new Date(ms); const today = new Date();
    const diff = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(today).setHours(0, 0, 0, 0)) / 86400000);
    if (diff === 0) return t('Today');
    if (diff === 1) return t('Tomorrow');
    return d.toLocaleDateString(locale, { weekday: 'short' });
  };
  const deg = (v) => (v == null ? '–' : `${formatNumber(v, 1)}°`);

  function toggle(on, label, onclick) {
    return h('button.dash-switch', { type: 'button', role: 'switch', 'aria-checked': String(on), 'aria-label': label, onclick }, h('span'));
  }

  function sidebar() {
    const lock = home?.locks?.[0];
    const nav = [
      [House, t('Overview'), null, true],
      [Box, t('3D house'), onOpen3D],
      [Users, t('People'), () => { sheet = { kind: 'people' }; render(); }],
      [LayoutGrid, t('Settings'), onSettings],
    ];
    return h('aside.dash-side',
      h('div.dash-brand', ico(House, 24), h('span', home?.home || t('Home'))),
      h('nav', { 'aria-label': t('Sections') }, nav.map(([node, label, action, current]) =>
        h('button.dash-nav', { type: 'button', class: current ? 'dash-nav current' : 'dash-nav', onclick: action, 'aria-current': current ? 'page' : null }, ico(node, 19), label))),
      h('div.dash-side-foot',
        lock && h('button.dash-lock', { type: 'button', 'data-state': lock.state, onclick: () => tapLock(lock), 'aria-label': `${lock.name}: ${lockText(lock)}` },
          ico(lock.state === 'locked' ? Lock : LockOpen, 22),
          h('span', h('b', lock.name), h('small', Date.now() - pendingUnlock < 3000 ? t('Tap again to unlock') : lockText(lock)))),
        h('small.dash-hint', t('“Hey Siri” works too.'))));
  }
  function lockText(lock) {
    if (!lock.online) return t('Not responding');
    return { locked: t('Locked'), unlocked: t('Unlocked'), jammed: t('Jammed'), unknown: t('Unknown') }[lock.state];
  }

  function header() {
    const rooms = home?.rooms || [];
    const temps = rooms.map((r) => r.temperature).filter((v) => v != null);
    const hums = rooms.map((r) => r.humidity).filter((v) => v != null);
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const on = rooms.reduce((n, r) => n + r.lights.filter((l) => l.on && !l.outlet).length, 0);
    const lock = home?.locks?.[0];
    const chips = [
      temps.length && [Thermometer, t('{temp} inside', { temp: deg(avg(temps)) }) + (hums.length ? ` · ${Math.round(avg(hums))} %` : '')],
      lock && [ShieldCheck, `${lock.name}: ${lockText(lock)}`],
      [Lightbulb, tn(on, '{n} light on', '{n} lights on')],
    ].filter(Boolean);
    const now = new Date();
    return h('div.dash-top',
      h('div',
        h('div.dash-date', now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })),
        h('div.dash-chips', chips.map(([node, text]) => h('span.dash-chip', ico(node, 15, 2), text)))),
      users.length > 0 && h('div.dash-users', { role: 'group', 'aria-label': t('People') }, users.map((name, i) =>
        h('button.dash-user', { type: 'button', 'aria-pressed': String(name === user), onclick: () => pickUser(name) },
          h('span.dash-avatar', { vars: { '--hue': String((i * 110 + 210) % 360) } }, name.slice(0, 1).toUpperCase()), name))));
  }

  function scenes() {
    const list = (home?.scenes || []).slice(0, 4);
    if (!list.length) return null;
    return h('div.dash-scenes', list.map((s) =>
      h('button.dash-scene', { type: 'button', onclick: () => runScene(s) }, ico(sceneIcon(s.name), 19), s.name)));
  }

  function banners() {
    const next = events[0];
    const open = reminders.filter((r) => !r.done && !r.hidden).length;
    const car = showsCar() && carBanner();
    const tune = musicBanner();
    return h('div.dash-banners', { 'data-count': String(2 + Boolean(car) + Boolean(tune)) },
      h('button.dash-banner', { type: 'button', onclick: () => { sheet = { kind: 'events' }; render(); } },
        ico(Calendar, 18), h('span', next ? `${dayLabel(next.start)} ${next.allDay ? '' : time(next.start)} · ${next.title}` : t('No more events today')), ico(ChevronRight, 16, 2)),
      h('button.dash-banner', { type: 'button', onclick: () => { sheet = { kind: 'reminders' }; render(); } },
        ico(ListChecks, 18), h('span', user ? t('Reminders {name} · {count} open', { name: user, count: open }) : t('Reminders · {count} open', { count: open })), ico(ChevronRight, 16, 2)),
      car, tune);
  }

  // What the iPad plays, sent to the HomePods with AirPlay (Apple Home lets no app play on them).
  function musicBanner() {
    if (!music || music.denied) return null;
    const btn = (node, label, onclick) => h('button.dash-mini', { type: 'button', 'aria-label': label, onclick }, ico(node, 17, 2));
    return h('div.dash-banner.dash-music',
      ico(Music, 18),
      h('span', music.title ? [music.title, music.artist, music.output].filter(Boolean).join(' · ') : t('Nothing playing')),
      btn(music.playing ? Pause : Play, music.playing ? t('Pause') : t('Play'), () => musicCommand(music.playing ? 'pause' : 'play')),
      btn(SkipForward, t('Next song'), () => musicCommand('next')),
      btn(Airplay, t('Play on HomePod'), () => post('music.outputs')));
  }

  // My Porsche: the first car's charge and range, and whether it is charging.
  function carSummary(c) {
    const level = c.battery ?? c.fuel;
    return [c.name, level != null && `${level} %`, c.range != null && `${formatNumber(c.range)} km`,
      c.charging && t('charging {kw} kW', { kw: formatNumber(c.power ?? 0, 1) })].filter(Boolean).join(' · ');
  }
  function carBanner() {
    if (!porsche) return null;
    if (!porsche.signedIn) {
      return h('button.dash-banner', { type: 'button', onclick: () => post('porsche.login') },
        ico(Car, 18), h('span', t('Connect My Porsche')), ico(ChevronRight, 16, 2));
    }
    const c = porsche.cars?.[0];
    return h('button.dash-banner', { type: 'button', onclick: () => { sheet = { kind: 'car' }; render(); } },
      ico(c?.charging ? BatteryCharging : Car, 18),
      h('span', c ? carSummary(c) : porsche.error || t('No car found')), ico(ChevronRight, 16, 2));
  }

  function clock() {
    const rooms = home?.rooms || [];
    const temps = rooms.map((r) => r.temperature).filter((v) => v != null);
    const now = new Date();
    return h('div.dash-clock',
      h('div', h('h1', now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })),
        h('div.dash-sub', `${now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })} · ${home?.home || ''}`)),
      weatherBlock() || (temps.length > 0 && h('div.dash-inside',
        h('span.dash-big', deg(temps.reduce((a, b) => a + b, 0) / temps.length)),
        h('small', t('Average inside')))));
  }
  function weatherBlock() {
    if (!weather) return null;
    const [node, word] = weatherLook(weather.code, weather.day);
    return h('div.dash-inside',
      h('span.dash-weather', ico(node, 48, 1.4), h('span.dash-big', deg(weather.temp))),
      h('small', `${word} · ${deg(weather.max)} / ${deg(weather.min)}${weather.rain != null ? ` · ${t('{n} % rain', { n: weather.rain })}` : ''} · ${place.name}`));
  }

  // The screensaver: a quiet clock with the weather and what comes next. A tap wakes the dashboard.
  function restView() {
    const now = new Date();
    const next = events[0];
    return h('button.dash-rest', { type: 'button', 'aria-label': t('Show the dashboard'), onclick: wake },
      h('span.dash-rest-time', now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })),
      h('span.dash-rest-date', now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })),
      showsCar() && porsche?.cars?.[0] && h('span.dash-rest-next', carSummary(porsche.cars[0])),
      weather && h('span.dash-rest-weather', ico(weatherLook(weather.code, weather.day)[0], 28, 1.5), `${deg(weather.temp)} · ${weatherLook(weather.code, weather.day)[1]}`),
      next && h('span.dash-rest-next', `${dayLabel(next.start)} ${next.allDay ? '' : time(next.start)} · ${next.title}`));
  }

  function roomCard(room) {
    const lights = room.lights || [];
    const on = lights.filter((l) => l.on).length;
    const status = lights.length === 0 ? (room.climate ? t('Heating {temp}', { temp: deg(room.climate.target) }) : '')
      : on ? tn(on, '{n} light on', '{n} lights on') : t('Lights off');
    return h('div.dash-room', { 'data-on': String(on > 0) },
      h('button.dash-room-open', { type: 'button', 'aria-label': t('Open {room}', { room: room.name }), onclick: () => { sheet = { kind: 'room', id: room.id }; render(); } }),
      h('div.dash-room-top',
        h('span.dash-room-icon', ico(roomIcon(room.name), 22)),
        h('span.dash-room-temp', h('span', deg(room.temperature)), room.humidity != null && h('small', `${Math.round(room.humidity)} %`))),
      h('div.dash-room-bottom',
        h('span', h('b', room.name), h('small', status)),
        lights.length > 0 && toggle(on > 0, t('Lights in {room}', { room: room.name }), () => setRoom(room, on === 0))));
  }

  // ——— Sheets ———
  function sheetView() {
    if (!sheet) return null;
    const close = () => { sheet = null; render(); };
    let title = '';
    let body = null;
    if (sheet.kind === 'room') {
      const room = home?.rooms.find((r) => r.id === sheet.id);
      if (!room) { sheet = null; return null; }
      title = room.name;
      body = [
        room.climate && h('div.dash-row',
          h('span', ico(Thermometer, 18), h('b', deg(room.temperature)), room.humidity != null && h('small', ` · ${Math.round(room.humidity)} %`)),
          h('span.dash-stepper',
            h('button', { type: 'button', 'aria-label': t('Cooler'), onclick: () => setTarget(room.climate, -0.5) }, ico(Minus, 18, 2)),
            h('b', t('Heating {temp}', { temp: deg(room.climate.target) })),
            h('button', { type: 'button', 'aria-label': t('Warmer'), onclick: () => setTarget(room.climate, 0.5) }, ico(Plus, 18, 2)))),
        ...(room.lights || []).map((l) => h('div.dash-row',
          h('span', ico(l.outlet ? Plug : Lightbulb, 18), h('b', l.name), l.online === false && h('small', ` · ${t('Not responding')}`)),
          h('span.dash-row-end',
            !l.outlet && l.brightness != null && h('input', {
              type: 'range', min: '0', max: '100', value: String(Math.round((l.on ? l.brightness : 0) * 100)), 'aria-label': t('Brightness of {name}', { name: l.name }),
              onchange: (ev) => setBrightness(l, Number(ev.target.value) / 100),
            }),
            toggle(l.on, l.name, () => setLight(room, l, !l.on))))),
      ];
    } else if (sheet.kind === 'events') {
      title = t('Calendar');
      body = events.length ? events.map((e) => h('div.dash-row',
        h('span', h('i.dash-dot', { vars: { '--c': e.color || 'currentColor' } }), h('b', e.title)),
        h('small', `${dayLabel(e.start)} ${e.allDay ? t('all day') : `${time(e.start)}–${time(e.end)}`} · ${e.calendar}`)))
        : h('p.dash-empty', isNative ? t('Nothing planned. Calendars this iPad can see show up here.') : t('Nothing planned.'));
    } else if (sheet.kind === 'reminders') {
      title = t('Reminders');
      const shown = reminders.filter((r) => !r.hidden);
      body = shown.length ? shown.map((r) => h('button.dash-check', { type: 'button', role: 'checkbox', 'aria-checked': String(Boolean(r.done)), onclick: () => completeReminder(r) },
        h('span.dash-box', r.done && ico(Check, 14, 3)), h('span', r.title), h('small', r.list)))
        : h('p.dash-empty', t('No open reminders.'));
    } else if (sheet.kind === 'car') {
      title = 'My Porsche';
      const row = (label, value) => value != null && h('div.dash-row', h('span', label), h('b', value));
      body = [
        ...(porsche?.cars || []).flatMap((c) => [
          h('div.dash-row', h('span', ico(Car, 18), h('b', c.name))),
          row(c.battery == null && c.fuel != null ? t('Fuel') : t('Battery'), (c.battery ?? c.fuel) != null ? `${c.battery ?? c.fuel} %` : null),
          row(t('Range'), c.range != null ? `${formatNumber(c.range)} km` : null),
          row(t('Charging'), c.charging == null ? null : c.charging ? `${formatNumber(c.power ?? 0, 1)} kW` : t('No')),
          row(t('Charge limit'), c.target != null ? `${c.target} %` : null),
          row(t('Doors'), c.locked == null ? null : c.locked ? t('Locked') : t('Unlocked')),
          row(t('Mileage'), c.mileage != null ? `${formatNumber(c.mileage)} km` : null),
        ].filter(Boolean)),
        porsche?.error && h('p.dash-empty', porsche.error),
        h('p.dash-empty', t('Read through the unofficial interface of the My Porsche app. Porsche can change it at any time.')),
        h('div.dash-row', h('span'), h('button.dash-pill', { type: 'button', onclick: async () => {
          if (isNative) await call('porsche.logout').catch(() => {});
          porsche = { signedIn: false }; sheet = null; render();
        } }, t('Sign out'))),
      ].filter(Boolean);
    } else if (sheet.kind === 'people') {
      title = t('People');
      const input = h('input', { type: 'text', placeholder: t('Name'), 'aria-label': t('Name'), maxlength: '24' });
      const add = () => {
        const name = input.value.trim();
        if (!name || users.includes(name)) return;
        users = [...users, name];
        write(USERS_KEY, users);
        if (!user) pickUser(name); else render();
      };
      body = [
        h('p.dash-empty', t('Calendars and reminder lists named after someone else are hidden while one person is chosen. Shared ones always show.')),
        ...users.map((name, i) => h('div.dash-row', h('span', h('b', name), i === 0 && h('small', ` · ${t('Default')}`)),
          h('span.dash-row-end',
            h('button.dash-icon-btn', { type: 'button', 'aria-pressed': String(carPeople.includes(name)), 'aria-label': t('Show My Porsche for {name}', { name }),
              onclick: () => { toggleCarPerson(name); render(); } }, ico(Car, 18)),
            i > 0 && h('button.dash-icon-btn', { type: 'button', 'aria-label': t('Make {name} the default', { name }), onclick: () => {
              users = [name, ...users.filter((u) => u !== name)]; write(USERS_KEY, users); render();
            } }, ico(Star, 18)),
            h('button.dash-icon-btn', { type: 'button', 'aria-label': t('Remove {name}', { name }), onclick: () => {
              users = users.filter((u) => u !== name); write(USERS_KEY, users);
              if (user === name) pickUser(users[0] || null); else render();
            } }, ico(Trash2, 18))))),
        h('form.dash-row', { onsubmit: (ev) => { ev.preventDefault(); add(); } }, input, h('button.dash-pill', { type: 'submit' }, t('Add'))),
        h('form.dash-row', { onsubmit: async (ev) => {
          ev.preventDefault();
          const name = ev.currentTarget.querySelector('input').value.trim();
          if (!name) return;
          const found = await findPlace(name).catch(() => null);
          if (!found) { toast(t('“{name}” was not found', { name })); return; }
          place = found; write(PLACE_KEY, place); toast(t('Weather for {name}', { name: found.name })); loadWeather();
        } },
          h('input', { type: 'text', placeholder: place ? place.name : t('Town for the weather'), 'aria-label': t('Town for the weather') }),
          h('button.dash-pill', { type: 'submit' }, t('Set'))),
        h('div.dash-row', h('b', t('Clock after')), h('span.dash-seg', [2, 5, 15, 0].map((m) =>
          h('button', { type: 'button', 'aria-pressed': String(idleMinutes === m), onclick: () => { idleMinutes = m; write(IDLE_KEY, m); touched(); render(); } },
            m ? t('{n} min', { n: m }) : t('Never'))))),
        h('div.dash-row', h('b', t('Appearance')), h('span.dash-seg', ['system', 'light', 'dark'].map((v) =>
          h('button', { type: 'button', 'aria-pressed': String(theme === v), onclick: () => setTheme(v) },
            { system: t('Automatic'), light: t('Light'), dark: t('Dark') }[v])))),
      ];
    }
    return h('div.dash-sheet-back', { onclick: (ev) => { if (ev.target === ev.currentTarget) close(); } },
      h('section.dash-sheet', { role: 'dialog', 'aria-label': title },
        h('header', h('h2', title), h('button.dash-icon-btn', { type: 'button', 'aria-label': t('Close'), onclick: close }, ico(X, 20, 2))),
        h('div.dash-sheet-body', body)));
  }

  function render() {
    el.dataset.theme = theme;
    if (resting) { el.replaceChildren(restView()); return; }
    if (!home) { el.replaceChildren(h('div.dash-empty-page', t('Loading Apple Home…'))); return; }
    const main = home.connected === false
      ? h('div.dash-empty-page', h('p', t('Apple Home is not connected yet.')),
        h('button.dash-pill', { type: 'button', onclick: () => post('openSettings') }, t('Open settings')))
      : [header(), scenes(), banners(), clock(), h('div.dash-rooms', (home.rooms || []).slice(0, 6).map(roomCard))];
    el.replaceChildren(...[sidebar(), h('main.dash-main', main), sheetView(), toastEl].filter(Boolean));
  }

  incoming.dashboardChanged = () => load();
  incoming.porscheChanged = () => loadCar();
  incoming.musicChanged = () => loadMusic();
  // The minute on the clock, and events and reminders now and then.
  let minute = new Date().getMinutes();
  setInterval(() => {
    const m = new Date().getMinutes();
    if (m !== minute) { minute = m; if (!sheet || resting) render(); }
  }, 5000);
  setInterval(loadCalendar, 5 * 60 * 1000);
  setInterval(loadWeather, 20 * 60 * 1000);
  // The car is asked rarely: each call goes through Porsche to the car.
  setInterval(loadCar, 15 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { load(); loadCalendar(); loadMusic(); } });

  post('dashboard.keepAwake', { on: true });
  render();
  load();
  loadCalendar();
  loadWeather();
  loadCar();
  loadMusic();
  touched();

  return {
    show() { el.hidden = false; post('dashboard.keepAwake', { on: true }); load(); },
    hide() { el.hidden = true; post('dashboard.keepAwake', { on: false }); },
  };
}
