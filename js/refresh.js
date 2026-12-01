import { CONFIG } from './config.js';
import { state } from './state.js';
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

const isLightningOn = () => document.getElementById('lightning-toggle').checked;

// Lightning data is only fetched while the layer is visible
export async function refreshLightning() {
    if (isLightningOn()) await fetchLightningData();
    updateLightning();
}

export async function refreshAll() {
    if (state.isAnimating || isRefreshing) return;
    isRefreshing = true;

    try {
        // Radar first: it must not wait for (or be broken by) the station data layers
        try {
            await fetchAvailableRadarTimes(); // so the live view requests the newest frame; never throws
            updateRadarLayer();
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
        state.nextRefreshTimestamp = Date.now() + CONFIG.REFRESH_INTERVAL_MS;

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

export function startAutoRefresh() {
    if (state.refreshInterval) return;

    state.refreshInterval = setInterval(refreshAll, CONFIG.REFRESH_INTERVAL_MS);
    state.nextRefreshTimestamp = Date.now() + CONFIG.REFRESH_INTERVAL_MS;
}

export function stopAutoRefresh() {
    if (state.refreshInterval) {
        clearInterval(state.refreshInterval);
        state.refreshInterval = null;
        state.nextRefreshTimestamp = null;
    }
}
