// SNCF Analytics : carte et tableau de bord de la fréquentation des gares françaises.

const SPARQL_ENDPOINT = 'http://localhost:7200/repositories/Gares_Frequentation_RCW';
const DATA_URL = 'data/gares.min.json';
const FRANCE_VIEW = { center: [46.6, 2.4], zoom: 6 };
const MIN_TRAFFIC_FOR_BOTTOM = 1000;
const MAX_COMPARE = 3;
const COMPARE_COLORS = ['#0088ce', '#e8590c', '#7c3aed'];

// Le mode GraphDB n'a de sens que si une base tourne sur la machine du visiteur.
const IS_LOCAL = ['localhost', '127.0.0.1', ''].includes(location.hostname);

// Classes de trafic utilisées pour la couleur des marqueurs et la légende.
const TRAFFIC_CLASSES = [
    { min: 10_000_000, color: '#c92a2a', label: '10 M et plus' },
    { min: 1_000_000, color: '#e8590c', label: '1 M à 10 M' },
    { min: 100_000, color: '#f59f00', label: '100 k à 1 M' },
    { min: 0, color: '#2b8a3e', label: 'Moins de 100 k' },
];

const state = {
    stations: [],
    years: [],
    year: null,
    live: false,
    selected: null,
    compare: [],
};

const charts = {};
const photoCache = new Map();
let map;
let markersLayer;

const numberFormat = new Intl.NumberFormat('fr-FR');
const compactFormat = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 });
const $ = (id) => document.getElementById(id);

// --- UTILITAIRES ---

function normalize(text) {
    return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function formatPercent(value) {
    const sign = value > 0 ? '+' : '';
    return `${sign}${value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
}

function variation(current, previous) {
    return previous ? ((current - previous) / previous) * 100 : null;
}

function setTrend(element, value) {
    element.textContent = value === null ? '-' : formatPercent(value);
    element.classList.toggle('is-positive', value > 0);
    element.classList.toggle('is-negative', value < 0);
}

function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function trafficClass(value) {
    return TRAFFIC_CLASSES.find((c) => value >= c.min);
}

function debounce(fn, delay) {
    let timer;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), delay);
    };
}

function showToast(message) {
    const toast = $('toast');
    toast.textContent = message;
    toast.classList.add('is-visible');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove('is-visible'), 2800);
}

function setLoading(isLoading, text = 'Chargement des données') {
    $('loader-text').textContent = text;
    $('loader').classList.toggle('is-visible', isLoading);
}

// --- CHARGEMENT DES DONNÉES ---

async function loadFromJson() {
    const response = await fetch(DATA_URL);
    if (!response.ok) throw new Error(`Fichier ${DATA_URL} introuvable`);
    const data = await response.json();
    return data.stations.map(([name, regionIndex, dept, lat, lng, values]) => ({
        name,
        region: data.regions[regionIndex],
        dept,
        lat,
        lng,
        history: Object.fromEntries(
            data.years.map((year, i) => [year, values[i]]).filter(([, value]) => value !== null)
        ),
    }));
}

async function loadFromSparql() {
    const query = `
        PREFIX sncf: <http://data.sncf.fr/frequentation-gares/>
        PREFIX schema1: <http://schema.org/>
        SELECT ?nom ?region ?dept ?lat ?long ?annee ?nombre WHERE {
            ?gare a sncf:Gare ; sncf:Nom_de_la_gare ?nom ;
                  sncf:region ?region ; sncf:departement ?dept ;
                  schema1:latitude ?lat ; schema1:longitude ?long .
            ?gare ?p ?nombre .
            FILTER(CONTAINS(STR(?p), "Total_Voyageurs_"))
            BIND(STRAFTER(STR(?p), "Total_Voyageurs_") AS ?annee)
            FILTER(REGEX(?annee, "^[0-9]{4}$"))
        }`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
        const response = await fetch(`${SPARQL_ENDPOINT}?query=${encodeURIComponent(query)}`, {
            headers: { Accept: 'application/sparql-results+json' },
            signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Erreur HTTP ${response.status}`);
        const json = await response.json();

        const byName = {};
        json.results.bindings.forEach((row) => {
            const name = row.nom.value;
            byName[name] ??= {
                name,
                region: row.region.value,
                dept: row.dept.value,
                lat: parseFloat(row.lat.value),
                lng: parseFloat(row.long.value),
                history: {},
            };
            byName[name].history[row.annee.value] = parseInt(row.nombre.value, 10);
        });
        return Object.values(byName);
    } finally {
        clearTimeout(timeout);
    }
}

