// A year of Bank of Russia exchange rates, drawn as wires over the photo.
//
// Every currency starts from one point at the left edge, a year ago. A wire rises
// as its currency gains against the rouble and falls as it loses. Nothing on screen
// explains this, on purpose. Driven by scroll.js.

import { loadDataset } from './data.js';

const PLAY_SECONDS = 30;
const MARGIN = 0.16; // share of the height kept clear above and below

export async function mount(container) {
	const { rows } = await loadDataset('cbr-rates');
	const start = rows[0][0];
	const span = rows.at(-1)[0] - start;
	// Logs, so doubling and halving are the same distance from the start.
	const wires = rows[0].slice(1).map((first, i) =>
		rows.map(row => [(row[0] - start) / span, Math.log(row[i + 1] / first)]));
	const levels = wires.flat().map(([, level]) => level);
	const low = Math.min(...levels);
	const high = Math.max(...levels);

	const canvas = document.createElement('canvas');
	canvas.style.cssText = 'position: absolute; inset: 0; width: 100%; height: 100%;';
	container.append(canvas);
	const c = canvas.getContext('2d');
	const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

	let width = 0;
	let height = 0;
	let running = false;
	let progress = 0;
	let clock = 0;
	let lastFrame = 0;

	function layout() {
		const ratio = window.devicePixelRatio || 1;
		width = container.clientWidth;
		height = container.clientHeight;
		canvas.width = Math.round(width * ratio);
		canvas.height = Math.round(height * ratio);
		c.setTransform(ratio, 0, 0, ratio, 0, 0);
		c.lineJoin = 'round';
		draw();
	}

	function draw() {
		c.clearRect(0, 0, width, height);
		const reach = Math.min(1, clock / PLAY_SECONDS);
		const y = level => height * (MARGIN + (1 - 2 * MARGIN) * (high - level) / (high - low));
		const ends = [];
		for (const wire of wires) {
			c.beginPath();
			let [px, py] = wire[0];
			c.moveTo(0, y(py));
			for (const [x, level] of wire) {
				if (x > reach) {
					// Part of the way to the next day, so the wire grows smoothly.
					py += (level - py) * (reach - px) / (x - px);
					px = reach;
					c.lineTo(px * width, y(py));
					break;
				}
				c.lineTo(x * width, y(level));
				[px, py] = [x, level];
			}
			c.strokeStyle = 'rgba(20, 20, 20, 0.6)';
			c.lineWidth = 3.5;
			c.stroke();
			c.strokeStyle = 'rgba(255, 255, 255, 0.8)';
			c.lineWidth = 1.2;
			c.stroke();
			ends.push([px * width, y(py)]);
		}
		// The newest day keeps pulsing.
		const pulse = (clock * 0.5) % 1;
		for (const [ex, ey] of ends) {
			const x = Math.min(ex, width - 4);
			c.beginPath();
			c.arc(x, ey, 2.5, 0, Math.PI * 2);
			c.fillStyle = '#ffffff';
			c.fill();
			if (reducedMotion.matches) continue;
			c.beginPath();
			c.arc(x, ey, 2.5 + pulse * 12, 0, Math.PI * 2);
			c.strokeStyle = `rgba(255, 255, 255, ${0.6 * (1 - pulse)})`;
			c.lineWidth = 1;
			c.stroke();
		}
	}

	function frame(now) {
		if (!running) return;
		if (progress >= 0.5) clock += Math.min(0.1, Math.max(0, now - lastFrame) / 1000);
		lastFrame = now;
		draw();
		requestAnimationFrame(frame);
	}

	window.addEventListener('resize', layout);
	layout();

	return {
		setProgress(value) {
			progress = value;
		},
		start() {
			clock = 0;
			if (reducedMotion.matches) {
				clock = PLAY_SECONDS;
				return draw();
			}
			running = true;
			lastFrame = performance.now();
			requestAnimationFrame(frame);
		},
		stop() {
			running = false;
		},
	};
}
