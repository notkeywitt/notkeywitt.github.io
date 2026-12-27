// NOAA SWPC solar wind for the past 7 days: one-minute samples averaged to 10 minutes.

import { round } from '../lib.mjs';

const BIN_SECONDS = 600;
const MIN_SAMPLES = 5;
const MAX_BAD_FRACTION = 0.2;

const FIELDS = [
	{ name: 'speed', unit: 'km/s', description: 'Solar wind speed', range: [150, 3000], digits: 0 },
	{ name: 'density', unit: 'protons/cm3', description: 'Proton density', range: [0, 300], digits: 2 },
	{ name: 'bt', unit: 'nT', description: 'Interplanetary magnetic field strength', range: [0, 250], digits: 1 },
	{ name: 'bz', unit: 'nT', description: 'North-south part of the field (GSM); sustained negative values drive aurora', range: [-250, 250], digits: 1 },
];

export default {
	id: 'solar-wind',
	title: 'Solar wind, past 7 days',
	description: 'Conditions measured upstream of Earth, as 10-minute averages. Intervals with too few good samples are left out, so rows can have gaps.',
	kind: 'series',
	url: 'https://services.swpc.noaa.gov/products/geospace/propagated-solar-wind.json',
	source: {
		name: 'NOAA Space Weather Prediction Center',
		url: 'https://www.swpc.noaa.gov/products/real-time-solar-wind',
		licence: 'U.S. public domain',
		attribution: 'Solar wind data: NOAA Space Weather Prediction Center (averaged)',
	},
	columns: [
		{ name: 'time', unit: 's', description: 'Start of the 10-minute interval, Unix seconds UTC' },
		...FIELDS.map(({ digits, ...column }) => column),
	],
	minRows: 500,
	maxAgeDays: 1,

	parse(text) {
		const table = JSON.parse(text);
		if (!Array.isArray(table) || !Array.isArray(table[0])) throw new Error('not a table with a header row');
		const [header, ...samples] = table;
		const column = name => {
			const i = header.indexOf(name);
			if (i < 0) throw new Error(`no "${name}" column`);
			return i;
		};
		const timeAt = column('time_tag');
		const fields = FIELDS.map(field => ({ ...field, at: column(field.name) }));
		if (samples.length === 0) throw new Error('no samples');

		const bins = new Map();
		let first = Infinity;
		let last = -Infinity;
		let bad = 0;
		for (const sample of samples) {
			const stamp = sample[timeAt];
			if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(stamp)) throw new Error('unexpected time format');
			const time = Date.parse(stamp) / 1000;
			first = Math.min(first, time);
			last = Math.max(last, time);
			const values = fields.map(field => sample[field.at]);
			// Dropouts are normal, so skip the odd bad minute and judge the total below.
			if (!values.every((v, i) => Number.isFinite(v) && v >= fields[i].range[0] && v <= fields[i].range[1])) {
				bad++;
				continue;
			}
			const start = Math.floor(time / BIN_SECONDS) * BIN_SECONDS;
			if (!bins.has(start)) bins.set(start, []);
			bins.get(start).push(values);
		}
		if (bad > samples.length * MAX_BAD_FRACTION) {
			throw new Error(`${bad} of ${samples.length} samples are missing or out of range`);
		}

		return [...bins]
			// The intervals at either end of the window are only partly covered.
			.filter(([start, values]) => start >= first && start + BIN_SECONDS <= last + 60 && values.length >= MIN_SAMPLES)
			.sort((a, b) => a[0] - b[0])
			.map(([start, values]) => [
				start,
				...fields.map((field, i) => round(values.reduce((sum, v) => sum + v[i], 0) / values.length, field.digits)),
			]);
	},
};