async function loadData() {
    setLoading(true, state.live ? 'Connexion à GraphDB' : 'Chargement des données');
    try {
        state.stations = state.live ? await loadFromSparql() : await loadFromJson();
    } catch (error) {
        console.error(error);
        setLoading(false);
        if (state.live) {
            showToast('GraphDB est inaccessible, retour aux données JSON.');
            setLiveMode(false);
            return loadData();
        }
        showToast(`Impossible de charger les données : ${error.message}`);
        return;
    }

    state.years = [...new Set(state.stations.flatMap((s) => Object.keys(s.history)))].sort();
    if (!state.years.includes(state.year)) state.year = state.years.at(-1);

    populateFilters();
    $('subtitle').textContent = `Fréquentation des gares françaises, ${state.years[0]}\u00a0-\u00a0${state.years.at(-1)}`;
    renderAll();
    setLoading(false);
    openStationFromUrl();
}

// --- FILTRES ---

function populateFilters() {
    const regionSelect = $('regionFilter');
    const currentRegion = regionSelect.value;
    regionSelect.replaceChildren(new Option('Toutes les régions', ''));
    [...new Set(state.stations.map((s) => s.region))].sort().forEach((region) => {
        regionSelect.add(new Option(region, region));
    });
    regionSelect.value = currentRegion;

    const yearSelect = $('yearFilter');
    yearSelect.replaceChildren(...[...state.years].reverse().map((year) => new Option(year, year)));
    yearSelect.value = state.year;
}

function filteredStations() {
    const query = normalize($('search').value.trim());
    const region = $('regionFilter').value;
    return state.stations.filter(
        (s) => (!region || s.region === region) && (!query || normalize(s.name).includes(query))
    );
}

function traffic(station, year = state.year) {
    return station.history[year] ?? 0;
}

// --- CARTE ---

function initMap() {
    map = L.map('map', { zoomControl: false, preferCanvas: true }).setView(FRANCE_VIEW.center, FRANCE_VIEW.zoom);
    L.control.zoom({ position: 'topright' }).addTo(map);

    // Fond de carte OpenStreetMap (CARTO exige désormais une clé API)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 19,
    }).addTo(map);

    markersLayer = L.markerClusterGroup({
        maxClusterRadius: 50,
        showCoverageOnHover: false,
        iconCreateFunction(cluster) {
            const count = cluster.getChildCount();
            const size = count < 50 ? 34 : count < 300 ? 42 : 50;
            return L.divIcon({
                html: `<div class="cluster" style="width:${size}px;height:${size}px">${count}</div>`,
                className: '',
                iconSize: [size, size],
            });
        },
    });
    map.addLayer(markersLayer);

    $('legend').innerHTML =
        `<div class="legend-title">Voyageurs par an</div>` +
        TRAFFIC_CLASSES.map(
            (c) => `<div class="legend-row"><span class="legend-dot" style="background:${c.color}"></span>${c.label}</div>`
        ).join('');
}

function renderMap(stations) {
    markersLayer.clearLayers();
    const markers = stations.map((station) => {
        const value = traffic(station);
        const radius = Math.min(13, Math.max(5, 3 + Math.log10(Math.max(value, 10)) - 1));
        const marker = L.circleMarker([station.lat, station.lng], {
            radius,
            color: '#ffffff',
            weight: 1.5,
            fillColor: trafficClass(value).color,
            fillOpacity: 0.9,
        });
        marker.bindTooltip(`<strong>${escapeHtml(station.name)}</strong><br>${numberFormat.format(value)} voyageurs en ${state.year}`);
        marker.on('click', () => showStation(station, false));
        return marker;
    });
    markersLayer.addLayers(markers);
}

function escapeHtml(text) {
    return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function focusStation(station) {
    map.flyTo([station.lat, station.lng], 13, { duration: 0.8 });
}

// --- GRAPHIQUES ---

function chartTheme() {
    return { text: cssVar('--text-muted'), grid: cssVar('--border'), primary: cssVar('--primary'), negative: cssVar('--negative') };
}

function drawChart(key, canvasId, config) {
    charts[key]?.destroy();
    const theme = chartTheme();
    Chart.defaults.font.family = cssVar('--font');
    Chart.defaults.color = theme.text;
    charts[key] = new Chart($(canvasId), config);
}

function baseOptions(extra = {}) {
    const theme = chartTheme();
    return {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 300 },
        plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: (ctx) => ` ${numberFormat.format(ctx.raw)} voyageurs` } },
        },
        scales: {
            x: { grid: { display: false }, ticks: { color: theme.text } },
            y: {
                grid: { color: theme.grid },
                border: { display: false },
                ticks: { color: theme.text, callback: (v) => compactFormat.format(v) },
            },
        },
        ...extra,
    };
}

