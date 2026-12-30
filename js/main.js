import { CONFIG } from './config.js';
import { state } from './state.js';
import { initializeMap } from './map.js';
import {
    setMap as setLayersMap,
    updateTemperatureLayer,
    updateWindLayer,
    updateCloudLayer,
    updateHumidityLayer,
    updatePressureLayer,
    updateRadarLayer,
    setRadarOpacity,
    watchMapForAnimationFrames
} from './layers.js';
import { startAnimation, stopAnimation } from './animations.js';
import { updateCountdownDisplay, updateTimeDisplay } from './ui-updates.js';
import { debounce } from './utils.js';
import {
    setMap as setMeasurementMap,
    initializeMeasurement
} from './measurement.js';
import {
    setMap as setForecastMap,
    initializeForecast
} from './forecast.js';
import {
    refreshAll,
    refreshLightning,
    startAutoRefresh,
    stopAutoRefresh
} from './refresh.js';

// Data layers that can be toggled; only one is shown at a time
const TOGGLES = [
    { id: 'lightning-toggle', key: 'showLightning', update: refreshLightning },
    { id: 'temperature-toggle', key: 'showTemperature', update: updateTemperatureLayer },
    { id: 'wind-toggle', key: 'showWind', update: updateWindLayer },
    { id: 'clouds-toggle', key: 'showClouds', update: updateCloudLayer },
    { id: 'humidity-toggle', key: 'showHumidity', update: updateHumidityLayer },
    { id: 'pressure-toggle', key: 'showPressure', update: updatePressureLayer }
];

function loadSettings() {
    const savedOpacity = parseFloat(localStorage.getItem('radarOpacity'));
    const radarOpacity = Number.isFinite(savedOpacity) ? savedOpacity : 0.7; // 0 is a valid value

    TOGGLES.forEach(({ id, key }) => {
        document.getElementById(id).checked = localStorage.getItem(key) === 'true';
    });

    // Ensure only one layer is active
    TOGGLES
        .filter(({ id }) => document.getElementById(id).checked)
        .slice(1)
        .forEach(({ id, key }) => {
            document.getElementById(id).checked = false;
            localStorage.setItem(key, 'false');
        });

    document.getElementById('opacity-slider').value = radarOpacity;
    document.getElementById('opacity-value').textContent = Math.round(radarOpacity * 100) + '%';
    setRadarOpacity(radarOpacity);
}

// Stop the animation and return to the refreshing live view
function endAnimation() {
    stopAnimation();
    startAutoRefresh();
    setTimeout(refreshAll, 100);
}

function setupEventListeners() {
    // Redrawing the WMS layer on every slider tick is wasteful; wait for the drag to settle
    const debouncedRadarUpdate = debounce(updateRadarLayer, 300);

    function setExclusive(activeId) {
        TOGGLES.forEach(config => {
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

    TOGGLES.forEach(config => {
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
        // Read first: stopAnimation() moves the slider back to live
        const sliderValue = parseInt(e.target.value);

        if (state.isAnimating) {
            stopAnimation();
            e.target.value = sliderValue;
        }
        const newStep = CONFIG.MAX_HISTORY_STEPS - sliderValue;
        state.currentHistoryStep = newStep;

        if (state.currentHistoryStep === 0) {
            startAutoRefresh();
            refreshAll(); // radar times may be old after viewing history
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
            endAnimation();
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

        await refreshAll({ force: true });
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
    // Hidden frames would all reload on pan/zoom (FMI quota), so stop the animation.
    // Must be registered before watchMapForAnimationFrames(), which then drops the frames.
    map.on('movestart', () => {
        if (state.isAnimating) endAnimation();
    });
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
    await refreshAll(); // also loads the available radar times

    updateTimeDisplay();

    // Start auto-refresh
    startAutoRefresh();

    // Setup periodic updates
    setInterval(updateCountdownDisplay, 1000);

    setupVisibilityHandling();

    console.log('Initialization complete');
}

// Check that required libraries are loaded (Leaflet itself is an ES module import now)
if (typeof proj4 === 'undefined') {
    console.error('Proj4 library failed to load');
    document.body.innerHTML = '<div style="padding: 20px; color: red;">Error: Failed to load required libraries. Please refresh the page.</div>';
} else {
    initialize();
}