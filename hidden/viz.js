// Superfund sites over median household income, by county.
//
// Once the overlay is half faded in, the map plays from the first Superfund list
// in 1983 to today: a dot appears when a site is listed and becomes a hollow ring
// when it is deleted from the list. Loaded and driven by scroll.js.

import { loadDataset } from './data.js';
import { project } from './projection.js';

const PLAY_SECONDS = 45;
const FIRST_LIST = Date.UTC(1983, 8, 8) / 1000;
const FLASH_SECONDS = 1.4;
const HIT_RADIUS = 12;

// One blue ramp, darkest for the lowest income.
const STEPS = [
	{ below: 50_000, color: '#1757ac', label: '< $50k' },
	{ below: 60_000, color: '#2370cd', label: '$50k' },
	{ below: 70_000, color: '#338ced', label: '$60k' },
	{ below: 85_000, color: '#6aabf1', label: '$70k' },
	{ below: 110_000, color: '#9dc8f7', label: '$85k' },
	{ below: Infinity, color: '#cce3fd', label: '$110k+' },
];
const NO_DATA = '#383838';
const SITE = '#e76624';
const INK = '#141414';

const CSS = `
	.sf { position: absolute; inset: 0; color: #efefef; text-align: left;
		font: 400 13px/1.45 Arial, Helvetica, sans-serif; }
	.sf canvas { position: absolute; }
	.sf-head, .sf-foot { position: absolute; }
	.sf-head.beside { width: 180px; }
	.sf-year { font-size: 34px; line-height: 1.1; font-weight: 700; font-variant-numeric: tabular-nums; }
	.sf-dim { color: #b4b4b4; }
	.sf-foot { display: flex; flex-wrap: wrap; gap: 6px 28px; align-items: flex-end; }
	.sf-scale { display: flex; }
	.sf-scale span { width: 52px; font-size: 11px; color: #b4b4b4; white-space: nowrap; }
	.sf-scale i { display: block; height: 8px; margin-right: 2px; }
	.sf-key { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px;
		box-sizing: border-box; background: ${SITE}; }
	.sf-key.gone { background: none; border: 1.5px solid ${SITE}; }
	.sf-source { flex-basis: 100%; font-size: 10px; color: #9c9c9c; }
	.sf-tip { position: absolute; max-width: 240px; padding: 8px 10px; background: #141414f2;
		border: 1px solid #4a4a4a; border-radius: 4px; visibility: hidden; }
	.sf-tip b { display: block; }
	@media (max-width: 700px) {
		.sf { font-size: 12px; }
		.sf-year { font-size: 26px; }
		.sf-foot { gap: 6px 16px; }
	}
`;

function element(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text) node.textContent = text;
	return node;
}

const dollars = value => `$${value.toLocaleString('en-US')}`;
const date = seconds => new Date(seconds * 1000).toLocaleDateString('en-US', { year: 'numeric', month: 'short', timeZone: 'UTC' });

async function loadMap() {
	const res = await fetch(new URL('./data/us-counties.json', import.meta.url));
	if (!res.ok) throw new Error(`county map: HTTP ${res.status}`);
	return res.json();
}

// Rings are x, y, then dx, dy steps, in units of 1/scale.
function shape(rings, scale) {
	const path = new Path2D();
	const box = [Infinity, Infinity, -Infinity, -Infinity];
	for (const ring of rings) {
		let x = 0;
		let y = 0;
		for (let i = 0; i < ring.length; i += 2) {
			x += ring[i] / scale;
			y += ring[i + 1] / scale;
			if (i === 0) path.moveTo(x, y);
			else path.lineTo(x, y);
			box[0] = Math.min(box[0], x);
			box[1] = Math.min(box[1], y);
			box[2] = Math.max(box[2], x);
			box[3] = Math.max(box[3], y);
		}
		path.closePath();
	}
	return { path, box };
}