// --- VUE D'ENSEMBLE ---

function renderAll() {
    const stations = filteredStations();
    renderMap(stations);
    renderKpis(stations);
    renderTrend(stations);
    renderBreakdown(stations);
    renderRanking('top-list', stations, Number($('topCount').value), 'desc');
    renderRanking('bottom-list', stations, Number($('bottomCount').value), 'asc');
    renderCompare();
    if (state.selected) renderStation(state.selected);
}

function renderKpis(stations) {
    const year = state.year;
    const previousYear = state.years[state.years.indexOf(year) - 1];
    const total = stations.reduce((sum, s) => sum + traffic(s), 0);

    $('kpi-total').textContent = compactFormat.format(total);
    $('kpi-total-sub').textContent = `en ${year}`;
    $('kpi-stations').textContent = numberFormat.format(stations.length);

    if (previousYear) {
        const previousTotal = stations.reduce((sum, s) => sum + traffic(s, previousYear), 0);
        setTrend($('kpi-trend'), variation(total, previousTotal));
        $('kpi-trend-sub').textContent = `par rapport à ${previousYear}`;
    } else {
        setTrend($('kpi-trend'), null);
        $('kpi-trend-sub').textContent = 'première année disponible';
    }

    const top = stations.reduce((best, s) => (traffic(s) > traffic(best ?? s) ? s : best ?? s), null);
    $('kpi-top').textContent = top ? top.name : '-';
    $('kpi-top-sub').textContent = top ? `${compactFormat.format(traffic(top))} voyageurs` : '';
    $('kpi-top-card').onclick = () => top && showStation(top, true);
}

function renderTrend(stations) {
    const theme = chartTheme();
    const totals = state.years.map((year) => stations.reduce((sum, s) => sum + traffic(s, year), 0));

    drawChart('trend', 'trendChart', {
        type: 'line',
        data: {
            labels: state.years,
            datasets: [{
                data: totals,
                borderColor: theme.primary,
                backgroundColor: `${theme.primary}22`,
                fill: true,
                tension: 0.3,
                pointRadius: state.years.map((y) => (y === state.year ? 5 : 3)),
                pointBackgroundColor: state.years.map((y) => (y === '2020' ? theme.negative : theme.primary)),
            }],
        },
        options: baseOptions(),
    });

    // Lecture rapide de la courbe : chute de 2020 et meilleure année.
    const notes = [];
    const i2019 = state.years.indexOf('2019');
    const i2020 = state.years.indexOf('2020');
    if (i2019 >= 0 && i2020 >= 0 && totals[i2019] > 0) {
        notes.push(`2020 : ${formatPercent(variation(totals[i2020], totals[i2019]))} par rapport à 2019 (crise sanitaire).`);
    }
    const best = totals.indexOf(Math.max(...totals));
    if (best >= 0 && totals[best] > 0) {
        notes.push(`Année record : ${state.years[best]}, avec ${compactFormat.format(totals[best])} voyageurs.`);
    }
    $('trend-note').textContent = notes.join(' ');
}

function renderBreakdown(stations) {
    const region = $('regionFilter').value;
    const key = region ? 'dept' : 'region';
    $('breakdown-title').textContent = region ? `Voyageurs par département (${region})` : 'Voyageurs par région';

    const totals = {};
    stations.forEach((s) => {
        totals[s[key]] = (totals[s[key]] ?? 0) + traffic(s);
    });
    const rows = Object.entries(totals).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 13);

    $('breakdown-wrapper').style.height = `${Math.max(120, rows.length * 26 + 30)}px`;
    const theme = chartTheme();
    drawChart('breakdown', 'breakdownChart', {
        type: 'bar',
        data: {
            labels: rows.map(([label]) => label),
            datasets: [{ data: rows.map(([, v]) => v), backgroundColor: theme.primary, borderRadius: 4, barThickness: 16 }],
        },
        options: baseOptions({
            indexAxis: 'y',
            scales: {
                x: { grid: { color: theme.grid }, border: { display: false }, ticks: { callback: (v) => compactFormat.format(v) } },
                y: { grid: { display: false }, ticks: { autoSkip: false, font: { size: 11 } } },
            },
        }),
    });
}

