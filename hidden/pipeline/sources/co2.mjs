// NOAA GML monthly mean CO2 at Mauna Loa, 1958 to now.

import { round } from '../lib.mjs';

const HEADER = 'year,month,decimal date,average,deseasonalized,ndays,sdev,unc';

export default {
	id: 'co2',
	title: 'Atmospheric CO2 at Mauna Loa, since 1958',
	description: 'Monthly mean carbon dioxide. A few missing months are interpolated by NOAA; December 2022 to early July 2023 was measured at nearby Maunakea.',
	kind: 'series',
	url: 'https://gml.noaa.gov/webdata/ccgg/trends/co2/co2_mm_mlo.csv',
	source: {
		name: 'NOAA Global Monitoring Laboratory',
		url: 'https://gml.noaa.gov/ccgg/trends/data.html',
		licence: 'Freely available; NOAA asks for credit',
		attribution: 'CO2 data: Xin Lan, NOAA Global Monitoring Laboratory, and Ralph Keeling, Scripps Institution of Oceanography',
	},
	columns: [
		{ name: 'time', unit: 's', description: 'First day of the month, Unix seconds UTC; negative before 1970' },
		{ name: 'co2', unit: 'ppm', description: 'Monthly mean', range: [300, 600] },
		{ name: 'trend', unit: 'ppm', description: 'Monthly mean with the seasonal cycle removed', range: [300, 600] },
	],
	minRows: 800,
	maxAgeDays: 120, // a month is published during the following month

	parse(text) {
		const lines = text.split(/\r?\n/).filter(line => line && !line.startsWith('#'));
		if (lines.shift() !== HEADER) throw new Error('unexpected CSV header');
		let expected = null;
		return lines.map(line => {
			const fields = line.split(',');
			if (fields.length !== 8 || fields.some(field => field.trim() === '')) throw new Error(`bad CSV line: ${line.slice(0, 80)}`);
			const [year, month, , average, trend] = fields.map(Number);
			const index = year * 12 + month - 1;
			if (!(month >= 1 && month <= 12) || (expected !== null && index !== expected)) {
				throw new Error(`months are not consecutive at ${year}-${month}`);
			}
			expected = index + 1;
			return [Date.UTC(year, month - 1) / 1000, round(average, 2), round(trend, 2)];
		});
	},
};
