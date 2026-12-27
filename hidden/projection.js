// Albers equal-area map of the 48 contiguous states and D.C., on a 975 x 610 canvas.
// Same position as the main map in d3.geoAlbersUsa().scale(1300).translate([487.5, 305]).

export const WIDTH = 975;
export const HEIGHT = 610;

const RAD = Math.PI / 180;
const SCALE = 1300;
const MERIDIAN = -96;
const S0 = Math.sin(29.5 * RAD);
const N = (S0 + Math.sin(45.5 * RAD)) / 2;
const C = 1 + S0 * (2 * N - S0);

function conic(lon, lat) {
	const r = Math.sqrt(C - 2 * N * Math.sin(lat * RAD)) / N;
	return [r * Math.sin(lon * RAD * N), -r * Math.cos(lon * RAD * N)];
}

const [CX, CY] = conic(-0.6, 38.7);

// Returns [x, y], or null for places outside the contiguous states.
export function project(lon, lat) {
	if (lat < 24 || lat > 50 || lon < -125 || lon > -66) return null;
	const [x, y] = conic(lon - MERIDIAN, lat);
	return [WIDTH / 2 + SCALE * (x - CX), HEIGHT / 2 - SCALE * (y - CY)];
}