export async function mount(container) {
	const [map, income, superfund] = await Promise.all([loadMap(), loadDataset('county-income'), loadDataset('superfund')]);

	const incomeOf = new Map(income.rows.map(([, fips, value]) => [fips, value]));
	const counties = map.counties.map(([fips, name, state, rings]) => ({
		...shape(rings, map.scale), name: `${name}, ${state}`, income: incomeOf.get(fips),
	}));
	const states = map.states.map(rings => shape(rings, map.scale).path);

	const sites = [];
	let offMap = 0;
	for (const [listed, deleted, lon, lat, status, name, city, state] of superfund.rows) {
		if (status === 2) continue; // only proposed
		const at = project(lon, lat);
		if (at) sites.push({ x: at[0], y: at[1], listed, deleted, name, place: `${city}, ${state}`, flash: -Infinity });
		else offMap++;
	}

	const style = element('style');
	style.textContent = CSS;
	const root = element('div', 'sf');
	const base = element('canvas');
	const dots = element('canvas');
	const head = element('div', 'sf-head');
	const year = element('div', 'sf-year');
	const count = element('div', 'sf-dim');
	head.append(year, element('div', '', 'Superfund sites and median household income'), count);

	const foot = element('div', 'sf-foot');
	const scale = element('div');
	const swatches = element('div', 'sf-scale');
	for (const { color, label } of STEPS) {
		const step = element('span');
		const bar = element('i');
		bar.style.background = color;
		step.append(bar, label);
		swatches.append(step);
	}
	scale.append(element('div', 'sf-dim', 'median household income, by county'), swatches);
	const key = element('div', 'sf-dim');
	for (const [className, label] of [['sf-key', 'on the Superfund list'], ['sf-key gone', 'taken off the list']]) {
		const row = element('div');
		row.append(element('span', className), label);
		key.append(row);
	}
	foot.append(scale, key, element('div', 'sf-source',
		`${superfund.source.attribution}. ${income.source.attribution}. Income is ${new Date(income.rows[0][0] * 1000).getUTCFullYear()} throughout. ${offMap} sites in U.S. territories not shown.`));
	const tip = element('div', 'sf-tip');
	root.append(base, dots, head, foot, tip);
	container.append(style, root);

	const banner = document.getElementById('banner');
	const nav = document.querySelector('.nav');
	const floor = document.getElementById('floor');
	const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
	const end = Date.now() / 1000;
	const baseContext = base.getContext('2d');
	const context = dots.getContext('2d');

	let view = { k: 1, left: 0, top: 0, ratio: 1 };
	let running = false;
	let progress = 0;
	let clock = null; // seconds into the playback; null before it starts
	let lastFrame = 0;
	let hovered = null;

	function layout() {
		const width = window.innerWidth;
		const height = window.innerHeight;
		const margin = Math.max(12, width * 0.05);
		const top = nav.getBoundingClientRect().bottom;
		const bottom = floor.getBoundingClientRect().top - 12;

		foot.style.left = head.style.left = `${margin}px`;
		foot.style.right = `${margin}px`;
		head.style.top = `${top}px`;
		foot.style.bottom = `${height - bottom}px`;

		const mapBottom = bottom - foot.offsetHeight - 12;
		const fit = from => Math.max(0.1, Math.min((width - 2 * margin) / map.width, (mapBottom - from) / map.height));
		// The heading sits beside the map if there is room, and above it if not.
		head.classList.add('beside');
		const beside = (width - map.width * fit(top)) / 2 > margin + head.offsetWidth;
		head.classList.toggle('beside', beside);
		const mapTop = beside ? top : top + head.offsetHeight + 8;
		const k = fit(mapTop);
		const ratio = window.devicePixelRatio || 1;
		view = {
			k, ratio,
			left: (width - map.width * k) / 2,
			top: mapTop + (mapBottom - mapTop - map.height * k) / 2,
		};
		for (const canvas of [base, dots]) {
			canvas.width = Math.round(map.width * k * ratio);
			canvas.height = Math.round(map.height * k * ratio);
			canvas.style.width = `${map.width * k}px`;
			canvas.style.height = `${map.height * k}px`;
			canvas.style.left = `${view.left}px`;
			canvas.style.top = `${view.top}px`;
		}
		drawBase();
		drawSites();
	}

	function drawBase() {
		const c = baseContext;
		c.setTransform(view.k * view.ratio, 0, 0, view.k * view.ratio, 0, 0);
		c.lineJoin = 'round';
		c.strokeStyle = INK;
		c.lineWidth = 0.35 / view.k;
		for (const county of counties) {
			c.fillStyle = county.income === undefined ? NO_DATA : STEPS.find(step => county.income < step.below).color;
			c.fill(county.path);
			c.stroke(county.path);
		}
		c.lineWidth = 1.2 / view.k;
		for (const path of states) c.stroke(path);
	}

	const timeAt = seconds => FIRST_LIST + (end - FIRST_LIST) * Math.min(1, seconds / PLAY_SECONDS);

	function drawSites() {
		const c = context;
		const time = clock === null ? 0 : timeAt(clock);
		const radius = Math.min(4, Math.max(1.6, 3 * view.k));
		c.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
		c.clearRect(0, 0, map.width * view.k, map.height * view.k);

		let active = 0;
		const draw = (site, gone) => {
			const x = site.x * view.k;
			const y = site.y * view.k;
			c.beginPath();
			c.arc(x, y, radius, 0, Math.PI * 2);
			if (gone) {
				c.strokeStyle = INK;
				c.lineWidth = 3;
				c.stroke();
				c.strokeStyle = SITE;
				c.lineWidth = 1.3;
				c.stroke();
			} else {
				c.fillStyle = SITE;
				c.strokeStyle = INK;
				c.lineWidth = 1.5;
				c.stroke();
				c.fill();
			}
		};
		// Rings first, so sites still on the list stay on top.
		for (const site of sites) if (site.deleted && site.deleted <= time) draw(site, true);
		for (const site of sites) {
			if (site.listed > time || (site.deleted && site.deleted <= time)) continue;
			active++;
			draw(site, false);
			if (site.flash === -Infinity) site.flash = clock;
			const age = (clock - site.flash) / FLASH_SECONDS;
			if (age < 1 && !reducedMotion.matches) {
				c.beginPath();
				c.arc(site.x * view.k, site.y * view.k, radius + age * 14 * Math.max(0.5, view.k), 0, Math.PI * 2);
				c.strokeStyle = SITE;
				c.globalAlpha = 1 - age;
				c.lineWidth = 1.2;
				c.stroke();
				c.globalAlpha = 1;
			}
		}
		if (hovered) {
			c.beginPath();
			c.arc(hovered.x * view.k, hovered.y * view.k, radius + 3, 0, Math.PI * 2);
			c.strokeStyle = '#ffffff';
			c.lineWidth = 2;
			c.stroke();
		}

		year.textContent = new Date((time || FIRST_LIST) * 1000).getUTCFullYear();
		count.textContent = `${active.toLocaleString('en-US')} on the list`;
	}

	function frame(now) {
		if (!running) return;
		const elapsed = Math.min(0.1, (now - lastFrame) / 1000);
		lastFrame = now;
		if (clock === null) {
			if (progress >= 0.5) clock = reducedMotion.matches ? PLAY_SECONDS + FLASH_SECONDS : 0;
		} else {
			clock += elapsed;
		}
		drawSites();
		// Once playback and the last flashes are over there is nothing left to animate.
		if (clock !== null && clock > PLAY_SECONDS + FLASH_SECONDS) running = false;
		else requestAnimationFrame(frame);
	}

	function hideTip() {
		tip.style.visibility = 'hidden';
		if (!hovered) return;
		hovered = null;
		if (!running) drawSites();
	}

	function point(event) {
		if (progress < 0.5 || clock === null || event.target.closest?.('a')) return hideTip();
		const x = (event.clientX - view.left) / view.k;
		const y = (event.clientY - view.top) / view.k;
		const time = timeAt(clock);

		let site = null;
		let nearest = HIT_RADIUS / view.k;
		for (const candidate of sites) {
			if (candidate.listed > time) continue;
			const distance = Math.hypot(candidate.x - x, candidate.y - y);
			if (distance < nearest) [site, nearest] = [candidate, distance];
		}
		// A site's own county, not the one under the pointer.
		const [cx, cy] = site ? [site.x, site.y] : [x, y];
		context.setTransform(1, 0, 0, 1, 0, 0); // paths are tested in map units
		const county = counties.find(({ path, box }) =>
			cx >= box[0] && cx <= box[2] && cy >= box[1] && cy <= box[3] && context.isPointInPath(path, cx, cy));
		if (!site && !county) return hideTip();

		tip.replaceChildren();
		if (site) {
			tip.append(element('b', '', site.name), element('div', '', site.place));
			const gone = site.deleted && site.deleted <= time;
			tip.append(element('div', 'sf-dim', gone ? `Taken off the list ${date(site.deleted)}` : `Listed ${date(site.listed)}`));
		}
		if (county) {
			const amount = county.income === undefined ? 'no estimate' : dollars(county.income);
			tip.append(element(site ? 'div' : 'b', site ? 'sf-dim' : '', county.name), element('div', site ? 'sf-dim' : '', `Median income ${amount}`));
		}
		tip.style.left = `${Math.max(8, Math.min(event.clientX + 14, window.innerWidth - tip.offsetWidth - 8))}px`;
		const below = event.clientY + 14;
		tip.style.top = `${below + tip.offsetHeight > window.innerHeight - 8 ? Math.max(8, event.clientY - tip.offsetHeight - 14) : below}px`;
		tip.style.visibility = 'visible';
		if (hovered !== site) {
			hovered = site;
			if (!running) drawSites();
		}
	}

	window.addEventListener('resize', layout);
	window.addEventListener('pointermove', point, { passive: true });
	window.addEventListener('pointerdown', point, { passive: true });
	document.documentElement.addEventListener('pointerleave', hideTip);
	layout();

	return {
		setProgress(value) {
			progress = value;
			banner.style.opacity = value ? 1 - value : ''; // clears the middle of the page for the map
			if (value < 0.5) hideTip();
		},
		start() {
			clock = null;
			for (const site of sites) site.flash = -Infinity;
			layout();
			running = true;
			lastFrame = performance.now();
			requestAnimationFrame(frame);
		},
		stop() {
			running = false;
			hideTip();
		},
	};
}
