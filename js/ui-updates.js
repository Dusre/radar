import { state } from './state.js';
import { CONFIG } from './config.js';
import { getRadarTimeForStep } from './layers.js';

export function updateCountdownDisplay() {
    const element = document.getElementById('next-update-countdown');
    if (state.nextRefreshTimestamp && !state.isAnimating) {
        const remainingMs = state.nextRefreshTimestamp - Date.now();
        if (remainingMs <= 0) {
            element.textContent = 'Päivitetään...';
        } else {
            const remainingSeconds = Math.round(remainingMs / 1000);
            const minutes = Math.floor(remainingSeconds / 60);
            const seconds = remainingSeconds % 60;
            element.textContent = `${minutes}:${String(seconds).padStart(2, '0')}`;
        }
    } else if (state.isAnimating) {
        element.textContent = 'Animaatio';
    } else {
        element.textContent = '--';
    }
}

export function updateTimeDisplay() {
    const timeDisplay = document.getElementById('time-display');
    // Step 0 is the live view: show the newest radar frame time reported by the server
    // (getRadarTimeForStep(0) is null by design, so the live view requests the latest frame)
    const time = getRadarTimeForStep(state.currentHistoryStep)
        || (state.radarTimesFromServer ? state.availableRadarTimes[0] : null);
    timeDisplay.textContent = time
        ? time.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit', timeZone: CONFIG.TIME_ZONE })
        : 'Nyt (Live)';

    // Same time on the map, so it is visible while the panel is closed
    const badge = document.getElementById('map-time');
    badge.textContent = `Tutka ${timeDisplay.textContent}`;

    const past = state.currentHistoryStep > 0;
    badge.classList.toggle('past', past);
    timeDisplay.classList.toggle('past', past);
}