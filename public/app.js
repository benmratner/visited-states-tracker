// Travel Map v2
// Same API and data as v1: statuses are ben | matt | both | together, per region.
// US cities are stored like any other region, under 'us-cities'.

const API = '/api';

const STATE_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia',
  HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri',
  MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio',
  OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont',
  VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming'
};

const REGIONS = {
  us: {
    label: 'United States',
    noun: 'state', nouns: 'states',
    paths: STATE_PATHS, names: STATE_NAMES,
    viewBox: '0 0 959 593',
    cities: US_CITIES
  },
  europe: {
    label: 'Europe',
    noun: 'country', nouns: 'countries',
    paths: EUROPE_PATHS, names: EUROPE_NAMES,
    viewBox: '135 103 875 560',
    cities: null
  }
};

const CITY_REGION = 'us-cities';
const CITY_BY_ID = Object.fromEntries(US_CITIES.map((c) => [c.id, c]));

const STATUSES = ['none', 'ben', 'matt', 'both', 'together'];

const DEFAULT_COLORS = { ben: '#FFB627', matt: '#FF6B8B', both: '#2EC4B6', together: '#5B5FEF' };
// v1's defaults. If the saved colors are exactly these, nobody picked them on
// purpose, so show the new palette instead.
const V1_DEFAULT_COLORS = { ben: '#ffd700', matt: '#ff69b4', both: '#90ee90', together: '#87ceeb' };
const DEFAULT_NAMES = { user1: 'Person 1', user2: 'Person 2' };

// Each stat card: which statuses count toward it, and the tag shown in its list.
const CATEGORIES = {
  user1: { color: 'ben', includes: { ben: 'Solo', both: 'Separately', together: 'Together' } },
  user2: { color: 'matt', includes: { matt: 'Solo', both: 'Separately', together: 'Together' } },
  both: { color: 'both', includes: { both: 'Separately', together: 'Together' } },
  together: { color: 'together', includes: { together: null } }
};
const TAG_COLOR = { Solo: null, Separately: 'both', Together: 'together' };

// What a state becomes when one of its cities is marked: everyone who's been
// anywhere in the state. Together beats everything; Ben + Matt separately is
// "both"; a city never lowers its state.
function mergeStatus(stateStatus, cityStatus) {
  if (cityStatus === 'none') return stateStatus;
  if (stateStatus === 'none') return cityStatus;
  if (stateStatus === 'together' || cityStatus === 'together') return 'together';
  if (stateStatus === cityStatus) return stateStatus;
  return 'both'; // ben + matt, or either one + both
}

const state = {
  region: 'us',
  visits: { us: {}, europe: {}, [CITY_REGION]: {} },
  dates: { us: {}, europe: {}, [CITY_REGION]: {} }, // together dates: 'YYYY-MM' | 'YYYY'
  datesSupported: true, // false until the server has been restarted with date support
  names: { ...DEFAULT_NAMES },
  colors: { ...DEFAULT_COLORS },
  showCities: localStorage.getItem('showCities') !== 'off',
  cityListTogetherOnly: true, // cities list filter; deliberately not saved, resets on reload
  cityListSort: 'default',     // 'default' (A–Z by section) | 'date'; only offered while filtered, not saved
  pickerFor: null,          // { layer: 'places' | 'cities', id, x, y }
  drawerCategory: null,
  drawerLayer: 'places',
  sort: 'name'
};

const $ = (id) => document.getElementById(id);
const el = {
  map: $('map'), paths: $('mapPaths'), outline: $('hoverOutline'), cities: $('cityLayer'), mapCard: $('mapCard'),
  stats: $('stats'), picker: $('picker'), pickerTitle: $('pickerTitle'), pickerSub: $('pickerSub'),
  pickerOptions: $('pickerOptions'), cascadeHint: $('cascadeHint'),
  tooltip: $('tooltip'), toast: $('toast'), confetti: $('confetti'),
  search: $('searchInput'), results: $('searchResults'),
  drawer: $('drawer'), drawerScrim: $('drawerScrim'), drawerTitle: $('drawerTitle'), drawerKicker: $('drawerKicker'),
  placeList: $('placeList'), sortChips: $('sortChips'), layerTabs: $('layerTabs'),
  settings: $('settings'), settingsScrim: $('settingsScrim'),
  regionToggle: $('regionToggle'), layerSwitch: $('layerSwitch')
};

// ---------- helpers ----------

const region = () => REGIONS[state.region];
const visits = () => state.visits[state.region];
const total = () => Object.keys(region().names).length;
const hasCities = () => Boolean(region().cities);

// A "layer" is either the region's places (states/countries) or US cities.
const layerData = (layer) => (layer === 'cities' ? state.visits[CITY_REGION] : visits());
const layerRegionKey = (layer) => (layer === 'cities' ? CITY_REGION : state.region);
const layerTotal = (layer) => (layer === 'cities' ? US_CITIES.length : total());
const layerNouns = (layer) => (layer === 'cities' ? 'cities' : region().nouns);

function displayName(layer, id) {
  return layer === 'cities' ? CITY_BY_ID[id].name : region().names[id];
}

