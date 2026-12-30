import { state } from './state.js';
import { CONFIG } from './config.js';
import { updateTimeDisplay } from './ui-updates.js';
import {
    updateRadarLayer,
    buildAnimationFrames,
    showAnimationFrame,
    hideAnimationFrames
} from './layers.js';
import { stopAutoRefresh } from './refresh.js';

export async function startAnimation() {
    if (state.isAnimating) return;

    stopAutoRefresh();
    state.isAnimating = true;

    const button = document.getElementById('animation-button');
    button.innerHTML = '<span class="button-icon">⏸</span><span>Pysäytä</span>';
    button.classList.remove('button-primary');
    button.classList.add('button-danger');

    const status = document.getElementById('status');
    status.textContent = 'Esiladataan animaatiota...';
    status.className = 'status loading';

    const ready = await buildAnimationFrames(
        () => !state.isAnimating,
        (done, total) => {
            // A cancelled preload still reports the frame it was loading
            if (state.isAnimating) status.textContent = `Esiladataan animaatiota... ${done}/${total}`;
        }
    );
    if (!ready || !state.isAnimating) return; // stopped during preload

    status.textContent = 'Animaatio käynnissä';
    status.className = 'status success';

    state.currentHistoryStep = CONFIG.MAX_HISTORY_STEPS;
    updateHistorySlider();

    state.animationInterval = setInterval(() => {
        state.currentHistoryStep--;

        if (state.currentHistoryStep < 0) {
            state.currentHistoryStep = CONFIG.MAX_HISTORY_STEPS;
        }

        updateHistorySlider();
    }, CONFIG.ANIMATION_INTERVAL_MS);
}

export function stopAnimation() {
    if (!state.isAnimating) return;

    state.isAnimating = false;
    const button = document.getElementById('animation-button');
    button.innerHTML = '<span class="button-icon">▶</span><span>Animaatio</span>';
    button.classList.remove('button-danger');
    button.classList.add('button-primary');

    const status = document.getElementById('status');
    status.textContent = 'Valmis';
    status.className = 'status success';

    if (state.animationInterval) {
        clearInterval(state.animationInterval);
        state.animationInterval = null;
    }

    hideAnimationFrames();
    state.currentHistoryStep = 0;
    updateHistorySlider();
}

export function updateHistorySlider() {
    const slider = document.getElementById('history-slider');
    slider.value = CONFIG.MAX_HISTORY_STEPS - state.currentHistoryStep;
    if (state.isAnimating) {
        showAnimationFrame(state.currentHistoryStep); // no network requests
    } else {
        updateRadarLayer();
    }
    updateTimeDisplay();
}