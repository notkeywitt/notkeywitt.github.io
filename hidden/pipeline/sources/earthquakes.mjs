// USGS feed of every magnitude 4.5+ earthquake in the past 30 days.

import { round } from '../lib.mjs';

export default {
	id: 'earthquakes',
	title: 'Earthquakes, past 30 days',
	description: 'Every recorded earthquake of magnitude 4.5 or more, worldwide. One row per earthquake.',
	kind: 'events',
	url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_month.geojson',
	source: {
		name: 'USGS Earthquake Hazards Program',
		url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php',
		licence: 'U.S. public domain',
		attribution: 'Earthquake data: U.S. Geological Survey and contributing networks',
	},
	columns: [
		{ name: 'time', unit: 's', description: 'Origin time, Unix seconds UTC' },
		{ name: 'lon', unit: 'deg', description: 'Longitude, east positive', range: [-180, 180] },
		{ name: 'lat', unit: 'deg', description: 'Latitude, north positive', range: [-90, 90] },
		{ name: 'depth', unit: 'km', description: 'Depth below the surface', range: [-10, 800] },
		{ name: 'mag', unit: 'magnitude', description: 'Magnitude', range: [4, 10] },
	],
	minRows: 100,
	maxAgeDays: 3,

	parse(text) {
		const feed = JSON.parse(text);
		if (feed?.type !== 'FeatureCollection' || !Array.isArray(feed.features)) {
			throw new Error('not a GeoJSON FeatureCollection');
		}
		return feed.features
			.filter(feature => feature.properties.type === 'earthquake') // the feed also has explosions
			.map(({ properties, geometry }) => {
				const values = [properties.time, ...geometry.coordinates, properties.mag];
				if (values.length !== 5 || !values.every(Number.isFinite)) {
					throw new Error('an earthquake is missing its time, position or magnitude');
				}
				const [time, lon, lat, depth, mag] = values;
				return [Math.floor(time / 1000), round(lon, 2), round(lat, 2), round(depth, 1), round(mag, 1)];
			})
			.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
	},
};
