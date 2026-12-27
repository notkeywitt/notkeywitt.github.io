// node --test hidden/pipeline/pipeline.test.mjs

import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { buildDataset, checkDataset, serialize } from './lib.mjs';
import { DATA_DIR, SOURCES, refresh } from './refresh.mjs';
import superfund from './sources/superfund.mjs';
import countyIncome from './sources/county-income.mjs';
import cbrRates from './sources/cbr-rates.mjs';
import { project } from '../projection.js';
import co2 from './sources/co2.mjs';
import earthquakes from './sources/earthquakes.mjs';
import solarWind from './sources/solar-wind.mjs';

const fixture = name => readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

test('earthquakes: sorts, rounds and drops explosions', async () => {
	assert.deepEqual(earthquakes.parse(await fixture('earthquakes.json')), [
		[1798300000, 142.12, 38.57, 35.5, 4.5],
		[1798396735, -173.56, -15.1, 10, 5.1],
	]);
});

test('earthquakes: rejects the wrong shape and missing values', async () => {
	assert.throws(() => earthquakes.parse('<html>'), SyntaxError);
	assert.throws(() => earthquakes.parse('{}'), /FeatureCollection/);
	const feed = JSON.parse(await fixture('earthquakes.json'));
	feed.features[0].properties.mag = null;
	assert.throws(() => earthquakes.parse(JSON.stringify(feed)), /missing/);
});

test('co2: parses consecutive months, including before 1970', async () => {
	assert.deepEqual(co2.parse(await fixture('co2.csv')), [
		[-5270400, 322.85, 324.98],
		[-2678400, 324.11, 325.03],
		[0, 325.03, 325.05],
	]);
});

test('co2: rejects a changed header, a missing month and a truncated line', async () => {
	const text = await fixture('co2.csv');
	assert.throws(() => co2.parse(text.replace('average', 'mean')), /header/);
	assert.throws(() => co2.parse(text.replace(/^1969,12.*\n/m, '')), /consecutive/);
	assert.throws(() => co2.parse(text.trimEnd().slice(0, -12)), /bad CSV line/);
});

// One sample a minute from 00:05 to 00:29, with columns in an unfamiliar order.
function windTable(change = () => {}) {
	const rows = [];
	for (let m = 5; m < 30; m++) {
		const row = { time_tag: `2026-01-01T00:${String(m).padStart(2, '0')}:00Z`, bz: -2, bt: 5, density: 3, speed: 400 + m };
		change(row, m);
		rows.push([row.bz, row.bt, row.time_tag, row.density, row.speed]);
	}
	return JSON.stringify([['bz', 'bt', 'time_tag', 'density', 'speed'], ...rows]);
}

test('solar wind: averages whole intervals only', () => {
	const start = Date.UTC(2026, 0, 1) / 1000;
	assert.deepEqual(solarWind.parse(windTable()), [
		[start + 600, 415, 3, 5, -2],
		[start + 1200, 425, 3, 5, -2],
	]);
});

test('solar wind: tolerates a dropout but not many', () => {
	const rows = solarWind.parse(windTable((row, m) => { if (m === 12) row.speed = null; if (m === 13) row.bz = -9999.9; }));
	assert.equal(rows.length, 2);
	assert.equal(rows[0][4], -2);
	assert.throws(() => solarWind.parse(windTable((row, m) => { if (m > 15) row.speed = null; })), /missing or out of range/);
	assert.throws(() => solarWind.parse('[["time_tag","speed"],["2026-01-01T00:00:00Z",400]]'), /no "density" column/);
});

const site = change => ({ attributes: {
	Site_Name: 'Old Mill', City: 'Rome', State: 'New York', Status: 'NPL Site', Longitude: -75.45678, Latitude: 43.2,
	Proposed_Date: '12/30/1982', Listing_Date: '09/08/1983', Deletion_Date: null, ...change,
} });
const sites = (...changes) => JSON.stringify({ features: changes.map(site) });

