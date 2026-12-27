// Refresh every dataset: node hidden/pipeline/refresh.mjs
//
// A source that fails keeps its last good file; the rest still refresh, and the
// exit code is 1.

import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA_VERSION, buildDataset, fetchText, readDataset, serialize, writeIfChanged } from './lib.mjs';
import superfund from './sources/superfund.mjs';
import countyIncome from './sources/county-income.mjs';
import cbrRates from './sources/cbr-rates.mjs';
import earthquakes from './sources/earthquakes.mjs';
import solarWind from './sources/solar-wind.mjs';
import co2 from './sources/co2.mjs';

export const SOURCES = [superfund, countyIncome, cbrRates, earthquakes, solarWind, co2];
export const DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));

export async function refresh({
	sources = SOURCES,
	dataDir = DATA_DIR,
	getText = fetchText,
	now = Date.now(),
	log = console.log,
} = {}) {
	await mkdir(dataDir, { recursive: true });
	const failed = [];
	const datasets = [];

	for (const source of sources) {
		const name = `${source.id}.json`;
		const file = path.join(dataDir, name);
		const previous = await readDataset(source, file);
		let current = previous;
		try {
			const next = buildDataset(source, source.parse(await getSource(source, getText, now)), now);
			// "updated" is when the content last changed, so it can't cause a change itself.
			if (previous && serialize({ ...next, updated: previous.updated }) === serialize(previous)) {
				log(`${source.id}: unchanged`);
			} else {
				await writeIfChanged(file, serialize(next));
				current = next;
				log(`${source.id}: updated, ${next.rows.length} rows`);
			}
		} catch (err) {
			failed.push(source.id);
			log(`${source.id}: FAILED, ${previous ? 'keeping the last good file' : 'no usable earlier file'}: ${err.message}`);
		}
		if (current) datasets.push(indexEntry(current, name));
	}

	const index = { schema: SCHEMA_VERSION, datasets };
	await writeIfChanged(path.join(dataDir, 'index.json'), `${JSON.stringify(index, null, '\t')}\n`);
	return { failed };
}

// Most sources are one file. One with urls(now) is several, handed to parse as a list.
async function getSource(source, getText, now) {
	if (!source.urls) return getText(source.url);
	const texts = [];
	for (const url of source.urls(now)) texts.push(await getText(url)); // one at a time, to be polite
	return texts;
}

function indexEntry(doc, file) {
	return {
		id: doc.id,
		title: doc.title,
		file,
		kind: doc.kind,
		units: Object.fromEntries(doc.columns.map(column => [column.name, column.unit])),
		source: doc.source,
		updated: doc.updated,
		coverage: doc.coverage,
		rows: doc.rows.length,
	};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
	const { failed } = await refresh();
	if (failed.length) process.exitCode = 1;
}