function statusLabel(status) {
  return {
    none: 'Not yet',
    ben: `${state.names.user1} only`,
    matt: `${state.names.user2} only`,
    both: 'Both, separately',
    together: 'Together'
  }[status];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(value) {
  if (!value) return '';
  const [year, month] = value.split('-');
  return month ? `${MONTHS[Number(month) - 1]} ${year}` : year;
}

function togetherDate(regionKey, id) {
  return state.visits[regionKey][id] === 'together' ? state.dates[regionKey][id] || null : null;
}

// "Together · Mar 2024" when a date is known
function statusWithDate(regionKey, id) {
  const status = state.visits[regionKey][id];
  if (!status) return '';
  const date = togetherDate(regionKey, id);
  return date ? `${statusLabel(status)} · ${formatDate(date)}` : statusLabel(status);
}

function categoryCount(category, data = visits()) {
  const { includes } = CATEGORIES[category];
  return Object.values(data).filter((s) => s in includes).length;
}

function flagEmoji(code) {
  return String.fromCodePoint(...[...code].map((ch) => 0x1F1E6 + ch.charCodeAt(0) - 65));
}

function colorsEqual(a, b) {
  return Object.keys(b).every((k) => (a[k] || '').toLowerCase() === b[k].toLowerCase());
}

function dot(status, size) {
  const d = document.createElement('span');
  d.className = 'dot';
  if (size) { d.style.width = d.style.height = `${size}px`; }
  if (status && status !== 'none') d.style.background = `var(--c-${status})`;
  return d;
}

let toastTimer;
function toast(message, isError = false) {
  clearTimeout(toastTimer);
  el.toast.textContent = message;
  el.toast.classList.toggle('error', isError);
  el.toast.classList.add('show');
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2600);
}

