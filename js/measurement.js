import { Marker, DivIcon, Polyline, LatLng } from 'leaflet';
import { EPSG3067 } from './crs.js';

let measurementState = {
    isActive: false,
    points: [],
    markers: [],
    line: null,
    distanceLabel: null,
    touchTimeout: null
};

let map = null;

export function setMap(mapInstance) {
    map = mapInstance;
}

function calculateDistance(latlng1, latlng2) {
    // EPSG:3067 projected coordinates are in metres, so the straight-line distance
    // between the projected points is the result (independent of the zoom level).
    const p1 = EPSG3067.projection.project(latlng1);
    const p2 = EPSG3067.projection.project(latlng2);
    return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}

function formatDistance(meters) {
    if (meters < 1000) {
        return `${Math.round(meters)} m`;
    } else {
        return `${(meters / 1000).toFixed(2)} km`;
    }
}

function createMeasurementMarker(latlng) {
    const marker = new Marker(latlng, {
        icon: new DivIcon({
            className: 'measurement-marker-icon',
            html: `<div class="measurement-marker"></div>`,
            iconSize: [12, 12],
            iconAnchor: [6, 6]
        }),
        interactive: false
    });
    
    return marker;
}

function updateMeasurement() {
    if (measurementState.points.length === 2) {
        const distance = calculateDistance(measurementState.points[0], measurementState.points[1]);
        const formattedDistance = formatDistance(distance);
        
        // Update result display
        const resultEl = document.getElementById('measure-result');
        if (resultEl) {
            resultEl.textContent = `Etäisyys: ${formattedDistance}`;
        }
        
        // Create or update line
        if (measurementState.line) {
            map.removeLayer(measurementState.line);
        }
        
        measurementState.line = new Polyline(measurementState.points, {
            className: 'measurement-line',
            interactive: false
        }).addTo(map);
        
        // Add distance label at midpoint
        const midpoint = new LatLng(
            (measurementState.points[0].lat + measurementState.points[1].lat) / 2,
            (measurementState.points[0].lng + measurementState.points[1].lng) / 2
        );
        
        if (measurementState.distanceLabel) {
            map.removeLayer(measurementState.distanceLabel);
        }
        
        measurementState.distanceLabel = new Marker(midpoint, {
            icon: new DivIcon({
                className: 'measurement-distance-label-icon',
                html: `<div class="measurement-label">${formattedDistance}</div>`,
                iconSize: null,
                iconAnchor: [0, 0]
            }),
            interactive: false
        }).addTo(map);
    }
}

function addMeasurementPoint(latlng) {
    if (measurementState.points.length >= 2) {
        clearMeasurement();
    }
    
    measurementState.points.push(latlng);
    
    // Add marker for this point
    const marker = createMeasurementMarker(latlng);
    marker.addTo(map);
    measurementState.markers.push(marker);
    
    // Update instructions
    const instructions = document.querySelector('.measure-instructions');
    if (instructions) {
        if (measurementState.points.length === 1) {
            instructions.textContent = 'Klikkaa toinen piste';
        } else {
            instructions.textContent = 'Mittaus valmis';
        }
    }
    
    updateMeasurement();
}

function handleMapClick(e) {
    if (!measurementState.isActive) return;
    addMeasurementPoint(e.latlng);
}

export function isMeasurementActive() {
    return measurementState.isActive;
}

export function clearMeasurement() {
    // Remove all markers
    measurementState.markers.forEach(marker => {
        try {
            map.removeLayer(marker);
        } catch (e) {
            console.warn('Could not remove marker:', e);
        }
    });
    measurementState.markers = [];
    
    // Remove line
    if (measurementState.line) {
        try {
            map.removeLayer(measurementState.line);
        } catch (e) {
            console.warn('Could not remove line:', e);
        }
        measurementState.line = null;
    }
    
    // Remove distance label
    if (measurementState.distanceLabel) {
        try {
            map.removeLayer(measurementState.distanceLabel);
        } catch (e) {
            console.warn('Could not remove label:', e);
        }
        measurementState.distanceLabel = null;
    }
    
    // Reset state
    measurementState.points = [];
    
    // Update UI
    const resultEl = document.getElementById('measure-result');
    if (resultEl) {
        resultEl.textContent = '';
    }
    
    const instructions = document.querySelector('.measure-instructions');
    if (instructions) {
        instructions.textContent = 'Klikkaa kahta pistettä kartalla';
    }
}

export function toggleMeasurement() {
    console.log('Toggle measurement called, current state:', measurementState.isActive);
    
    measurementState.isActive = !measurementState.isActive;
    
    const button = document.getElementById('measure-btn');
    const info = document.getElementById('measure-info');
    
    if (!button || !info) {
        console.error('Measurement UI elements not found');
        return;
    }
    
    if (measurementState.isActive) {
        console.log('Activating measurement mode');
        button.classList.add('active');
        info.classList.remove('hidden');
        map.getContainer().style.cursor = 'crosshair';
        
        // Add click handler
        map.on('click', handleMapClick);
        
        // Show mobile-friendly instructions
        const isMobile = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
        const instructions = document.querySelector('.measure-instructions');
        if (instructions) {
            instructions.textContent = isMobile ? 'Kosketa kahta pistettä kartalla' : 'Klikkaa kahta pistettä kartalla';
        }
        
    } else {
        console.log('Deactivating measurement mode');
        button.classList.remove('active');
        info.classList.add('hidden');
        map.getContainer().style.cursor = '';
        
        // Remove click handler
        map.off('click', handleMapClick);
        
        // Clear any existing measurement
        clearMeasurement();
    }
}

export function initializeMeasurement() {
    console.log('Initializing measurement tool');
    
    // Wait for DOM to be ready
    const measureBtn = document.getElementById('measure-btn');
    const clearBtn = document.getElementById('clear-measure-btn');
    
    if (!measureBtn) {
        console.error('Measure button not found');
        return;
    }
    
    // Use both click and touchend for better mobile support
    measureBtn.addEventListener('click', function(e) {
        console.log('Measure button clicked');
        e.preventDefault();
        e.stopPropagation();
        toggleMeasurement();
    });
    
    // Also add touch support for mobile
    measureBtn.addEventListener('touchend', function(e) {
        console.log('Measure button touched');
        e.preventDefault();
        e.stopPropagation();
        toggleMeasurement();
    });
    
    if (clearBtn) {
        clearBtn.addEventListener('click', function(e) {
            console.log('Clear button clicked');
            e.preventDefault();
            e.stopPropagation();
            clearMeasurement();
        });
        
        clearBtn.addEventListener('touchend', function(e) {
            console.log('Clear button touched');
            e.preventDefault();
            e.stopPropagation();
            clearMeasurement();
        });
    }
    
    // Keyboard shortcut (Escape to exit measurement mode)
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && measurementState.isActive) {
            toggleMeasurement();
        }
    });
    
    console.log('Measurement tool initialized');
}