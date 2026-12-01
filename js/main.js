import { CONFIG } from './config.js';
import { state } from './state.js';
import { initializeMap } from './map.js';
import {
    setMap as setLayersMap,
    updateLightning,
    updateTemperatureLayer,
    updateWindLayer,
    updateCloudLayer,
    updateHumidityLayer,
    updatePressureLayer,
    updateRadarLayer,
    setRadarOpacity,
    watchMapForAnimationFrames
} from './layers.js';
import {
    startAnimation,
    stopAnimation,
    updateHistorySlider
} from './animations.js';
import {
    updateCountdownDisplay,
    updateTimeDisplay
} from './ui-updates.js';
import { fetchLightningData, fetchAvailableRadarTimes } from './data-fetchers.js';
import { debounce } from './utils.js';
import {
    setMap as setMeasurementMap,
    initializeMeasurement
} from './measurement.js';
import {
    setMap as setForecastMap,
    initializeForecast
} from './forecast.js';

// Check that required libraries are loaded (Leaflet itself is an ES module import now)
if (typeof proj4 === 'undefined') {
    console.error('Proj4 library failed to load');
    document.body.innerHTML = '<div style="padding: 20px; color: red;">Error: Failed to load required libraries. Please refresh the page.</div>';
} else {
    initialize();
}

let isRefreshing = false;

const isLightningOn = () => document.getElementById('lightning-toggle').checked;

// Lightning data is only fetched while the layer is visible
async function refreshLightning() {
    if (isLightningOn()) await fetchLightningData();
    updateLightning();
}

