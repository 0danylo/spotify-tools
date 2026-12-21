import { forEachLimit } from '../pool.js';

const PARALLEL_PLAYLISTS = 4;

// Keeps only what the tool shows. The key is the same for every release of a song,
// so the single and the album version don't both show up.
export const toSong = track => {
    const artists = track.artists.map(({ name }) => name).join(', ');
    const images = track.album?.images ?? [];

    return {
        id: track.id,
        key: `${track.name}|${artists}`.toLowerCase(),
        name: track.name,
        artists,
        image: (images[1] ?? images[0])?.url,
        isrc: track.external_ids?.isrc?.toUpperCase(),
        url: `https://open.spotify.com/track/${track.id}`,
    };
};

// Keeps the first copy of each song.
export const unique = songs => {
    const seen = new Map();
    for (const song of songs) {
        if (!seen.has(song.key)) {
            seen.set(song.key, song);
        }
    }
    return [...seen.values()];
};

// Local files have no ID, and podcast episodes have no attributes to compare.
export const isSong = ({ id, type }) => Boolean(id) && type !== 'episode';

export const toSongs = tracks => unique(tracks.filter(isSong).map(toSong));

export const TOP_RANGES = ['short_term', 'medium_term', 'long_term'];

// Every word has to appear in the title or the artists.
export const search = (songs, query) => {
    const simplify = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const words = simplify(query).split(/\s+/).filter(Boolean);

    return songs.filter(({ name, artists }) => {
        const text = simplify(`${name} ${artists}`);
        return words.every(word => text.includes(word));
    });
};

// Loads the user's most played songs, liked songs and own playlists. Calls onSongs
// each time more arrive and onTopSongs with each most played list. Returns the
// names of playlists that failed to load.
export const loadLibrary = async ({ spotify, user, signal, onSongs, onTopSongs }) => {
    const failed = [];

    const loadTop = () => Promise.all(TOP_RANGES.map(async range => {
        const songs = toSongs(await spotify.getTopTracks(range, { signal }));
        onTopSongs(range, songs);
        onSongs(songs);
    }));

    const loadSaved = async () => onSongs(toSongs(await spotify.getSavedTracks({ signal })));

    const loadPlaylists = async () => {
        const playlists = await spotify.getOwnPlaylists(user, { signal });
        await forEachLimit(playlists, PARALLEL_PLAYLISTS, async playlist => {
            try {
                onSongs(toSongs(await spotify.getPlaylistTracks(playlist.id, { signal })));
            } catch (error) {
                // Only this playlist is affected, unless the login expired, Spotify's
                // request limit was reached or the user left the tool.
                if (error.status === 401 || error.status === 429 || signal.aborted) {
                    throw error;
                }
                failed.push(playlist.name);
            }
        });
    };

    await Promise.all([loadTop(), loadSaved(), loadPlaylists()]);
    return failed;
};
