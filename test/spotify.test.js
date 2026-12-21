const test = require('node:test');
const assert = require('node:assert/strict');

const client = import('../public/js/spotify.js');

const reply = (body, { status = 200, headers = {} } = {}) =>
    new Response(JSON.stringify(body), { status, headers });

// Serves a list in pages the way Spotify does, with a "next" link.
const paged = all => async url => {
    const { origin, pathname, searchParams } = new URL(url);
    const limit = Number(searchParams.get('limit'));
    const offset = Number(searchParams.get('offset') ?? 0);
    const end = offset + limit;
    return reply({
        items: all.slice(offset, end),
        next: end < all.length ? `${origin}${pathname}?offset=${end}&limit=${limit}` : null
    });
};

const playlist = (i, extra) => ({ id: `p${i}`, name: `Playlist ${i}`, owner: { id: 'me' }, images: null, ...extra });

test('reads every playlist across pages', async () => {
    const { createSpotify } = await client;
    const all = Array.from({ length: 120 }, (_, i) => playlist(i, { items: { total: i } }));
    const playlists = await createSpotify('token', { fetch: paged(all) }).getPlaylists();
    assert.deepEqual(playlists.map(p => p.id), all.map(p => p.id));
});

test('reads song counts from the new and old field names', async () => {
    const { createSpotify } = await client;
    const all = [playlist(0, { items: { total: 3 } }), playlist(1, { tracks: { total: 4 } }), playlist(2)];
    const playlists = await createSpotify('token', { fetch: paged(all) }).getPlaylists();
    assert.deepEqual(playlists.map(p => p.total), [3, 4, 0]);
    assert.deepEqual(playlists[0].images, []);
});

test('reads songs from the new and old field names and drops removed ones', async () => {
    const { createSpotify } = await client;
    const all = [{ item: { id: 'a' } }, { track: { id: 'b' } }, { item: null }, { track: null }, null];
    const tracks = await createSpotify('token', { fetch: paged(all) }).getPlaylistTracks('p');
    assert.deepEqual(tracks.map(t => t.id), ['a', 'b']);
});

test('reads recent plays with their time and every page of most played songs', async () => {
    const { createSpotify } = await client;
    const fetch = async url => {
        const { pathname } = new URL(url);
        if (pathname.endsWith('recently-played')) {
            return reply({ items: [
                { track: { id: 'a' }, played_at: '2026-12-01T10:00:00Z' },
                { item: { id: 'b' }, played_at: '2026-12-01T09:00:00Z' },
                { track: null, played_at: '2026-12-01T08:00:00Z' }
            ] });
        }
        return paged(Array.from({ length: 70 }, (_, i) => ({ id: `t${i}` })))(url);
    };
    const spotify = createSpotify('token', { fetch });
    assert.deepEqual(await spotify.getRecentPlays(), [
        { track: { id: 'a' }, playedAt: '2026-12-01T10:00:00Z' },
        { track: { id: 'b' }, playedAt: '2026-12-01T09:00:00Z' }
    ]);
    assert.equal((await spotify.getTopTracks('long_term')).length, 70);
});

test('waits and retries when rate limited', async () => {
    const { createSpotify } = await client;
    const replies = [
        reply({}, { status: 429, headers: { 'Retry-After': '7' } }),
        reply({}, { status: 429 }),
        reply({ id: 'me' })
    ];
    const waits = [];
    const spotify = createSpotify('token', {
        fetch: async () => replies.shift(),
        sleep: async seconds => waits.push(seconds)
    });
    assert.deepEqual(await spotify.getUser(), { id: 'me' });
    assert.deepEqual(waits, [7, 2]);
});

test('gives up on a long rate limit and on other errors', async () => {
    const { createSpotify } = await client;
    const failing = (status, headers) => createSpotify('token', {
        fetch: async () => reply({}, { status, headers }),
        sleep: async () => assert.fail('should not wait')
    }).getUser();

    await assert.rejects(failing(429, { 'Retry-After': '3600' }), { status: 429 });
    await assert.rejects(failing(401), { status: 401 });
});

test('does not retry once the quota is used up', async () => {
    const { createSpotify } = await client;
    const spotify = createSpotify('token', {
        fetch: async () => reply({ error: { status: 429, reason: 'QUOTA_EXCEEDED' } }, { status: 429 }),
        sleep: async () => assert.fail('should not wait')
    });
    await assert.rejects(spotify.getUser(), { status: 429, reason: 'QUOTA_EXCEEDED' });
});
