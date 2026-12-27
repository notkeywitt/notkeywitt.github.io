// Superfund sites over median household income, by county, in greyscale.
//
// Once the overlay is half faded in, the map plays from the first Superfund list
// in 1983 to today: a white dot appears when a site is listed and becomes a hollow
// ring when it is deleted from the list. Lighter areas have higher incomes,
// blurred across county lines. Nothing on screen explains this, on purpose. Loaded and driven by scroll.js.

import { loadDataset } from './data.js';
import { project } from './projection.js';

const PLAY_SECONDS = 45;
const FIRST_LIST = Date.UTC(1983, 8, 8) / 1000;
const FLASH_SECONDS = 1.4;

// Income runs smoothly from dark to light between these, and is flat beyond them.
const LOW = { income: 40_000, grey: 40 };
const HIGH = { income: 115_000, grey: 215 };
const MAP_OPACITY = 0.55; // how much of the photo the map hides
const BLUR = 5; // in map units; the whole map is 975 wide
const SITE = '#ffffff';
const INK = '#141414';

function greyFor(income) {
	const t = Math.min(1, Math.max(0, (income - LOW.income) / (HIGH.income - LOW.income)));
	return Math.round(LOW.grey + t * (HIGH.grey - LOW.grey));
}

// Blurs the greys of an image in place, leaving it opaque. Empty pixels carry no
// weight, so the sea doesn't darken the coast. Three box blurs come close to a
// Gaussian. Done by hand because Safari has no canvas blur.
function blur(image, radius) {
	const { width, height, data } = image;
	let grey = new Float32Array(width * height);
	let weight = new Float32Array(width * height);
	for (let i = 0; i < grey.length; i++) {
		weight[i] = data[i * 4 + 3] / 255;
		grey[i] = data[i * 4] * weight[i];
	}
	const pass = (from, count, length, step, stride) => {
		const to = new Float32Array(from.length);
		for (let line = 0; line < count; line++) {
			const start = line * stride;
			let sum = 0;
			for (let i = 0; i < Math.min(radius, length); i++) sum += from[start + i * step];
			for (let i = 0; i < length; i++) {
				if (i + radius < length) sum += from[start + (i + radius) * step];
				if (i - radius > 0) sum -= from[start + (i - radius - 1) * step];
				to[start + i * step] = sum;
			}
		}
		return to;
	};
	const scale = 1 / (2 * radius + 1) ** 2;
	for (let n = 0; n < 3; n++) {
		[grey, weight] = [grey, weight].map(values =>
			pass(pass(values, height, width, 1, width), width, height, width, 1).map(value => value * scale));
	}
	for (let i = 0; i < grey.length; i++) {
		const value = weight[i] > 1e-4 ? grey[i] / weight[i] : 0;
		data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = value;
		data[i * 4 + 3] = weight[i] > 1e-4 ? 255 : 0;
	}
}

async function loadMap() {
	const res = await fetch(new URL('./data/us-counties.json', import.meta.url));
	if (!res.ok) throw new Error(`county map: HTTP ${res.status}`);
	return res.json();
}

// Rings are x, y, then dx, dy steps, in units of 1/scale. Grows box to fit them.
function shape(rings, scale, box) {
	const path = new Path2D();
	for (const ring of rings) {
		let x = 0;
		let y = 0;
		for (let i = 0; i < ring.length; i += 2) {
			x += ring[i] / scale;
			y += ring[i + 1] / scale;
			if (i === 0) path.moveTo(x, y);
			else path.lineTo(x, y);
			box.left = Math.min(box.left, x);
			box.top = Math.min(box.top, y);
			box.right = Math.max(box.right, x);
			box.bottom = Math.max(box.bottom, y);
		}
		path.closePath();
	}
	return path;
}

