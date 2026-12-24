// Draws songs as dots in a 3D cube or on a 2D chart, on a canvas. Positions are
// already scaled to -1..1 on each axis.

// Cluster colors, in the order they are given out. The first three stay distinct on
// this background for colorblind viewers too (checked with the palette validator).
// Each later one is the color furthest from those before it, but past three some
// pairs get close, so the plot also labels each colored cluster with its number.
export const HIGHLIGHT_COLORS = ['#338ced', '#e76624', '#00a888', '#e24d8b', '#0aac23', '#9887ef', '#d28e05', '#eb6263'];
const SURFACE = '#202020';
const OTHER_SONGS = '#5c5c5c';
const GRID = '#303030';
const AXIS = '#474747';
const INK = '#efefef';
const MUTED = '#9c9c9c';
const HOVER_RADIUS = 10;
const START = { yaw: -0.65, pitch: 0.4 };

const CUBE_EDGES = [
    [[-1, -1, -1], [1, -1, -1]], [[-1, 1, -1], [1, 1, -1]], [[-1, -1, 1], [1, -1, 1]], [[-1, 1, 1], [1, 1, 1]],
    [[-1, -1, -1], [-1, 1, -1]], [[1, -1, -1], [1, 1, -1]], [[-1, -1, 1], [-1, 1, 1]], [[1, -1, 1], [1, 1, 1]],
    [[-1, -1, -1], [-1, -1, 1]], [[1, -1, -1], [1, -1, 1]], [[-1, 1, -1], [-1, 1, 1]], [[1, 1, -1], [1, 1, 1]],
];