function animateNumber(node, to) {
  const from = Number(node.dataset.value || 0);
  node.dataset.value = to;
  if (from === to) { node.textContent = to; return; }
  const start = performance.now();
  const duration = 600;
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    node.textContent = Math.round(from + (to - from) * eased);
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function confetti(x, y, color) {
  const palette = [color, color, ...Object.values(state.colors)];
  for (let i = 0; i < 22; i++) {
    const piece = document.createElement('span');
    piece.className = 'confetti';
    const angle = Math.random() * Math.PI * 2;
    const dist = 40 + Math.random() * 90;
    piece.style.left = `${x}px`;
    piece.style.top = `${y}px`;
    piece.style.background = palette[i % palette.length];
    piece.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
    piece.style.setProperty('--dy', `${Math.sin(angle) * dist - 30}px`);
    piece.style.setProperty('--rot', `${Math.random() * 540 - 270}deg`);
    if (i % 3 === 0) piece.style.borderRadius = '50%';
    el.confetti.appendChild(piece);
    setTimeout(() => piece.remove(), 1000);
  }
}

function replay(node, className) {
  node.classList.remove(className);
  void node.getBoundingClientRect();
  node.classList.add(className);
}

// ---------- API ----------

async function api(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  if (!res.ok) throw new Error(`${options.method || 'GET'} ${path} failed: ${res.status}`);
  return res.json();
}

async function loadAll() {
  const [settings, us, europe, cities] = await Promise.all([
    api('/settings'), api('/states?region=us'), api('/states?region=europe'), api(`/states?region=${CITY_REGION}`)
  ]);
  state.visits = { us, europe, [CITY_REGION]: cities };
  try {
    const [usDates, europeDates, cityDates] = await Promise.all([
      api('/dates?region=us'), api('/dates?region=europe'), api(`/dates?region=${CITY_REGION}`)
    ]);
    state.dates = { us: usDates, europe: europeDates, [CITY_REGION]: cityDates };
  } catch (err) {
    // Older server without date support: hide the date picker until it's restarted.
    console.warn('Together dates unavailable', err);
    state.datesSupported = false;
  }
  if (settings.names) state.names = settings.names;
  if (settings.colors && !colorsEqual(settings.colors, V1_DEFAULT_COLORS)) {
    state.colors = { ...DEFAULT_COLORS, ...settings.colors };
  }
}

// date: undefined leaves the saved date alone, null clears it, 'YYYY-MM' / 'YYYY' sets it
function persistStatus(regionKey, id, status, date) {
  if (status === 'none') {
    return api(`/states/${id}?region=${regionKey}`, { method: 'DELETE' });
  }
  const body = { status, region: regionKey };
  if (date !== undefined) body.date = date;
  return api(`/states/${id}`, { method: 'POST', body: JSON.stringify(body) });
}

// ---------- rendering ----------

function applyTheme() {
  const root = document.documentElement.style;
  for (const [status, color] of Object.entries(state.colors)) root.setProperty(`--c-${status}`, color);

  const { user1, user2 } = state.names;
  $('titleName1').textContent = user1;
  $('titleName2').textContent = user2;
  $('stampText').textContent = `${user1[0] || ''}&${user2[0] || ''}`.toUpperCase();
  document.title = `${user1} & ${user2} · Travel Map`;
}

function renderMap() {
  const { paths, names, viewBox, noun, nouns } = region();
  el.map.setAttribute('viewBox', viewBox);
  el.paths.innerHTML = '';
  const data = visits();

  for (const [id, d] of Object.entries(paths)) {
    if (!names[id]) continue;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.dataset.id = id;
    path.classList.add('place');
    if (data[id]) path.dataset.status = data[id];
    el.paths.appendChild(path);
  }

  renderCities();

  el.search.placeholder = hasCities() ? `Find a ${noun} or city…` : `Find a ${noun}…`;
  $('mapHint').textContent = hasCities() && state.showCities ? `tap a ${noun} or a city dot` : `tap a ${noun} to mark it`;
  $('tagline').textContent = hasCities()
    ? `${total()} ${nouns} + ${US_CITIES.length} cities, one trip at a time`
    : `${total()} ${nouns}, one trip at a time`;
  el.map.animate([{ opacity: 0, transform: 'scale(.98)' }, { opacity: 1, transform: 'none' }],
    { duration: 400, easing: 'ease-out' });
}

function renderCities() {
  el.cities.innerHTML = '';
  el.mapCard.classList.toggle('no-cities', !hasCities());
  el.mapCard.classList.toggle('cities-on', hasCities() && state.showCities);
  el.layerSwitch.classList.toggle('on', state.showCities);
  if (!hasCities()) return;

  const data = state.visits[CITY_REGION];
  const ns = 'http://www.w3.org/2000/svg';
  for (const city of US_CITIES) {
    const g = document.createElementNS(ns, 'g');
    g.classList.add('city');
    g.dataset.id = city.id;
    if (data[city.id]) g.dataset.status = data[city.id];
    for (const [cls, r] of [['hit', 10], ['ring', 6.5], ['mark', 4.5]]) {
      const c = document.createElementNS(ns, 'circle');
      c.classList.add(cls);
      c.setAttribute('cx', city.x);
      c.setAttribute('cy', city.y);
      c.setAttribute('r', r);
      g.appendChild(c);
    }
    el.cities.appendChild(g);
  }
}

function buildStats() {
  el.stats.innerHTML = '';
  for (const [category, { color }] of Object.entries(CATEGORIES)) {
    const card = document.createElement('button');
    card.className = 'stat';
    card.dataset.category = category;
    card.style.setProperty('--c', `var(--c-${color})`);
    card.innerHTML = `
      <div class="stat-label"><span class="dot"></span><span class="stat-name"></span></div>
      <div class="stat-row">
        <span class="stat-count">0</span><span class="stat-total"></span>
        <span class="stat-pct"></span>
      </div>
      <div class="bar"><span></span></div>
      <div class="stat-cities"><span class="stat-cities-text"></span><span class="mini-bar"><span></span></span></div>`;
    card.addEventListener('click', () => openDrawer(category));
    el.stats.appendChild(card);
  }
}

function categoryName(category) {
  return { user1: state.names.user1, user2: state.names.user2, both: 'Both of us', together: 'Together' }[category];
}

function renderStats() {
  const max = total();
  const cityData = state.visits[CITY_REGION];
  for (const card of el.stats.children) {
    const category = card.dataset.category;
    const count = categoryCount(category);
    const pct = Math.round((count / max) * 100);
    card.querySelector('.stat-name').textContent = categoryName(category);
    animateNumber(card.querySelector('.stat-count'), count);
    card.querySelector('.stat-total').textContent = `/ ${max}`;
    card.querySelector('.stat-pct').textContent = `${pct}%`;
    card.querySelector('.bar > span').style.width = `${pct}%`;
    card.style.setProperty('--pct', `${(count / max) * 100}%`);

    const cityLine = card.querySelector('.stat-cities');
    cityLine.classList.toggle('hidden', !hasCities());
    if (hasCities()) {
      const cityCount = categoryCount(category, cityData);
      card.querySelector('.stat-cities-text').textContent = `🏙 ${cityCount} / ${US_CITIES.length} cities`;
      card.querySelector('.mini-bar > span').style.width = `${(cityCount / US_CITIES.length) * 100}%`;
    }
  }
  renderCityList();
}

// Visited cities under the map: capitals first, then everything else.
function renderCityList() {
  const box = $('visitedCities');
  box.classList.toggle('hidden', !hasCities());
  if (!hasCities()) return;

  const data = state.visits[CITY_REGION];
  const filtered = state.cityListTogetherOnly;
  // Filtered: only cities marked together. Unfiltered: every city, visited or not.
  const counts = (c) => (filtered ? data[c.id] === 'together' : Boolean(data[c.id]));
  const shown = US_CITIES.filter((c) => !filtered || counts(c)).sort((a, b) => a.name.localeCompare(b.name));
  const capitals = shown.filter((c) => c.capital);
  const others = shown.filter((c) => !c.capital);
  const allCapitals = US_CITIES.filter((c) => c.capital);
  const allOthers = US_CITIES.filter((c) => !c.capital);
  const tally = (list) => list.filter(counts).length;
  const word = filtered ? 'together' : 'visited';

  // Date sort only exists while filtered to together cities.
  const byDate = filtered && state.cityListSort === 'date';
  $('vcFilter').classList.toggle('on', filtered);
  $('vcSort').classList.toggle('hidden', !filtered);
  $('vcSort').querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.sort === (byDate ? 'date' : 'default')));
  $('vcCapitalsSection').hidden = byDate;
  $('vcOtherSection').hidden = byDate;
  $('vcDateSection').hidden = !byDate;
  if (byDate) {
    // One chronological list across both sections: earliest first, undated last, ties A–Z.
    const dates = state.dates[CITY_REGION];
    const sorted = [...shown].sort((a, b) => {
      const da = dates[a.id] || '', db = dates[b.id] || '';
      if (da && !db) return -1;
      if (db && !da) return 1;
      return da.localeCompare(db) || a.name.localeCompare(b.name);
    });
    const undated = sorted.filter((c) => !dates[c.id]).length;
    $('vcDateCount').textContent = undated ? `${undated} without a date at the end` : '';
    fillCityGrid($('vcByDate'), sorted, 'None together yet. Mark a city dot on the map!');
  }
  $('vcTitle').textContent = filtered ? "Cities we've been together" : 'All cities';
  $('vcTotal').textContent = `${tally(US_CITIES)} of ${US_CITIES.length} ${word}`;
  $('vcCapitalsCount').textContent = `${tally(allCapitals)} of ${allCapitals.length} ${word}`;
  $('vcOtherCount').textContent = `${tally(allOthers)} of ${allOthers.length} ${word}`;
  fillCityGrid($('vcCapitals'), capitals, 'No capitals together yet');
  fillCityGrid($('vcOther'), others, 'None together yet. Mark a city dot on the map!');
}

