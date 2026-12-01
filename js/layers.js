import { Marker, DivIcon } from 'leaflet';
import { state, layers } from './state.js';
import { CONFIG } from './config.js';
import {
    formatTime,
    getColorForTemperature,
    getColorForHumidity,
    getColorForPressure,
    getCloudIcon,
    degreesToCardinal,
    getTemperatureExtreme,
    getPressureBackground,
    getColorForWind,
    getWindArrowColor,
    escapeHtml
} from './utils.js';
import { fetchWeatherParameter, fetchWindData } from './data-fetchers.js';
import { createRadarLayer } from './map.js';

let map = null;

export function setMap(mapInstance) {
    map = mapInstance;
}

export function updateLightning() {
    layers.lightning.clearLayers();
    const toggle = document.getElementById('lightning-toggle');

    if (!toggle || !toggle.checked) {
        return;
    }

    const nowTs = Date.now();
    const visibleFeatures = state.lightningData.features.filter(f =>
        (nowTs - f.properties.timestamp) / 60000 < CONFIG.MAX_STRIKE_AGE_MINUTES
    );

    layers.lightning.addData({
        type: 'FeatureCollection',
        features: visibleFeatures
    });

}

// ---------------------------------------------------------------------------
// Station observation layers (temperature, wind, clouds, humidity, pressure)
// ---------------------------------------------------------------------------

const ageMinutes = time => Math.round((Date.now() - new Date(time).getTime()) / 60000);

/**
 * Builds the update function of a toggleable layer of station markers.
 *   toggleId    - checkbox that shows/hides the layer
 *   layerKey    - the LayerGroup in `layers`
 *   loadingText - status message while fetching
 *   errorName   - what to call the layer in the error message ("Virhe: <errorName> ei latautunut")
 *   fetchData   - async () => [{ lat, lng, time, stationName, ... }]
 *   build       - item => ({ icon: DivIcon, popup: html }), or null to skip the item
 */
function createStationLayer({ toggleId, layerKey, loadingText, errorName, fetchData, build }) {
    return async function update() {
        const group = layers[layerKey];
        const toggle = document.getElementById(toggleId);

        if (!toggle || !toggle.checked) {
            if (map.hasLayer(group)) map.removeLayer(group);
            group.clearLayers();
            return;
        }

        if (!map.hasLayer(group)) map.addLayer(group);

        const status = document.getElementById('status');
        const originalText = status.textContent;
        status.textContent = loadingText;
        status.className = 'status loading';

        let data;
        try {
            data = await fetchData();
        } catch (error) {
            // Keep whatever is already on the map; just tell the user the refresh failed
            status.textContent = `Virhe: ${errorName} ei latautunut`;
            status.className = 'status error';
            return;
        }
        group.clearLayers();

        data.forEach(item => {
            const built = build(item);
            if (!built) return;

            const marker = new Marker([item.lat, item.lng], { icon: built.icon });
            marker.bindPopup(built.popup, { className: 'dark-popup' });
            group.addLayer(marker);
        });

        if (status.textContent === loadingText) {
            status.textContent = (!originalText || originalText.includes('Ladataan')) ? 'Valmis' : originalText;
            status.className = 'status success';
        }
    };
}