async function refreshAll() {
    if (state.isAnimating || isRefreshing) return;
    isRefreshing = true;

    try {
        // Radar first: it must not wait for (or be broken by) the station data layers
        try {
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

function startAutoRefresh() {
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

function loadSettings() {
    const savedOpacity = parseFloat(localStorage.getItem('radarOpacity'));
    const settings = {
        showLightning: localStorage.getItem('showLightning') === 'true',
        showTemperature: localStorage.getItem('showTemperature') === 'true',
        showWind: localStorage.getItem('showWind') === 'true',
        showClouds: localStorage.getItem('showClouds') === 'true',
        showHumidity: localStorage.getItem('showHumidity') === 'true',
        showPressure: localStorage.getItem('showPressure') === 'true',
        radarOpacity: Number.isFinite(savedOpacity) ? savedOpacity : 0.7 // 0 is a valid value
    };

    document.getElementById('lightning-toggle').checked = settings.showLightning;
    document.getElementById('temperature-toggle').checked = settings.showTemperature;
    document.getElementById('wind-toggle').checked = settings.showWind;
    document.getElementById('clouds-toggle').checked = settings.showClouds;
    document.getElementById('humidity-toggle').checked = settings.showHumidity;
    document.getElementById('pressure-toggle').checked = settings.showPressure;
    document.getElementById('opacity-slider').value = settings.radarOpacity;
    document.getElementById('opacity-value').textContent = Math.round(settings.radarOpacity * 100) + '%';

    setRadarOpacity(settings.radarOpacity);

    // Ensure only one layer is active
    const activeToggles = [
        'lightning-toggle',
        'temperature-toggle',
        'wind-toggle',
        'clouds-toggle',
        'humidity-toggle',
        'pressure-toggle'
    ].filter(id => document.getElementById(id).checked);

    if (activeToggles.length > 1) {
        activeToggles.slice(1).forEach(id => {
            document.getElementById(id).checked = false;
            const storageKey = id.replace('-toggle', '')
                .replace('lightning', 'showLightning')
                .replace('temperature', 'showTemperature')
                .replace('wind', 'showWind')
                .replace('clouds', 'showClouds')
                .replace('humidity', 'showHumidity')
                .replace('pressure', 'showPressure');
            localStorage.setItem(storageKey, 'false');
        });
    }
}

function setupEventListeners() {
    // Redrawing the WMS layer on every slider tick is wasteful; wait for the drag to settle
    const debouncedRadarUpdate = debounce(updateRadarLayer, 300);

    // Toggle configurations
    const toggleConfigs = [
        { id: 'lightning-toggle', key: 'showLightning', update: refreshLightning },
        { id: 'temperature-toggle', key: 'showTemperature', update: updateTemperatureLayer },
        { id: 'wind-toggle', key: 'showWind', update: updateWindLayer },
        { id: 'clouds-toggle', key: 'showClouds', update: updateCloudLayer },
        { id: 'humidity-toggle', key: 'showHumidity', update: updateHumidityLayer },
        { id: 'pressure-toggle', key: 'showPressure', update: updatePressureLayer }
    ];

    function setExclusive(activeId) {
        toggleConfigs.forEach(config => {
            const element = document.getElementById(config.id);
            if (config.id === activeId) {
                element.checked = true;
                localStorage.setItem(config.key, 'true');
            } else {
                element.checked = false;
                localStorage.setItem(config.key, 'false');
            }
            config.update();
        });
    }

    toggleConfigs.forEach(config => {
        document.getElementById(config.id).addEventListener('change', (e) => {
            if (e.target.checked) {
                setExclusive(config.id);
            } else {
                localStorage.setItem(config.key, 'false');
                config.update();
            }
        });
    });

    // Opacity slider
    const opacitySlider = document.getElementById('opacity-slider');
    const opacityValue = document.getElementById('opacity-value');

    opacitySlider.addEventListener('input', (e) => {
        const value = parseFloat(e.target.value);
        setRadarOpacity(value);
        localStorage.setItem('radarOpacity', value);
        opacityValue.textContent = Math.round(value * 100) + '%';
    });

    // History slider
    document.getElementById('history-slider').addEventListener('input', (e) => {
        if (state.isAnimating) stopAnimation();

        const sliderValue = parseInt(e.target.value);
        const newStep = CONFIG.MAX_HISTORY_STEPS - sliderValue;
        state.currentHistoryStep = newStep;

        if (state.currentHistoryStep === 0) {
            startAutoRefresh();
        } else {
            stopAutoRefresh();
        }

        debouncedRadarUpdate();
        updateTimeDisplay();
    });

    // Animation button
    document.getElementById('animation-button').addEventListener('click', (e) => {
        e.preventDefault();
        if (state.isAnimating) {
            stopAnimation();
            startAutoRefresh();
            setTimeout(refreshAll, 100);
        } else {
            startAnimation();
        }
    });

    // Manual refresh button
    document.getElementById('refresh-btn').addEventListener('click', async (e) => {
        const button = e.target.closest('button');
        button.disabled = true;
        button.innerHTML = '<span class="spinner"></span> Päivitetään...';

        if (state.isAnimating) {
            stopAnimation();
            await new Promise(resolve => setTimeout(resolve, 200));
        }

        state.currentHistoryStep = 0;
        document.getElementById('history-slider').value = CONFIG.MAX_HISTORY_STEPS;
        updateTimeDisplay();

        await refreshAll();
        startAutoRefresh();

        button.disabled = false;
        button.innerHTML = '<span class="button-icon">⟳</span><span>Päivitä</span>';
    });

    // Toggle controls panel
    const controlsPanel = document.querySelector('.controls');
    const toggleBtn = document.getElementById('toggle-controls-btn');

    toggleBtn.addEventListener('click', () => {
        controlsPanel.classList.toggle('hidden');
        if (controlsPanel.classList.contains('hidden')) {
            toggleBtn.innerHTML = '☰';
            toggleBtn.title = 'Näytä säädöt';
            toggleBtn.setAttribute('aria-label', 'Näytä säädöt');
        } else {
            toggleBtn.innerHTML = '×';
            toggleBtn.title = 'Piilota säädöt';
            toggleBtn.setAttribute('aria-label', 'Piilota säädöt');
        }
    });
}

// Pause auto-refresh while the tab is hidden; catch up once when it returns
let pausedByVisibility = false;

function setupVisibilityHandling() {
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            if (state.refreshInterval) {
                stopAutoRefresh();
                pausedByVisibility = true;
            }
        } else if (pausedByVisibility) {
            pausedByVisibility = false;
            // Only resume if we're still on the live view and not animating
            if (state.currentHistoryStep === 0 && !state.isAnimating) {
                refreshAll();
                startAutoRefresh();
            }
        }
    });
}

async function initialize() {
    console.log('Initializing weather radar application...');

    // Initialize map
    const map = initializeMap();
    setLayersMap(map);
    watchMapForAnimationFrames();
    setMeasurementMap(map);
    setForecastMap(map);

    // Load saved settings
    loadSettings();

    // Setup event listeners
    setupEventListeners();

    // Initialize measurement tool
    initializeMeasurement();

    // Initialize click-for-forecast tool
    initializeForecast();

    // Fetch initial data
    await fetchAvailableRadarTimes();
    await refreshAll();

    updateTimeDisplay();

    // Start auto-refresh
    startAutoRefresh();

    // Setup periodic updates
    setInterval(updateCountdownDisplay, 1000);
    setInterval(() => { if (!document.hidden) fetchAvailableRadarTimes(); }, 10 * 60 * 1000);

    setupVisibilityHandling();

    console.log('Initialization complete');
}