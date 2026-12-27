// Builds hidden/data/us-counties.json, the map under the Superfund view, from Census
// boundary files: node hidden/pipeline/build-map.mjs   (needs the unzip command)
//
// Boundaries rarely change, so this is run by hand and not by the daily refresh.
//
// Output: { width, height, scale, source, counties: [[fips, name, state, rings]], states: [rings] }
// Each ring is a flat list of whole numbers: x, y, then dx, dy steps, in units of 1/scale.

import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEIGHT, WIDTH, project } from '../projection.js';
import { writeIfChanged } from './lib.mjs';

const YEAR = 2024;
const SCALE = 10;
const OUT = fileURLToPath(new URL('../data/us-counties.json', import.meta.url));

async function layer(kind) {
	const name = `cb_${YEAR}_us_${kind}_20m`;
	const res = await fetch(`https://www2.census.gov/geo/tiger/GENZ${YEAR}/shp/${name}.zip`, {
		headers: { 'User-Agent': 'static-data-refresh/1.0' },
		signal: AbortSignal.timeout(60_000),
	});
	if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
	const dir = await mkdtemp(path.join(os.tmpdir(), 'map-'));
	try {
		const zip = path.join(dir, 'map.zip');
		await writeFile(zip, Buffer.from(await res.arrayBuffer()));
		const read = ext => execFileSync('unzip', ['-p', zip, `${name}.${ext}`], { maxBuffer: 1e8 });
		const records = readDbf(read('dbf'));
		const shapes = readShp(read('shp'));
		if (records.length !== shapes.length) throw new Error(`${name}: ${records.length} records, ${shapes.length} shapes`);
		return records.map((record, i) => ({ ...record, rings: shapes[i] }));
	} finally {
		await rm(dir, { recursive: true });
	}
}

function readDbf(buf) {
	const count = buf.readUInt32LE(4);
	const headerSize = buf.readUInt16LE(8);
	const recordSize = buf.readUInt16LE(10);
	const fields = [];
	let at = 1;
	for (let i = 32; buf[i] !== 0x0d; i += 32) {
		fields.push({ name: buf.toString('latin1', i, i + 11).replace(/\0.*$/, ''), at, size: buf[i + 16] });
		at += buf[i + 16];
	}
	return Array.from({ length: count }, (_, r) => {
		const start = headerSize + r * recordSize;
		return Object.fromEntries(fields.map(f => [f.name, buf.toString('utf8', start + f.at, start + f.at + f.size).trim()]));
	});
}

function readShp(buf) {
	const shapes = [];
	for (let i = 100; i < buf.length;) {
		const body = i + 8;
		if (buf.readInt32LE(body) !== 5) throw new Error('expected only polygons');
		const parts = buf.readInt32LE(body + 36);
		const points = buf.readInt32LE(body + 40);
		const starts = Array.from({ length: parts }, (_, p) => buf.readInt32LE(body + 44 + p * 4));
		const first = body + 44 + parts * 4;
		shapes.push(starts.map((start, p) => {
			const ring = [];
			for (let n = start; n < (starts[p + 1] ?? points); n++) {
				ring.push([buf.readDoubleLE(first + n * 16), buf.readDoubleLE(first + n * 16 + 8)]);
			}
			return ring;
		}));
		i = body + buf.readInt32BE(i + 4) * 2;
	}
	return shapes;
}

function encode(rings) {
	return rings.map(ring => {
		const out = [];
		let px, py;
		for (const [lon, lat] of ring) {
			const at = project(lon, lat);
			if (!at) throw new Error(`${lon}, ${lat} is off the map`);
			const x = Math.round(at[0] * SCALE);
			const y = Math.round(at[1] * SCALE);
			if (out.length === 0) out.push(x, y);
			else if (x !== px || y !== py) out.push(x - px, y - py);
			px = x;
			py = y;
		}
		return out;
	}).filter(ring => ring.length >= 6);
}

const inStates = record => Number(record.STATEFP) <= 56 && !['02', '15'].includes(record.STATEFP); // not Alaska or Hawaii
const [counties, states] = await Promise.all([layer('county'), layer('state')]);
const doc = {
	width: WIDTH,
	height: HEIGHT,
	scale: SCALE,
	source: `U.S. Census Bureau cartographic boundaries, ${YEAR}, 1:20,000,000`,
	counties: counties.filter(inStates).sort((a, b) => (a.GEOID < b.GEOID ? -1 : 1))
		.map(c => [c.GEOID, c.NAMELSAD, c.STUSPS, encode(c.rings)]),
	states: states.filter(inStates).map(s => encode(s.rings)),
};
if (doc.counties.length < 3000 || doc.states.length !== 49) throw new Error('unexpected number of counties or states');
await writeIfChanged(OUT, `${JSON.stringify(doc).replace('"counties":[', '"counties":[\n').replaceAll(']]],["', ']]],\n["')}\n`);
console.log(`${doc.counties.length} counties, ${doc.states.length} states`);