$('vcFilter').addEventListener('click', () => {
  state.cityListTogetherOnly = !state.cityListTogetherOnly;
  renderCityList();
});
$('vcSort').addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  state.cityListSort = chip.dataset.sort;
  renderCityList();
});

function fillCityGrid(list, cities, emptyText) {
  list.innerHTML = '';
  if (!cities.length) {
    const li = document.createElement('li');
    li.className = 'vc-empty';
    li.textContent = emptyText;
    list.appendChild(li);
    return;
  }
  const data = state.visits[CITY_REGION];
  cities.forEach((city, i) => {
    const status = data[city.id];
    const li = document.createElement('li');
    const item = document.createElement('button');
    item.className = 'vc-item' + (status ? '' : ' unvisited');
    item.style.setProperty('--c', status ? `var(--c-${status})` : 'var(--land)');
    item.style.animationDelay = `${Math.min(i, 20) * 20}ms`;
    const name = document.createElement('span');
    name.className = 'vc-name';
    name.textContent = city.name;
    const st = document.createElement('span');
    st.className = 'vc-state';
    st.textContent = city.state;
    const label = document.createElement('span');
    label.className = 'vc-status';
    label.textContent = statusWithDate(CITY_REGION, city.id) || 'Not yet';
    const marker = document.createElement('span');
    marker.className = 'dot';
    const text = document.createElement('span');
    text.className = 'vc-text';
    text.append(name, label);
    item.append(marker, text, st);
    item.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!state.showCities) el.layerSwitch.click();
      const g = el.cities.querySelector(`[data-id="${city.id}"]`);
      if (g) { el.cities.appendChild(g); replay(g, 'pop'); }
      openPicker({ layer: 'cities', id: city.id }, e.clientX, e.clientY);
    });
    li.appendChild(item);
    list.appendChild(li);
  });
}

function render() {
  applyTheme();
  renderMap();
  renderStats();
}

// ---------- map interaction ----------

function showTooltip(name, status) {
  el.tooltip.innerHTML = '';
  const n = document.createElement('span');
  n.textContent = name;
  const tip = document.createElement('span');
  tip.className = 'tip-status';
  tip.textContent = status || '';
  el.tooltip.append(n, tip);
  el.tooltip.classList.add('show');
}

function hideHover() {
  el.outline.classList.remove('show');
  el.tooltip.classList.remove('show');
}
window.addEventListener('scroll', hideHover, { passive: true });

el.map.addEventListener('pointermove', (e) => {
  el.tooltip.style.left = `${e.clientX + 14}px`;
  el.tooltip.style.top = `${e.clientY + 18}px`;
});

el.paths.addEventListener('pointerover', (e) => {
  const path = e.target.closest('.place');
  if (!path) return;
  el.outline.setAttribute('d', path.getAttribute('d'));
  el.outline.classList.add('show');
  if (e.pointerType === 'mouse') showTooltip(region().names[path.dataset.id], statusWithDate(state.region, path.dataset.id));
});

