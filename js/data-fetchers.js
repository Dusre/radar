import { fetchWithTimeout } from './utils.js';
import { state } from './state.js';
import { CONFIG } from './config.js';

const floorToMinute = () => new Date(Math.floor(Date.now() / 60000) * 60000);

export async function fetchLightningData() {
    const statusEl = document.getElementById('status');
    try {
        statusEl.textContent = 'Ladataan salamoita...';
        statusEl.className = 'status loading';
        
        const endTime = floorToMinute();
        // Only fetch what updateLightning() will actually show
        const startTime = new Date(endTime.getTime() - CONFIG.MAX_STRIKE_AGE_MINUTES * 60 * 1000);
        const url = `https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature&storedquery_id=fmi::observations::lightning::simple&parameters=peak_current&starttime=${startTime.toISOString()}&endtime=${endTime.toISOString()}&bbox=19,59,32,71`;
        
        const response = await fetchWithTimeout(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        
        const xmlText = await response.text();
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(xmlText, 'text/xml');
        
        if (xmlDoc.querySelector('parsererror')) {
            throw new Error('XML parsing error');
        }
        
        const lightningData = parseLightningXML(xmlDoc);
        statusEl.textContent = `Ladattu ${lightningData.length} salamaa`;
        statusEl.className = 'status success';
        
        state.lightningData = {
            type: 'FeatureCollection',
            features: lightningData.map(d => ({
                type: 'Feature',
                geometry: {
                    type: 'Point',
                    coordinates: [d.lng, d.lat]
                },
                properties: d
            }))
        };
    } catch (error) {
        console.error('Error fetching lightning data:', error);
        statusEl.textContent = `Virhe: ${error.message}`;
        statusEl.className = 'status error';
        // Keep the previous strikes; updateLightning() drops them as they age
    }
}

function parseLightningXML(xmlDoc) {
    const strikes = [];
    xmlDoc.querySelectorAll('wfs\\:member, member').forEach(member => {
        try {
            const element = member.querySelector('BsWfsElement');
            if (!element) return;

            // One member per strike and parameter: keep only the peak current so strikes aren't duplicated
            const paramName = element.querySelector('ParameterName');
            if (paramName && paramName.textContent.trim() !== 'peak_current') return;
            
            const location = member.querySelector('Location');
            if (!location) return;
            
            const pos = location.querySelector('Point pos, pos');
            if (!pos) return;
            
            const coords = pos.textContent.trim().split(' ');
            if (coords.length < 2) return;
            
            const lat = parseFloat(coords[0]);
            const lng = parseFloat(coords[1]);
            if (isNaN(lat) || isNaN(lng)) return;
            
            const timeEl = member.querySelector('Time');
            const timestamp = timeEl ? new Date(timeEl.textContent.trim()).getTime() : Date.now();
            
            const intensityEl = member.querySelector('ParameterValue');
            const intensity = intensityEl ? Math.abs(parseFloat(intensityEl.textContent)) : 50;
            
            strikes.push({ lat, lng, timestamp, intensity });
        } catch (error) {
            console.warn('Error parsing strike:', error);
        }
    });
    return strikes;
}

export async function fetchWeatherParameter(paramName) {
    try {
        const endTime = floorToMinute();
        const startTime = new Date(endTime.getTime() - 30 * 60 * 1000);
        const url = `https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature&storedquery_id=fmi::observations::weather::timevaluepair&parameters=${paramName}&starttime=${startTime.toISOString()}&endtime=${endTime.toISOString()}&bbox=19,59,32,71`;
        
        const response = await fetchWithTimeout(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        
        const xmlText = await response.text();
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(xmlText, 'text/xml');
        
        if (xmlDoc.querySelector('parsererror')) {
            throw new Error('XML parsing error');
        }
        
        return parseWeatherXML(xmlDoc);
    } catch (error) {
        console.error(`Error fetching ${paramName}:`, error);
        throw error; // callers decide how to report it (see createStationLayer in layers.js)
    }
}

function parseWeatherXML(xmlDoc) {
    const locations = new Map();
    
    xmlDoc.querySelectorAll('wfs\\:member, member').forEach(member => {
        try {
            const posElement = member.querySelector('gml\\:pos, pos');
            if (!posElement) return;
            
            const coords = posElement.textContent.trim().split(' ');
            if (coords.length < 2) return;
            
            const lat = parseFloat(coords[0]);
            const lng = parseFloat(coords[1]);
            if (isNaN(lat) || isNaN(lng)) return;
            
            const locationKey = `${lat.toFixed(4)}_${lng.toFixed(4)}`;
            
            let stationNameEl = member.querySelector('gml\\:name[codeSpace="http://xml.fmi.fi/namespace/locationcode/name"], name[codeSpace="http://xml.fmi.fi/namespace/locationcode/name"]');
            const stationName = stationNameEl ? stationNameEl.textContent.trim() : 'Asema';
            
            const result = member.querySelector('om\\:result, result');
            if (!result) return;
            
            let latestMeasurement = null;
            result.querySelectorAll('wml2\\:MeasurementTVP, MeasurementTVP').forEach(measurement => {
                const timeEl = measurement.querySelector('wml2\\:time, time');
                const valueEl = measurement.querySelector('wml2\\:value, value');
                
                if (!timeEl || !valueEl) return;
                
                const valueStr = valueEl.textContent.trim();
                if (valueStr === '' || valueStr === 'NaN') return;
                
                const value = parseFloat(valueStr);
                if (isNaN(value)) return;
                
                const time = new Date(timeEl.textContent);
                
                if (!latestMeasurement || time > latestMeasurement.time) {
                    latestMeasurement = { value, time };
                }
            });
            
            if (latestMeasurement) {
                const current = locations.get(locationKey);
                if (!current || latestMeasurement.time > current.time) {
                    locations.set(locationKey, {
                        lat,
                        lng,
                        value: latestMeasurement.value,
                        time: latestMeasurement.time,
                        stationName
                    });
                }
            }
        } catch (error) {
            console.warn('Error parsing weather observation:', error);
        }
    });
    
    return Array.from(locations.values());
}

export async function fetchWindData() {
    const [speedData, dirData] = await Promise.all([
        fetchWeatherParameter('windspeedms'),
        fetchWeatherParameter('winddirection')
    ]);
    
    const windMap = new Map();
    const keyOf = (lat, lng) => `${lat.toFixed(4)}_${lng.toFixed(4)}`;
    
    speedData.forEach(s => {
        windMap.set(keyOf(s.lat, s.lng), {
            lat: s.lat,
            lng: s.lng,
            speed: s.value,
            time: s.time,
            stationName: s.stationName
        });
    });
    
    dirData.forEach(d => {
        const key = keyOf(d.lat, d.lng);
        const existing = windMap.get(key) || {
            lat: d.lat,
            lng: d.lng,
            stationName: d.stationName
        };
        existing.direction = d.value;
        if (!existing.time || d.time > existing.time) {
            existing.time = d.time;
        }
        windMap.set(key, existing);
    });
    
    return Array.from(windMap.values()).filter(e => 
        typeof e.speed === 'number' && typeof e.direction === 'number'
    );
}

const RADAR_LAYER_NAME = 'Radar:suomi_dbz_eureffin';

// Minimal ISO-8601 duration parser (e.g. PT5M, PT1H, P1D) -> milliseconds
function parseIsoDuration(str) {
    const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec((str || '').trim());
    if (!m) return null;
    const [, d = 0, h = 0, min = 0, s = 0] = m;
    const ms = (((+d * 24 + +h) * 60 + +min) * 60 + +s) * 1000;
    return ms > 0 ? ms : null;
}

// WMS 1.3.0 puts time values in <Dimension name="time"> (1.1.x used <Extent name="time">;
// both are still accepted here).
// Values may be inherited from a parent <Layer>, so walk up the tree.
function findTimeValue(layerEl) {
    for (let el = layerEl; el; el = el.parentElement) {
        if (el.localName !== 'Layer') continue;
        const node = Array.from(el.children).find(c =>
            (c.localName === 'Extent' || c.localName === 'Dimension') &&
            c.getAttribute('name') === 'time' &&
            c.textContent.trim()
        );
        if (node) return node.textContent.trim();
    }
    return null;
}

function buildRadarTimes(endTime, stepMs, startTime = null) {
    const times = [];
    for (let i = 0; i <= CONFIG.MAX_HISTORY_STEPS; i++) {
        const t = new Date(endTime.getTime() - i * stepMs);
        if (startTime && t < startTime) break;
        times.push(t);
    }
    return times;
}

export async function fetchAvailableRadarTimes() {
    try {
        const capabilitiesUrl = `https://openwms.fmi.fi/geoserver/Radar/wms?service=WMS&version=${CONFIG.WMS_VERSION}&request=GetCapabilities`;
        const response = await fetchWithTimeout(capabilitiesUrl);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const text = await response.text();

        const xmlDoc = new DOMParser().parseFromString(text, 'text/xml');
        if (xmlDoc.querySelector('parsererror')) throw new Error('XML parsing error');

        const layerEl = Array.from(xmlDoc.querySelectorAll('Layer')).find(l => {
            const nameEl = Array.from(l.children).find(c => c.localName === 'Name');
            if (!nameEl) return false;
            // GeoServer virtual services (/Radar/wms) may list layers without the workspace prefix
            const name = nameEl.textContent.trim();
            return name === RADAR_LAYER_NAME || name === RADAR_LAYER_NAME.split(':').pop();
        });

        const timeValue = layerEl ? findTimeValue(layerEl) : null;
        if (timeValue) {
            let times = null;

            if (timeValue.includes('/')) {
                // "start/end/period" (possibly several comma-separated ranges; use the last)
                const range = timeValue.split(',').pop().trim();
                const [startStr, endStr, periodStr] = range.split('/');
                const end = new Date(endStr);
                const start = new Date(startStr);
                const stepMs = parseIsoDuration(periodStr) || CONFIG.HISTORY_STEP_MINUTES * 60 * 1000;
                if (!isNaN(end)) {
                    times = buildRadarTimes(end, stepMs, isNaN(start) ? null : start);
                }
            } else {
                // Explicit list of timestamps
                const list = timeValue.split(',')
                    .map(t => new Date(t.trim()))
                    .filter(t => !isNaN(t))
                    .sort((a, b) => b - a);
                if (list.length) times = list.slice(0, CONFIG.MAX_HISTORY_STEPS + 1);
            }

            if (times && times.length) {
                // Animation frames and their labels must keep using the same times
                if (state.isAnimating) return;
                state.availableRadarTimes = times;
                state.radarTimesFromServer = true;
                return;
            }
        }

        generateFallbackRadarTimes();
    } catch (error) {
        console.warn('Could not fetch radar capabilities:', error);
        generateFallbackRadarTimes();
    }
}

function generateFallbackRadarTimes() {
    if (state.isAnimating) return;
    const stepMs = CONFIG.HISTORY_STEP_MINUTES * 60 * 1000;
    const now = new Date();
    const roundedNow = new Date(Math.floor(now.getTime() / stepMs) * stepMs);
    state.availableRadarTimes = buildRadarTimes(roundedNow, stepMs);
    state.radarTimesFromServer = false; // generated times may not exist on the server yet
}

// ---------------------------------------------------------------------------
// Point forecast (HARMONIE model) for a single location
// ---------------------------------------------------------------------------

const FORECAST_PARAMS = ['Precipitation1h', 'Temperature', 'WindSpeedMS', 'WindDirection', 'TotalCloudCover', 'SmartSymbol'];

export async function fetchPointForecast(lat, lng, hours = 24) {
    const start = new Date();
    start.setMinutes(0, 0, 0);
    const end = new Date(start.getTime() + hours * 60 * 60 * 1000);

    const url = 'https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature' +
        '&storedquery_id=fmi::forecast::harmonie::surface::point::timevaluepair' +
        `&latlon=${lat.toFixed(4)},${lng.toFixed(4)}` +
        `&parameters=${FORECAST_PARAMS.join(',')}` +
        '&timestep=60' +
        `&starttime=${start.toISOString()}&endtime=${end.toISOString()}`;

    const response = await fetchWithTimeout(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const xmlDoc = new DOMParser().parseFromString(await response.text(), 'text/xml');
    if (xmlDoc.querySelector('parsererror')) throw new Error('XML parsing error');
    if (xmlDoc.querySelector('ExceptionText')) {
        throw new Error(xmlDoc.querySelector('ExceptionText').textContent.trim().slice(0, 120));
    }
    return { series: parseForecastXML(xmlDoc), place: parseForecastPlace(xmlDoc) };
}

// Location name of the forecast point (e.g. "Hietana"); prefers the FMI location-name
// code space, otherwise the first non-numeric <gml:name>
function parseForecastPlace(xmlDoc) {
    const preferred = xmlDoc.querySelector(
        'gml\\:name[codeSpace="http://xml.fmi.fi/namespace/locationcode/name"], name[codeSpace="http://xml.fmi.fi/namespace/locationcode/name"]'
    );
    if (preferred && preferred.textContent.trim()) return preferred.textContent.trim();

    for (const el of xmlDoc.querySelectorAll('gml\\:name, name')) {
        const text = el.textContent.trim();
        if (text && isNaN(Number(text))) return text;
    }
    return null;
}

// Series: { Precipitation1h: [{time, value}], Temperature: [...], WindSpeedMS: [...], TotalCloudCover: [...], SmartSymbol: [...] }
function parseForecastXML(xmlDoc) {
    const series = {};

    xmlDoc.querySelectorAll('wfs\\:member, member').forEach(member => {
        const ts = member.querySelector('wml2\\:MeasurementTimeseries, MeasurementTimeseries');
        const prop = member.querySelector('om\\:observedProperty, observedProperty');
        const hint = `${ts ? ts.getAttribute('gml:id') || '' : ''} ${prop ? prop.getAttribute('xlink:href') || '' : ''}`.toLowerCase();
        const name = FORECAST_PARAMS.find(n => hint.includes(n.toLowerCase()));
        if (!name) return;

        const points = [];
        member.querySelectorAll('wml2\\:MeasurementTVP, MeasurementTVP').forEach(tvp => {
            const timeEl = tvp.querySelector('wml2\\:time, time');
            const valueEl = tvp.querySelector('wml2\\:value, value');
            if (!timeEl || !valueEl) return;
            const value = parseFloat(valueEl.textContent.trim());
            const time = new Date(timeEl.textContent.trim());
            if (isNaN(value) || isNaN(time)) return;
            points.push({ time, value });
        });
        series[name] = points;
    });

    return series;
}