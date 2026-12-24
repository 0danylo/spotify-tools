import { el } from '../../dom.js';
import { ATTRIBUTES } from '../../songs/attribute-list.js';
import { attributes, loadCatalog, loadRecent } from '../../songs/catalog.js';
import { unique } from '../../songs/library.js';
import { attributeNote, cover, meters, songText, spotifyLink } from '../../songs/parts.js';
import { describeAxis, describeCluster } from './describe.js';
import { pca } from './math.js';
import { HIGHLIGHT_COLORS, createPlot, drawMiniMap } from './plot.js';

const MIN_CLUSTERS = 2;
const MAX_CLUSTERS = 12;
const START_CLUSTERS = 5;
const MIN_SONGS = 20;
const TYPICAL_SONGS = 5;
// Starts tried for each new number of clusters, and per click of the button that
// looks for a better grouping.
const FIRST_STARTS = 4;
const MORE_STARTS = 20;
const count = (number, noun) => `${number.toLocaleString()} ${noun}${number === 1 ? '' : 's'}`;
const mean = (rows, dims) => Array.from({ length: dims }, (_, d) => rows.reduce((sum, row) => sum + row[d], 0) / (rows.length || 1));

export const mount = async (root, { spotify, user, signal }) => {
    let data = [];
    let used = ATTRIBUTES.map((_, i) => i);
    let k = START_CLUSTERS;
    let view = '3d';
    let axes = ['pc:0', 'pc:1', 'pc:2'];
    let projection = null;
    let projected = [];
    let result = null;
    let clusters = [];
    // Cluster number to color slot.
    let highlighted = new Map();
    // How many clusters get a color after each change. HIGHLIGHT_COLORS.length means all
    // of them, as far as the colors go.
    let colorCount = HIGHLIGHT_COLORS.length;
    // The best grouping found so far for each number of clusters and set of attributes,
    // and how many starts it took.
    const best = new Map();
    const bestKey = () => `${k}|${used.join(',')}`;
    let picked = -1;

    // Clustering runs in a worker. While it is busy, only the newest request waits
    // its turn, so dragging the slider doesn't queue up work for every step.
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    signal.addEventListener('abort', () => worker.terminate());
    let latest = 0;
    let waiting = null;
    let busy = false;

    const sendNext = () => {
        if (!waiting) {
            return;
        }
        const job = waiting;
        waiting = null;
        busy = true;
        worker.onmessage = ({ data: reply }) => {
            busy = false;
            job.resolve(reply.id === latest ? reply : null);
            sendNext();
        };
        worker.postMessage({ id: job.id, points: job.points, k: job.k, seed: job.seed, tries: job.tries });
    };

    // Resolves with the result, or with null if a newer request replaced this one.
    const runClustering = (points, clusterCount, { seed = 1, tries = FIRST_STARTS } = {}) => new Promise(resolve => {
        waiting?.resolve(null);
        waiting = { id: ++latest, points, k: clusterCount, seed, tries, resolve };
        if (!busy) {
            sendNext();
        }
    });

    // Page parts

    const status = el('p', { className: 'note', role: 'status' });
    const retry = el('button', { type: 'button', hidden: true }, 'Try again');
    const explorer = el('div', { hidden: true });
    root.append(status, retry, explorer);

    const clusterInput = el('input', { type: 'range', min: MIN_CLUSTERS, max: MAX_CLUSTERS, value: k, id: 'cluster-count' });
    const clusterValue = el('output', { htmlFor: 'cluster-count' }, String(k));
    const separationNote = el('p', { className: 'note' });
    const better = el('button', { type: 'button' }, 'Look for better clusters');
    const BETTER_HINT = `Clustering starts from a few random songs and can settle on a worse grouping. This tries ${MORE_STARTS} more starts `
        + "and keeps a new grouping only if its songs sit closer to their cluster's middle.";
    const betterNote = el('p', { className: 'note', role: 'status' }, BETTER_HINT);
    const colorInput = el('input', { type: 'range', min: 0, max: HIGHLIGHT_COLORS.length, id: 'color-count' });
    const colorValue = el('output', { htmlFor: 'color-count' });
    const attributeBoxes = ATTRIBUTES.map(({ label }, i) => el('input', { type: 'checkbox', checked: true, value: i, ariaLabel: label }));
    const viewButtons = { '3d': el('button', { type: 'button' }, '3D cube'), '2d': el('button', { type: 'button' }, '2D') };
    const axisSelects = ['X', 'Y', 'Z'].map(name => el('select', { ariaLabel: `${name} axis` }));
    const axisLabels = axisSelects.map((select, i) => el('label', { className: 'axis-pick' }, ['X', 'Y', 'Z'][i], select));
    const legend = el('ul', { className: 'legend' });
    const canvas = el('canvas', {
        className: 'plot', tabIndex: 0,
        ariaLabel: 'Map of your songs. Arrow keys turn the cube. The cluster cards below list the same songs.',
    });
    const tooltip = el('div', { className: 'tooltip', hidden: true });
    const reset = el('button', { type: 'button' }, 'Reset view');
    const help = el('p', { className: 'note' });
    const pickedPanel = el('div', { className: 'picked' });
    const axesInfo = el('dl', { className: 'axes-info' });
    const cards = el('ul', { className: 'clusters' });

    explorer.append(
        el('div', { className: 'controls' },
            el('div', {},
                el('label', { htmlFor: 'cluster-count', className: 'control-label' }, 'Number of clusters: ', clusterValue),
                clusterInput,
                separationNote,
                el('div', { className: 'better' }, better, betterNote),
                el('label', { htmlFor: 'color-count', className: 'control-label' }, 'Clusters in color: ', colorValue),
                colorInput),
            el('div', {},
                el('fieldset', { className: 'attribute-picks' },
                    el('legend', { className: 'control-label' }, 'Attributes used'),
                    ...attributeBoxes.map((box, i) => el('label', {}, box, ATTRIBUTES[i].label))),
                attributeNote())),
        el('div', { className: 'plot-controls' },
            el('div', { className: 'tabs', role: 'group', ariaLabel: 'View' }, viewButtons['3d'], viewButtons['2d']),
            ...axisLabels,
            reset),
        legend,
        el('div', { className: 'plot-layout' },
            el('div', {},
                el('div', { className: 'plot-wrap' }, canvas, tooltip),
                help),
            el('div', {},
                pickedPanel,
                el('h2', {}, 'What the PC axes mean'),
                el('p', { className: 'note' }, 'PCA turns the attributes you use into new axes. PC1 is the direction your songs differ along most, PC2 the next, and so on, so 3 axes can show most of the 8.'),
                axesInfo)),
        el('h2', { className: 'clusters-heading' }, 'Clusters'),
        cards);

    const plot = createPlot({
        canvas,
        tooltip,
        describe: i => ({
            title: data[i].song.name,
            detail: el('span', {}, `${data[i].song.artists} · Cluster ${result.labels[i] + 1}`),
        }),
        onPick: i => {
            picked = i;
            renderPicked();
        },
    });
    reset.onclick = () => plot.resetView();

    // Positions and labels for the plot

    const axisOptions = () => [
        ...projection.components.slice(0, Math.min(3, used.length)).map((_, j) => ({ id: `pc:${j}`, label: `PC${j + 1}` })),
        ...ATTRIBUTES.map(({ label }, i) => ({ id: `attribute:${i}`, label })),
    ];

    const axisValue = (axis, i) => {
        const [kind, number] = axis.split(':');
        return kind === 'pc' ? projected[i][Number(number)] : data[i].points[Number(number)];
    };

    const shownAxes = () => (view === '3d' ? axes : axes.slice(0, 2));
    const onlyAttributes = () => shownAxes().every(axis => axis.startsWith('attribute:'));

    // Scales the axes to -1..1, all by the same amount, so distances look the same in
    // every direction. Attributes keep their 0 to 100 range. PC axes are centred on the
    // average song, and a few far-out songs may sit outside the cube rather than
    // squeezing everything else into a corner.
    const positions = () => {
        const columns = shownAxes().map(axis => data.map((_, i) => axisValue(axis, i)));
        let centres;
        let half;
        if (onlyAttributes()) {
            centres = columns.map(() => 50);
            half = 50;
        } else {
            centres = columns.map(column => column.reduce((sum, value) => sum + value, 0) / column.length);
            const spreads = columns.flatMap((column, d) => column.map(value => Math.abs(value - centres[d])))
                .sort((a, b) => a - b);
            half = spreads[Math.floor(spreads.length * 0.98)] || 1;
        }
        return data.map((_, i) => [0, 1, 2].map(d => (columns[d] ? (columns[d][i] - centres[d]) / half : 0)));
    };

    // Rendering

    const renderPicked = () => {
        if (picked < 0) {
            pickedPanel.replaceChildren(el('p', { className: 'note' }, 'Click a dot to see its song and attributes here.'));
            return;
        }
        const { song, values } = data[picked];
        const cluster = result.labels[picked];
        pickedPanel.replaceChildren(
            el('div', { className: 'selected' }, cover(song), songText(song, spotifyLink(song))),
            el('p', {}, `In cluster ${cluster + 1}: ${clusters[cluster].description}.`),
            meters(values),
            attributeNote());
    };

    const renderPlot = () => {
        const points = positions();
        const groups = result.labels.map(label => (highlighted.has(label) ? highlighted.get(label) : -1));
        const labels = [...highlighted.keys()].map(c => ({
            text: String(c + 1),
            position: mean(points.filter((_, i) => result.labels[i] === c), 3),
        }));
        const names = axes.map(axis => axisOptions().find(({ id }) => id === axis)?.label ?? '');
        plot.update({ positions: points, groups, labels, axisNames: names, ends: onlyAttributes() ? ['0', '100'] : null });

        legend.replaceChildren(
            ...[...highlighted].map(([c, slot]) => el('li', {},
                el('span', { className: 'swatch', style: `background:${HIGHLIGHT_COLORS[slot]}` }),
                `Cluster ${c + 1}: ${clusters[c].description}`)),
            // Grey dots only exist while some clusters have no color.
            highlighted.size < clusters.length
                ? el('li', {}, el('span', { className: 'swatch other' }), highlighted.size > 0 ? 'Other songs' : 'Your songs')
                : null);
        help.textContent = view === '3d'
            ? 'Drag to turn the cube, or use the arrow keys. Hover a dot to see the song, and click it for details.'
            : 'Hover a dot to see the song, and click it for details.';
    };

    // The largest clusters get colors, each its own: cluster 1 is always the first color.
    const colorLargest = () => {
        highlighted = new Map(clusters.slice(0, Math.min(colorCount, HIGHLIGHT_COLORS.length)).map((_, c) => [c, c]));
    };

    const renderColorControl = () => {
        const most = Math.min(clusters.length, HIGHLIGHT_COLORS.length);
        colorInput.max = String(most);
        colorInput.value = String(highlighted.size);
        colorValue.textContent = String(highlighted.size);
    };

    const toggleHighlight = c => {
        if (highlighted.has(c)) {
            highlighted.delete(c);
        } else if (highlighted.size < HIGHLIGHT_COLORS.length) {
            const taken = new Set(highlighted.values());
            const own = c < HIGHLIGHT_COLORS.length && !taken.has(c) ? c : -1;
            highlighted.set(c, own >= 0 ? own : HIGHLIGHT_COLORS.findIndex((_, slot) => !taken.has(slot)));
        }
        colorCount = highlighted.size;
        renderColorControl();
        renderPlot();
        renderCards();
    };

    const profile = (centroid, average) => el('dl', { className: 'profile' },
        ...ATTRIBUTES.map(({ label }, i) => {
            const fill = el('div', { className: 'profile-fill' });
            fill.style.width = `${centroid[i]}%`;
            const marker = el('div', { className: 'profile-average' });
            marker.style.left = `${average[i]}%`;
            return el('div', { className: used.includes(i) ? '' : 'unused' },
                el('dt', {}, label),
                el('dd', {}, `${Math.round(centroid[i])}`),
                el('div', { className: 'profile-bar', ariaHidden: 'true' }, fill, marker));
        }));

    const songRow = song => el('li', { className: 'song' }, cover(song), songText(song, spotifyLink(song)));

    const renderCards = () => {
        const average = mean(data.map(({ points }) => points), ATTRIBUTES.length);
        const maps = [];
        const mapPositions = positions();

        cards.replaceChildren(...clusters.map((cluster, c) => {
            const slot = highlighted.get(c);
            const shown = slot !== undefined;
            const full = !shown && highlighted.size >= HIGHLIGHT_COLORS.length;
            const map = el('canvas', { className: 'mini-map', ariaHidden: 'true' });
            maps.push([map, c]);

            const all = el('ol', { className: 'cluster-songs' });
            const details = el('details', {}, el('summary', {}, `All ${count(cluster.members.length, 'song')}, most typical first`), all);
            details.addEventListener('toggle', () => {
                if (details.open && !all.childElementCount) {
                    all.append(...cluster.members.map(i => songRow(data[i].song)));
                }
            });

            return el('li', { className: 'cluster' },
                el('div', { className: 'cluster-head' },
                    shown ? el('span', { className: 'swatch', style: `background:${HIGHLIGHT_COLORS[slot]}` }) : null,
                    el('h3', {}, `Cluster ${c + 1}`),
                    el('span', { className: 'note' }, count(cluster.members.length, 'song'))),
                el('p', {}, cluster.description),
                el('div', { className: 'cluster-body' }, map, profile(cluster.centroid, average)),
                el('button', {
                    type: 'button', ariaPressed: String(shown), disabled: full,
                    title: full ? `Up to ${HIGHLIGHT_COLORS.length} clusters can be shown in color at once` : '',
                    onclick: () => toggleHighlight(c),
                }, shown ? 'Shown in color' : 'Show in color'),
                el('h4', {}, 'Most typical songs'),
                el('ul', { className: 'cluster-songs' }, ...cluster.members.slice(0, TYPICAL_SONGS).map(i => songRow(data[i].song))),
                details);
        }));

        requestAnimationFrame(() => maps.forEach(([map, c]) =>
            drawMiniMap(map, mapPositions, i => result.labels[i] === c)));
    };

    const renderAxesInfo = () => {
        axesInfo.replaceChildren(...projection.components.slice(0, Math.min(3, used.length)).map(({ weights, share }, j) =>
            el('div', {},
                el('dt', {}, `PC${j + 1}`, el('span', { className: 'note' }, ` ${Math.round(share * 100)}% of the differences`)),
                el('dd', {}, describeAxis(weights, used, ATTRIBUTES.length)))));
    };

    const renderControls = () => {
        clusterValue.textContent = String(k);
        renderColorControl();
        separationNote.textContent = `Separation: ${result.separation.toFixed(2)}. Above 0.5 means clearly separate groups. Near 0 means the clusters blend into each other.`;
        attributeBoxes.forEach(box => {
            box.disabled = box.checked && used.length <= 2;
        });
        Object.entries(viewButtons).forEach(([id, button]) => {
            button.ariaPressed = String(id === view);
        });
        const options = axisOptions();
        axisSelects.forEach((select, a) => {
            if (!options.some(({ id }) => id === axes[a])) {
                axes[a] = options[a].id;
            }
            select.replaceChildren(...options.map(({ id, label }) => el('option', { value: id, selected: id === axes[a] }, label)));
        });
        axisLabels[2].hidden = view !== '3d';
    };

    const render = () => {
        renderControls();
        renderPlot();
        renderPicked();
        renderAxesInfo();
        renderCards();
    };

    // Working out the clusters

    const vectors = () => data.map(({ points }) => used.map(i => points[i]));

    // Shows a grouping. The axes and the clusters change together, once the worker replies.
    const show = (points, reply) => {
        projection = pca(points);
        projected = points.map(projection.project);
        result = reply;
        const average = mean(data.map(({ points }) => points), ATTRIBUTES.length);
        clusters = result.centroids.map((centroid, c) => {
            const members = data.map((_, i) => i).filter(i => result.labels[i] === c);
            const distance = i => points[i].reduce((sum, value, d) => sum + (value - centroid[d]) ** 2, 0);
            members.sort((a, b) => distance(a) - distance(b));
            const fullCentroid = mean(members.map(i => data[i].points), ATTRIBUTES.length);
            return { members, centroid: fullCentroid, description: describeCluster(fullCentroid, average, used) };
        });
        colorLargest();
        render();
    };

    // A grouping is better when the songs sit closer to their cluster's middle in total.
    const isBetter = (reply, than) => !than || reply.spread < than.spread * (1 - 1e-9);

    const recompute = async () => {
        const key = bestKey();
        const points = vectors();
        betterNote.textContent = BETTER_HINT;
        const reply = await runClustering(points, k);
        if (!reply || signal.aborted) {
            return;
        }
        const known = best.get(key);
        if (!known) {
            best.set(key, { reply, starts: FIRST_STARTS });
        }
        show(points, known && !isBetter(reply, known.reply) ? known.reply : reply);
    };

    // Tries more random starts and keeps the result only if it is a better grouping.
    const lookForBetter = async () => {
        const key = bestKey();
        const points = vectors();
        const known = best.get(key) ?? { reply: result, starts: FIRST_STARTS };
        better.disabled = true;
        betterNote.textContent = `Trying ${MORE_STARTS} more starts…`;
        const reply = await runClustering(points, k, { seed: 1000 + known.starts, tries: MORE_STARTS });
        better.disabled = false;
        if (!reply || signal.aborted || key !== bestKey()) {
            return;
        }
        const starts = known.starts + MORE_STARTS;
        if (isBetter(reply, known.reply)) {
            best.set(key, { reply, starts });
            show(points, reply);
            betterNote.textContent = `Found a better grouping. It's the best of ${starts} starts so far.`;
        } else {
            best.set(key, { reply: known.reply, starts });
            betterNote.textContent = `No better grouping found. This one is the best of ${starts} starts so far.`;
        }
    };
    better.addEventListener('click', lookForBetter);

    colorInput.addEventListener('input', () => {
        const value = Number(colorInput.value);
        // At the top of the slider, keep coloring every cluster when there are more.
        colorCount = value >= Number(colorInput.max) ? HIGHLIGHT_COLORS.length : value;
        colorLargest();
        colorValue.textContent = String(highlighted.size);
        renderPlot();
        renderCards();
    });

    clusterInput.addEventListener('input', () => {
        k = Number(clusterInput.value);
        clusterValue.textContent = String(k);
        recompute();
    });
    attributeBoxes.forEach((box, i) => box.addEventListener('change', () => {
        used = box.checked ? [...used, i].sort((a, b) => a - b) : used.filter(d => d !== i);
        recompute();
    }));
    Object.entries(viewButtons).forEach(([id, button]) => {
        button.onclick = () => {
            view = id;
            plot.setMode(view);
            render();
        };
    });
    axisSelects.forEach((select, a) => select.addEventListener('change', () => {
        axes[a] = select.value;
        renderPlot();
        renderCards();
    }));

    // Loading songs

    const load = async () => {
        retry.hidden = true;
        // Groupings found for the old songs don't apply to the new ones.
        best.clear();
        const problems = [];
        status.textContent = 'Loading your songs…';
        let songs = await loadRecent({ spotify, user, signal });
        try {
            const failed = await loadCatalog({
                spotify, user, signal,
                onSongs: more => {
                    songs = unique([...songs, ...more]);
                    status.textContent = `Loading your songs. ${count(songs.length, 'song')} so far.`;
                },
            });
            if (failed.length > 0) {
                problems.push(`Couldn't load: ${failed.join(', ')}.`);
            }
        } catch (error) {
            if (error.status === 401 || error.status === 403 || signal.aborted) {
                throw error;
            }
            console.error(error);
            problems.push("Couldn't load all of your songs.");
        }

        try {
            let checked = 0;
            await attributes.load(songs, {
                signal,
                onProgress: () => {
                    checked = songs.filter(({ id }) => attributes.get(id) || attributes.isMissing(id)).length;
                    status.textContent = `Looking up song attributes: ${checked.toLocaleString()} of ${count(songs.length, 'song')}.`;
                },
            });
        } catch (error) {
            if (signal.aborted) {
                throw error;
            }
            console.error(error);
            problems.push("Couldn't reach ReccoBeats for some songs' attributes.");
        }

        data = songs.filter(({ id }) => attributes.get(id)).map(song => {
            const values = attributes.get(song.id);
            return { song, values, points: ATTRIBUTES.map(({ points }, i) => points(values[i])) };
        });
        const missing = songs.length - data.length;
        status.textContent = [
            `${count(data.length, 'song')} mapped.`,
            missing > 0 ? `${count(missing, 'song')} left out because ReccoBeats has no attributes for ${missing === 1 ? 'it' : 'them'}.` : '',
            ...problems,
        ].filter(Boolean).join(' ');
        retry.hidden = problems.length === 0;
        return data.length >= MIN_SONGS;
    };

    let ready = await load();
    for (;;) {
        if (ready) {
            explorer.hidden = false;
            plot.setMode(view);
            await recompute();
        } else {
            explorer.hidden = true;
            status.textContent += ` At least ${MIN_SONGS} songs with attributes are needed to find clusters.`;
        }
        if (retry.hidden || signal.aborted) {
            return;
        }
        await new Promise(resolve => {
            retry.onclick = resolve;
        });
        ready = await load();
    }
};
