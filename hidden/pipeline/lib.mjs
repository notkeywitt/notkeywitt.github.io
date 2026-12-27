// Shared pipeline code: fetching, building and checking datasets, writing files.

import { randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';

export const SCHEMA_VERSION = 1;
const MAX_FILE_BYTES = 250_000;
const MAX_DOWNLOAD_BYTES = 20_000_000;

// Waits 5, 10, 20 then 40 seconds between tries: the NOAA GML server often drops connections.
export async function fetchText(url, { attempts = 5, timeoutMs = 60_000, retryMs = 5_000 } = {}) {
	for (let attempt = 1; ; attempt++) {
		try {
			const res = await fetch(url, {
				headers: { 'User-Agent': 'static-data-refresh/1.0' },
				signal: AbortSignal.timeout(timeoutMs),
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const text = await res.text();
			if (text.length > MAX_DOWNLOAD_BYTES) throw new Error('response is unexpectedly large');
			return text;
		} catch (err) {
			if (attempt >= attempts) {
				// Node hides the network reason, such as a reset or DNS failure, in err.cause.
				const reason = err.cause?.code ?? err.cause?.message;
				throw new Error(`${url}: ${err.message}${reason ? ` (${reason})` : ''}`, { cause: err });
			}
			await new Promise(resolve => setTimeout(resolve, retryMs * 2 ** (attempt - 1)));
		}
	}
}

export function round(value, digits) {
	return Number(value.toFixed(digits));
}

export const isoSeconds = seconds => new Date(seconds * 1000).toISOString().replace('.000Z', 'Z');

// Turn a source's parsed rows into a dataset document, or throw if they look wrong.
export function buildDataset(source, rows, now) {
	if (rows.length < source.minRows) {
		throw new Error(`only ${rows.length} rows, expected at least ${source.minRows}`);
	}
	const doc = {
		schema: SCHEMA_VERSION,
		id: source.id,
		title: source.title,
		description: source.description,
		kind: source.kind,
		source: source.source,
		updated: isoSeconds(Math.floor(now / 1000)),
		coverage: { start: isoSeconds(rows[0][0]), end: isoSeconds(rows.at(-1)[0]) },
		columns: source.columns.map(({ name, unit, description, text }, i) => {
			if (text) return { name, unit, description };
			const values = rows.map(row => row[i]);
			return { name, unit, description, min: Math.min(...values), max: Math.max(...values) };
		}),
		rows,
	};
	checkDataset(source, doc);

	const newest = rows.at(-1)[0] * 1000;
	const days = (now - newest) / 86_400_000;
	if (days > source.maxAgeDays) {
		throw new Error(`newest row is ${days.toFixed(1)} days old, limit is ${source.maxAgeDays}`);
	}
	if (days < -1) throw new Error('newest row is in the future');
	return doc;
}

// Structure and value ranges. Also used on files already on disk.
export function checkDataset(source, doc) {
	if (doc?.schema !== SCHEMA_VERSION || doc.id !== source.id) throw new Error('wrong schema or id');
	if (!Array.isArray(doc.rows) || doc.rows.length === 0) throw new Error('no rows');
	if (Number.isNaN(Date.parse(doc.updated))) throw new Error('bad updated time');
	let previous = -Infinity;
	doc.rows.forEach((row, n) => {
		if (!Array.isArray(row) || row.length !== source.columns.length) {
			throw new Error(`row ${n} does not have ${source.columns.length} columns`);
		}
		row.forEach((value, i) => {
			const { name, range, text } = source.columns[i];
			if (text) {
				if (typeof value !== 'string' || !value || value.length > 200) throw new Error(`row ${n}: ${name} is not usable text`);
				return;
			}
			if (!Number.isFinite(value)) throw new Error(`row ${n}: ${name} is not a number`);
			if (range && (value < range[0] || value > range[1])) {
				throw new Error(`row ${n}: ${name} ${value} is outside ${range[0]}..${range[1]}`);
			}
		});
		if (row[0] < previous) throw new Error(`row ${n} is out of time order`);
		previous = row[0];
	});
}

// Valid JSON with one row per line, so git diffs stay small.
export function serialize(doc) {
	const { rows, ...head } = doc;
	const lines = rows.map(row => JSON.stringify(row)).join(',\n');
	const text = `${JSON.stringify(head, null, '\t').slice(0, -2)},\n\t"rows": [\n${lines}\n]}\n`;
	if (Buffer.byteLength(text) > MAX_FILE_BYTES) throw new Error(`output is over ${MAX_FILE_BYTES} bytes`);
	return text;
}

// The previous dataset, or null if it is missing or unusable.
export async function readDataset(source, file) {
	try {
		const doc = JSON.parse(await readFile(file, 'utf8'));
		checkDataset(source, doc);
		return doc;
	} catch {
		return null;
	}
}

// Replace a file in one step; returns false, untouched, if it already has this text.
export async function writeIfChanged(file, text) {
	const current = await readFile(file, 'utf8').catch(err => {
		if (err.code === 'ENOENT') return null;
		throw err;
	});
	if (current === text) return false;
	const temp = `${file}.${randomUUID()}.tmp`;
	try {
		await writeFile(temp, text);
		await rename(temp, file);
	} catch (err) {
		await unlink(temp).catch(() => {});
		throw err;
	}
	return true;
}