function renderRanking(listId, stations, count, order) {
    const list = $(listId);
    let ranked = stations.filter((s) => s.history[state.year] !== undefined);
    if (order === 'asc') ranked = ranked.filter((s) => traffic(s) >= MIN_TRAFFIC_FOR_BOTTOM);
    ranked.sort((a, b) => (order === 'desc' ? traffic(b) - traffic(a) : traffic(a) - traffic(b)));

    list.replaceChildren();
    if (ranked.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'rank-empty';
        empty.textContent = 'Aucune gare trouvée';
        list.append(empty);
        return;
    }
    ranked.slice(0, count).forEach((station) => {
        const item = document.createElement('li');
        const name = document.createElement('span');
        name.className = 'rank-name';
        name.textContent = station.name;
        const value = document.createElement('span');
        value.className = 'rank-value';
        value.textContent = numberFormat.format(traffic(station));
        item.append(name, value);
        item.addEventListener('click', () => showStation(station, true));
        list.append(item);
    });
}

// --- COMPARAISON ---

function toggleCompare(station) {
    const index = state.compare.indexOf(station);
    if (index >= 0) {
        state.compare.splice(index, 1);
    } else if (state.compare.length >= MAX_COMPARE) {
        showToast(`Vous pouvez comparer ${MAX_COMPARE} gares au maximum.`);
        return;
    } else {
        state.compare.push(station);
    }
    renderCompare();
    if (state.selected) updateCompareButton(state.selected);
}

function renderCompare() {
    const section = $('compare-section');
    section.hidden = state.compare.length === 0;
    if (section.hidden) return;

    $('compare-chips').replaceChildren(
        ...state.compare.map((station, i) => {
            const chip = document.createElement('span');
            chip.className = 'chip';
            chip.style.background = COMPARE_COLORS[i];
            chip.textContent = station.name;
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.setAttribute('aria-label', `Retirer ${station.name} de la comparaison`);
            remove.innerHTML = '<svg class="icon"><use href="#i-x"/></svg>';
            remove.addEventListener('click', () => toggleCompare(station));
            chip.append(remove);
            return chip;
        })
    );

    drawChart('compare', 'compareChart', {
        type: 'line',
        data: {
            labels: state.years,
            datasets: state.compare.map((station, i) => ({
                label: station.name,
                data: state.years.map((y) => station.history[y] ?? null),
                borderColor: COMPARE_COLORS[i],
                backgroundColor: COMPARE_COLORS[i],
                tension: 0.3,
                pointRadius: 2,
            })),
        },
        options: baseOptions({
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: (ctx) => ` ${ctx.dataset.label} : ${numberFormat.format(ctx.raw)}` } },
            },
        }),
    });
}

// --- FICHE GARE ---

function showStation(station, fly) {
    state.selected = station;
    $('overview').hidden = true;
    $('details').hidden = false;
    $('sidebar').scrollTop = 0;
    if (fly) focusStation(station);

    const url = new URL(location.href);
    url.searchParams.set('gare', station.name);
    history.replaceState(null, '', url);

    renderStation(station);
    loadPhoto(station);
}

function renderStation(station) {
    $('st-name').textContent = station.name;
    $('st-geo').textContent = `${station.dept}, ${station.region}`;

    const year = state.year;
    const firstYear = state.years.find((y) => station.history[y] !== undefined);
    $('st-year-label').textContent = `Voyageurs ${year}`;
    $('st-total').textContent = compactFormat.format(traffic(station));
    $('st-trend-label').textContent = `Depuis ${firstYear}`;
    setTrend($('st-trend'), firstYear === year ? null : variation(traffic(station), station.history[firstYear]));

    const rank = state.stations.filter((s) => traffic(s) > traffic(station)).length + 1;
    $('st-rank').textContent = traffic(station) > 0 ? `${numberFormat.format(rank)}e` : '-';

    updateCompareButton(station);

    const theme = chartTheme();
    const years = state.years.filter((y) => station.history[y] !== undefined);
    drawChart('station', 'stationChart', {
        type: 'bar',
        data: {
            labels: years,
            datasets: [{
                data: years.map((y) => station.history[y]),
                backgroundColor: years.map((y) => (y === year ? theme.primary : `${theme.primary}66`)),
                borderRadius: 4,
            }],
        },
        options: baseOptions(),
    });
}

