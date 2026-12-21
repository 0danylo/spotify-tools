import { createAttributes } from './attributes.js';
import { createHistory } from './history.js';
import { isSong, loadLibrary, toSong, unique } from './library.js';

// Shared by every tool, so attributes looked up in one tool are there in the next.
export const attributes = createAttributes();

// Fully loaded libraries, so switching tools doesn't load everything again.
const libraries = new WeakMap();

// The user's recent plays, newest first, including ones saved on earlier visits.
export const loadRecent = async ({ spotify, user, signal }) => {
    const history = createHistory(localStorage, user.id);
    const plays = await spotify.getRecentPlays({ signal });
    history.add(plays.filter(({ track }) => isSong(track)).map(({ track, playedAt }) => ({ song: toSong(track), playedAt })));
    return history.songs();
};

// Same as loadLibrary, but reuses an earlier complete load.
export const loadCatalog = async ({ spotify, user, signal, onSongs, onTopSongs = () => {} }) => {
    const saved = libraries.get(spotify);
    if (saved) {
        Object.entries(saved.top).forEach(([range, songs]) => onTopSongs(range, songs));
        onSongs(saved.songs);
        return [];
    }

    let songs = [];
    const top = {};
    const failed = await loadLibrary({
        spotify, user, signal,
        onSongs: more => {
            songs = unique([...songs, ...more]);
            onSongs(more);
        },
        onTopSongs: (range, list) => {
            top[range] = list;
            onTopSongs(range, list);
        },
    });
    if (failed.length === 0) {
        libraries.set(spotify, { songs, top });
    }
    return failed;
};
