// Census SAIPE: estimated median household income for every U.S. county.
//
// A new year comes out each winter. To move to it, change YEAR here, and re-run
// build-map.mjs with matching boundaries if any counties changed.

const YEAR = 2025;

export default {
	id: 'county-income',
	title: `Median household income by county, ${YEAR}`,
	description: 'Model-based estimates. One row per county or equivalent; a county with no estimate is left out. Puerto Rico and the island territories are not covered.',
	kind: 'series',
	url: `https://www2.census.gov/programs-surveys/saipe/datasets/${YEAR}/${YEAR}-state-and-county/est${YEAR % 100}all.txt`,
	source: {
		name: 'U.S. Census Bureau, SAIPE',
		url: 'https://www.census.gov/programs-surveys/saipe.html',
		licence: 'U.S. government data',
		attribution: `Median household income (${YEAR}): U.S. Census Bureau, Small Area Income and Poverty Estimates`,
	},
	columns: [
		{ name: 'time', unit: 's', description: 'Start of the estimate year, Unix seconds UTC' },
		{ name: 'fips', unit: 'text', description: 'Five-digit county code, matching us-counties.json', text: true },
		{ name: 'income', unit: 'USD', description: 'Median household income', range: [15000, 400000] },
	],
	minRows: 3100,
	maxAgeDays: 1200,

	parse(text) {
		const time = Date.UTC(YEAR, 0, 1) / 1000;
		const rows = [];
		for (const line of text.split(/\r?\n/)) {
			if (!line.trim()) continue;
			const state = line.slice(0, 2);
			const county = line.slice(3, 6).trim();
			if (!/^\d\d$/.test(state) || !/^\d{1,3}$/.test(county)) throw new Error(`bad line: ${line.slice(0, 40)}`);
			if (county === '0') continue; // state and national totals
			const income = line.slice(133, 139).trim();
			if (income === '.') continue;
			if (!/^\d+$/.test(income)) throw new Error(`bad income for ${state}${county}: "${income}"`);
			rows.push([time, state + county.padStart(3, '0'), Number(income)]);
		}
		return rows;
	},
};
