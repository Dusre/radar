export const CONFIG = {
    // FMI view service (WMS) version; used for GetCapabilities and for the Leaflet radar layer.
    WMS_VERSION: '1.3.0',
    // Time zone for all displayed times, so observations, radar and forecasts agree
    // regardless of the viewer's own time zone
    TIME_ZONE: 'Europe/Helsinki',
    MAX_STRIKE_AGE_MINUTES: 15,
    // Fallback refresh period, used only when radar times are not known
    REFRESH_INTERVAL_MS: 5 * 60 * 1000,
    // Auto-refresh is synced to the radar: next update = newest radar time + step + this delay
    // (gives FMI time to publish the new frame)
    RADAR_UPDATE_DELAY_MS: 30 * 1000,
    // If the expected frame has not appeared yet, check again after this long
    RADAR_RETRY_MS: 60 * 1000,
    HISTORY_STEP_MINUTES: 5,
    MAX_HISTORY_STEPS: 12,
    ANIMATION_INTERVAL_MS: 1000,
    // FMI SmartSymbol icons (https://github.com/fmidev/opendata-resources/tree/master/symbols/SmartSymbol).
    // Copy that folder into your project and point this at it; files are expected to be
    // named <WeatherSymbol3 code>.svg (night variants: code + 100).
    SYMBOL_BASE_URL: 'symbols/',
    SYMBOL_EXT: '.svg'
};