test('superfund: listed, deleted, proposed and never-listed sites', () => {
	const listed = Date.UTC(1983, 8, 8) / 1000;
	const proposed = Date.UTC(1982, 11, 30) / 1000;
	const deleted = Date.UTC(1990, 0, 2) / 1000;
	assert.deepEqual(superfund.parse(sites({})), [[listed, 0, -75.457, 43.2, 1, 'Old Mill', 'Rome', 'New York']]);
	const gone = { Status: 'Deleted NPL Site', Deletion_Date: '01/02/1990' };
	assert.deepEqual(superfund.parse(sites(gone))[0].slice(0, 2), [listed, deleted]);
	assert.deepEqual(superfund.parse(sites({ ...gone, Listing_Date: null }))[0].slice(0, 2), [proposed, deleted]);
	assert.equal(superfund.parse(sites({ Status: 'Proposed NPL Site', Listing_Date: null }))[0][0], proposed);
});

test('superfund: rejects errors, partial lists, unknown statuses and missing dates', () => {
	assert.throws(() => superfund.parse('{"error":{"message":"busy"}}'), /busy/);
	assert.throws(() => superfund.parse('{"features":[],"exceededTransferLimit":true}'), /no longer fits/);
	assert.throws(() => superfund.parse(sites({ Status: 'Other' })), /unknown status/);
	assert.throws(() => superfund.parse(sites({ Listing_Date: null })), /missing date/);
	assert.throws(() => superfund.parse(sites({ Latitude: null })), /missing position/);
});

test('county income: skips totals and counties without an estimate', () => {
	const line = (state, county, income) => `${state} ${county.padStart(3)}`.padEnd(133) + income.padStart(6);
	const text = [line('00', '0', '84780'), line('01', '1', '85721'), line('15', '5', '.')].join('\n');
	assert.deepEqual(countyIncome.parse(text).map(row => row.slice(1)), [['01001', 85721]]);
	assert.throws(() => countyIncome.parse(line('01', '1', 'x')), /bad income/);
});

const rateFile = (id, ...days) => `<ValCurs ID="${id}">${days.map(([date, rate]) =>
	`<Record Date="${date}" Id="${id}"><Nominal>100</Nominal><Value>1,0</Value><VunitRate>${rate}</VunitRate></Record>`).join('')}</ValCurs>`;

test('cbr rates: joins one file per currency, and rejects gaps and swapped files', () => {
	const ids = cbrRates.urls(Date.UTC(2026, 11, 27)).map(url => new URL(url).searchParams.get('VAL_NM_RQ'));
	assert.match(cbrRates.urls(Date.UTC(2026, 11, 27))[0], /date_req1=27\/12\/2025&date_req2=28\/12\/2026/);
	const files = ids.map(id => rateFile(id, ['25.12.2026', '82,0458'], ['26.12.2026', '0,585708']));
	const rows = cbrRates.parse(files);
	assert.deepEqual(rows.map(row => row.slice(0, 2)), [[Date.UTC(2026, 11, 25) / 1000, 82.0458], [Date.UTC(2026, 11, 26) / 1000, 0.585708]]);
	assert.equal(rows[0].length, cbrRates.columns.length);
	assert.throws(() => cbrRates.parse([...files.slice(0, -1), rateFile(ids.at(-1), ['25.12.2026', '1,5'])]), /different days/);
	assert.throws(() => cbrRates.parse([files[1], files[0], ...files.slice(2)]), /expected/);
	assert.throws(() => cbrRates.parse(files.slice(1)), /files/);
});

test('projection: keeps the contiguous states on the map, and skips everywhere else', () => {
	assert.equal(project(-66.1, 18.4), null);
	assert.equal(project(144.8, 13.5), null);
	assert.equal(project(-149.9, 61.2), null);
	assert.equal(project(-157.9, 21.3), null);
	for (const [lon, lat] of [[-80.1, 25.8], [-124.6, 48.3], [-67, 44.8]]) {
		const [x, y] = project(lon, lat);
		assert.ok(x > 0 && x < 975 && y > 0 && y < 610, `${lon}, ${lat} -> ${x}, ${y}`);
	}
});

