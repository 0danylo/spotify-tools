const test = require('node:test');
const assert = require('node:assert/strict');

const rank = import('../public/js/tools/favorites/rank.js');
const catalogsModule = import('../public/js/tools/favorites/catalogs.js');

const artist = (id, name = id.toUpperCase()) => ({ id, name });
const album = (id, name, { type = 'album', tracks = 10, date = '2010-01-01', by = [artist('a')] } = {}) =>
    ({ id, name, album_type: type, total_tracks: tracks, release_date: date, artists: by, images: [] });
let trackNumber = 0;
const track = (name, onAlbum, by = onAlbum.artists) => ({ id: `t${trackNumber++}`, type: 'track', name, artists: by, album: onAlbum });

test('titles drop release details, album names drop editions', async () => {
    const { songTitle, albumTitle } = await rank;
    assert.equal(songTitle('Song - 2011 Remaster'), 'song');
    assert.equal(songTitle('Song (feat. Someone)'), 'song');
    assert.equal(songTitle('Señorita [Live]'), 'senorita');
    assert.equal(songTitle("(I Can't Get No) Satisfaction"), 'i can t get no satisfaction');
    assert.equal(albumTitle('Album (Deluxe Edition)'), 'album');
    assert.equal(albumTitle('Album - Remastered 2015'), 'album');
    assert.equal(albumTitle('Album (Super Deluxe) [Remastered]'), 'album');
    assert.equal(albumTitle('Live at Wembley (1986)'), 'live at wembley 1986');
});

test('counts a song once per playlist and once per place it appears', async () => {
    const { summarize } = await rank;
    const first = album('al1', 'First', { tracks: 3 });
    const one = track('One', first);
    const two = track('Two', first);
    const summary = summarize([
        { name: 'Liked songs', tracks: [one, two] },
        { name: 'Mix', tracks: [one, one, two] },
        { name: 'Other', tracks: [one] },
    ]);
    const [group] = summary.albums;
    assert.equal(group.count, 5);
    assert.equal(group.size, 3);
    assert.deepEqual(group.songs.map(({ name, count }) => [name, count]), [['One', 3], ['Two', 2]]);
    assert.deepEqual(group.songs[0].sources, ['Liked songs', 'Mix', 'Other']);
});

test('editions merge and the standard edition sets the size', async () => {
    const { summarize } = await rank;
    const standard = album('std', 'Album', { tracks: 10 });
    const deluxe = album('dlx', 'Album (Deluxe Edition)', { tracks: 16 });
    const summary = summarize([{ name: 'Liked songs', tracks: [track('A', standard), track('B', deluxe), track('C', deluxe)] }]);
    assert.equal(summary.albums.length, 1);
    assert.equal(summary.albums[0].name, 'Album');
    assert.equal(summary.albums[0].size, 10);
    assert.equal(summary.albums[0].count, 3);
});

test('songs from singles and compilations move to their album', async () => {
    const { summarize } = await rank;
    const main = album('main', 'Main', { date: '2012-05-01' });
    const single = album('sgl', 'Hit', { type: 'single', tracks: 1, date: '2012-01-01' });
    const hits = album('best', 'Greatest Hits', { type: 'compilation', tracks: 20, date: '2020-01-01' });
    const summary = summarize([
        { name: 'Liked songs', tracks: [track('Hit', main), track('Deep cut', main)] },
        { name: 'Mix', tracks: [track('Hit', single), track('Deep cut - Remastered', hits)] },
    ]);
    assert.deepEqual(summary.albums.map(({ name, count }) => [name, count]), [['Main', 4]]);
    assert.equal(summary.leftOut.singles, 0);
});

test('a song only saved from a single uses the artist releases, or is left out', async () => {
    const { summarize, toRelease } = await rank;
    const single = album('sgl', 'Hit', { type: 'single', tracks: 1 });
    const sources = [{ name: 'Liked songs', tracks: [track('Hit', single)] }];
    assert.equal(summarize(sources).albums.length, 0);
    assert.equal(summarize(sources).leftOut.singles, 1);

    const main = toRelease(album('main', 'Main', { tracks: 12 }));
    const catalogs = new Map([['a', { songs: 40, albums: { hit: main } }]]);
    const [group] = summarize(sources, catalogs).albums;
    assert.equal(group.name, 'Main');
    assert.equal(group.size, 12);
});

test('artists count every song they are on and need at least 2 of the user songs', async () => {
    const { summarize, sortItems } = await rank;
    const shared = album('x', 'Duets', { by: [artist('a')] });
    const solo = album('y', 'Solo', { by: [artist('b')] });
    const summary = summarize([{
        name: 'Liked songs',
        tracks: [
            track('One', shared, [artist('a'), artist('b')]),
            track('Two', shared, [artist('a')]),
            track('Three', solo, [artist('b')]),
            track('Four', album('z', 'Other', { by: [artist('c')] }), [artist('c')]),
        ],
    }]);
    assert.deepEqual(sortItems(summary.artists, 'count').map(({ id, count }) => [id, count]), [['a', 2], ['b', 2]]);
    assert.equal(summary.leftOut.artists, 1);
    // Without the artist's releases there is no size, so no per-song ranking yet.
    assert.equal(summary.artists[0].size, null);
    assert.deepEqual(sortItems(summary.artists, 'perSong'), []);
});

