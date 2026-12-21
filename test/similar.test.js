const test = require('node:test');
const assert = require('node:assert/strict');

const match = import('../public/js/tools/similar/match.js');
const library = import('../public/js/songs/library.js');
const attributesModule = import('../public/js/songs/attributes.js');
const suggestionsModule = import('../public/js/tools/similar/suggestions.js');
const historyModule = import('../public/js/songs/history.js');

// Danceability, energy, valence, acousticness, instrumentalness, liveness, speechiness, tempo.
const base = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 120];
const song = id => ({ id, key: id, isrc: `ISRC${id}` });

const track = (id, name, artist, extra) => ({
    id, name, type: 'track', artists: [{ name: artist }], album: { images: [] }, external_ids: { isrc: `isrc${id}` }, ...extra
});

const memoryStorage = () => {
    const data = {};
    return { getItem: key => data[key] ?? null, setItem: (key, value) => { data[key] = value; } };
};

test('the two methods rank a spread-out and a single big difference differently', async () => {
    const { rank } = await match;
    const attributes = new Map([
        ['target', base],
        // Off by 0.1 on all 8, so 0.8 in total and 0.1 at most.
        ['spread', [0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 132]],
        // Off by 0.4 on one, so 0.4 in total and 0.4 at most.
        ['spike', [0.9, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 120]],
    ]);
    const songs = ['target', 'spread', 'spike', 'unknown'].map(song);
    const ids = method => rank(song('target'), songs, attributes, method).map(result => result.song.id);

    assert.deepEqual(ids('total'), ['spike', 'spread']);
    assert.deepEqual(ids('largest'), ['spread', 'spike']);

    const [spike] = rank(song('target'), songs, attributes, 'total');
    assert.equal(spike.match, 95);
});

test('tempo gaps treat half and double speed as the same beat', async () => {
    const { getGaps } = await match;
    const withTempo = bpm => [...base.slice(0, 7), bpm];
    const gap = (a, b) => getGaps(withTempo(a), withTempo(b)).at(-1);
    assert.equal(gap(90, 120), 25);
    assert.equal(gap(71, 142), 0);
    assert.equal(gap(142, 71), 0);
    assert.equal(gap(100, 160), 33);
});

test('keeps one copy of a song and skips local files and episodes', async () => {
    const { toSongs } = await library;
    const songs = toSongs([
        track('1', 'Song', 'Band'), track('2', 'SONG', 'Band'), track('3', 'Song', 'Other'),
        track(null, 'Local', 'Band'), track('4', 'Podcast', 'Host', { type: 'episode' })
    ]);
    assert.deepEqual(songs.map(({ id }) => id), ['1', '3']);
    assert.equal(songs[0].isrc, 'ISRC1');
});

test('search matches every word in title or artist and ignores accents', async () => {
    const { search, toSongs } = await library;
    const songs = toSongs([track('1', 'Halo', 'Beyoncé'), track('2', 'Halo', 'Other')]);
    assert.deepEqual(search(songs, 'beyonce HALO').map(({ id }) => id), ['1']);
    assert.deepEqual(search(songs, 'nothing'), []);
});

test('loads most played lists, and a failed playlist does not stop the rest', async () => {
    const { loadLibrary } = await library;
    const loaded = [];
    const top = {};
    const spotify = {
        getTopTracks: async range => [track(`top-${range}`, range, 'X')],
        getSavedTracks: async () => [track('1', 'A', 'X')],
        getOwnPlaylists: async () => [{ id: 'bad', name: 'Bad' }, { id: 'ok', name: 'Ok' }],
        getPlaylistTracks: async id => {
            if (id === 'bad') {
                throw Object.assign(new Error(), { status: 500 });
            }
            return [track('2', 'B', 'X')];
        }
    };
    const failed = await loadLibrary({
        spotify, user: {}, signal: new AbortController().signal,
        onSongs: songs => loaded.push(...songs),
        onTopSongs: (range, songs) => { top[range] = songs.map(({ id }) => id); }
    });
    assert.deepEqual(failed, ['Bad']);
    assert.deepEqual(top, { short_term: ['top-short_term'], medium_term: ['top-medium_term'], long_term: ['top-long_term'] });
    assert.deepEqual(loaded.map(({ id }) => id).sort(), ['1', '2', 'top-long_term', 'top-medium_term', 'top-short_term']);
});