el.paths.addEventListener('pointerout', (e) => {
  if (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.place')) return;
  hideHover();
});

el.paths.addEventListener('click', (e) => {
  const path = e.target.closest('.place');
  if (!path) return;
  e.stopPropagation();
  hideHover();
  openPicker({ layer: 'places', id: path.dataset.id }, e.clientX, e.clientY);
});

el.cities.addEventListener('pointerover', (e) => {
  const g = e.target.closest('.city');
  if (!g) return;
  el.outline.classList.remove('show');
  const city = CITY_BY_ID[g.dataset.id];
  if (e.pointerType === 'mouse') showTooltip(`${city.name}, ${city.state}`, statusWithDate(CITY_REGION, city.id));
});

el.cities.addEventListener('pointerout', (e) => {
  if (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.city')) return;
  hideHover();
});

el.cities.addEventListener('click', (e) => {
  const g = e.target.closest('.city');
  if (!g) return;
  e.stopPropagation();
  hideHover();
  openPicker({ layer: 'cities', id: g.dataset.id }, e.clientX, e.clientY);
});

el.layerSwitch.addEventListener('click', () => {
  state.showCities = !state.showCities;
  localStorage.setItem('showCities', state.showCities ? 'on' : 'off');
  el.layerSwitch.classList.toggle('on', state.showCities);
  el.mapCard.classList.toggle('cities-on', state.showCities);
  $('mapHint').textContent = state.showCities ? `tap a ${region().noun} or a city dot` : `tap a ${region().noun} to mark it`;
  closePicker();
});

// ---------- picker ----------

function openPicker(target, x, y, prompt = false) {
  state.pickerFor = { ...target, x, y };
  const { layer, id } = target;
  const current = layerData(layer)[id] || 'none';
  const city = layer === 'cities' ? CITY_BY_ID[id] : null;

  el.pickerTitle.textContent = displayName(layer, id);
  if (city) {
    el.pickerSub.textContent = city.state === 'DC' ? 'Its own thing, not part of a state' : STATE_NAMES[city.state];
  } else if (hasCities()) {
    const n = US_CITIES.filter((c) => c.state === id).length;
    el.pickerSub.textContent = n ? `${n} ${n === 1 ? 'city' : 'cities'} on the map` : '';
  } else {
    el.pickerSub.textContent = '';
  }

  el.pickerOptions.innerHTML = '';
  STATUSES.forEach((status, i) => {
    const option = document.createElement('button');
    option.className = 'picker-option' + (status === current ? ' current' : '');
    const label = document.createElement('span');
    label.textContent = statusLabel(status);
    const key = document.createElement('span');
    key.className = 'key';
    key.textContent = status === current ? '✓' : i;
    option.append(dot(status), label, key);
    option.addEventListener('mouseenter', () => renderCascadeHint(city, status));
    option.addEventListener('click', (e) => {
      e.stopPropagation();
      choose(status);
    });
    el.pickerOptions.appendChild(option);
  });
  renderCascadeHint(city, current);
  renderDatePicker(layer, id, current, prompt);

  // Keep it on screen.
  el.picker.classList.add('show');
  const { width, height } = el.picker.getBoundingClientRect();
  const left = Math.min(x + 8, window.innerWidth - width - 12);
  const top = Math.min(y + 8, window.innerHeight - height - 12);
  el.picker.style.left = `${Math.max(12, left)}px`;
  el.picker.style.top = `${Math.max(12, top)}px`;
}

// Month/year picker, shown for places marked together.
function renderDatePicker(layer, id, current, prompt) {
  const box = $('pickerDate');
  const show = state.datesSupported && current === 'together';
  box.classList.toggle('show', show);
  box.classList.toggle('prompt', show && prompt);
  if (!show) return;

  const saved = togetherDate(layerRegionKey(layer), id) || '';
  const [year = '', month = ''] = saved.split('-');
  $('pickerDateLabel').textContent = prompt ? '📅 When did you cross it off together?' : '📅 Crossed off together';

  const monthSelect = $('dateMonth');
  monthSelect.innerHTML = '<option value="">Month</option>' +
    MONTHS.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}">${m}</option>`).join('');
  monthSelect.value = month;

  const yearSelect = $('dateYear');
  const thisYear = new Date().getFullYear();
  let options = '<option value="">Year</option>';
  const firstYear = Math.min(2021, Number(year) || 2021); // keep an older saved year selectable
  for (let y = thisYear; y >= firstYear; y--) options += `<option value="${y}">${y}</option>`;
  yearSelect.innerHTML = options;
  yearSelect.value = year;
}

function onDateChange() {
  if (!state.pickerFor) return;
  const { layer, id } = state.pickerFor;
  const year = $('dateYear').value;
  const month = $('dateMonth').value;
  if (!year && month) return; // wait for a year
  saveDate(layerRegionKey(layer), id, year ? (month ? `${year}-${month}` : year) : null);
}
$('dateMonth').addEventListener('change', onDateChange);
$('dateYear').addEventListener('change', onDateChange);

// States whose Together status came from marking one of their cities: { stateId: cityId }.
// That city's date becomes the state's date. Dates never flow from a state to its cities.
const dateSourceCity = {};

// Which state (if any) should take this city's date along with it.
function stateInheritingDate(cityId, previousCityDate) {
  const city = CITY_BY_ID[cityId];
  if (!city || city.state === 'DC' || state.visits.us[city.state] !== 'together') return null;
  const stateDate = state.dates.us[city.state] || null;
  const firstCity = dateSourceCity[city.state] === cityId && !stateDate;
  // Already inherited from this city earlier (dates still match): keep following it.
  const stillInherited = previousCityDate && stateDate === previousCityDate;
  return firstCity || stillInherited ? city.state : null;
}

async function saveDate(regionKey, id, date) {
  const previous = state.dates[regionKey][id] || null;
  if (previous === date) return;
  const stateId = regionKey === CITY_REGION ? stateInheritingDate(id, previous) : null;
  const statePrevious = stateId ? state.dates.us[stateId] || null : null;

  setLocalDate(regionKey, id, date);
  if (stateId) setLocalDate('us', stateId, date);
  try {
    await Promise.all([
      persistStatus(regionKey, id, 'together', date),
      stateId ? persistStatus('us', stateId, 'together', date) : null
    ]);
    if (date) {
      const name = displayName(regionKey === CITY_REGION ? 'cities' : 'places', id);
      toast(`📅 ${name}${stateId ? ` and ${STATE_NAMES[stateId]}` : ''}: ${formatDate(date)}`);
    }
  } catch (err) {
    console.error(err);
    setLocalDate(regionKey, id, previous);
    if (stateId) setLocalDate('us', stateId, statePrevious);
    persistStatus(regionKey, id, 'together', previous).catch(() => {});
    if (stateId) persistStatus('us', stateId, 'together', statePrevious).catch(() => {});
    toast("Couldn't save the date, try again", true);
  }
}

function setLocalDate(regionKey, id, date) {
  if (date) state.dates[regionKey][id] = date;
  else delete state.dates[regionKey][id];
  renderStats();
  if (state.drawerCategory) renderDrawerList();
}

// Live preview, under the options, of what happens to the city's state.
function renderCascadeHint(city, status) {
  el.cascadeHint.innerHTML = '';
  if (!city) return;
  if (city.state === 'DC') {
    el.cascadeHint.textContent = 'D.C. stands alone, so no state changes';
    return;
  }
  const before = state.visits.us[city.state] || 'none';
  const after = mergeStatus(before, status);
  const text = document.createElement('span');
  const strong = document.createElement('b');
  strong.textContent = statusLabel(after === before ? before : after);
  text.append(`${STATE_NAMES[city.state]} ${after === before ? 'stays ' : 'becomes '}`, strong, after === before ? '' : ' too');
  el.cascadeHint.append(dot(after, 10), text);
}

function closePicker() {
  el.picker.classList.remove('show');
  state.pickerFor = null;
}

function choose(status) {
  if (!state.pickerFor) return;
  const { layer, id, x, y } = state.pickerFor;
  const wasTogether = layerData(layer)[id] === 'together';
  closePicker();
  setStatus(layer, id, status, x, y);
  // Just marked together: keep the picker open so the month/year can be added.
  if (status === 'together' && !wasTogether && state.datesSupported) {
    openPicker({ layer, id }, x, y, true);
  }
}

async function setStatus(layer, id, status, x, y) {
  const regionKey = layerRegionKey(layer);
  const previous = state.visits[regionKey][id] || 'none';
  if (previous === status) return;

  // Marking a city may raise its state too (never lowers it).
  const city = layer === 'cities' ? CITY_BY_ID[id] : null;
  const stateId = city && city.state !== 'DC' ? city.state : null;
  const statePrevious = stateId ? state.visits.us[stateId] || 'none' : null;
  const stateNext = stateId ? mergeStatus(statePrevious, status) : null;
  const cascades = stateId && stateNext !== statePrevious;
  // This city is what made its state Together, so the state will take this city's date.
  if (cascades && stateNext === 'together' && !state.dates.us[stateId]) dateSourceCity[stateId] = id;

  const placesData = state.visits[state.region];
  const togetherBefore = categoryCount('together', placesData);
  const previousDate = state.dates[regionKey][id] || null;

  // The server drops the date when a place stops being together; mirror that.
  if (status !== 'together') delete state.dates[regionKey][id];
  applyStatus(regionKey, id, status);
  if (cascades) applyStatus('us', stateId, stateNext);

  if (status !== 'none') {
    popOnMap(layer, id);
    if (cascades) setTimeout(() => popOnMap('places', stateId), 250);
    confetti(x, y, state.colors[status]);
  }

  if (cascades) {
    setTimeout(() => toast(`${STATE_NAMES[stateId]} is now ${statusLabel(stateNext)} too`), 400);
  } else {
    const togetherAfter = categoryCount('together', placesData);
    if (togetherAfter > togetherBefore && togetherAfter % 5 === 0) {
      setTimeout(() => toast(`🎉 ${togetherAfter} ${region().nouns} together!`), 500);
    }
  }

  try {
    await Promise.all([
      persistStatus(regionKey, id, status),
      cascades ? persistStatus('us', stateId, stateNext) : null
    ]);
  } catch (err) {
    console.error(err);
    // Put both back, and make sure the server matches what's on screen.
    if (previousDate) state.dates[regionKey][id] = previousDate;
    applyStatus(regionKey, id, previous);
    if (cascades) applyStatus('us', stateId, statePrevious);
    persistStatus(regionKey, id, previous, previous === 'together' ? previousDate : undefined).catch(() => {});
    if (cascades) persistStatus('us', stateId, statePrevious).catch(() => {});
    toast("Couldn't save that, try again", true);
  }
}

function popOnMap(layer, id) {
  if (layer === 'cities') {
    const g = el.cities.querySelector(`[data-id="${id}"]`);
    if (g) { el.cities.appendChild(g); replay(g, 'pop'); }
    return;
  }
  const path = el.paths.querySelector(`[data-id="${id}"]`);
  if (path) {
    el.paths.appendChild(path); // bring to front so the pop isn't clipped by neighbours
    replay(path, 'pop');
  }
}

function applyStatus(regionKey, id, status) {
  const data = state.visits[regionKey];
  if (status === 'none') delete data[id];
  else data[id] = status;

  let node = null;
  if (regionKey === CITY_REGION && hasCities()) node = el.cities.querySelector(`[data-id="${id}"]`);
  else if (regionKey === state.region) node = el.paths.querySelector(`[data-id="${id}"]`);
  if (node) {
    if (status === 'none') delete node.dataset.status;
    else node.dataset.status = status;
  }
  renderStats();
  if (state.drawerCategory) renderDrawerList();
}

document.addEventListener('click', (e) => {
  if (!el.picker.contains(e.target)) closePicker();
  if (!e.target.closest('.search')) el.results.classList.remove('show');
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closePicker();
    closeDrawer();
    closeSettings();
    el.results.classList.remove('show');
    return;
  }
  const typing = document.activeElement === el.search || document.activeElement.tagName === 'SELECT';
  if (state.pickerFor && /^[0-4]$/.test(e.key) && !typing) {
    choose(STATUSES[Number(e.key)]);
  }
});