// describe(index) returns { title, detail } for the tooltip. onPick(index) runs
// when a dot is clicked.
export const createPlot = ({ canvas, tooltip, describe, onPick }) => {
    const ctx = canvas.getContext('2d');
    let positions = [];
    let groups = [];
    let labels = [];
    let axisNames = ['', '', ''];
    // [low, high] labels for the ends of each axis, when the axes have real units.
    let ends = null;
    let mode = '3d';
    let { yaw, pitch } = START;
    let hovered = -1;
    let screen = [];
    let width = 0;
    let height = 0;

    const toScreen = ([x, y, z]) => {
        const middleX = width / 2;
        const middleY = height / 2;
        if (mode === '2d') {
            const scale = Math.min(width, height) / 2 - 56;
            return [middleX + x * scale, middleY - y * scale, 0];
        }
        // Turn around the vertical axis, then tilt toward the viewer.
        const x1 = x * Math.cos(yaw) - z * Math.sin(yaw);
        const z1 = x * Math.sin(yaw) + z * Math.cos(yaw);
        const y1 = y * Math.cos(pitch) - z1 * Math.sin(pitch);
        const depth = y * Math.sin(pitch) + z1 * Math.cos(pitch);
        const perspective = 4 / (4 + depth);
        const scale = (Math.min(width, height) / 2) * 0.46;
        return [middleX + x1 * scale * perspective, middleY - y1 * scale * perspective, depth];
    };

    // Labels near an edge are moved inside the canvas, unless keepInside is false.
    const text = (value, [x, y], { color = MUTED, align = 'center', size = 13, weight = 400, keepInside = true } = {}) => {
        ctx.font = `${weight} ${size}px system-ui, sans-serif`;
        if (keepInside) {
            const textWidth = ctx.measureText(value).width;
            const left = align === 'center' ? textWidth / 2 : align === 'right' ? textWidth : 0;
            const right = align === 'center' ? textWidth / 2 : align === 'left' ? textWidth : 0;
            x = Math.min(Math.max(x, left + 4), width - right - 4);
            y = Math.min(Math.max(y, size / 2 + 4), height - size / 2 - 4);
        }
        ctx.textAlign = align;
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 4;
        ctx.strokeStyle = SURFACE;
        ctx.strokeText(value, x, y);
        ctx.fillStyle = color;
        ctx.fillText(value, x, y);
    };

    const line = (from, to, color) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(from[0], from[1]);
        ctx.lineTo(to[0], to[1]);
        ctx.stroke();
    };

    const drawFrame = () => {
        if (mode === '2d') {
            const corners = [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]].map(toScreen);
            corners.forEach((corner, i) => line(corner, corners[(i + 1) % 4], i === 0 || i === 3 ? AXIS : GRID));
            text(axisNames[0], toScreen([0, -1.15, 0]));
            if (ends) {
                text(ends[0], toScreen([-1, -1.07, 0]));
                text(ends[1], toScreen([1, -1.07, 0]));
                text(ends[0], toScreen([-1.06, -1, 0]), { align: 'right' });
                text(ends[1], toScreen([-1.06, 1, 0]), { align: 'right' });
            }
            ctx.save();
            const [x, y] = toScreen([-1.15, 0, 0]);
            ctx.translate(x, y);
            ctx.rotate(-Math.PI / 2);
            text(axisNames[1], [0, 0], { keepInside: false });
            ctx.restore();
            return;
        }
        CUBE_EDGES.forEach(([from, to]) => line(toScreen(from), toScreen(to), GRID));
        // The three edges from one corner are the axes.
        [[1, -1, -1], [-1, 1, -1], [-1, -1, 1]].forEach((end, i) => {
            line(toScreen([-1, -1, -1]), toScreen(end), AXIS);
            text(axisNames[i], toScreen(end.map(v => v * 1.2)));
        });
    };

    const draw = () => {
        const ratio = window.devicePixelRatio || 1;
        width = canvas.clientWidth;
        height = canvas.clientHeight;
        if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
        }
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.fillStyle = SURFACE;
        ctx.fillRect(0, 0, width, height);
        drawFrame();

        screen = positions.map(toScreen);

        // Songs outside the highlighted clusters, as small grey dots underneath.
        ctx.fillStyle = OTHER_SONGS;
        screen.forEach(([x, y], i) => {
            if (groups[i] < 0) {
                ctx.fillRect(x - 1, y - 1, 2, 2);
            }
        });

        // Highlighted songs, farthest first so nearer dots sit on top.
        const front = screen.map((_, i) => i).filter(i => groups[i] >= 0).sort((a, b) => screen[b][2] - screen[a][2]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = SURFACE;
        for (const i of front) {
            ctx.fillStyle = HIGHLIGHT_COLORS[groups[i]];
            ctx.beginPath();
            ctx.arc(screen[i][0], screen[i][1], 3.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
        }

        labels.forEach(({ position, text: value }) => text(value, toScreen(position), { color: INK, size: 15, weight: 700 }));

        if (hovered >= 0) {
            ctx.strokeStyle = INK;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(screen[hovered][0], screen[hovered][1], 6, 0, Math.PI * 2);
            ctx.stroke();
        }
    };

    const findDot = event => {
        const box = canvas.getBoundingClientRect();
        const x = event.clientX - box.left;
        const y = event.clientY - box.top;
        let best = -1;
        let bestDistance = HOVER_RADIUS * HOVER_RADIUS;
        screen.forEach(([sx, sy], i) => {
            const distance = (sx - x) ** 2 + (sy - y) ** 2;
            // Prefer highlighted dots, which are drawn on top.
            const adjusted = groups[i] >= 0 ? distance * 0.5 : distance;
            if (adjusted < bestDistance) {
                best = i;
                bestDistance = adjusted;
            }
        });
        return best;
    };

    const showTooltip = (index, event) => {
        hovered = index;
        if (index < 0) {
            tooltip.hidden = true;
            return;
        }
        const { title, detail } = describe(index);
        tooltip.replaceChildren(Object.assign(document.createElement('strong'), { textContent: title }), detail);
        tooltip.hidden = false;
        const box = canvas.getBoundingClientRect();
        const x = Math.min(event.clientX - box.left + 14, width - tooltip.offsetWidth - 4);
        tooltip.style.left = `${Math.max(x, 4)}px`;
        tooltip.style.top = `${Math.max(event.clientY - box.top - tooltip.offsetHeight - 10, 4)}px`;
    };

    let drag = null;
    canvas.addEventListener('pointerdown', event => {
        drag = { x: event.clientX, y: event.clientY, moved: false };
        canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
        if (drag && mode === '3d') {
            const dx = event.clientX - drag.x;
            const dy = event.clientY - drag.y;
            if (drag.moved || Math.abs(dx) + Math.abs(dy) > 3) {
                drag.moved = true;
                yaw += dx * 0.01;
                pitch = Math.min(Math.max(pitch + dy * 0.01, -1.5), 1.5);
                drag.x = event.clientX;
                drag.y = event.clientY;
                showTooltip(-1);
                draw();
                return;
            }
        }
        if (!drag) {
            showTooltip(findDot(event), event);
            draw();
        }
    });
    canvas.addEventListener('pointerup', event => {
        if (drag && !drag.moved) {
            const index = findDot(event);
            if (index >= 0) {
                onPick(index);
            }
        }
        drag = null;
    });
    // A touch that turns into a page scroll.
    canvas.addEventListener('pointercancel', () => {
        drag = null;
    });
    canvas.addEventListener('pointerleave', () => {
        if (!drag) {
            showTooltip(-1);
            draw();
        }
    });
    canvas.addEventListener('keydown', event => {
        const turns = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] };
        if (mode === '3d' && turns[event.key]) {
            event.preventDefault();
            yaw += turns[event.key][0];
            pitch = Math.min(Math.max(pitch + turns[event.key][1], -1.5), 1.5);
            draw();
        }
    });
    new ResizeObserver(draw).observe(canvas);

    return {
        // groups[i] is the color slot of song i, or -1 for a grey dot. labels are
        // { position, text } drawn on top.
        update: data => {
            ({ positions, groups, labels, axisNames, ends } = { positions, groups, labels, axisNames, ends: null, ...data });
            hovered = -1;
            tooltip.hidden = true;
            draw();
        },
        setMode: value => {
            mode = value;
            canvas.style.touchAction = mode === '3d' ? 'pan-y' : 'auto';
            draw();
        },
        resetView: () => {
            ({ yaw, pitch } = START);
            draw();
        },
    };
};

// A small 2D map: every song as a faint dot, one cluster's songs on top.
export const drawMiniMap = (canvas, positions, isMember) => {
    const ratio = window.devicePixelRatio || 1;
    const size = canvas.clientWidth || 120;
    canvas.width = canvas.height = Math.round(size * ratio);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = SURFACE;
    ctx.fillRect(0, 0, size, size);
    const toPixel = ([x, y]) => [(x + 1) / 2 * (size - 8) + 4, (1 - y) / 2 * (size - 8) + 4];

    ctx.fillStyle = '#3a3a3a';
    positions.forEach((position, i) => {
        if (!isMember(i)) {
            const [x, y] = toPixel(position);
            ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
        }
    });
    ctx.fillStyle = INK;
    positions.forEach((position, i) => {
        if (isMember(i)) {
            const [x, y] = toPixel(position);
            ctx.fillRect(x - 1, y - 1, 2, 2);
        }
    });
};