export const updateTemperatureLayer = createStationLayer({
    toggleId: 'temperature-toggle',
    layerKey: 'temperature',
    loadingText: 'Ladataan lämpötiloja...',
    errorName: 'lämpötilat',
    fetchData: () => fetchWeatherParameter('temperature'),
    build: station => {
        if (station.value < -50 || station.value > 50) return null;

        const extreme = getTemperatureExtreme(station.value);
        return {
            icon: new DivIcon({
                className: 'temp-label' + (extreme ? ` temp-label--${extreme}` : ''),
                html: `<div style="background: ${getColorForTemperature(station.value)};">${station.value.toFixed(0)}°C</div>`,
                iconSize: null, // Let CSS handle sizing
                iconAnchor: [0, 0] // Will be adjusted by CSS transform
            }),
            popup: `
                <strong>🌡️ Lämpötila-asema</strong><br>
                <div style="margin-top: 8px;">
                📍 <strong>${escapeHtml(station.stationName)}</strong><br>
                🌡️ Lämpötila: <strong style="color: #4db8ff;">${station.value.toFixed(1)}°C</strong><br>
                ⏰ Aika: ${formatTime(station.time)}<br>
                ⏱️ Ikä: ${ageMinutes(station.time)} minuuttia sitten<br>
                📌 Sijainti: ${station.lat.toFixed(4)}, ${station.lng.toFixed(4)}
                </div>
            `
        };
    }
});

export const updateWindLayer = createStationLayer({
    toggleId: 'wind-toggle',
    layerKey: 'wind',
    loadingText: 'Ladataan tuulta...',
    errorName: 'tuuli',
    fetchData: fetchWindData,
    build: obs => {
        const speed = Math.max(0, Math.min(60, obs.speed));
        const direction = ((obs.direction % 360) + 360) % 360;

        const length = 8 + Math.min(speed, 12);
        const svgWidth = 12;
        const svgHeight = length + 6;

        const arrowColor = getWindArrowColor(speed);
        const bgColor = getColorForWind(speed);

        // Double-stroke arrow - looks like shadow but fast!
        const arrowSVG = `
        <svg width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${svgWidth} ${svgHeight}" xmlns="http://www.w3.org/2000/svg">
        <g stroke="#000" stroke-width="4" stroke-linecap="round" fill="none">
        <line x1="${svgWidth / 2}" y1="${svgHeight - 2}" x2="${svgWidth / 2}" y2="${svgHeight - length}" />
        <path d="M ${svgWidth / 2} ${svgHeight - length} L ${svgWidth / 2 - 3} ${svgHeight - length + 6} M ${svgWidth / 2} ${svgHeight - length} L ${svgWidth / 2 + 3} ${svgHeight - length + 6}" />
        </g>
        <g stroke="${arrowColor}" stroke-width="2" stroke-linecap="round" fill="none">
        <line x1="${svgWidth / 2}" y1="${svgHeight - 2}" x2="${svgWidth / 2}" y2="${svgHeight - length}" />
        <path d="M ${svgWidth / 2} ${svgHeight - length} L ${svgWidth / 2 - 3} ${svgHeight - length + 6} M ${svgWidth / 2} ${svgHeight - length} L ${svgWidth / 2 + 3} ${svgHeight - length + 6}" />
        </g>
        </svg>`;

        return {
            icon: new DivIcon({
                className: 'wind-label',
                html: `
                    <div class="wind-arrow" style="transform: rotate(${(direction + 180) % 360}deg);">${arrowSVG}</div>
                    <div style="background: ${bgColor};">${speed.toFixed(1)} m/s</div>
                `,
                iconSize: null,
                iconAnchor: [0, 0]
            }),
            popup: `
                <strong>🌬️ Tuuli</strong><br>
                <div style="margin-top: 8px;">
                📍 <strong>${escapeHtml(obs.stationName)}</strong><br>
                💨 Nopeus: <strong style="color: #4db8ff;">${speed.toFixed(1)} m/s</strong><br>
                🧭 Suunta: ${Math.round(direction)}° (${degreesToCardinal(direction)})<br>
                ⏰ Aika: ${formatTime(new Date(obs.time))}<br>
                ⏱️ Ikä: ${ageMinutes(obs.time)} minuuttia sitten
                </div>
            `
        };
    }
});

