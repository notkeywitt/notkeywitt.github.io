// Hidden scroll overlay for the home page.
//
// Adds invisible scroll distance to the page. For the first QUIET_PAGES
// screens nothing changes; over the next FADE_PAGES screens the overlay fades
// in, and scrolling back up fades it out again. Without this script the page
// is exactly the original.
//
// The visualization plugs in as hidden/viz.js, an ES module exporting:
//   mount(container)      called once, shortly before the fade begins
// which may return an object with any of:
//   setProgress(0..1)     how far the fade has got
//   start() / stop()      the overlay became visible / fully hidden
// The overlay never takes clicks, so the page's links keep working.

const QUIET_PAGES = 10;
const FADE_PAGES = 3;
const PRELOAD_AT_PAGE = 7;
// One extra screen, because the last screenful of a page can't be scrolled past.
const TRACK_PAGES = QUIET_PAGES + FADE_PAGES + 1;

const style = document.createElement('style');
style.textContent = `
	html { scrollbar-width: none; }
	html::-webkit-scrollbar { display: none; }
	#stage { position: sticky; top: 0; display: flow-root; }
	#scroll-track { height: ${TRACK_PAGES * 100}vh; }
	#overlay {
		position: fixed;
		inset: 0;
		z-index: 10;
		overflow: hidden;
		opacity: 0;
		visibility: hidden;
		pointer-events: none;
		background: rgba(0, 0, 0, 0.7);
	}
`;
document.head.append(style);

// The banner is the only part of the page that isn't already fixed in place.
// Pin it by wrapping the flowing content in a sticky box.
const stage = document.createElement('div');
stage.id = 'stage';
const top = document.getElementById('top');
top.before(stage);
stage.append(top, document.getElementById('banner'));

const track = document.createElement('div');
track.id = 'scroll-track';
track.setAttribute('aria-hidden', 'true');

const overlay = document.createElement('div');
overlay.id = 'overlay';
overlay.setAttribute('aria-hidden', 'true');
document.body.append(track, overlay);

let viz = null;
let vizRequested = false;
let visible = false;
let progress = 0;
let queued = false;

async function loadViz() {
	vizRequested = true;
	try {
		const module = await import('./viz.js');
		viz = (await module.mount(overlay)) || {};
		viz.setProgress?.(progress);
		if (visible) viz.start?.();
	} catch (error) {
		// The overlay still fades in without a visualization.
		console.info('hidden visualization not available:', error.message);
	}
}

function update() {
	queued = false;
	// Measured from the track so mobile toolbars resizing the window don't
	// make the fade jump.
	const page = track.offsetHeight / TRACK_PAGES;
	const pages = window.scrollY / page;

	if (!vizRequested && pages >= PRELOAD_AT_PAGE) loadViz();

	const linear = Math.min(1, Math.max(0, (pages - QUIET_PAGES) / FADE_PAGES));
	const next = linear * linear * (3 - 2 * linear); // ease in and out
	if (next === progress) return;
	progress = next;

	overlay.style.opacity = progress;
	const nowVisible = progress > 0;
	if (nowVisible !== visible) {
		visible = nowVisible;
		overlay.style.visibility = visible ? 'visible' : 'hidden';
		if (visible) viz?.start?.();
		else viz?.stop?.();
	}
	viz?.setProgress?.(progress);
}

function layout() {
	// On windows too short for the banner, let it scroll into view as it always
	// did before pinning it.
	stage.style.top = `${Math.min(0, window.innerHeight - stage.offsetHeight)}px`;
	update();
}

window.addEventListener('scroll', () => {
	if (queued) return;
	queued = true;
	requestAnimationFrame(update);
}, { passive: true });
window.addEventListener('resize', layout);
layout();