// ---------- search ----------

let searchMatches = [];
let searchIndex = 0;

function searchEntries() {
  const places = Object.entries(region().names).map(([id, name]) => ({ layer: 'places', id, name, label: name }));
  if (!hasCities()) return places;
  const cities = US_CITIES.map((c) => ({ layer: 'cities', id: c.id, name: c.name, label: `${c.name}, ${c.state}` }));
  return places.concat(cities);
}

el.search.addEventListener('input', () => {
  const q = el.search.value.trim().toLowerCase();
  searchMatches = q
    ? searchEntries()
        .filter((m) => m.name.toLowerCase().includes(q) || (m.layer === 'places' && m.id.toLowerCase() === q))
        .sort((a, b) => a.name.toLowerCase().indexOf(q) - b.name.toLowerCase().indexOf(q) || a.name.localeCompare(b.name))
        .slice(0, 7)
    : [];
  searchIndex = 0;
  renderSearch();
});

el.search.addEventListener('keydown', (e) => {
  if (!searchMatches.length) return;
  if (e.key === 'ArrowDown') { searchIndex = (searchIndex + 1) % searchMatches.length; renderSearch(); e.preventDefault(); }
  if (e.key === 'ArrowUp') { searchIndex = (searchIndex - 1 + searchMatches.length) % searchMatches.length; renderSearch(); e.preventDefault(); }
  if (e.key === 'Enter') pickSearch(searchMatches[searchIndex]);
});

