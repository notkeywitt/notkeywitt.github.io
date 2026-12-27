// Albers equal-area map of the U.S. with Alaska and Hawaii inset, on a 975 x 610
// canvas. Same layout as d3.geoAlbersUsa().scale(1300).translate([487.5, 305]),
// but with Alaska moved slightly right so the Aleutians as far as Adak fit.

export const WIDTH = 975;
export const HEIGHT = 610;

const RAD = Math.PI / 180;
const K = 1300;

function conic({ parallels, meridian, center, scale, offset }) {
	const s0 = Math.sin(parallels[0] * RAD);
	const n = (s0 + Math.sin(parallels[1] * RAD)) / 2;
	const c = 1 + s0 * (2 * n - s0);
	const r0 = Math.sqrt(c) / n;
	const raw = (lon, lat) => {
		const r = Math.sqrt(c - 2 * n * Math.sin(lat * RAD)) / n;
		return [r * Math.sin(lon * RAD * n), r0 - r * Math.cos(lon * RAD * n)];
	};
	const [cx, cy] = raw(...center);
	return (lon, lat) => {
		const turned = ((lon - meridian + 540) % 360) - 180;
		const [x, y] = raw(turned, lat);
		return [487.5 + offset[0] * K + scale * K * (x - cx), 305 + offset[1] * K - scale * K * (y - cy)];
	};
}

const lower48 = conic({ parallels: [29.5, 45.5], meridian: -96, center: [-0.6, 38.7], scale: 1, offset: [0, 0] });
const alaska = conic({ parallels: [55, 65], meridian: -154, center: [-2, 58.5], scale: 0.35, offset: [-0.285, 0.201] });
const hawaii = conic({ parallels: [8, 18], meridian: -157, center: [-3, 19.9], scale: 1, offset: [-0.205, 0.212] });

// Returns [x, y], or null for places outside the 50 states, which this map has no room for.
export function project(lon, lat) {
	if (lat > 50 && (lon < -129 || lon > 170)) return alaska(lon, lat);
	if (lat > 18 && lat < 23 && lon > -161 && lon < -154) return hawaii(lon, lat);
	if (lat > 24 && lat < 50 && lon > -125 && lon < -66) return lower48(lon, lat);
	return null;
}