export const updateCloudLayer = createStationLayer({
    toggleId: 'clouds-toggle',
    layerKey: 'clouds',
    loadingText: 'Ladataan pilvisyyttä...',
    errorName: 'pilvisyys',
    fetchData: () => fetchWeatherParameter('n_man'),
    build: station => {
        const coverage = Math.round(station.value);
        if (coverage < 0 || coverage > 8) return null;

        const cloudInfo = getCloudIcon(coverage);
        const percentage = Math.round((coverage / 8) * 100);

        return {
            icon: new DivIcon({
                className: 'cloud-label',
                html: `
                    <div class="cloud-icon-container">
                    <div class="cloud-icon" style="color: ${cloudInfo.color};">${cloudInfo.icon}</div>
                    <div class="cloud-percentage">${percentage}%</div>
                    </div>
                `,
                iconSize: null, // Let CSS handle sizing
                iconAnchor: [0, 0] // Will be centered by CSS
            }),
            popup: `
                <strong>Pilvisyys</strong><br>
                Asema: ${escapeHtml(station.stationName)}<br>
                Pilvisyys: <strong>${percentage}% (${coverage}/8)</strong><br>
                Tila: ${cloudInfo.description}<br>
                Aika: ${formatTime(station.time)}<br>
                Ikä: ${ageMinutes(station.time)} minuuttia sitten<br>
                Sijainti: ${station.lat.toFixed(4)}, ${station.lng.toFixed(4)}
            `
        };
    }
});

export const updateHumidityLayer = createStationLayer({
    toggleId: 'humidity-toggle',
    layerKey: 'humidity',
    loadingText: 'Ladataan kosteutta...',
    errorName: 'kosteus',
    fetchData: () => fetchWeatherParameter('humidity'),
    build: obs => ({
        icon: new DivIcon({
            className: 'humidity-label',
            html: `<div style="background: ${getColorForHumidity(obs.value)};">${obs.value.toFixed(0)}%</div>`,
            iconSize: null,
            iconAnchor: [0, 0]
        }),
        popup: `
            <strong>💧 Ilmankosteus</strong><br>
            <div style="margin-top: 8px;">
            📍 <strong>${escapeHtml(obs.stationName)}</strong><br>
            💧 RH: <strong style="color: #4db8ff;">${obs.value.toFixed(0)}%</strong><br>
            ⏰ Aika: ${formatTime(new Date(obs.time))}<br>
            ⏱️ Ikä: ${ageMinutes(obs.time)} minuuttia sitten
            </div>
        `
    })
});

export const updatePressureLayer = createStationLayer({
    toggleId: 'pressure-toggle',
    layerKey: 'pressure',
    loadingText: 'Ladataan painetta...',
    errorName: 'paine',
    fetchData: () => fetchWeatherParameter('pressure'),
    build: obs => ({
        icon: new DivIcon({
            className: 'pressure-label',
            html: `<div style="background: ${getPressureBackground(obs.value)}; --indicator-color: ${getColorForPressure(obs.value)};">${obs.value.toFixed(0)} hPa</div>`,
            iconSize: null,
            iconAnchor: [0, 0]
        }),
        popup: `
            <strong>🔵 Ilmanpaine</strong><br>
            <div style="margin-top: 8px;">
            📍 <strong>${escapeHtml(obs.stationName)}</strong><br>
            🔵 Paine: <strong style="color: #4db8ff;">${obs.value.toFixed(1)} hPa</strong><br>
            ⏰ Aika: ${formatTime(new Date(obs.time))}<br>
            ⏱️ Ikä: ${ageMinutes(obs.time)} minuuttia sitten
            </div>
        `
    })
});

// ---------------------------------------------------------------------------
// Radar (double-buffered)
//
// Only one radar layer is visible at a time (layers.fmiRadar). To change frame,
// a second layer is added hidden (opacity 0), loaded with the new time, and
// swapped in once all its tiles have arrived, so the old frame stays on screen
// until the new one is ready. The old layer is then removed from the map and
// kept as a spare for the next change.
// ---------------------------------------------------------------------------

