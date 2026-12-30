import { CONFIG } from './config.js';

export function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

// Escape text that originates outside the app (station names, server messages) before putting it in HTML
export function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function formatTime(date) {
    return date.toLocaleTimeString('sv-SE', { 
        hour: '2-digit', 
        minute: '2-digit', 
        second: '2-digit', 
        hour12: false,
        timeZone: CONFIG.TIME_ZONE 
    });
}

export function getColorForTemperature(temp) {
    // Return darker gradient colors for temperature ranges
    if (temp < -20) return 'linear-gradient(135deg, #000033, #000066)'; // Very dark blue
    if (temp < -10) return 'linear-gradient(135deg, #001a66, #003399)'; // Dark blue
    if (temp < 0) return 'linear-gradient(135deg, #0066cc, #0099cc)'; // Medium blue
    if (temp < 10) return 'linear-gradient(135deg, #006600, #009900)'; // Dark green
    if (temp < 20) return 'linear-gradient(135deg, #996600, #cc9900)'; // Dark yellow/amber
    if (temp < 30) return 'linear-gradient(135deg, #cc6600, #ff8800)'; // Dark orange
    return 'linear-gradient(135deg, #990000, #cc0000)'; // Dark red
}

export function getColorForHumidity(rh) {
    // Water-inspired blue gradients
    if (rh < 30) {
        return 'linear-gradient(135deg, #FFE4B5 0%, #DEB887 100%)'; // Dry - sandy colors
    } else if (rh < 50) {
        return 'linear-gradient(135deg, #87CEEB 0%, #4682B4 100%)'; // Light blue
    } else if (rh < 70) {
        return 'linear-gradient(135deg, #4682B4 0%, #1E90FF 100%)'; // Medium blue
    } else if (rh < 85) {
        return 'linear-gradient(135deg, #1E90FF 0%, #0000CD 100%)'; // Deep blue
    } else {
        return 'linear-gradient(135deg, #0000CD 0%, #000080 100%)'; // Dark blue - very humid
    }
}

export function getColorForPressure(hpa) {
    // Return solid colors for pressure (used for the indicator bar)
    if (hpa < 990) return '#ff4444'; // Low pressure - red
    if (hpa < 1000) return '#ff8844'; // Orange
    if (hpa < 1013) return '#ffcc44'; // Yellow
    if (hpa < 1020) return '#44ff44'; // Green - normal
    return '#44ccff'; // High pressure - blue
}

// Add function to get pressure background based on value
export function getPressureBackground(hpa) {
    if (hpa < 990) {
        return 'linear-gradient(135deg, #3a1f1f 0%, #2a1515 100%)'; // Dark red tint
    } else if (hpa < 1000) {
        return 'linear-gradient(135deg, #3a2f1f 0%, #2a1f15 100%)'; // Dark orange tint
    } else if (hpa < 1013) {
        return 'linear-gradient(135deg, #2a2a1f 0%, #1f1f15 100%)'; // Dark yellow tint
    } else if (hpa < 1020) {
        return 'linear-gradient(135deg, #1f2a1f 0%, #151f15 100%)'; // Dark green tint
    } else {
        return 'linear-gradient(135deg, #1f1f2a 0%, #15151f 100%)'; // Dark blue tint
    }
}

export function getColorForWind(speed) {
    // Returns vibrant gradient background
    if (speed < 2) return 'linear-gradient(135deg, #004d00, #006600)';      // Calm - green
    if (speed < 5) return 'linear-gradient(135deg, #006600, #00b300)';      // Light breeze - brighter green
    if (speed < 10) return 'linear-gradient(135deg, #b3b300, #e6e600)';     // Moderate - yellow
    if (speed < 15) return 'linear-gradient(135deg, #cc6600, #ff8000)';     // Fresh - orange
    if (speed < 20) return 'linear-gradient(135deg, #b30000, #ff0000)';     // Strong - red
    if (speed < 25) return 'linear-gradient(135deg, #b300b3, #ff00ff)';     // Very strong - magenta
    return 'linear-gradient(135deg, #6600cc, #9933ff)';                      // Storm - purple
}

export function getWindArrowColor(speed) {
    // Returns vibrant solid color for arrow stroke
    if (speed < 2) return '#00ff00';      // Calm - bright green
    if (speed < 5) return '#33ff33';      // Light breeze - green
    if (speed < 10) return '#ffff00';     // Moderate - yellow
    if (speed < 15) return '#ff9900';     // Fresh - orange
    if (speed < 20) return '#ff0000';     // Strong - red
    if (speed < 25) return '#ff00ff';     // Very strong - magenta
    return '#cc33ff';                      // Storm - purple
}

export function getCloudIcon(coverage) {
    const percentage = (coverage / 8) * 100;
    
    if (percentage <= 25) {
        return { icon: '☀️', color: '#FFD700', description: 'Selkeä' };
    } else if (percentage <= 75) {
        return { icon: '⛅', color: '#87CEEB', description: 'Puolipilvinen' };
    } else {
        return { icon: '☁️', color: '#B0C4DE', description: 'Pilvinen' };
    }
}

// Add function to determine if temperature is extreme
export function getTemperatureExtreme(temp) {
    if (temp > 30) return 'hot';
    if (temp < -15) return 'cold';
    return null;
}

export function degreesToCardinal(deg) {
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const index = Math.round(((deg % 360) / 45)) % 8;
    return dirs[index];
}

const responseCache = new Map(); // url -> { time, promise }
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fetchOnce(url, timeout) {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeout);
    try {
        const res = await fetch(url, { signal: controller.signal });
        // Read the body here so the timeout also covers a stalled download
        const text = await res.text();
        return { status: res.status, headers: res.headers, text };
    } finally {
        clearTimeout(id);
    }
}

// Retries on 429/503 (honouring Retry-After) and on network errors. A 429 from a
// server that omits CORS headers shows up in the browser as a network error, so
// those are retried too.
async function fetchWithRetry(url, timeout, retries) {
    for (let attempt = 0; ; attempt++) {
        let res = null, err = null;
        try { res = await fetchOnce(url, timeout); } catch (e) { err = e; }

        const retryable = err || res.status === 429 || res.status === 503;
        if (!retryable || attempt >= retries) {
            if (err) throw err;
            return res;
        }
        const retryAfter = res ? Number(res.headers.get('Retry-After')) : 0;
        const delay = retryAfter > 0
            ? Math.min(retryAfter, 60) * 1000
            : Math.min(2000 * 2 ** attempt, 15000) + Math.random() * 500;
        await sleep(delay);
    }
}

// Same interface as before (returns a Response), but identical requests made within
// `ttl` ms share one network call, and 429s are retried with backoff.
export async function fetchWithTimeout(url, timeout = 10000, ttl = 45000) {
    const now = Date.now();
    let entry = responseCache.get(url);

    if (!entry || now - entry.time >= ttl) {
        const promise = fetchWithRetry(url, timeout, 2);
        entry = { time: now, promise };
        responseCache.set(url, entry);
        promise.then(r => { if (r.status >= 400) responseCache.delete(url); },
                     () => responseCache.delete(url));

        if (responseCache.size > 50) {
            for (const [k, v] of responseCache) {
                if (now - v.time >= ttl) responseCache.delete(k);
            }
        }
    }

    const { status, text } = await entry.promise;
    return new Response(text, { status });
}