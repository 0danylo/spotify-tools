import { el } from '../../dom.js';
import { forEachLimit } from '../../pool.js';
import { getTopCovers } from './layouts.js';

const CANVAS_SIZE = 300;
const PARALLEL_PLAYLISTS = 4;
const LIMIT_REACHED = 'Spotify request limit reached. Try again later.';

const drawCollage = (canvas, { urls, locations }) => {
    const ctx = canvas.getContext('2d');

    urls.forEach((url, i) => {
        const [x, y, size] = locations[i];
        const img = new Image();
        img.onload = () => ctx.drawImage(img, x, y, size, size);
        img.src = url;
    });
};

const createRow = playlist => {
    const cover = playlist.images[1] ?? playlist.images[0];
    const canvas = el('canvas', { width: CANVAS_SIZE, height: CANVAS_SIZE });
    const note = el('p', { className: 'note' }, 'Loading songs…');

    const row = el('li', { className: 'collage' },
        el('div', { className: 'collage-pair' },
            el('figure', {},
                cover ? el('img', { src: cover.url, alt: '' }) : el('div', { className: 'no-cover' }),
                el('figcaption', {}, 'Current')),
            el('figure', {},
                canvas,
                el('figcaption', {}, 'Collage'))),
        el('h2', {}, playlist.name),
        note);

    return { playlist, row, canvas, note };
};

export const mount = async (root, { spotify, user, signal }) => {
    const status = el('p', { className: 'note', role: 'status' }, 'Loading playlists…');
    root.append(
        el('p', {}, 'The covers that appear most get the most space. Ties go to the cover with more playing time.'),
        status);

    const playlists = await spotify.getOwnPlaylists(user, { signal });

    if (playlists.length === 0) {
        status.textContent = 'You have no playlists of your own with songs in them.';
        return;
    }
    status.remove();

    const rows = playlists.map(createRow);
    root.append(el('ul', { className: 'collages' }, ...rows.map(({ row }) => row)));

    let limitReached = false;
    await forEachLimit(rows, PARALLEL_PLAYLISTS, async ({ playlist, canvas, note }) => {
        if (limitReached) {
            note.textContent = LIMIT_REACHED;
            return;
        }
        try {
            const tracks = await spotify.getPlaylistTracks(playlist.id, { signal });
            const covers = getTopCovers(tracks);
            drawCollage(canvas, covers);
            note.textContent = covers.urls.length > 0
                ? `${playlist.total} ${playlist.total === 1 ? 'song' : 'songs'}`
                : 'No album covers in this playlist.';
        } catch (error) {
            // An expired login or leaving the tool stops everything.
            if (error.status === 401 || signal.aborted) {
                throw error;
            }
            limitReached ||= error.status === 429;
            note.textContent = limitReached ? LIMIT_REACHED : "Couldn't load this playlist.";
        }
    });
};