test('every county on the map has an income', async () => {
	const read = async name => JSON.parse(await readFile(path.join(DATA_DIR, name), 'utf8'));
	const map = new Set((await read('us-counties.json')).counties.map(county => county[0]));
	const known = new Set((await read('county-income.json')).rows.map(row => row[1]));
	assert.deepEqual([...map].filter(fips => !known.has(fips)), []);
	assert.deepEqual([...known].filter(fips => !map.has(fips) && !/^(02|15)/.test(fips)), []);
});

const NOW = Date.UTC(2026, 0, 10);
const day = n => Date.UTC(2026, 0, n) / 1000;
const fake = (id, extra) => ({
	id, title: id, description: '', kind: 'series', url: id, source: {}, minRows: 2, maxAgeDays: 3,
	columns: [{ name: 'time', unit: 's', description: '' }, { name: 'v', unit: 'x', description: '', range: [0, 10] }],
	parse: JSON.parse, ...extra,
});

test('buildDataset: rejects short, stale, unordered and out-of-range data', () => {
	const build = rows => () => buildDataset(fake('a'), rows, NOW);
	assert.doesNotThrow(build([[day(8), 1], [day(9), 2]]));
	assert.throws(build([[day(9), 1]]), /at least 2/);
	assert.throws(build([[day(1), 1], [day(2), 1]]), /days old/);
	assert.throws(build([[day(9), 1], [day(8), 1]]), /time order/);
	assert.throws(build([[day(8), 1], [day(9), 11]]), /outside/);
	assert.throws(build([[day(8), 1], [day(9), null]]), /not a number/);
	assert.throws(build([[day(8), 1], [day(20), 1]]), /future/);
});

test('refresh: leaves unchanged files alone, and keeps the last good file on failure', async t => {
	const dataDir = await mkdtemp(path.join(os.tmpdir(), 'refresh-'));
	t.after(() => rm(dataDir, { recursive: true }));
	const upstream = { a: [[day(8), 1], [day(9), 2]], b: [[day(8), 3], [day(9), 4]] };
	const run = now => refresh({
		sources: [fake('a'), fake('b')], dataDir, now, log() {},
		getText: async url => {
			if (!upstream[url]) throw new Error('down');
			return JSON.stringify(upstream[url]);
		},
	});
	const read = name => readFile(path.join(dataDir, name), 'utf8');
	const all = async () => Object.fromEntries(await Promise.all((await readdir(dataDir)).map(async f => [f, await read(f)])));

	assert.deepEqual(await run(NOW), { failed: [] });
	const first = await all();
	assert.deepEqual(Object.keys(first).sort(), ['a.json', 'b.json', 'index.json']);

	await run(NOW + 3_600_000);
	assert.deepEqual(await all(), first, 'a later run with the same data changes nothing');

	upstream.a = null;
	upstream.b = [[day(8), 3], [day(9), 5]];
	assert.deepEqual(await run(NOW + 7_200_000), { failed: ['a'] });
	assert.equal(await read('a.json'), first['a.json']);
	assert.notEqual(await read('b.json'), first['b.json']);
	const index = JSON.parse(await read('index.json'));
	assert.deepEqual(index.datasets.map(d => [d.id, d.updated]), [['a', '2026-01-10T00:00:00Z'], ['b', '2026-01-10T02:00:00Z']]);

	await writeFile(path.join(dataDir, 'a.json'), 'broken');
	await run(NOW);
	assert.deepEqual(JSON.parse(await read('index.json')).datasets.map(d => d.id), ['b'], 'an unusable file is not listed');
});

test('committed data files match their sources and the index', async () => {
	const index = JSON.parse(await readFile(path.join(DATA_DIR, 'index.json'), 'utf8'));
	assert.deepEqual(index.datasets.map(d => d.id), SOURCES.map(s => s.id));
	for (const [i, source] of SOURCES.entries()) {
		const text = await readFile(path.join(DATA_DIR, index.datasets[i].file), 'utf8');
		const doc = JSON.parse(text);
		checkDataset(source, doc);
		assert.equal(serialize(doc), text);
		assert.equal(index.datasets[i].updated, doc.updated);
	}
});
