import { createGetJson } from './http.js';

const API = 'https://api.spotify.com/v1';

// Spotify renamed "track" to "item" in 2026 and may send either. Removed songs
// come back as null and are left out.
const toTracks = entries => entries.map(entry => entry?.item ?? entry?.track).filter(Boolean);

export const createSpotify = (token, options) => {
    const getJson = createGetJson(options);

    // Takes an API path ("/me") or a full URL (the "next" link of a page).
    const get = (path, { params = {}, signal } = {}) => {
        const url = new URL(path.startsWith(API) ? path : API + path);
        for (const [key, value] of Object.entries(params)) {
            url.searchParams.set(key, value);
        }
        return getJson(url.href, { headers: { Authorization: `Bearer ${token}` }, signal });
    };

    // Reads every page of a list.
    const getAll = async (path, { params, signal } = {}) => {
        let page = await get(path, { params, signal });
        const items = [...page.items];

        while (page.next) {
            page = await get(page.next, { signal });
            items.push(...page.items);
        }
        return items;
    };

    const getUser = options => get('/me', options);

    const getPlaylists = async ({ signal } = {}) => {
        const playlists = await getAll('/me/playlists', { params: { limit: 50 }, signal });

        return playlists.filter(Boolean).map(playlist => ({
            id: playlist.id,
            name: playlist.name,
            ownerId: playlist.owner.id,
            images: playlist.images ?? [],
            // Also renamed in 2026, from "tracks" to "items".
            total: (playlist.items ?? playlist.tracks)?.total ?? 0,
        }));
    };

    // The user's own playlists, without empty ones.
    const getOwnPlaylists = async (user, { signal } = {}) =>
        (await getPlaylists({ signal })).filter(({ total, ownerId }) => total > 0 && ownerId === user.id);

    const getPlaylistTracks = async (id, { signal } = {}) =>
        toTracks(await getAll(`/playlists/${id}/items`, { params: { limit: 100 }, signal }));

    const getSavedTracks = async ({ signal } = {}) =>
        toTracks(await getAll('/me/tracks', { params: { limit: 50 }, signal }));

    // Spotify only shares the last 50 plays. Returns { track, playedAt } for each.
    const getRecentPlays = async ({ signal } = {}) => {
        const { items } = await get('/me/player/recently-played', { params: { limit: 50 }, signal });
        return items
            .map(play => ({ track: play?.item ?? play?.track, playedAt: play?.played_at }))
            .filter(({ track, playedAt }) => track && playedAt);
    };

    // range is short_term (about 4 weeks), medium_term (6 months) or long_term (a year).
    const getTopTracks = async (range, { signal } = {}) =>
        (await getAll('/me/top/tracks', { params: { time_range: range, limit: 50 }, signal })).filter(Boolean);

    return {
        get, getAll, getUser, getPlaylists, getOwnPlaylists, getPlaylistTracks, getSavedTracks, getRecentPlays,
        getTopTracks,
    };
};
