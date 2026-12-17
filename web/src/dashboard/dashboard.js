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
  Minus, Plus, X, Check, Droplets, Plug, ShieldCheck, SlidersHorizontal,
  Car, BatteryCharging, Music, Play, Pause, SkipForward, Airplay, Sun, CloudSun, Cloud, CloudFog, CloudDrizzle, CloudRain, CloudSnow, CloudLightning, MoonStar,
} from 'lucide';
import { h } from '../ui/dom.js';
import { isNative, call, incoming, haptic, post } from '../bridge.js';
import { t, tn, formatNumber, locale, lang } from '../i18n.js';
import './dashboard.css';

const ico = (node, size = 20, stroke = 1.8) =>
  createElement(node, { width: size, height: size, 'stroke-width': stroke, 'aria-hidden': 'true' });

const THEME_KEY = 'house.dashboard.theme';
const PLACE_KEY = 'house.dashboard.place';
const IDLE_KEY = 'house.dashboard.idleMinutes';
const SLEEP_KEY = 'house.dashboard.sleepMinutes';
const HIDDEN_KEY = 'house.dashboard.hiddenRooms';
const CALENDARS_KEY = 'house.dashboard.calendars';
const LISTS_KEY = 'house.dashboard.reminderLists';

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
    { id: 'f', name: 'Eingang', temperature: 19.7, humidity: 50, lights: [{ id: 'l7', name: 'Decke', on: false }] },
    { id: 'a', name: 'Abstellkammer', temperature: 18.2, lights: [{ id: 'l8', name: 'Licht', on: false }] },
    { id: 't', name: 'Treppenhaus', lights: [{ id: 'l9', name: 'Licht', on: false }] },
  ],
  locks: [{ id: 'n1', name: 'Haustür', room: 'Flur', state: 'locked', online: true }],
  scenes: [{ id: 's1', name: 'Guten Morgen' }, { id: 's2', name: 'Entspannen' }, { id: 's3', name: 'Gute Nacht' }, { id: 's4', name: 'Ich gehe' }],
};
const SAMPLE_EVENTS = () => {
  const at = (days, hh, mm) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hh, mm, 0, 0); return d.getTime(); };
  return [{ id: 'e1', title: 'Abendessen mit Freunden', start: at(0, 18, 30), end: at(0, 20, 0), calendar: 'Familie', color: '#2f9e5b' },
    { id: 'e3', title: 'Müll rausstellen', start: at(0, 0, 0), end: at(1, 0, 0), allDay: true, calendar: 'Zuhause', color: '#d08a1e' },
    { id: 'e2', title: 'Zahnarzt', start: at(1, 8, 15), end: at(1, 9, 0), calendar: 'Philipp', color: '#7a5cd6' },
    { id: 'e4', title: 'Training', start: at(1, 18, 0), end: at(1, 19, 30), calendar: 'Philipp', color: '#7a5cd6' }];
};
const SAMPLE_CARS = [{ vin: 'sample', name: 'Taycan', engine: 'BEV', battery: 78, range: 312, charging: true, power: 10.5, target: 80, locked: true, mileage: 18420 }];

const SAMPLE_REMINDERS = [
  { id: 'r1', title: 'Wocheneinkauf', list: 'Einkauf' }, { id: 'r1a', title: 'Milch', list: 'Einkauf' },
  { id: 'r1b', title: 'Brot', list: 'Einkauf' }, { id: 'r1c', title: 'Kaffeebohnen', list: 'Einkauf' },
  { id: 'r2', title: 'Paket abholen', list: 'Philipp' }, { id: 'r3', title: 'Filter Dunstabzug wechseln', list: 'Zuhause' },
];