export async function mount(container) {
	const [map, income, superfund] = await Promise.all([loadMap(), loadDataset('county-income'), loadDataset('superfund')]);

	const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
	const incomeOf = new Map(income.rows.map(([, fips, value]) => [fips, value]));
	const counties = map.counties.filter(([fips]) => incomeOf.has(fips)).map(([fips, , , rings]) => {
		const grey = greyFor(incomeOf.get(fips));
		return { path: shape(rings, map.scale, box), color: `rgb(${grey}, ${grey}, ${grey})` };
	});
	const states = map.states.map(rings => shape(rings, map.scale, box));
	const land = new Path2D();
	for (const path of states) land.addPath(path);

	const sites = [];
	for (const [listed, deleted, lon, lat, status] of superfund.rows) {
		if (status === 2) continue; // only proposed
		const at = project(lon, lat); // null outside the contiguous states
		if (at) sites.push({ x: at[0], y: at[1], listed, deleted, flash: -Infinity });
	}

	const [base, dots] = [0, 1].map(() => {
		const canvas = document.createElement('canvas');
		canvas.style.cssText = 'position: absolute; inset: 0; width: 100%; height: 100%;';
		container.append(canvas);
		return canvas.getContext('2d');
	});
	base.canvas.style.opacity = MAP_OPACITY;
	const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
	const end = Date.now() / 1000;

	let view = { k: 1, x: 0, y: 0, ratio: 1, width: 0, height: 0 };
	let running = false;
	let progress = 0;
	let clock = null; // seconds into the playback; null before it starts
	let lastFrame = 0;

	// As large as fits, so the land runs to the edges of the window.
	function layout() {
		const width = container.clientWidth;
		const height = container.clientHeight;
		const ratio = window.devicePixelRatio || 1;
		const k = Math.min(width / (box.right - box.left), height / (box.bottom - box.top));
		view = {
			k, ratio, width, height,
			x: (width - (box.left + box.right) * k) / 2,
			y: (height - (box.top + box.bottom) * k) / 2,
		};
		for (const { canvas } of [base, dots]) {
			canvas.width = Math.round(width * ratio);
			canvas.height = Math.round(height * ratio);
		}
		drawBase();
		drawSites();
	}

	function drawBase() {
		const { k, x, y, ratio, width, height } = view;
		// The shading is blurred anyway, so one pixel per map unit is plenty.
		const shading = document.createElement('canvas');
		shading.width = Math.ceil(box.right - box.left);
		shading.height = Math.ceil(box.bottom - box.top);
		const soft = shading.getContext('2d', { willReadFrequently: true });
		soft.translate(-box.left, -box.top);
		for (const { path, color } of counties) {
			soft.fillStyle = soft.strokeStyle = color;
			soft.fill(path);
			soft.stroke(path); // covers the hairline gaps between counties
		}
		const image = soft.getImageData(0, 0, shading.width, shading.height);
		blur(image, Math.round(BLUR / 2));
		soft.putImageData(image, 0, 0);

		base.setTransform(ratio, 0, 0, ratio, 0, 0);
		base.clearRect(0, 0, width, height);
		base.setTransform(k * ratio, 0, 0, k * ratio, x * ratio, y * ratio);
		base.save();
		base.clip(land); // keeps the coastline sharp
		base.imageSmoothingQuality = 'high';
		base.drawImage(shading, box.left, box.top);
		base.restore();
		base.lineJoin = 'round';
		base.strokeStyle = INK;
		base.lineWidth = 0.8 / k;
		for (const path of states) base.stroke(path);
	}

	function circle(site, radius) {
		dots.beginPath();
		dots.arc(view.x + site.x * view.k, view.y + site.y * view.k, radius, 0, Math.PI * 2);
	}

	function outline(color, width) {
		dots.strokeStyle = color;
		dots.lineWidth = width;
		dots.stroke();
	}

	function drawSites() {
		dots.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
		dots.clearRect(0, 0, view.width, view.height);
		if (clock === null) return;

		const time = FIRST_LIST + (end - FIRST_LIST) * Math.min(1, clock / PLAY_SECONDS);
		const radius = Math.min(4, Math.max(1.4, 2.6 * view.k));
		const isGone = site => site.deleted && site.deleted <= time;

		// Rings first, so sites still on the list stay on top.
		for (const site of sites) {
			if (!isGone(site)) continue;
			circle(site, radius);
			outline(INK, 3);
			outline(SITE, 1.1);
		}
		dots.fillStyle = SITE;
		for (const site of sites) {
			if (site.listed > time || isGone(site)) continue;
			circle(site, radius);
			outline(INK, 1.5);
			dots.fill();
			if (site.flash === -Infinity) site.flash = clock;
			const age = (clock - site.flash) / FLASH_SECONDS;
			if (age < 1 && !reducedMotion.matches) {
				circle(site, radius + age * 14 * Math.max(0.5, view.k));
				dots.globalAlpha = 1 - age;
				outline(SITE, 1.2);
				dots.globalAlpha = 1;
			}
		}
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

	window.addEventListener('resize', layout);
	layout();

	return {
		setProgress(value) {
			progress = value;
		},
		start() {
			clock = null;
			for (const site of sites) site.flash = -Infinity;
			running = true;
			lastFrame = performance.now();
			requestAnimationFrame(frame);
		},
		stop() {
			running = false;
		},
	};
}