function renderSearch() {
  el.results.innerHTML = '';
  searchMatches.forEach((match, i) => {
    const li = document.createElement('li');
    li.className = i === searchIndex ? 'active' : '';
    li.textContent = `${match.layer === 'cities' ? '🏙 ' : ''}${match.label}`;
    li.appendChild(dot(layerData(match.layer)[match.id]));
    li.addEventListener('click', (e) => { e.stopPropagation(); pickSearch(match); });
    el.results.appendChild(li);
  });
  el.results.classList.toggle('show', searchMatches.length > 0);
}

function pickSearch(match) {
  el.search.value = '';
  el.search.blur();
  searchMatches = [];
  renderSearch();

  let node;
  if (match.layer === 'cities') {
    if (!state.showCities) el.layerSwitch.click();
    node = el.cities.querySelector(`[data-id="${match.id}"]`);
    if (node) { el.cities.appendChild(node); replay(node, 'pop'); }
  } else {
    node = el.paths.querySelector(`[data-id="${match.id}"]`);
    if (node) {
      replay(node, 'ping');
      setTimeout(() => node.classList.remove('ping'), 2500);
    }
  }
  if (!node) return;
  const box = node.getBoundingClientRect();
  openPicker({ layer: match.layer, id: match.id }, box.left + box.width / 2, box.top + box.height / 2);
}

// ---------- region toggle ----------

el.regionToggle.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-region]');
  if (!btn || btn.dataset.region === state.region) return;
  state.region = btn.dataset.region;
  el.regionToggle.dataset.region = state.region;
  el.regionToggle.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
  closePicker();
  hideHover();
  renderMap();
  renderStats();
});

// ---------- drawer ----------

function openDrawer(category) {
  state.drawerCategory = category;
  state.drawerLayer = 'places';
  state.sort = 'name';
  renderDrawerList();
  el.drawer.classList.add('show');
  el.drawerScrim.classList.add('show');
}

function closeDrawer() {
  state.drawerCategory = null;
  el.drawer.classList.remove('show');
  el.drawerScrim.classList.remove('show');
}

function renderDrawerList() {
  const category = state.drawerCategory;
  const layer = hasCities() ? state.drawerLayer : 'places';
  const { color, includes } = CATEGORIES[category];
  const { names, label } = region();
  const nouns = layerNouns(layer);
  const data = layerData(layer);
  const count = categoryCount(category, data);

  el.drawerKicker.innerHTML = '';
  el.drawerKicker.append(dot(color), label);

  el.drawerTitle.textContent = {
    user1: `${state.names.user1}'s ${count} ${nouns}`,
    user2: `${state.names.user2}'s ${count} ${nouns}`,
    both: `${count} ${nouns} we've both seen`,
    together: `${count} ${nouns} together`
  }[category];

  el.layerTabs.classList.toggle('hidden', !hasCities());
  el.layerTabs.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.layer === layer));
  // Sort options: visit type doesn't apply to the together list; date sort needs date support.
  el.sortChips.querySelector('[data-sort="type"]').hidden = category === 'together';
  el.sortChips.querySelector('[data-sort="date"]').hidden = !state.datesSupported;
  el.sortChips.classList.toggle('hidden', category === 'together' && !state.datesSupported);
  el.sortChips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.sort === state.sort));

  const typeOrder = { Solo: 0, Separately: 1, Together: 2 };
  const items = Object.entries(data)
    .filter(([id, status]) => status in includes && (layer === 'cities' ? CITY_BY_ID[id] : names[id]))
    .map(([id, status]) => ({ id, name: displayName(layer, id), tag: includes[status], date: togetherDate(layerRegionKey(layer), id) }))
    .sort((a, b) =>
      (state.sort === 'type' ? typeOrder[a.tag] - typeOrder[b.tag] : 0) ||
      (state.sort === 'date' ? (b.date || '').localeCompare(a.date || '') : 0) ||
      a.name.localeCompare(b.name));

  el.placeList.innerHTML = '';
  if (!items.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.innerHTML = `<span class="big">🧳</span><span></span>`;
    li.lastChild.textContent = `No ${nouns} yet. Time for a trip?`;
    el.placeList.appendChild(li);
    return;
  }

  items.forEach((item, i) => {
    const li = document.createElement('li');
    li.style.animationDelay = `${Math.min(i, 20) * 25}ms`;
    const badge = document.createElement('span');
    if (layer === 'cities') {
      badge.className = 'place-badge code';
      badge.textContent = CITY_BY_ID[item.id].state;
    } else if (state.region === 'europe') {
      badge.className = 'place-badge';
      badge.textContent = flagEmoji(item.id);
    } else {
      badge.className = 'place-badge code';
      badge.textContent = item.id;
    }
    const name = document.createElement('span');
    name.textContent = item.name;
    li.append(badge, name);
    if (item.tag) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      const tagColor = TAG_COLOR[item.tag] || color;
      tag.style.setProperty('--c', `var(--c-${tagColor})`);
      tag.textContent = item.tag;
      li.appendChild(tag);
    }
    if (item.date) {
      const date = document.createElement('span');
      date.className = 'place-date';
      date.textContent = formatDate(item.date);
      li.appendChild(date);
    }
    el.placeList.appendChild(li);
  });
}

