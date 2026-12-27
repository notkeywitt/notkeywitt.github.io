// EPA National Priorities List: every current, deleted and proposed Superfund site.

import { round } from '../lib.mjs';

const LAYER = 'https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/Superfund_National_Priorities_List_(NPL)_Sites_with_Status_Information/FeatureServer/0';
const FIELDS = 'Site_Name,City,State,Status,Longitude,Latitude,Proposed_Date,Listing_Date,Deletion_Date';
const STATUS = { 'Deleted NPL Site': 0, 'NPL Site': 1, 'Proposed NPL Site': 2 };

function seconds(date) {
	const match = /^(\d\d?)\/(\d\d?)\/(\d{4})$/.exec(date?.trim() ?? '');
	if (!match) return null;
	return Date.UTC(match[3], match[1] - 1, match[2]) / 1000;
}

export default {
	id: 'superfund',
	title: 'Superfund sites',
	description: 'Sites on the EPA National Priorities List, plus those deleted from it after cleanup and those proposed for it. One row per site.',
	kind: 'events',
	url: `${LAYER}/query?where=1%3D1&outFields=${FIELDS}&returnGeometry=false&f=json`,
	source: {
		name: 'U.S. Environmental Protection Agency',
		url: 'https://www.epa.gov/superfund/superfund-national-priorities-list-npl',
		licence: 'U.S. government data',
		attribution: 'Superfund sites: U.S. Environmental Protection Agency',
	},
	columns: [
		{ name: 'time', unit: 's', description: 'Date listed, or date proposed if it never was, Unix seconds UTC' },
		{ name: 'deleted', unit: 's', description: 'Date deleted from the list, Unix seconds UTC; 0 if it has not been', range: [0, 1e10] },
		{ name: 'lon', unit: 'deg', description: 'Longitude, east positive', range: [-180, 180] },
		{ name: 'lat', unit: 'deg', description: 'Latitude, north positive', range: [-90, 90] },
		{ name: 'status', unit: 'code', description: '0 deleted, 1 on the list, 2 proposed', range: [0, 2] },
		{ name: 'name', unit: 'text', description: 'Site name', text: true },
		{ name: 'city', unit: 'text', description: 'City', text: true },
		{ name: 'state', unit: 'text', description: 'State or territory', text: true },
	],
	minRows: 1700,
	maxAgeDays: 1000, // additions are irregular, usually once or twice a year

	parse(text) {
		const reply = JSON.parse(text);
		if (!Array.isArray(reply?.features)) throw new Error(`no site list: ${reply?.error?.message ?? 'unexpected reply'}`);
		if (reply.exceededTransferLimit) throw new Error('the list no longer fits in one reply');
		return reply.features.map(({ attributes: a }) => {
			const status = STATUS[a.Status];
			if (status === undefined) throw new Error(`unknown status "${a.Status}"`);
			// A few early sites were cleaned up before the first final list and only have a proposal date.
			const time = seconds(status === 2 ? a.Proposed_Date : a.Listing_Date ?? (status === 0 ? a.Proposed_Date : null));
			const deleted = status === 0 ? seconds(a.Deletion_Date) : 0;
			if (time === null || deleted === null) throw new Error(`${a.Site_Name}: missing date`);
			if (!Number.isFinite(a.Longitude) || !Number.isFinite(a.Latitude)) throw new Error(`${a.Site_Name}: missing position`);
			return [time, deleted, round(a.Longitude, 3), round(a.Latitude, 3), status, a.Site_Name?.trim(), a.City?.trim() || 'unknown', a.State?.trim()];
		}).sort((a, b) => a[0] - b[0] || (a[5] < b[5] ? -1 : a[5] > b[5] ? 1 : a[2] - b[2]));
	},
};
