import { state } from './state.js';
import { CONFIG } from './config.js';
import { updateTimeDisplay } from './ui-updates.js';
import { updateRadarLayer, getRadarTileUrls } from './layers.js';
import { stopAutoRefresh } from './main.js';

const PRELOAD_CONCURRENCY = 6;
const PRELOAD_RETRIES = 2;

function loadImage(url, attempt = 0) {
    return new Promise(resolve => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => {
            if (attempt < PRELOAD_RETRIES) {
                // Back off before retrying (likely a 429)
                setTimeout(() => loadImage(url, attempt + 1).then(resolve), 1500 * 2 ** attempt);
            } else {
                resolve(img);
            }
        };
        img.src = url;
    });
}

export async function preloadRadarImages() {
    state.preloadedImages.clear();

    // Warm the browser cache with the exact tile URLs the radar layer will request
    // for each frame, but only a few at a time so we don't trigger rate limiting.
    const queue = [];
    for (let step = CONFIG.MAX_HISTORY_STEPS; step >= 0; step--) {
        const images = [];
        state.preloadedImages.set(step, images); // keep references alive
        getRadarTileUrls(step).forEach(url => queue.push({ url, images }));
    }

    async function worker() {
        while (queue.length) {
            if (!state.isAnimating) { queue.length = 0; return; } // user stopped
            const job = queue.shift();
            job.images.push(await loadImage(job.url));
        }
    }

    await Promise.all(Array.from({ length: PRELOAD_CONCURRENCY }, worker));
}

export async function startAnimation() {
    if (state.isAnimating) return;

    stopAutoRefresh();
    state.isAnimating = true;
    state.animationCacheBust = Date.now();

    const button = document.getElementById('animation-button');
    button.innerHTML = '<span class="button-icon">⏸</span><span>Pysäytä</span>';
    button.classList.remove('button-primary');
    button.classList.add('button-danger');

    const status = document.getElementById('status');
    status.textContent = 'Esiladataan animaatiota...';
    status.className = 'status loading';

    await preloadRadarImages();
    if (!state.isAnimating) return; // stopped during preload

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

    if (state.animationInterval) {
        clearInterval(state.animationInterval);
        state.animationInterval = null;
    }

    state.currentHistoryStep = 0;
    updateHistorySlider();
}

export function updateHistorySlider() {
    const slider = document.getElementById('history-slider');
    slider.value = CONFIG.MAX_HISTORY_STEPS - state.currentHistoryStep;
    updateRadarLayer();
    updateTimeDisplay();
}