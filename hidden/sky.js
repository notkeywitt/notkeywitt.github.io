// Moving antenna static that resolves into the cosmic microwave background.
//
// A little of the static on an old analogue TV really was this radiation. The
// static is generated here; the sky under it is the measured Planck map (see
// README.md), which turns slowly, seen from the inside. Driven by scroll.js.

const RESOLVE_FROM = 3.5; // screens into the scene where the sky starts to emerge
const RESOLVE_TO = 9;
const OPACITY = 0.88;
const DEGREES_PER_SECOND = 1.2;
const STATIC_FPS = 24;

const VERTEX = `
	attribute vec2 corner;
	void main() { gl_Position = vec4(corner, 0.0, 1.0); }
`;
const FRAGMENT = `
	precision highp float;
	uniform sampler2D sky;
	uniform vec2 size;      // drawing buffer, in pixels
	uniform float grain;    // width of one speck of static, in pixels
	uniform float seed;
	uniform float turn;     // radians
	uniform float time;     // seconds
	uniform float resolved; // 0 static, 1 sky
	const float PI = 3.14159265;

	float hash(vec2 p) {
		vec3 q = fract(vec3(p.xyx) * 0.1031);
		q += dot(q, q.yzx + 33.33);
		return fract((q.x + q.y) * q.z);
	}

	float skyAt(vec2 view) {
		// Look out at 45 degrees from the plane of the Milky Way, whose glare
		// leaves marks in the map, while turning around the galactic pole.
		vec3 ray = normalize(vec3(view, 1.0));
		float s = 0.70710678;
		vec3 d = vec3(ray.x, s * ray.y + s * ray.z, s * ray.z - s * ray.y);
		float lon = atan(d.x, d.z) + turn;
		float lat = asin(clamp(d.y, -1.0, 1.0));
		return texture2D(sky, vec2(0.5 + lon / (2.0 * PI), 0.5 - lat / PI)).r;
	}

	void main() {
		vec2 view = (gl_FragCoord.xy - 0.5 * size) / max(size.x, size.y) * 1.3;
		float speck = hash(floor(gl_FragCoord.xy / grain) + seed);

		// A small spread of samples hides the map's own pixels.
		float e = 0.004;
		float warmth = 0.2 * (skyAt(view) + skyAt(view + vec2(e, 0.0)) + skyAt(view - vec2(e, 0.0))
			+ skyAt(view + vec2(0.0, e)) + skyAt(view - vec2(0.0, e)));
		warmth = clamp((warmth - 0.5) * 1.6 + 0.4, 0.0, 1.0);
		warmth += 0.05 * sin(time * 0.8 + warmth * 9.0); // shimmer
		float level = mix(speck, warmth + 0.1 * (speck - 0.5), resolved);
		gl_FragColor = vec4(vec3(0.03 + 0.6 * clamp(level, 0.0, 1.0)), 1.0);
	}
`;

function compile(gl) {
	const program = gl.createProgram();
	for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
		const shader = gl.createShader(type);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		gl.attachShader(program, shader);
	}
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		throw new Error(`sky shader: ${gl.getProgramInfoLog(program) || 'did not compile'}`);
	}
	return program;
}

export async function mount(container) {
	const canvas = document.createElement('canvas');
	canvas.style.cssText = `position: absolute; inset: 0; width: 100%; height: 100%; opacity: ${OPACITY};`;
	const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
	if (!gl) throw new Error('no WebGL');

	const image = new Image();
	image.src = new URL('./data/planck-cmb.jpg', import.meta.url);
	await image.decode();

	let at;
	function setUp() {
		const program = compile(gl);
		gl.useProgram(program);
		gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
		const corner = gl.getAttribLocation(program, 'corner');
		gl.enableVertexAttribArray(corner);
		gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
		gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, image);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
		at = Object.fromEntries(['size', 'grain', 'seed', 'turn', 'time', 'resolved'].map(name => [name, gl.getUniformLocation(program, name)]));
	}
	setUp();
	container.append(canvas);

	const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
	let running = false;
	let resolved = 0;
	let clock = 0;
	let lastFrame = 0;

	function layout() {
		// Static and soft blobs don't need more than this, and it keeps phones cool.
		const ratio = Math.min(1.5, window.devicePixelRatio || 1);
		canvas.width = Math.round(container.clientWidth * ratio);
		canvas.height = Math.round(container.clientHeight * ratio);
		gl.viewport(0, 0, canvas.width, canvas.height);
		gl.uniform2f(at.size, canvas.width, canvas.height);
		gl.uniform1f(at.grain, Math.max(1, Math.round(2 * ratio)));
		draw();
	}

	function draw() {
		gl.uniform1f(at.seed, (Math.floor(clock * STATIC_FPS) * 17.31) % 1000);
		gl.uniform1f(at.turn, (clock * DEGREES_PER_SECOND * Math.PI / 180) % (2 * Math.PI));
		gl.uniform1f(at.time, clock % 1000);
		gl.uniform1f(at.resolved, resolved);
		gl.drawArrays(gl.TRIANGLES, 0, 3);
	}

	function frame(now) {
		if (!running) return;
		clock += Math.min(0.1, Math.max(0, now - lastFrame) / 1000);
		lastFrame = now;
		draw();
		requestAnimationFrame(frame);
	}

	canvas.addEventListener('webglcontextlost', event => event.preventDefault());
	canvas.addEventListener('webglcontextrestored', () => { setUp(); layout(); });
	window.addEventListener('resize', layout);
	layout();

	return {
		setDepth(screens) {
			const t = Math.min(1, Math.max(0, (screens - RESOLVE_FROM) / (RESOLVE_TO - RESOLVE_FROM)));
			resolved = t * t * (3 - 2 * t);
			if (!running) draw();
		},
		start() {
			if (reducedMotion.matches || running) return; // a still image; scrolling redraws it
			running = true;
			lastFrame = performance.now();
			requestAnimationFrame(frame);
		},
		stop() {
			running = false;
		},
	};
}
