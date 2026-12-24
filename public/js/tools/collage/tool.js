import { el } from '../../dom.js';
import { forEachLimit } from '../../pool.js';
import { getTopCovers } from './layouts.js';

// Layouts are worked out on a 300 px square. The collage is drawn at twice that, from
// the large covers, so a downloaded one stays sharp. Tile edges stay on whole pixels.
const LAYOUT_SIZE = 300;
const SCALE = 2;
const PARALLEL_PLAYLISTS = 4;
const LIMIT_REACHED = 'Spotify request limit reached. Try again later.';

// Resolves once every cover has loaded or failed, with how many failed.
const drawCollage = (canvas, { urls, large, locations }) => {
    const ctx = canvas.getContext('2d');
    return Promise.all(urls.map((url, i) => new Promise(resolve => {
        const [x, y, size] = locations[i];
        const img = new Image();
        // Spotify's image server allows this. Without it the canvas counts as
        // tainted, and the browser won't save, copy or download it.
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            ctx.drawImage(img, x * SCALE, y * SCALE, size * SCALE, size * SCALE);
            resolve(true);
        };
        img.onerror = () => resolve(false);
        img.src = large?.[i] ?? url;
    }))).then(loaded => loaded.filter(ok => !ok).length);
};

// Characters that file names can't have on Windows or macOS.
const fileName = name => `${name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Playlist'} collage.jpg`;

const download = (canvas, name) => canvas.toBlob(blob => {
    if (!blob) {
        return;
    }
    const link = el('a', { href: URL.createObjectURL(blob), download: fileName(name) });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}, 'image/jpeg', 0.92);

const createRow = playlist => {
    const cover = playlist.images[1] ?? playlist.images[0];
    const canvas = el('canvas', { width: LAYOUT_SIZE * SCALE, height: LAYOUT_SIZE * SCALE });
    const note = el('p', { className: 'note' }, 'Loading songs…');
    const save = el('button', { type: 'button', hidden: true, onclick: () => download(canvas, playlist.name) }, 'Download');

    const row = el('li', { className: 'collage' },
        el('div', { className: 'collage-pair' },
            el('figure', {},
                cover ? el('img', { src: cover.url, alt: '' }) : el('div', { className: 'no-cover' }),
                el('figcaption', {}, 'Current')),
            el('figure', {},
                canvas,
                el('figcaption', {}, 'Collage'))),
        el('h2', {}, playlist.name),
        note,
        save);

    return { playlist, row, canvas, note, save };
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
    await forEachLimit(rows, PARALLEL_PLAYLISTS, async ({ playlist, canvas, note, save }) => {
        if (limitReached) {
            note.textContent = LIMIT_REACHED;
            return;
        }
        try {
            const tracks = await spotify.getPlaylistTracks(playlist.id, { signal });
            const covers = getTopCovers(tracks);
            const songs = `${playlist.total} ${playlist.total === 1 ? 'song' : 'songs'}`;
            if (covers.urls.length === 0) {
                note.textContent = 'No album covers in this playlist.';
                return;
            }
            note.textContent = songs;
            drawCollage(canvas, covers).then(failed => {
                if (failed > 0) {
                    note.textContent = `${songs}. ${failed === 1 ? 'A cover' : `${failed} covers`} couldn't load.`;
                }
                save.hidden = false;
            });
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
