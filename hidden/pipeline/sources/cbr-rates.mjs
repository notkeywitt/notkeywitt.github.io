// Bank of Russia official exchange rates: roubles per unit of each currency, past year.

const CURRENCIES = {
	USD: 'R01235', EUR: 'R01239', GBP: 'R01035', CNY: 'R01375', JPY: 'R01820', CHF: 'R01775',
	INR: 'R01270', TRY: 'R01700J', KZT: 'R01335', BRL: 'R01115', KRW: 'R01815', SEK: 'R01770',
	NOK: 'R01535', PLN: 'R01565', CAD: 'R01350', AUD: 'R01010', ZAR: 'R01810',
};
const RECORD = /<Record Date="(\d\d)\.(\d\d)\.(\d{4})"[^>]*>.*?<VunitRate>([\d,]+(?:E-?\d+)?)<\/VunitRate>/gs;

const day = ms => new Date(ms).toISOString().slice(0, 10).split('-').reverse().join('/');

export default {
	id: 'cbr-rates',
	title: 'Bank of Russia exchange rates, past year',
	description: 'Official rate set each working day, in roubles per one unit of each currency.',
	kind: 'series',
	urls(now) {
		const from = new Date(now);
		from.setUTCFullYear(from.getUTCFullYear() - 1);
		// Rates are published a day ahead.
		const range = `date_req1=${day(from)}&date_req2=${day(now + 86_400_000)}`;
		return Object.values(CURRENCIES).map(id => `https://www.cbr.ru/scripts/XML_dynamic.asp?${range}&VAL_NM_RQ=${id}`);
	},
	source: {
		name: 'Bank of Russia',
		url: 'https://www.cbr.ru/eng/currency_base/daily/',
		licence: 'Published by the Bank of Russia; credit the source',
		attribution: 'Exchange rates: Bank of Russia',
	},
	columns: [
		{ name: 'time', unit: 's', description: 'Date the rate applies to, Unix seconds UTC' },
		...Object.keys(CURRENCIES).map(code => ({ name: code, unit: 'RUB', description: `Roubles per ${code}`, range: [0.001, 10000] })),
	],
	minRows: 200,
	maxAgeDays: 16, // no rates are set over the January holidays

	parse(texts) {
		const ids = Object.values(CURRENCIES);
		if (texts.length !== ids.length) throw new Error(`${texts.length} files, expected ${ids.length}`);
		let rows = null;
		texts.forEach((text, i) => {
			if (!text.includes(`<ValCurs ID="${ids[i]}"`)) throw new Error(`expected rates for ${ids[i]}`);
			const rates = [...text.matchAll(RECORD)].map(([, d, m, y, rate]) => [Date.UTC(y, m - 1, d) / 1000, Number(rate.replace(',', '.'))]);
			rows ??= rates.map(([time]) => [time]);
			if (rates.length !== rows.length || rates.some(([time], n) => time !== rows[n][0])) {
				throw new Error(`${ids[i]} covers different days from ${ids[0]}`);
			}
			rates.forEach(([, rate], n) => rows[n].push(rate));
		});
		return rows;
	},
};