test('looks songs up by ID, then by ISRC, in batches of 40, and saves them', async () => {
    const { createAttributes } = await attributesModule;
    const values = { danceability: 0.1, energy: 0.2, valence: 0.3, acousticness: 0.4, instrumentalness: 0.5, liveness: 0.6, speechiness: 0.7, tempo: 100 };
    const calls = [];
    const fetch = async url => {
        const ids = new URL(url).searchParams.get('ids').split(',');
        calls.push(ids);
        const content = ids.flatMap(id => {
            if (id === 'ISRC50') {
                return [{ href: 'https://open.spotify.com/track/other', isrc: id, ...values }];
            }
            return id.startsWith('ISRC') || Number(id) >= 50 ? [] : [{ href: `https://open.spotify.com/track/${id}`, isrc: 'x', ...values }];
        });
        return new Response(JSON.stringify({ content }));
    };
    const storage = memoryStorage();
    const songs = Array.from({ length: 52 }, (_, i) => song(String(i)));

    const attributes = createAttributes({ fetch, storage });
    await attributes.load(songs);
    assert.deepEqual(calls.map(ids => ids.length), [40, 12, 2]);
    assert.deepEqual(attributes.get('0'), [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 100]);
    assert.ok(attributes.get('50'), 'found by ISRC');
    assert.equal(attributes.isMissing('51'), true);

    await attributes.load(songs);
    assert.equal(calls.length, 3, 'asks for nothing twice');
    assert.ok(createAttributes({ fetch, storage }).get('0'), 'remembered after a reload');
});

test('collects suggestions from a song known only by ISRC, and does not save them', async () => {
    const { createAttributes } = await attributesModule;
    const { createSuggestions } = await suggestionsModule;
    const values = { danceability: 0.1, energy: 0.2, valence: 0.3, acousticness: 0.4, instrumentalness: 0.5, liveness: 0.6, speechiness: 0.7, tempo: 100 };
    const suggestion = i => ({
        trackTitle: `Song ${i}`, artists: [{ name: 'A' }, { name: 'B' }], isrc: `isrc${i}`, href: `https://open.spotify.com/track/s${i}`
    });
    let next = 0;
    const seeds = [];
    const fetch = async url => {
        const { pathname, searchParams } = new URL(url);
        if (pathname.endsWith('/recommendation')) {
            seeds.push(searchParams.get('seeds'));
            // Every request repeats one song and adds a new one.
            return new Response(JSON.stringify({ content: [suggestion(0), suggestion(++next)] }));
        }
        const content = searchParams.get('ids').split(',').filter(id => id !== 'pick')
            .map(id => ({ id: `recco-${id}`, href: `https://open.spotify.com/track/${id}`, isrc: id, ...values }));
        return new Response(JSON.stringify({ content }));
    };
    const storage = memoryStorage();
    const attributes = createAttributes({ fetch, storage });
    const suggestions = createSuggestions({ attributes, fetch });
    const pick = { id: 'pick', key: 'pick', isrc: 'ISRCPICK' };

    await suggestions.load(pick);
    assert.deepEqual(seeds, Array(3).fill('recco-ISRCPICK'));
    assert.deepEqual(suggestions.get(pick).map(({ id }) => id), ['s0', 's1', 's2', 's3']);
    assert.equal(suggestions.get(pick)[0].key, 'song 0|a, b');
    assert.ok(attributes.get('s1'));
    assert.equal(createAttributes({ fetch, storage }).get('s1'), undefined);

    await suggestions.load(pick);
    assert.equal(suggestions.get(pick).length, 7, 'a second call adds more');
});

test('play history grows across visits, newest first, and is kept per account', async () => {
    const { createHistory } = await historyModule;
    const storage = memoryStorage();
    const play = (id, playedAt) => ({ song: song(id), playedAt });

    createHistory(storage, 'me').add([play('a', '2026-12-01T10:00:00Z'), play('b', '2026-12-01T09:00:00Z')]);
    // Next visit: Spotify shares an overlapping window of plays.
    const history = createHistory(storage, 'me');
    history.add([play('c', '2026-12-02T10:00:00Z'), play('a', '2026-12-01T10:00:00Z'), play('b', '2026-12-02T08:00:00Z')]);

    assert.deepEqual(history.songs().map(({ id }) => id), ['c', 'b', 'a']);
    assert.deepEqual(createHistory(storage, 'someone else').songs(), []);
});
