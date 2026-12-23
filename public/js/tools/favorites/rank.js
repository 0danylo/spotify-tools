// Counts how often songs from each album and artist appear in the user's liked songs
// and playlists. No requests here, so it can be tested on its own.

const simplify = text => text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

// The song without what differs between releases: "Song - 2011 Remaster",
// "Song (feat. X)" and "Song (Live)" are all "song".
export const songTitle = name => {
    const base = name.split(/\s+[-–—]\s+|\s*[([]/)[0];
    return simplify(base.trim() ? base : name);
};

// Words that mark another edition of the same album.
const EDITION = /\b(deluxe|remaster(ed)?|edition|expanded|anniversary|bonus|special|reissue|explicit|clean|version|collector'?s|super|complete|mono|stereo|legacy|extended|platinum|tour)\b/i;

// The album without its edition: "Album (Deluxe Edition)" and "Album - Remastered"
// are both "album".
export const albumTitle = name => {
    let text = name.trim();
    let previous;
    do {
        previous = text;
        text = text
            .replace(/\s*[([]([^()[\]]*)[)\]]\s*$/, (whole, inner) => (EDITION.test(inner) ? '' : whole))
            .replace(/\s+[-–—]\s+([^-–—]*)$/, (whole, inner) => (EDITION.test(inner) ? '' : whole));
    } while (text && text !== previous);
    return simplify(text || name);
};

const pickImage = images => (images?.[1] ?? images?.[0])?.url ?? null;

// The parts of a Spotify album that the ranking uses. Editions share a key.
export const toRelease = album => {
    const artist = album.artists?.[0];
    return {
        key: `${artist?.id}|${albumTitle(album.name)}`,
        id: album.id,
        name: album.name,
        type: album.album_type,
        tracks: album.total_tracks ?? 0,
        date: album.release_date ?? '',
        image: pickImage(album.images),
        artist: artist?.name ?? '',
    };
};

// Local files, podcast episodes and songs without an album can't be counted.
const isCountable = track => track?.id && track.type !== 'episode' && track.album?.id && track.artists?.[0]?.id;

// The first release on a real album, by date. Singles, EPs and compilations lose.
const earliestAlbum = releases => releases
    .filter(({ type }) => type === 'album')
    .sort((a, b) => a.date.localeCompare(b.date))[0];

const byName = (a, b) => a.name.localeCompare(b.name);

/*
 * sources: [{ name, tracks }], where tracks are Spotify track objects.
 * catalogs: Map from artist ID to { songs, albums, standards }, where songs is how many
 * songs the artist has released, albums maps a song title to the album it first came
 * out on, and standards maps an album title to its edition with the fewest songs.
 *
 * Returns { albums, artists, leftOut }. Every album and artist has count (appearances),
 * songs (the user's songs from it, each with count and sources) and size (how many
 * songs it has, or null if not known yet).
 */
export const summarize = (sources, catalogs = new Map()) => {
    const songs = new Map();

    for (const source of sources) {
        // A song counts once per playlist, even if it's in there twice.
        const seen = new Set();
        for (const track of source.tracks) {
            if (!isCountable(track)) {
                continue;
            }
            const title = songTitle(track.name);
            const key = `${track.artists[0].id}|${title}`;
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);

            if (!songs.has(key)) {
                songs.set(key, {
                    key,
                    title,
                    name: track.name,
                    artists: track.artists.filter(({ id }) => id),
                    url: `https://open.spotify.com/track/${track.id}`,
                    count: 0,
                    sources: [],
                    releases: new Map(),
                });
            }
            const song = songs.get(key);
            song.count += 1;
            song.sources.push(source.name);
            const release = toRelease(track.album);
            song.releases.set(release.id, release);
        }
    }

    const albums = new Map();
    const artists = new Map();

    for (const song of songs.values()) {
        const releases = [...song.releases.values()];
        // Songs saved from a single or a compilation go to the album they're on: one
        // seen in the user's own songs, or else one from the artist's releases.
        const album = earliestAlbum(releases)
            ?? catalogs.get(song.artists[0].id)?.albums[song.title]
            ?? releases.sort((a, b) => b.tracks - a.tracks)[0];

        if (!albums.has(album.key)) {
            albums.set(album.key, { ...album, url: `https://open.spotify.com/album/${album.id}`, count: 0, songs: [], editions: [] });
        }
        const group = albums.get(album.key);
        group.count += song.count;
        group.songs.push(song);
        // Every edition of this album the user has songs from, to find the standard one.
        for (const release of [album, ...releases]) {
            if (release.key === album.key) {
                group.editions.push(release);
            }
        }

        for (const { id, name } of song.artists) {
            if (!artists.has(id)) {
                artists.set(id, { id, name, url: `https://open.spotify.com/artist/${id}`, count: 0, songs: [] });
            }
            const artist = artists.get(id);
            if (!artist.songs.includes(song)) {
                artist.count += song.count;
                artist.songs.push(song);
            }
        }
    }

    const albumList = [...albums.values()].map(({ editions, ...group }) => {
        // The standard edition is the one with the fewest songs, also counting editions
        // the user has no songs from. Bonus tracks can push the user's songs past it, so
        // the size is never below them.
        const split = group.key.indexOf('|');
        const known = catalogs.get(group.key.slice(0, split))?.standards?.[group.key.slice(split + 1)];
        const standard = [...editions, ...(known ? [known] : [])].reduce((a, b) => (b.tracks < a.tracks ? b : a));
        return {
            ...group,
            name: standard.name,
            id: standard.id,
            url: `https://open.spotify.com/album/${standard.id}`,
            image: group.image ?? standard.image,
            size: Math.max(standard.tracks, group.songs.length),
        };
    });
    const artistList = [...artists.values()].map(artist => {
        const released = catalogs.get(artist.id)?.songs;
        return { ...artist, size: released === undefined ? null : Math.max(released, artist.songs.length) };
    });

    // Singles (one song) and artists with only one of the user's songs would top the
    // per-song ranking without saying much, so they're left out.
    const keptAlbums = albumList.filter(({ size }) => size > 1);
    const keptArtists = artistList.filter(({ songs: theirs }) => theirs.length > 1);

    for (const item of [...keptAlbums, ...keptArtists]) {
        item.songs.sort((a, b) => b.count - a.count || byName(a, b));
    }

    return {
        albums: keptAlbums,
        artists: keptArtists,
        leftOut: { singles: albumList.length - keptAlbums.length, artists: artistList.length - keptArtists.length },
    };
};

// How much an item counts: every appearance, or with once set, each song once.
export const amount = (item, { once = false } = {}) => (once ? item.songs.length : item.count);

// by is 'count' (the amount) or 'perSong' (the amount divided by size). Items without a
// known size can't be ranked per song and are left out. Ties go to more songs.
export const sortItems = (items, by, { once = false } = {}) => {
    const perSong = item => amount(item, { once }) / item.size;
    const list = by === 'perSong' ? items.filter(({ size }) => size) : [...items];
    return list.sort((a, b) => (by === 'perSong' ? perSong(b) - perSong(a) : 0)
        || amount(b, { once }) - amount(a, { once })
        || b.songs.length - a.songs.length
        || b.count - a.count
        || byName(a, b));
};

// Every artist with at least 2 of the user's songs, with their song titles. These
// are the artists whose releases are worth looking up.
export const artistsToLookUp = summary => new Map(summary.artists.map(({ id, songs }) =>
    [id, new Set(songs.map(({ title }) => title))]));