test('per song ranking divides appearances by size', async () => {
    const { summarize, sortItems } = await rank;
    const big = album('big', 'Big', { tracks: 20 });
    const small = album('small', 'Small', { tracks: 4, by: [artist('b')] });
    const summary = summarize([
        { name: 'Liked songs', tracks: [track('A', big), track('B', big), track('C', big), track('D', small), track('E', small)] },
    ]);
    assert.deepEqual(sortItems(summary.albums, 'count').map(({ name }) => name), ['Big', 'Small']);
    assert.deepEqual(sortItems(summary.albums, 'perSong').map(({ name }) => name), ['Small', 'Big']);
});

test('artist lookups count released songs, find first albums and are saved', async () => {
    const { createCatalogs } = await catalogsModule;
    const releases = [
        album('debut', 'Debut', { tracks: 3, date: '2001-01-01' }),
        album('later', 'Later', { tracks: 2, date: '2005-01-01' }),
        album('s1', 'Hit', { type: 'single', tracks: 1, date: '2000-06-01' }),
    ];
    const trackLists = { debut: ['Hit', 'Two', 'Three'], later: ['Hit - Live', 'Four'] };
    const calls = [];
    const spotify = {
        getAll: async path => {
            calls.push(path);
            return releases;
        },
        get: async (path, { params }) => {
            calls.push(`${path}?${params.ids}`);
            return { albums: params.ids.split(',').map(id => ({ id, tracks: { items: trackLists[id].map(name => ({ name })) } })) };
        },
    };
    const store = new Map();
    const storage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
    const titles = new Map([['a', new Set(['hit', 'four'])]]);

    const result = await createCatalogs({ spotify, storage }).load(titles);
    const entry = result.get('a');
    assert.equal(entry.songs, 4);
    assert.equal(entry.albums.hit.name, 'Debut');
    assert.equal(entry.albums.four.name, 'Later');
    // The one-song single isn't fetched; the two albums share one request.
    assert.deepEqual(calls, ['/artists/a/albums', '/albums?debut,later']);

    // A second load reads the saved result without asking Spotify.
    calls.length = 0;
    const again = await createCatalogs({ spotify, storage }).load(titles);
    assert.equal(again.get('a').albums.hit.name, 'Debut');
    assert.deepEqual(calls, []);

    // A new song by the artist means looking again.
    await createCatalogs({ spotify, storage }).load(new Map([['a', new Set(['hit', 'four', 'new one'])]]));
    assert.equal(calls[0], '/artists/a/albums');
});

test('a failed artist lookup skips that artist only', async () => {
    const { createCatalogs } = await catalogsModule;
    const spotify = {
        getAll: async path => {
            if (path.includes('/bad/')) {
                throw Object.assign(new Error('Not found'), { status: 404 });
            }
            return [album('only', 'Only', { tracks: 1 })];
        },
        get: async () => ({ albums: [] }),
    };
    const result = await createCatalogs({ spotify, storage: null }).load(new Map([['good', new Set(['x'])], ['bad', new Set(['y'])]]));
    assert.deepEqual([...result.keys()], ['good']);
});

test('the standard edition comes from the artist releases when the user only has the deluxe one', async () => {
    const { summarize } = await rank;
    const { createCatalogs } = await catalogsModule;
    const deluxe = album('dlx', 'Album (Deluxe)', { tracks: 18, date: '2015-03-01' });
    const standard = album('std', 'Album', { tracks: 11, date: '2015-03-01' });
    const spotify = {
        getAll: async () => [standard, deluxe],
        get: async (path, { params }) => ({
            albums: params.ids.split(',').map(id => ({ id, tracks: { items: [{ name: 'One' }, { name: 'Two' }] } })),
        }),
    };
    const catalogs = await createCatalogs({ spotify, storage: null }).load(new Map([['a', new Set(['one', 'two'])]]));
    const sources = [{ name: 'Liked songs', tracks: [track('One', deluxe), track('Two', deluxe)] }];

    assert.deepEqual(summarize(sources).albums.map(({ name, size }) => [name, size]), [['Album (Deluxe)', 18]]);
    assert.deepEqual(summarize(sources, catalogs).albums.map(({ name, size }) => [name, size]), [['Album', 11]]);
});

test('counting each song once ranks by songs and share, ties going to more songs', async () => {
    const { summarize, sortItems } = await rank;
    const often = album('often', 'Often', { tracks: 10 });
    const full = album('full', 'Full', { tracks: 3, by: [artist('b')] });
    const fullBig = album('big', 'Full and big', { tracks: 5, by: [artist('c')] });
    const one = track('Hit', often);
    const summary = summarize([
        { name: 'Liked songs', tracks: [one, track('Two', often), ...['A', 'B', 'C'].map(n => track(n, full)), ...['D', 'E', 'F', 'G', 'H'].map(n => track(n, fullBig))] },
        ...['Mix 1', 'Mix 2', 'Mix 3', 'Mix 4', 'Mix 5'].map(name => ({ name, tracks: [one] })),
    ]);
    const names = (by, once) => sortItems(summary.albums, by, { once }).map(({ name }) => name);

    // With repeats, the album with one song in every playlist leads.
    assert.deepEqual(names('count', false), ['Often', 'Full and big', 'Full']);
    // Each song once: the most songs lead.
    assert.deepEqual(names('count', true), ['Full and big', 'Full', 'Often']);
    // Share of songs: both full albums are at 100%, and the bigger one wins the tie.
    assert.deepEqual(names('perSong', true), ['Full and big', 'Full', 'Often']);
});
