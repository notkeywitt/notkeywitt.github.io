// Hidden scroll scenes for the home page.
//
// Adds invisible scroll distance to the page. For the first QUIET_PAGES screens
// nothing changes. Then each scene fades in over FADE_PAGES screens, holds for
// HOLD_PAGES, and fades into the next one; scrolling back up reverses it. Without
// this script the page is exactly the original.
//
// Each scene is an ES module exporting mount(container), called once, shortly
// before the scene is needed. It may return an object with any of:
//   setProgress(0..1)     how far the scene has faded in
//   setDepth(screens)     screens scrolled since the scene began to fade in
//   start() / stop()      the scene became visible / fully hidden
// Scenes never take clicks, so the page's links keep working.

const QUIET_PAGES = 10;
const FADE_PAGES = 3;
const HOLD_PAGES = 10;
const PRELOAD_PAGES = 3;
const SCENES = ['./viz.js', './sky.js', './rates.js'].map((module, i) => ({
	module,
	from: QUIET_PAGES + i * (FADE_PAGES + HOLD_PAGES),
	parts: null,
	requested: false,
	visible: false,
	progress: 0,
	opacity: 0,
}));
const LAST_PAGE = SCENES.at(-1).from + FADE_PAGES + 1;
// One extra screen, because the last screenful of a page can't be scrolled past.
const TRACK_PAGES = LAST_PAGE + 1;

const style = document.createElement('style');
style.textContent = `
	html { scrollbar-width: none; }
	html::-webkit-scrollbar { display: none; }
	#stage { position: sticky; top: 0; display: flow-root; }
	#scroll-track { height: ${TRACK_PAGES * 100}vh; }
	#overlay {
		position: fixed;
		inset: 0;
		z-index: -1; /* above the photo, below the links */
		overflow: hidden;
		opacity: 0;
		visibility: hidden;
		pointer-events: none;
		background: rgba(0, 0, 0, 0.45);
	}
	#overlay > div { position: absolute; inset: 0; visibility: hidden; }
`;
document.head.append(style);

// The banner is the only part of the page that isn't already fixed in place.
// Pin it by wrapping the flowing content in a sticky box.
const stage = document.createElement('div');
stage.id = 'stage';
const top = document.getElementById('top');
top.before(stage);
const banner = document.getElementById('banner');
stage.append(top, banner);

const track = document.createElement('div');
track.id = 'scroll-track';
track.setAttribute('aria-hidden', 'true');

const overlay = document.createElement('div');
overlay.id = 'overlay';
overlay.setAttribute('aria-hidden', 'true');
document.body.append(track, overlay);

for (const scene of SCENES) {
	scene.layer = document.createElement('div');
	overlay.append(scene.layer);
}

let shown = 0;
let queued = false;

const clamp = value => Math.min(1, Math.max(0, value));
const ease = value => value * value * (3 - 2 * value);

async function load(scene) {
	scene.requested = true;
	try {
		const module = await import(scene.module);
		scene.parts = (await module.mount(scene.layer)) || {};
		if (scene.visible) scene.parts.start?.();
		update();
	} catch (error) {
		// The other scenes still work without this one.
		console.info(`hidden scene ${scene.module} not available:`, error.message);
	}
}

function updateScene(scene, next, pages) {
	if (!scene.requested && pages >= scene.from - PRELOAD_PAGES) load(scene);

	scene.progress = ease(clamp((pages - scene.from) / FADE_PAGES));
	const leaving = next ? ease(clamp((pages - next.from) / FADE_PAGES)) : 0;
	const opacity = scene.progress * (1 - leaving);
	if (opacity !== scene.opacity) {
		scene.opacity = opacity;
		scene.layer.style.opacity = opacity;
	}
	const visible = opacity > 0;
	if (visible !== scene.visible) {
		scene.visible = visible;
		scene.layer.style.visibility = visible ? 'visible' : 'hidden';
		if (visible) scene.parts?.start?.();
		else scene.parts?.stop?.();
	}
	if (visible) {
		scene.parts?.setProgress?.(scene.progress);
		scene.parts?.setDepth?.(pages - scene.from);
	}
}

function update() {
	queued = false;
	// Measured from the track so mobile toolbars resizing the window don't
	// make the fade jump.
	const pages = window.scrollY / (track.offsetHeight / TRACK_PAGES);
	SCENES.forEach((scene, i) => updateScene(scene, SCENES[i + 1], pages));

	// The dimmed backdrop comes in with the first scene and stays. The banner makes way for it.
	const { progress } = SCENES[0];
	if (progress === shown) return;
	shown = progress;
	overlay.style.opacity = progress;
	overlay.style.visibility = progress > 0 ? 'visible' : 'hidden';
	banner.style.opacity = progress > 0 ? 1 - progress : '';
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
