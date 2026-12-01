import { Map as LeafletMap, TileLayer, WMSTileLayer, Canvas, GeoJSON, CircleMarker } from 'leaflet';
import { layers } from './state.js';
import { EPSG3067 } from './crs.js';
import { CONFIG } from './config.js';
import { formatTime, debounce } from './utils.js';

// Get saved map position or use defaults
function getSavedMapPosition() {
    try {
        const saved = localStorage.getItem('mapPosition');
        if (saved) {
            const parsed = JSON.parse(saved);
            const lat = parseFloat(parsed.lat);
            const lng = parseFloat(parsed.lng);
            const zoom = parseInt(parsed.zoom, 10);
            
            if (!isNaN(lat) && !isNaN(lng) && !isNaN(zoom)) {
                return { center: [lat, lng], zoom };
            }
        }
    } catch (e) {
        console.error('Could not restore map position:', e);
    }
    return { center: [64.5, 26.0], zoom: 4 };
}

// Save map position on move
function saveMapPosition(map) {
    try {
        const position = {
            lat: map.getCenter().lat,
            lng: map.getCenter().lng,
            zoom: map.getZoom()
        };
        localStorage.setItem('mapPosition', JSON.stringify(position));
    } catch (e) {
        console.error('Could not save map position:', e);
    }
}

// Radar layers are double-buffered (see updateRadarLayer in layers.js), so more than one is created
export function createRadarLayer(opacity = 0.7) {
    return new WMSTileLayer('https://openwms.fmi.fi/geoserver/Radar/wms', {
        version: CONFIG.WMS_VERSION, // 1.3.0: Leaflet sends crs= (not srs=); EPSG:3067 needs no bbox axis swap
        layers: 'Radar:suomi_dbz_eureffin',
        format: 'image/png',
        transparent: true,
        opacity,
        zIndex: 10,
        attribution: 'Säätutka © FMI',
        keepBuffer: 1,
        tileSize: 1024, // bigger tiles = far fewer requests per view (FMI limits: 1000/5 min, 20000/day)
        updateWhenIdle: true,
        updateWhenZooming: false
    });
}

export function initializeMap() {
    const mapPosition = getSavedMapPosition();
    const map = new LeafletMap('map', {
        crs: EPSG3067,
        minZoom: 1,
        maxZoom: 8,
        center: mapPosition.center,
        zoom: mapPosition.zoom,
        renderer: new Canvas()
    });
    
    // Save map position when moving stops (debounced), and once more when the page is left
    map.on('moveend', debounce(() => saveMapPosition(map), 500));
    window.addEventListener('pagehide', () => saveMapPosition(map));
    
    // Add base layers
    layers.localMap = new TileLayer('local_tiles/{z}/{y}/{x}.png', {
        attribution: '© Maanmittauslaitos, aineisto CC BY 4.0',
        minZoom: 1,
        maxZoom: 8,
        errorUrl: '',
        tms: false
    }).addTo(map);
    
    // Not added to the map here: the first refresh (updateRadarLayer in layers.js) loads the
    // radar, and adding it now would request every tile twice on each page load.
    layers.fmiRadar = createRadarLayer(0.7);
    
    // Initialize lightning layer with canvas renderer
    const canvasRenderer = new Canvas({ padding: 0.5 });
    layers.lightning = new GeoJSON(null, {
        renderer: canvasRenderer,
        pointToLayer: (feature, latlng) => {
            const ageMinutes = (Date.now() - feature.properties.timestamp) / 60000;
            let color = '#ffaa00';
            if (ageMinutes < 5) color = '#ff0000';
            else if (ageMinutes < 10) color = '#ff8800';
            
            return new CircleMarker(latlng, {
                radius: 4,
                fillColor: color,
                color: '#000',
                weight: 1,
                opacity: 1,
                fillOpacity: 0.9
            });
        },
        onEachFeature: (feature, layer) => {
            const props = feature.properties;
            const ageMinutes = Math.round((Date.now() - props.timestamp) / 60000);
            const popupContent = `
                <strong>Salama</strong><br>
                Aika: ${formatTime(new Date(props.timestamp))}<br>
                Voimakkuus: ${Math.round(props.intensity)} kA<br>
                Ikä: ${ageMinutes} minuuttia sitten
            `;
            layer.bindPopup(popupContent, { className: 'dark-popup' });
        }
    }).addTo(map);
    
    return map;
}