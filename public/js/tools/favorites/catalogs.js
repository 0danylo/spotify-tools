import { forEachLimit } from '../../pool.js';
import { songTitle, toRelease } from './rank.js';

const STORAGE_KEY = 'artist_catalogs';
const MAX_AGE = 30 * 24 * 60 * 60 * 1000;
const ALBUMS_PER_REQUEST = 20;
const PARALLEL = 3;

// Errors that stop everything. Anything else only skips one artist.
const isFatal = (error, signal) => signal?.aborted || error.status === 401 || error.status === 429;

/*
 * Looks up what each artist has released, to count their songs and to find the album
 * a song first came out on. Results are kept in the browser for 30 days.
 *
 * load(titles) takes a Map from artist ID to the titles of the user's songs by that
 * artist, and returns a Map from artist ID to { songs, albums, standards }: how many
 * songs the artist has released, the album each of the user's titles first came out
 * on, and for albums with several editions, the one with the fewest songs.
 */
export const createCatalogs = ({ spotify, storage = globalThis.localStorage, now = () => Date.now() }) => {
    const read = () => {
        try {
            return JSON.parse(storage?.getItem(STORAGE_KEY)) ?? {};
        } catch {
            return {};
        }
    };
    const saved = read();

    const save = () => {
        try {
            storage?.setItem(STORAGE_KEY, JSON.stringify(saved));
        } catch {
            // Storage full or turned off: the lookups just aren't kept.
        }
    };

    // A saved entry is still good if it's recent and covered every title the user has now.
    const isFresh = (entry, titles) => entry && now() - entry.at < MAX_AGE
        && [...titles].every(title => entry.checked.includes(title));

    // Saved entries keep each album once, with titles pointing at it by ID.
    const expand = ({ songs, albums, standards = {}, releases }) => {
        const look = map => Object.fromEntries(Object.entries(map).map(([key, id]) => [key, releases[id]]));
        return { songs, albums: look(albums), standards: look(standards) };
    };

    const load = async (titles, { signal, onProgress = () => {} } = {}) => {
        const result = new Map();
        const missing = [];
        for (const [id, artistTitles] of titles) {
            if (isFresh(saved[id], artistTitles)) {
                result.set(id, expand(saved[id]));
            } else {
                missing.push(id);
            }
        }
        if (missing.length === 0) {
            return result;
        }

        // 1. Every album and single each artist has released.
        const releases = new Map();
        let done = 0;
        const report = () => onProgress({ done, total: missing.length });
        report();
        await forEachLimit(missing, PARALLEL, async id => {
            try {
                releases.set(id, await spotify.getAll(`/artists/${id}/albums`, {
                    params: { include_groups: 'album,single', market: 'from_token', limit: 50 },
                    signal,
                }));
            } catch (error) {
                if (isFatal(error, signal)) {
                    throw error;
                }
            }
            done += 1;
            report();
        });

        // 2. The song titles on each release. A one-song single is named after its song,
        // so only longer releases are fetched, 20 to a request.
        const songsOn = new Map();
        const toFetch = new Set();
        for (const list of releases.values()) {
            for (const album of list.filter(Boolean)) {
                if (album.total_tracks > 1) {
                    toFetch.add(album.id);
                } else {
                    songsOn.set(album.id, [album.name]);
                }
            }
        }
        const batches = [];
        const ids = [...toFetch];
        for (let i = 0; i < ids.length; i += ALBUMS_PER_REQUEST) {
            batches.push(ids.slice(i, i + ALBUMS_PER_REQUEST));
        }
        await forEachLimit(batches, PARALLEL, async batch => {
            try {
                const { albums } = await spotify.get('/albums', { params: { ids: batch.join(','), market: 'from_token' }, signal });
                for (const album of albums.filter(Boolean)) {
                    songsOn.set(album.id, (album.tracks?.items ?? []).filter(Boolean).map(({ name }) => name));
                }
            } catch (error) {
                if (isFatal(error, signal)) {
                    throw error;
                }
            }
        });

        // 3. Count each artist's songs and find the first album for each of the user's titles.
        for (const [id, list] of releases) {
            const artistTitles = titles.get(id);
            const released = new Set();
            const albums = {};
            const used = {};
            const byDate = [...list.filter(Boolean)].sort((a, b) => (a.release_date ?? '').localeCompare(b.release_date ?? ''));
            for (const album of byDate) {
                for (const title of (songsOn.get(album.id) ?? []).map(songTitle)) {
                    released.add(title);
                    if (album.album_type === 'album' && artistTitles.has(title) && !albums[title]) {
                        albums[title] = album.id;
                        used[album.id] ??= toRelease(album);
                    }
                }
            }
            // Albums that come in several editions, by their shortest one.
            const editions = new Map();
            for (const album of byDate.filter(({ album_type: type, total_tracks: tracks }) => type === 'album' && tracks > 1)) {
                const release = toRelease(album);
                const title = release.key.slice(release.key.indexOf('|') + 1);
                editions.set(title, [...(editions.get(title) ?? []), release]);
            }
            const standards = {};
            for (const [title, list] of editions) {
                if (list.length > 1) {
                    const shortest = list.reduce((a, b) => (b.tracks < a.tracks ? b : a));
                    standards[title] = shortest.id;
                    used[shortest.id] ??= shortest;
                }
            }

            const entry = { at: now(), songs: released.size, albums, standards, releases: used, checked: [...artistTitles] };
            // Nothing found usually means the lookup failed, so it isn't kept.
            if (released.size > 0) {
                saved[id] = entry;
                result.set(id, expand(entry));
            }
        }
        save();
        return result;
    };

    return { load };
};