el.sortChips.addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  state.sort = chip.dataset.sort;
  renderDrawerList();
});
el.layerTabs.addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  state.drawerLayer = chip.dataset.layer;
  renderDrawerList();
});
$('drawerClose').addEventListener('click', closeDrawer);
el.drawerScrim.addEventListener('click', closeDrawer);

// ---------- theme ----------
// 'auto' follows the device (prefers-color-scheme); 'light'/'dark' are explicit overrides.
// Stored per device, since each of you may want something different.

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function themeChoice() {
  const saved = localStorage.getItem('theme');
  return saved === 'light' || saved === 'dark' ? saved : 'auto';
}

function setTheme(choice) {
  if (choice === 'auto') {
    localStorage.removeItem('theme');
    delete document.documentElement.dataset.theme;
  } else {
    localStorage.setItem('theme', choice);
    document.documentElement.dataset.theme = choice;
  }
  document.querySelectorAll('[data-theme-choice]').forEach((b) =>
    b.classList.toggle('active', b.dataset.themeChoice === choice));
}

function isDark() {
  const choice = themeChoice();
  return choice === 'dark' || (choice === 'auto' && darkQuery.matches);
}

$('themeBtn').addEventListener('click', () => setTheme(isDark() ? 'light' : 'dark'));
$('themeChoice').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-theme-choice]');
  if (btn) setTheme(btn.dataset.themeChoice);
});
setTheme(themeChoice());

// ---------- settings ----------

let draftColors = {};

function openSettings() {
  $('nameInput1').value = state.names.user1;
  $('nameInput2').value = state.names.user2;
  draftColors = { ...state.colors };
  renderColorGrid();
  disarmReset();
  el.settings.classList.add('show');
  el.settingsScrim.classList.add('show');
}

function closeSettings() {
  el.settings.classList.remove('show');
  el.settingsScrim.classList.remove('show');
}

function renderColorGrid() {
  const grid = $('colorGrid');
  grid.innerHTML = '';
  for (const status of ['ben', 'matt', 'both', 'together']) {
    const label = document.createElement('label');
    label.className = 'color-swatch';
    const swatch = document.createElement('span');
    swatch.className = 'dot';
    swatch.style.background = draftColors[status];
    const text = document.createElement('span');
    text.textContent = statusLabel(status);
    const input = document.createElement('input');
    input.type = 'color';
    input.value = draftColors[status];
    input.addEventListener('input', () => {
      draftColors[status] = input.value;
      swatch.style.background = input.value;
    });
    label.append(swatch, text, input);
    grid.appendChild(label);
  }
}

$('settingsBtn').addEventListener('click', openSettings);
$('settingsClose').addEventListener('click', closeSettings);
el.settingsScrim.addEventListener('click', closeSettings);
$('resetColorsBtn').addEventListener('click', () => {
  draftColors = { ...DEFAULT_COLORS };
  renderColorGrid();
});

$('saveSettingsBtn').addEventListener('click', async () => {
  const user1 = $('nameInput1').value.trim();
  const user2 = $('nameInput2').value.trim();
  if (!user1 || !user2) return toast('Names can’t be empty', true);

  try {
    await Promise.all([
      api('/settings', { method: 'POST', body: JSON.stringify({ key: 'names', value: { user1, user2 } }) }),
      api('/settings', { method: 'POST', body: JSON.stringify({ key: 'colors', value: draftColors }) })
    ]);
    state.names = { user1, user2 };
    state.colors = { ...draftColors };
    applyTheme();
    renderStats();
    closeSettings();
    toast('Saved ✨');
  } catch (err) {
    console.error(err);
    toast('Couldn’t save settings', true);
  }
});

const resetBtn = $('resetAllBtn');
let resetTimer;
function disarmReset() {
  clearTimeout(resetTimer);
  resetBtn.classList.remove('armed');
  resetBtn.textContent = 'Reset all data';
}
resetBtn.addEventListener('click', async () => {
  if (!resetBtn.classList.contains('armed')) {
    resetBtn.classList.add('armed');
    resetBtn.textContent = 'Really? Click again';
    resetTimer = setTimeout(disarmReset, 4000);
    return;
  }
  disarmReset();
  try {
    await api('/reset', { method: 'POST' });
    state.visits = { us: {}, europe: {}, [CITY_REGION]: {} };
    state.dates = { us: {}, europe: {}, [CITY_REGION]: {} };
    renderMap();
    renderStats();
    closeSettings();
    toast('Clean slate. Go somewhere!');
  } catch (err) {
    console.error(err);
    toast('Reset failed', true);
  }
});

// ---------- boot ----------

(async () => {
  buildStats();
  try {
    await loadAll();
  } catch (err) {
    console.error(err);
    toast('Couldn’t load your map', true);
  }
  render();
  requestAnimationFrame(() => document.body.classList.remove('loading'));
})();
