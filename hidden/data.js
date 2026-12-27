// Browser access to the datasets in hidden/data. See hidden/README.md.
//
//   loadIndex()      resolves to { schema, datasets: [{ id, title, file, ... }] }
//   loadDataset(id)  resolves to { id, columns: [{ name, unit, min, max }], rows, ... }
//
// Both reject with an Error that says what went wrong.

const SCHEMA_VERSION = 1;
const BASE = new URL('./data/', import.meta.url);

async function loadJson(file) {
	const url = new URL(file, BASE);
	let res;
	try {
		res = await fetch(url);
	} catch (err) {
		throw new Error(`Could not reach ${url.pathname}: ${err.message}`, { cause: err });
	}
	if (!res.ok) throw new Error(`Could not load ${url.pathname}: HTTP ${res.status}`);
	let doc;
	try {
		doc = await res.json();
	} catch (err) {
		throw new Error(`${url.pathname} could not be read as JSON: ${err.message}`, { cause: err });
	}
	if (doc?.schema !== SCHEMA_VERSION) {
		throw new Error(`${url.pathname} has schema ${doc?.schema}, expected ${SCHEMA_VERSION}`);
	}
	return doc;
}

export async function loadIndex() {
	const index = await loadJson('index.json');
	if (!Array.isArray(index.datasets)) throw new Error('index.json has no dataset list');
	return index;
}

export async function loadDataset(id) {
	const { datasets } = await loadIndex();
	const entry = datasets.find(dataset => dataset.id === id);
	if (!entry) {
		throw new Error(`Unknown dataset "${id}". Available: ${datasets.map(dataset => dataset.id).join(', ')}`);
	}
	const doc = await loadJson(entry.file);
	if (doc.id !== id || !Array.isArray(doc.columns) || !Array.isArray(doc.rows)) {
		throw new Error(`${entry.file} is not a valid "${id}" dataset`);
	}
	return doc;
}
