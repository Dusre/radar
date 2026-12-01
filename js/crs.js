import { ProjectedCRS, Transformation, Point, LatLng } from 'leaflet';

/**
 * EPSG:3067 (ETRS-TM35FIN) for Leaflet 2.0.0-beta.5+, using the core ProjectedCRS
 * with proj4js doing the actual projection maths.
 *
 * A CRS has only static members, so pass the class itself to the map:
 *   new LeafletMap('map', { crs: EPSG3067, ... })
 *
 * resolutions/origin describe the tile grid (local_tiles and the FMI WMS), not the
 * projection. Zoom levels between and beyond `resolutions` scale geometrically.
 */
// Created on first use rather than at import time, so that main.js can show its
// "libraries failed to load" message when the global proj4 is missing.
let proj = null;
const getProj = () => (proj ??= proj4('+proj=utm +zone=35 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs'));

export class EPSG3067 extends ProjectedCRS {
    static code = 'EPSG:3067';

    // No projection bounds are defined, so tell Leaflet the CRS is unbounded
    // (the old ProjCRS did the same: infinite = !bounds). Without this,
    // getProjectedBounds() reads the missing `projection.bounds` and throws.
    static infinite = true;

    static resolutions = [8192, 4096, 2048, 1024, 512, 256, 128, 64, 32, 16, 8, 4, 2, 1, 0.5];

    // Pixel origin at projected [-548576, 8388608]:  x' = x + 548576,  y' = 8388608 - y
    static transformation = new Transformation(1, 548576, -1, 8388608);

    static projection = {
        project({ lat, lng }) {
            const [x, y] = getProj().forward([lng, lat]);
            return new Point(x, y);
        },
        unproject({ x, y }) {
            const [lng, lat] = getProj().inverse([x, y]);
            return new LatLng(lat, lng);
        }
    };
}