function updateCompareButton(station) {
    const button = $('compareBtn');
    const active = state.compare.includes(station);
    button.classList.toggle('is-active', active);
    button.innerHTML = active
        ? '<svg class="icon"><use href="#i-check"/></svg> Comparée'
        : '<svg class="icon"><use href="#i-plus"/></svg> Comparer';
}

function closeStation() {
    state.selected = null;
    $('details').hidden = true;
    $('overview').hidden = false;
    const url = new URL(location.href);
    url.searchParams.delete('gare');
    history.replaceState(null, '', url);
    map.flyTo(FRANCE_VIEW.center, FRANCE_VIEW.zoom, { duration: 0.8 });
}

function openStationFromUrl() {
    const name = new URLSearchParams(location.search).get('gare');
    const station = name && state.stations.find((s) => s.name === name);
    if (station) showStation(station, true);
}

// Photo de la gare via Wikidata (propriété P18), en essayant les libellés usuels.
async function loadPhoto(station) {
    const img = $('st-photo');
    const placeholder = $('photo-placeholder');
    const status = $('photo-status');
    img.style.display = 'none';
    img.removeAttribute('src');
    placeholder.style.display = 'flex';
    status.textContent = "Recherche d'une photo";

    let url = photoCache.get(station.name);
    if (url === undefined) {
        url = await fetchWikidataPhoto(station.name).catch(() => null);
        photoCache.set(station.name, url);
    }
    if (state.selected !== station) return;

    if (!url) {
        status.textContent = 'Aucune photo disponible';
        return;
    }
    img.alt = `Gare de ${station.name}`;
    img.onload = () => {
        img.style.display = 'block';
        placeholder.style.display = 'none';
    };
    img.onerror = () => {
        status.textContent = 'Aucune photo disponible';
    };
    img.src = url;
}

async function fetchWikidataPhoto(name) {
    const hyphenated = name.replace(/\s+-\s+|\s+/g, '-');
    const labels = [...new Set([
        name, hyphenated,
        `Gare de ${name}`, `Gare de ${hyphenated}`,
        `Gare d'${name}`, `Gare d'${hyphenated}`,
    ])];
    const values = labels.map((l) => `"${l.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"@fr`).join(' ');
    const query = `SELECT ?image WHERE {
        VALUES ?label { ${values} }
        ?item rdfs:label ?label ; wdt:P18 ?image ; wdt:P17 wd:Q142 .
    } LIMIT 1`;
    const response = await fetch(`https://query.wikidata.org/sparql?query=${encodeURIComponent(query)}`, {
        headers: { Accept: 'application/sparql-results+json' },
    });
    const json = await response.json();
    const image = json.results.bindings[0]?.image.value;
    return image ? `${image.replace('http://', 'https://')}?width=640` : null;
}

// --- THÈME ET MODE ---

function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
    $('themeIcon').setAttribute('href', theme === 'dark' ? '#i-sun' : '#i-moon');
}

function setLiveMode(live) {
    state.live = live;
    $('modeLabel').textContent = live ? 'GraphDB' : 'JSON';
    $('modeBtn').classList.toggle('is-live', live);
}

// --- INITIALISATION ---

function init() {
    applyTheme(document.documentElement.getAttribute('data-theme') || 'light');
    initMap();

    $('themeBtn').addEventListener('click', () => {
        applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
        renderAll();
    });

    if (IS_LOCAL) {
        $('modeBtn').hidden = false;
        $('modeBtn').addEventListener('click', () => {
            setLiveMode(!state.live);
            loadData();
        });
    }

    $('search').addEventListener('input', debounce(renderAll, 200));
    $('regionFilter').addEventListener('change', renderAll);
    $('yearFilter').addEventListener('change', (e) => {
        state.year = e.target.value;
        renderAll();
    });
    $('topCount').addEventListener('change', renderAll);
    $('bottomCount').addEventListener('change', renderAll);
    $('backBtn').addEventListener('click', closeStation);
    $('compareBtn').addEventListener('click', () => state.selected && toggleCompare(state.selected));
    $('shareBtn').addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(location.href);
            showToast('Lien de la gare copié.');
        } catch {
            showToast("Impossible de copier le lien : copiez l'adresse de la page.");
        }
    });

    loadData();
}

init();
