import { unique } from './library.js';

const MAX_PLAYS = 2000;

// Spotify only shares the last 50 plays. This keeps every play it has shared in
// the browser, so the list grows each time the user visits. Kept per Spotify
// account, in case several people use the same browser.
export const createHistory = (storage, userId) => {
    const key = `recent_plays:${userId}`;

    const read = () => {
        try {
            return JSON.parse(storage.getItem(key)) ?? [];
        } catch {
            return [];
        }
    };
    let plays = read();

    // Takes plays as { song, playedAt } with playedAt as an ISO date.
    const add = newPlays => {
        const byPlay = new Map([...plays, ...newPlays].map(play => [`${play.playedAt}|${play.song.id}`, play]));
        plays = [...byPlay.values()]
            .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
            .slice(0, MAX_PLAYS);
        try {
            storage.setItem(key, JSON.stringify(plays));
        } catch {
            // Storage is full or blocked. The list then only shows this visit's plays.
        }
    };

    // Each song once, most recently played first.
    const songs = () => unique(plays.map(({ song }) => song));

    return { add, songs };
};