const RADAR_SETTLE_MS = 250;    // let Leaflet's ~200 ms tile fade-in finish before swapping
const RADAR_FALLBACK_MS = 5000; // swap anyway if 'load' never fires

let radarOpacity = 0.7;
let pendingRadar = null;  // loading, hidden
let spareRadar = null;    // off the map, ready for reuse
let radarToken = 0;
let radarSettleTimer = null;
let radarFallbackTimer = null;

export function setRadarOpacity(value) {
    radarOpacity = value;
    if (animShownStep !== null) {
        // During animation only the current frame layer is visible
        if (animFrames[animShownStep]) animFrames[animShownStep].setOpacity(value);
    } else if (layers.fmiRadar) {
        layers.fmiRadar.setOpacity(value);
    }
}

/**
 * Rewrites a radar layer's WMS params in place for the given time (null = live).
 * Frames with an explicit time never change, so they need no cache-buster and can be
 * served from the browser cache. Only when no time is known at all (the server's
 * time list could not be loaded) is the time left out, which makes the server use its
 * default (the latest frame); then a cache-buster makes a refresh fetch fresh tiles.
 */
function applyRadarParams(layer, time) {
    const p = layer.wmsParams;
    delete p.time;
    delete p._cacheBust;

    if (time) {
        p.time = time.toISOString();
    } else {
        p._cacheBust = Date.now();
    }
}

function commitRadarFrame(incoming, token) {
    if (token !== radarToken || pendingRadar !== incoming) return;

    clearTimeout(radarSettleTimer);
    clearTimeout(radarFallbackTimer);
    incoming.off('load');

    const outgoing = layers.fmiRadar;
    incoming.setOpacity(radarOpacity);
    layers.fmiRadar = incoming;
    pendingRadar = null;

    if (outgoing && outgoing !== incoming) {
        map.removeLayer(outgoing);
        spareRadar = outgoing;
    }
}

export function updateRadarLayer() {
    // Live view (step 0) asks for the latest frame by time, so the server never has to
    // fall back to its default time (which it flags with a "Default value used" warning)
    const time = getHistoricalRadarTime() || latestRadarTime();
    const token = ++radarToken;

    clearTimeout(radarSettleTimer);
    clearTimeout(radarFallbackTimer);

    // If a frame is still loading, retarget it instead of stacking another layer
    let incoming = pendingRadar;
    if (!incoming) {
        incoming = spareRadar || createRadarLayer(0);
        spareRadar = null;
        pendingRadar = incoming;
    }

    incoming.off('load');
    applyRadarParams(incoming, time);
    incoming.setOpacity(0);
    incoming.on('load', () => {
        clearTimeout(radarSettleTimer);
        radarSettleTimer = setTimeout(() => commitRadarFrame(incoming, token), RADAR_SETTLE_MS);
    });
    radarFallbackTimer = setTimeout(() => commitRadarFrame(incoming, token), RADAR_FALLBACK_MS);

    if (map.hasLayer(incoming)) {
        incoming.redraw();
    } else {
        incoming.addTo(map);
    }
}

export function getRadarTimeForStep(step) {
    if (step === 0) return null;
    if (state.availableRadarTimes.length > step) {
        return state.availableRadarTimes[step];
    }

    const minutesAgo = step * CONFIG.HISTORY_STEP_MINUTES;
    const time = new Date(Date.now() - minutesAgo * 60 * 1000);
    time.setMinutes(Math.floor(time.getMinutes() / 5) * 5);
    time.setSeconds(0);
    time.setMilliseconds(0);
    return time;
}

// Latest radar frame the server reported, or null when unknown (generated fallback times
// may not exist yet, so they are not used for the live view)
function latestRadarTime() {
    return state.radarTimesFromServer ? state.availableRadarTimes[0] || null : null;
}

function getHistoricalRadarTime() {
    return getRadarTimeForStep(state.currentHistoryStep);
}

