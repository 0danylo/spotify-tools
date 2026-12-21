import { createGetJson } from '../../http.js';
import { unique } from '../../songs/library.js';

const API = 'https://api.reccobeats.com/v1';
const REQUESTS = 3;
const MAX_PER_REQUEST = 100;

const toSong = ({ trackTitle, artists, isrc, href }) => {
    const names = artists.map(({ name }) => name).join(', ');
    return {
        id: href.split('/').pop(),
        // Same format as songs from Spotify, so songs the user has can be recognised.
        key: `${trackTitle}|${names}`.toLowerCase(),
        name: trackTitle,
        artists: names,
        isrc: isrc?.toUpperCase(),
        url: href,
    };
};

// Finds songs outside the user's library. ReccoBeats returns a different, roughly
// similar mix on every request, so this collects several and leaves the ranking
// to the caller.
export const createSuggestions = ({ attributes, ...options }) => {
    const getJson = createGetJson(options);
    const found = new Map();

    // Suggestions need a song ReccoBeats knows. It may only know another release
    // of the same recording, which the ISRC finds.
    const findSeed = async (song, signal) => {
        const ids = [song.id, song.isrc].filter(Boolean).join(',');
        const { content } = await getJson(`${API}/audio-features?ids=${ids}`, { signal });
        return content[0]?.id;
    };

    // Adds more suggestions for a song. Each call finds new ones.
    const load = async (song, { signal } = {}) => {
        const seed = await findSeed(song, signal);
        if (!seed) {
            return;
        }
        const url = `${API}/track/recommendation?seeds=${seed}&size=${MAX_PER_REQUEST}`;
        const pages = await Promise.all(Array.from({ length: REQUESTS }, () => getJson(url, { signal })));
        const songs = pages.flatMap(({ content }) => content.map(toSong));

        await attributes.load(songs, { signal, remember: false });
        found.set(song.key, unique([...get(song), ...songs]));
    };

    const get = song => found.get(song.key) ?? [];

    return { load, get };
};
