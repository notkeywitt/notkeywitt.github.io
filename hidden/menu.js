// Hidden list of pages. Drag the k onto the "work  email" menu and it drops open;
// tap anywhere else, press escape, or drag the k over again to put it away.
// Add a page here and it shows up.

const PAGES = [
	['home', 'index.html'],
	['work', 'work.html'],
	['this old house', 'this-old-house/'],
	['reader', 'reader/'],
	['eyes', 'eyes/'],
];

const icon = document.querySelector('.whiteIcon > img, .icon > img');
const nav = document.querySelector('.nav .work');
const links = [...nav.querySelectorAll('a')];
const dark = links[0].classList.contains('darkBkg');

const style = document.createElement('style');
style.textContent = `
	.nav img { touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; transition: transform 0.35s ease-out; }
	.nav img.held { cursor: grabbing; transition: none; }
	#pages {
		position: absolute;
		padding: 8px 0;
		font-size: max(18px, 1.6vw);
		word-spacing: normal;
		white-space: nowrap;
		background: ${dark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(255, 255, 255, 0.92)'};
		-webkit-backdrop-filter: blur(14px);
		backdrop-filter: blur(14px);
		opacity: 0;
		visibility: hidden;
		transform: translateY(-8px);
		transition: opacity 0.3s, transform 0.3s, visibility 0.3s;
	}
	#pages.open { opacity: 1; visibility: visible; transform: none; }
	#pages a { display: block; padding: 9px 18px; }
	@media (prefers-reduced-motion: reduce) { .nav img, #pages { transition: none; } }
`;
document.head.append(style);

const menu = document.createElement('div');
menu.id = 'pages';
for (const [name, path] of PAGES) {
	const a = document.createElement('a');
	a.textContent = name;
	a.href = new URL(`../${path}`, import.meta.url).href;
	a.className = links[0].className;
	menu.append(a);
}
nav.append(menu);

const isOpen = () => menu.classList.contains('open');

// The menu's words, not the much larger box around them.
function target() {
	const boxes = links.map(a => a.getBoundingClientRect());
	return {
		left: Math.min(...boxes.map(b => b.left)),
		right: Math.max(...boxes.map(b => b.right)),
		top: Math.min(...boxes.map(b => b.top)),
		bottom: Math.max(...boxes.map(b => b.bottom)),
	};
}

function toggle(open) {
	if (open) {
		const words = target(), bar = nav.closest('.nav').getBoundingClientRect();
		menu.style.left = `${Math.max(0, words.left - 18) - bar.left}px`;
		menu.style.top = `${words.bottom + 8 - bar.top}px`;
	}
	menu.classList.toggle('open', open);
}

let drag = null;
icon.addEventListener('dragstart', event => event.preventDefault());
icon.addEventListener('pointerdown', event => {
	if (drag || event.button) return;
	drag = { id: event.pointerId, x: event.clientX, y: event.clientY, done: false };
	icon.setPointerCapture(event.pointerId);
	icon.classList.add('held');
});
icon.addEventListener('pointermove', event => {
	if (event.pointerId !== drag?.id) return;
	icon.style.transform = `translate(${event.clientX - drag.x}px, ${event.clientY - drag.y}px)`;
	if (drag.done) return;
	const k = icon.getBoundingClientRect(), words = target();
	if (k.left < words.right && k.right > words.left && k.top < words.bottom && k.bottom > words.top) {
		drag.done = true;
		toggle(!isOpen());
	}
});
// Fires after a release and after the browser takes the pointer away.
icon.addEventListener('lostpointercapture', () => {
	drag = null;
	icon.classList.remove('held');
	icon.style.transform = '';
});

document.addEventListener('pointerdown', event => {
	if (!menu.contains(event.target) && event.target !== icon) toggle(false);
});
document.addEventListener('keydown', event => { if (event.key === 'Escape') toggle(false); });
window.addEventListener('resize', () => { if (isOpen()) toggle(true); });