// ---------------------------------------------------------------------------
// Animation frames
//
// Each history step gets its own radar layer that is loaded ONCE. Playing the
// animation just switches which layer is visible, so it makes no network
// requests (previously every frame change redrew one layer, re-requesting all
// of its tiles every second, which quickly exhausted FMI's rate limit).
//
// The frame layers are kept (hidden) after the animation stops so that
// pressing play again is free, and are thrown away as soon as the map moves or
// the set of radar times changes.
// ---------------------------------------------------------------------------

const ANIM_LOAD_CONCURRENCY = 2;   // frame layers loading at the same time
const ANIM_FRAME_TIMEOUT_MS = 10000;

let animFrames = [];       // index = history step
let animKey = null;        // identifies the radar times the frames were built for
let animShownStep = null;  // step currently visible, null when not animating
let animBuilding = false;

function animationTime(step) {
    return getRadarTimeForStep(step)
        || state.availableRadarTimes[0]
        || new Date(Math.floor(Date.now() / 300000) * 300000);
}

function animationKey() {
    const parts = [];
    for (let step = 0; step <= CONFIG.MAX_HISTORY_STEPS; step++) {
        parts.push(animationTime(step).toISOString());
    }
    return parts.join('|');
}

export function disposeAnimationFrames() {
    animFrames.forEach(layer => {
        if (layer && map.hasLayer(layer)) map.removeLayer(layer);
    });
    animFrames = [];
    animKey = null;
    animShownStep = null;
}

function addAndWait(layer) {
    return new Promise(resolve => {
        const finish = () => {
            clearTimeout(timer);
            layer.off('load', finish);
            resolve();
        };
        const timer = setTimeout(finish, ANIM_FRAME_TIMEOUT_MS);
        layer.on('load', finish);
        layer.addTo(map);
    });
}

/**
 * Loads one hidden layer per history step (a couple at a time, so the burst of
 * tile requests stays small). Resolves true when all frames are ready, false if
 * cancelled. Reuses existing frames if nothing changed since the last build.
 */
export async function buildAnimationFrames(isCancelled, onProgress = () => {}) {
    if (animBuilding) return false;
    const key = animationKey();
    if (animKey === key && animFrames.length === CONFIG.MAX_HISTORY_STEPS + 1) return true;

    disposeAnimationFrames();
    animBuilding = true;

    try {
        const steps = [];
        for (let step = CONFIG.MAX_HISTORY_STEPS; step >= 0; step--) steps.push(step);
        let next = 0, done = 0;

        const worker = async () => {
            while (next < steps.length) {
                if (isCancelled()) return;
                const step = steps[next++];
                const layer = createRadarLayer(0);
                layer.wmsParams.time = animationTime(step).toISOString();
                animFrames[step] = layer;
                await addAndWait(layer);
                onProgress(++done, steps.length);
            }
        };
        await Promise.all(Array.from({ length: ANIM_LOAD_CONCURRENCY }, worker));

        if (isCancelled()) {
            disposeAnimationFrames();
            return false;
        }
        animKey = key;
        return true;
    } finally {
        animBuilding = false;
    }
}

export function showAnimationFrame(step) {
    if (!animFrames[step]) return;
    animShownStep = step;
    if (layers.fmiRadar) layers.fmiRadar.setOpacity(0);
    animFrames.forEach((layer, i) => layer.setOpacity(i === step ? radarOpacity : 0));
}

// Hide all frames and bring the normal live/historical radar layer back
export function hideAnimationFrames() {
    animShownStep = null;
    animFrames.forEach(layer => layer.setOpacity(0));
    if (layers.fmiRadar) layers.fmiRadar.setOpacity(radarOpacity);
}

// Hidden frames would reload their tiles on every pan/zoom; drop them instead
export function watchMapForAnimationFrames() {
    map.on('movestart zoomstart', () => {
        if (!state.isAnimating && !animBuilding) disposeAnimationFrames();
    });
}