export function mountDashboard(root, { onOpen3D, onSettings }) {
  let home = null;
  let events = [];
  let reminders = [];
  let calendarNames = []; // every calendar and reminder list this iPad sees, shown or not
  let listNames = [];
  let theme = read(THEME_KEY, 'system');
  let place = read(PLACE_KEY, null);
  let idleMinutes = read(IDLE_KEY, 5);
  // Minutes the dim clock shows before the iPad's own Auto-Lock may turn the screen off (0: never).
  let sleepMinutes = read(SLEEP_KEY, 30);
  let weather = null;
  // Rooms left off the start page (by name). Until it is set, a staircase is left off.
  let hiddenRooms = read(HIDDEN_KEY, null);
  const isHidden = (room) => (hiddenRooms ? hiddenRooms.includes(room.name) : /treppe|stair/i.test(room.name));
  function toggleRoom(room) {
    const now = (home?.rooms || []).filter(isHidden).map((r) => r.name);
    hiddenRooms = isHidden(room) ? now.filter((n) => n !== room.name) : [...now, room.name];
    write(HIDDEN_KEY, hiddenRooms);
    render();
  }
  // Calendars and reminder lists on the start page (by name). Until set: the calendars Familie and Privat,
  // and the lists ToDo, UG7 and Levi. When none of those exist, everything shows.
  let shownCalendars = read(CALENDARS_KEY, null);
  let shownLists = read(LISTS_KEY, null);
  const pick = (chosen, fallback, all, name) => {
    if (chosen) return chosen.includes(name);
    return all.some(fallback) ? fallback(name) : true;
  };
  const calendarShown = (name) => pick(shownCalendars, (n) => /famil|privat/i.test(n), calendarNames, name);
  const listShown = (name) => pick(shownLists, (n) => ['todo', 'ug7', 'levi'].includes(n.trim().toLowerCase()), listNames, name);
  function toggleName(key, all, shown, name) {
    const now = all.filter(shown);
    const next = shown(name) ? now.filter((n) => n !== name) : [...now, name];
    write(key, next);
    return next;
  }
  const shownEvents = () => events.filter((e) => calendarShown(e.calendar));
  const shownReminders = () => reminders.filter((r) => listShown(r.list));
  let porsche = null; // { signedIn, cars, error }
  let music = null; // { playing, title, artist, output } | { denied }
  let resting = false; // the screensaver's clock is showing
  let homeStale = false; // Apple Home changed while the clock showed; read it again on waking
  let musicStale = false;
  let pendingUnlock = 0;
  let sheet = null; // { kind: 'room', id } | { kind: 'events' } | { kind: 'reminders' } | { kind: 'car' } | { kind: 'customize' }

  const el = h('div.dash');
  root.append(el);

  // `fresh` asks every accessory again; a change HomeKit reported only needs the values it keeps.
  async function load(fresh = false) {
    if (!isNative) { home = home || structuredClone(SAMPLE); render(); return; }
    homeStale = false;
    try { home = await call('dashboard.snapshot', { fresh }); } catch (e) { home = { connected: false, error: e.message }; }
    render();
  }
  async function loadCalendar() {
    if (!isNative) {
      events = SAMPLE_EVENTS();
      reminders = reminders.length ? reminders : SAMPLE_REMINDERS.map((r) => ({ ...r }));
      calendarNames = [...new Set(events.map((e) => e.calendar))];
      listNames = [...new Set(reminders.map((r) => r.list))];
      render();
      return;
    }
    try {
      await call('calendar.access');
      const [e, r] = await Promise.all([call('calendar.events'), call('calendar.reminders')]);
      events = e.events || [];
      reminders = r.reminders || [];
      calendarNames = e.calendars || [...new Set(events.map((x) => x.calendar))];
      listNames = r.lists || [...new Set(reminders.map((x) => x.list))];
    } catch { /* no access: the cards say so */ }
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
  // A room's switch turns its lamps on and off; outlets (plugs, switches) keep their state and are
  // only switched one by one in the room view.
  const lampsOf = (room) => (room.lights || []).filter((l) => !l.outlet);
  function setRoom(room, on) {
    haptic('medium');
    const lamps = lampsOf(room);
    lamps.forEach((l) => { l.on = on; });
    render();
    lamps.forEach((l) => send(l.id, { on }));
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
  async function loadCar() {
    if (!isNative) { porsche = { signedIn: true, cars: SAMPLE_CARS }; render(); return; }
    try { porsche = await call('porsche.status'); } catch (e) { porsche = { signedIn: true, error: e.message }; }
    render();
  }
  async function loadMusic() {
    musicStale = false;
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
  // The clock dims the screen; after a while longer the iPad's Auto-Lock may turn it off.
  let sleepTimer;
  function rest() {
    if (resting || sheet?.kind === 'customize') return;
    resting = true;
    sheet = null;
    post('dashboard.dim', { on: true });
    clearTimeout(sleepTimer);
    if (sleepMinutes > 0) sleepTimer = setTimeout(() => post('dashboard.keepAwake', { on: false }), sleepMinutes * 60000);
    render();
  }
  function wake() {
    clearTimeout(sleepTimer);
    post('dashboard.keepAwake', { on: true });
    if (!resting) return;
    resting = false;
    post('dashboard.dim', { on: false });
    render();
    if (homeStale) load(true);
    if (musicStale) loadMusic();
  }
  let idleTimer;
  const touched = () => {
    clearTimeout(idleTimer);
    if (idleMinutes > 0) idleTimer = setTimeout(rest, idleMinutes * 60000);
  };
  el.addEventListener('pointerdown', touched, { capture: true });

  function setTheme(next) {
    theme = next;
    write(THEME_KEY, theme);
    render();
  }
  const open = (next) => () => { sheet = next; render(); };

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
  const dayOffset = (ms) => Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
  const dayLabel = (ms) => {
    const diff = dayOffset(ms);
    if (diff === 0) return t('Today');
    if (diff === 1) return t('Tomorrow');
    return new Date(ms).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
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
      [SlidersHorizontal, t('Customize'), open({ kind: 'customize' })],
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

  // The top: the clock and the date on the left, the weather on the right, the house at a glance under the date.
  function top() {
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
    const look = weather && weatherLook(weather.code, weather.day);
    return h('header.dash-top',
      h('div.dash-time',
        h('h1', now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })),
        h('div',
          h('div.dash-date', now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })),
          h('div.dash-chips', chips.map(([node, text]) => h('span.dash-chip', ico(node, 14, 2), text))))),
      weather && h('div.dash-weather',
        ico(look[0], 44, 1.4),
        h('div', h('span.dash-big', deg(weather.temp)),
          h('small', `${look[1]} · ${deg(weather.max)} / ${deg(weather.min)}${weather.rain != null ? ` · ${t('{n} % rain', { n: weather.rain })}` : ''}`))));
  }

  function scenes() {
    const list = (home?.scenes || []).slice(0, 4);
    if (!list.length) return null;
    return h('div.dash-scenes', list.map((s) =>
      h('button.dash-scene', { type: 'button', onclick: () => runScene(s) }, ico(sceneIcon(s.name), 18), h('span', s.name))));
  }

  // A card: a title row (tapping it opens the sheet with everything) and its content.
  function card(cls, icon, title, onOpen, ...content) {
    return cardWith(cls, icon, title, null, onOpen, ...content);
  }
  function cardWith(cls, icon, title, count, onOpen, ...content) {
    return h(`section.dash-card.${cls}`,
      h('button.dash-card-head', { type: 'button', onclick: onOpen }, ico(icon, 17, 2), h('span', title),
        count != null && h('b.dash-count', String(count)), ico(ChevronRight, 15, 2)),
      h('div.dash-card-body', content));
  }

  // The next events, grouped by day; all-day events first.
  function eventRows(list) {
    const out = [];
    let lastDay = null;
    for (const e of list) {
      const day = dayLabel(e.start);
      if (day !== lastDay) { out.push(h('div.dash-day', day)); lastDay = day; }
      out.push(h('div.dash-event', { vars: { '--c': e.color || 'var(--muted)' } },
        h('span.dash-event-time', { class: e.allDay ? 'dash-event-time all' : 'dash-event-time' }, e.allDay ? t('all day') : time(e.start)),
        h('span.dash-event-text', h('b', e.title), h('small', e.allDay ? e.calendar : `${time(e.start)}–${time(e.end)} · ${e.calendar}`))));
    }
    return out;
  }
  function calendarCard() {
    const list = shownEvents().sort((a, b) => dayOffset(a.start) - dayOffset(b.start) || (b.allDay ? 1 : 0) - (a.allDay ? 1 : 0) || a.start - b.start);
    return card('dash-cal', Calendar, t('Calendar'), open({ kind: 'events' }),
      list.length ? eventRows(list) : h('p.dash-empty', t('Nothing planned.')));
  }

  // Reminders by list, in the order the list keeps them, so a reminder's sub-items stay under it.
  function reminderRows(list, compact, oneList = false) {
    const groups = new Map();
    for (const r of list) {
      if (!groups.has(r.list)) groups.set(r.list, []);
      groups.get(r.list).push(r);
    }
    const out = [];
    for (const [name, items] of groups) {
      if (!oneList) out.push(h('div.dash-day', name));
      for (const r of items) {
        out.push(h('button.dash-check', { type: 'button', role: 'checkbox', 'aria-checked': String(Boolean(r.done)), class: compact ? 'dash-check compact' : 'dash-check', onclick: () => completeReminder(r) },
          h('span.dash-box', r.done && ico(Check, 12, 3)), h('span', r.title),
          r.due && h('small', dayLabel(r.due))));
      }
    }
    return out;
  }
  function remindersCard() {
    // Only the lists here; a tap on one shows its reminders.
    const lists = new Map();
    const mine = shownReminders();
    for (const r of mine) {
      const l = lists.get(r.list) || { name: r.list, color: r.color, open: 0 };
      if (!r.done) l.open += 1;
      lists.set(r.list, l);
    }
    return cardWith('dash-rem', ListChecks, t('Reminders'), mine.filter((r) => !r.done).length, open({ kind: 'reminders' }),
      lists.size ? [...lists.values()].map((l) => h('button.dash-list', { type: 'button', onclick: open({ kind: 'reminders', list: l.name }) },
        h('i.dash-dot', { vars: { '--c': l.color || 'var(--muted)' } }), h('span', l.name), h('b', String(l.open)), ico(ChevronRight, 15, 2)))
        : h('p.dash-empty', t('No open reminders.')));
  }

  // My Porsche: charge as a bar, range, and whether it charges and is locked.
  function carCard() {
    if (!porsche) return null;
    if (!porsche.signedIn) {
      return h('section.dash-card.dash-car',
        h('button.dash-connect', { type: 'button', onclick: () => post('porsche.login') }, ico(Car, 22), h('span', t('Connect My Porsche')), ico(ChevronRight, 16, 2)));
    }
    const c = porsche.cars?.[0];
    if (!c) return card('dash-car', Car, 'My Porsche', open({ kind: 'car' }), h('p.dash-empty', porsche.error || t('No car found')));
    const level = c.battery ?? c.fuel;
    const low = level != null && level < 20;
    return card('dash-car', Car, c.name, open({ kind: 'car' }),
      h('div.dash-car-main',
        h('span.dash-car-level', level != null ? `${level}` : '–', h('small', '%')),
        h('span.dash-car-range', c.range != null ? `${formatNumber(c.range)} km` : '', h('small', c.battery != null ? t('Range') : ''))),
      level != null && h('div.dash-bar', { 'data-low': String(low), 'data-charging': String(Boolean(c.charging)) },
        h('span', { vars: { '--v': `${Math.max(0, Math.min(100, level))}%` } }),
        c.target != null && h('i', { vars: { '--t': `${c.target}%` }, title: t('Charge limit') })),
      h('div.dash-car-tags',
        c.charging ? h('span.dash-tag.on', ico(Zap, 13, 2.2), t('charging {kw} kW', { kw: formatNumber(c.power ?? 0, 1) }))
          : c.charging === false && h('span.dash-tag', t('Not charging')),
        c.locked != null && h('span.dash-tag', { class: c.locked ? 'dash-tag' : 'dash-tag warn' }, ico(c.locked ? Lock : LockOpen, 13, 2.2), c.locked ? t('Locked') : t('Unlocked'))),
      (c.target != null || c.mileage != null) && h('small.dash-car-foot', [
        c.target != null && `${t('Charge limit')} ${c.target} %`, c.mileage != null && `${formatNumber(c.mileage)} km`].filter(Boolean).join(' · ')));
  }

  // What the iPad plays, sent to the HomePods with AirPlay (Apple Home lets no app play on them).
  function musicCard() {
    if (!music || music.denied) return null;
    const btn = (node, label, onclick) => h('button.dash-mini', { type: 'button', 'aria-label': label, onclick }, ico(node, 17, 2));
    return h('section.dash-card.dash-music',
      h('div.dash-music-top', h('span.dash-music-icon', ico(Music, 20)),
        h('span.dash-music-text', h('b', music.title || t('Nothing playing')), h('small', music.artist || ''))),
      h('div.dash-music-controls',
        h('small.dash-music-out', ico(Airplay, 13, 2), music.output || t('This iPad')),
        btn(music.playing ? Pause : Play, music.playing ? t('Pause') : t('Play'), () => musicCommand(music.playing ? 'pause' : 'play')),
        btn(SkipForward, t('Next song'), () => musicCommand('next')),
        btn(Airplay, t('Play on HomePod'), () => post('music.outputs'))));
  }

  function carSummary(c) {
    const level = c.battery ?? c.fuel;
    return [c.name, level != null && `${level} %`, c.range != null && `${formatNumber(c.range)} km`,
      c.charging && t('charging {kw} kW', { kw: formatNumber(c.power ?? 0, 1) })].filter(Boolean).join(' · ');
  }

  // The screensaver: a quiet clock with the weather and what comes next. A tap wakes the dashboard.
  function restView() {
    const now = new Date();
    const mineEvents = shownEvents();
    const next = mineEvents.find((e) => !e.allDay && e.end > Date.now()) || mineEvents[0];
    const car = porsche?.cars?.[0];
    return h('button.dash-rest', { type: 'button', 'aria-label': t('Show the dashboard'), onclick: wake },
      h('span.dash-rest-time', now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })),
      h('span.dash-rest-date', now.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })),
      weather && h('span.dash-rest-weather', ico(weatherLook(weather.code, weather.day)[0], 28, 1.5), `${deg(weather.temp)} · ${weatherLook(weather.code, weather.day)[1]}`),
      next && h('span.dash-rest-next', `${dayLabel(next.start)} ${next.allDay ? '' : time(next.start)} · ${next.title}`),
      car && h('span.dash-rest-next', carSummary(car)));
  }

  function roomCard(room) {
    const lights = lampsOf(room);
    const on = lights.filter((l) => l.on).length;
    const status = lights.length === 0 ? (room.climate ? t('Heating {temp}', { temp: deg(room.climate.target) }) : '')
      : on ? tn(on, '{n} light on', '{n} lights on') : t('Lights off');
    return h('div.dash-room', { 'data-on': String(on > 0) },
      h('button.dash-room-open', { type: 'button', 'aria-label': t('Open {room}', { room: room.name }), onclick: open({ kind: 'room', id: room.id }) }),
      h('div.dash-room-top',
        h('span.dash-room-icon', ico(roomIcon(room.name), 20)),
        h('span.dash-room-temp', h('span', deg(room.temperature)), room.humidity != null && h('small', `${Math.round(room.humidity)} %`))),
      h('div.dash-room-bottom',
        h('span', h('b', room.name), h('small', status)),
        lights.length > 0 && toggle(on > 0, t('Lights in {room}', { room: room.name }), () => setRoom(room, on === 0))));
  }

  // Every room of the home, in as many columns as it takes to keep them on the screen: three
  // rows at most across, more rows when the iPad stands upright.
  function roomsGrid(rooms) {
    const n = Math.max(rooms.length, 1);
    const wide = n <= 6 ? 3 : n <= 8 ? 4 : n <= 10 ? 5 : 6;
    const narrow = n <= 6 ? 2 : n <= 9 ? 3 : 4;
    return h('div.dash-rooms', {
      'data-dense': String(n > 6),
      vars: { '--cols-wide': String(wide), '--rows-wide': String(Math.ceil(n / wide)), '--cols-narrow': String(narrow), '--rows-narrow': String(Math.ceil(n / narrow)) },
    }, rooms.map(roomCard));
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
      const shown = shownEvents();
      body = shown.length ? eventRows(shown)
        : h('p.dash-empty', isNative ? t('Nothing planned. Calendars this iPad can see show up here.') : t('Nothing planned.'));
    } else if (sheet.kind === 'reminders') {
      // Ticked off ones stay (struck through) until the next reload, so a wrong tap can be undone.
      const shown = sheet.list ? reminders.filter((r) => r.list === sheet.list) : shownReminders();
      title = sheet.list || t('Reminders');
      body = shown.length ? reminderRows(shown, false, Boolean(sheet.list)) : h('p.dash-empty', t('No open reminders.'));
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
    } else if (sheet.kind === 'customize') {
      title = t('Customize');
      body = [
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
        idleMinutes > 0 && h('div.dash-row', h('b', t('Screen off after the clock')), h('span.dash-seg', [15, 30, 60, 0].map((m) =>
          h('button', { type: 'button', 'aria-pressed': String(sleepMinutes === m), onclick: () => { sleepMinutes = m; write(SLEEP_KEY, m); render(); } },
            m ? t('{n} min', { n: m }) : t('Never'))))),
        (home?.rooms || []).length > 0 && h('div.dash-day', t('Rooms on the start page')),
        ...(home?.rooms || []).map((r) => h('div.dash-row', h('span', ico(roomIcon(r.name), 18), h('b', r.name)),
          toggle(!isHidden(r), r.name, () => toggleRoom(r)))),
        calendarNames.length > 0 && h('div.dash-day', t('Calendars on the start page')),
        ...calendarNames.map((n) => h('div.dash-row', h('span', ico(Calendar, 18), h('b', n)),
          toggle(calendarShown(n), n, () => { shownCalendars = toggleName(CALENDARS_KEY, calendarNames, calendarShown, n); render(); }))),
        listNames.length > 0 && h('div.dash-day', t('Reminder lists on the start page')),
        ...listNames.map((n) => h('div.dash-row', h('span', ico(ListChecks, 18), h('b', n)),
          toggle(listShown(n), n, () => { shownLists = toggleName(LISTS_KEY, listNames, listShown, n); render(); }))),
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
      : [top(), scenes(),
        h('div.dash-cards', calendarCard(), remindersCard(), h('div.dash-stack', carCard(), musicCard())),
        roomsGrid((home.rooms || []).filter((r) => !isHidden(r)))];
    el.replaceChildren(...[sidebar(), h('main.dash-main', main), sheetView(), toastEl].filter(Boolean));
  }

  // While the clock shows, the rooms and the music are not on screen: note the change, read it on waking.
  incoming.dashboardChanged = () => { if (resting || el.hidden) homeStale = true; else load(); };
  incoming.porscheChanged = () => loadCar();
  incoming.musicChanged = () => { if (resting || el.hidden) musicStale = true; else loadMusic(); };
  // The clock is drawn once a minute, on the minute, not checked every few seconds.
  (function tick() {
    if (!el.hidden && (!sheet || resting)) render();
    const now = new Date();
    setTimeout(tick, 60000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 50);
  }());
  // Events and reminders, the weather and the car now and then; not while the page is hidden.
  const every = (fn, ms) => setInterval(() => { if (!document.hidden && !el.hidden) fn(); }, ms);
  every(loadCalendar, 5 * 60 * 1000);
  every(loadWeather, 20 * 60 * 1000);
  // The car is asked rarely: each call goes through Porsche to the car.
  every(loadCar, 15 * 60 * 1000);
  // Back from the lock screen (Auto-Lock after the clock) or another app: the dashboard, read fresh.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || el.hidden) return;
    wake(); touched(); load(true); loadCalendar(); loadMusic();
  });

  post('dashboard.keepAwake', { on: true });
  post('dashboard.shown', { on: true });
  render();
  load(true);
  loadCalendar();
  loadWeather();
  loadCar();
  loadMusic();
  touched();

  return {
    show() { el.hidden = false; post('dashboard.shown', { on: true }); wake(); touched(); load(true); },
    hide() {
      el.hidden = true;
      clearTimeout(idleTimer);
      clearTimeout(sleepTimer);
      if (resting) { resting = false; post('dashboard.dim', { on: false }); }
      post('dashboard.keepAwake', { on: false });
      post('dashboard.shown', { on: false });
    },
  };
}
