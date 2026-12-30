import { CONFIG } from './config.js';
import { state } from './state.js';
import { updateTimeDisplay } from './ui-updates.js';
import { fetchLightningData, fetchAvailableRadarTimes } from './data-fetchers.js';
import {
    updateLightning,
    updateTemperatureLayer,
    updateWindLayer,
    updateCloudLayer,
    updateHumidityLayer,
    updatePressureLayer,
    updateRadarLayer
} from './layers.js';

// Data refreshing and the auto-refresh timer. Lives in its own module so that both
// main.js and animations.js can use it without importing each other.

let isRefreshing = false;

// Time of the live radar frame that was last drawn. Redrawing the WMS layer re-requests
// every tile, so it is skipped while the newest frame is unchanged (saves API quota).
let lastDrawnRadarKey = null;

function drawLiveRadarIfNeeded(force) {
    const latest = state.radarTimesFromServer ? state.availableRadarTimes[0] : null;
    // Without a server time the layer relies on a cache-buster, so it must always redraw
    const key = latest ? latest.toISOString() : null;
    if (force || !key || key !== lastDrawnRadarKey) {
        updateRadarLayer();
        lastDrawnRadarKey = key;
    }
}

const isLightningOn = () => document.getElementById('lightning-toggle').checked;

// Lightning data is only fetched while the layer is visible
export async function refreshLightning() {
    if (isLightningOn()) await fetchLightningData();
    updateLightning();
}

// force: redraw the radar even if the newest frame is unchanged (manual refresh)
export async function refreshAll({ force = false } = {}) {
    if (state.isAnimating) return;
    if (isRefreshing) {
        // A forced redraw must not be lost just because a refresh is already running
        if (force) updateRadarLayer();
        return;
    }
    isRefreshing = true;

    try {
        // Radar first: it must not wait for (or be broken by) the station data layers
        try {
            await fetchAvailableRadarTimes(); // so the live view requests the newest frame; never throws
            drawLiveRadarIfNeeded(force);
            updateTimeDisplay(); // live label shows the newest radar frame time
        } catch (error) {
            console.error('Radar update failed:', error);
        }

        const results = await Promise.allSettled([
            isLightningOn() && fetchLightningData(),
            updateTemperatureLayer(),
            updateWindLayer(),
            updateCloudLayer(),
            updateHumidityLayer(),
            updatePressureLayer()
        ]);
        results.forEach(r => {
            if (r.status === 'rejected') console.error('Layer update failed:', r.reason);
        });

        updateLightning();

        // Radar times are fresh now: re-aim the timer if auto-refresh is running
        if (state.refreshInterval) scheduleNextRefresh();

        const statusEl = document.getElementById('status');
        if (statusEl.textContent.includes('Ladataan')) {
            statusEl.textContent = 'Valmis';
            statusEl.className = 'status success';
        }
    } catch (error) {
        console.error('Error in refreshAll:', error);
    } finally {
        isRefreshing = false;
    }
}

// When should the next refresh happen? The radar publishes a new frame every step
// (5 min), so aim just after the next expected frame instead of "5 min from now".
function computeNextRefreshDelay() {
    const now = Date.now();
    const stepMs = CONFIG.HISTORY_STEP_MINUTES * 60 * 1000;
    const times = state.availableRadarTimes;

    if (state.radarTimesFromServer && times.length) {
        const latest = times[0].getTime();
        const step = times.length > 1 && times[0] - times[1] > 0 ? times[0] - times[1] : stepMs;
        const target = latest + step + CONFIG.RADAR_UPDATE_DELAY_MS;
        // Expected frame is already overdue (not published yet): poll again soon
        return target > now + 1000 ? target - now : CONFIG.RADAR_RETRY_MS;
    }

    // Capabilities unavailable: align to the 5-minute grid rather than drifting
    return Math.ceil((now + 1000) / stepMs) * stepMs + CONFIG.RADAR_UPDATE_DELAY_MS - now;
}

// Always (re)computes from the latest data; safe to call repeatedly.
// state.refreshInterval holds the timeout id and doubles as the "auto-refresh is on" flag.
function scheduleNextRefresh() {
    if (state.refreshInterval) clearTimeout(state.refreshInterval);

    const delay = computeNextRefreshDelay();
    state.nextRefreshTimestamp = Date.now() + delay;
    state.refreshInterval = setTimeout(async () => {
        await refreshAll();
        // refreshAll skips itself while animating/refreshing, so make sure the chain continues
        if (state.refreshInterval) scheduleNextRefresh();
    }, delay);
}

export function startAutoRefresh() {
    scheduleNextRefresh();
}

export function stopAutoRefresh() {
    if (state.refreshInterval) {
        clearTimeout(state.refreshInterval);
        state.refreshInterval = null;
        state.nextRefreshTimestamp = null;
    }
}