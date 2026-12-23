import { el } from '../../dom.js';
import { forEachLimit } from '../../pool.js';
import { choice } from '../../songs/parts.js';
import { createCatalogs } from './catalogs.js';
import { artistsToLookUp, sortItems, summarize } from './rank.js';

const PAGE_SIZE = 50;
const PARALLEL_PLAYLISTS = 4;
const ARTISTS_PER_REQUEST = 50;

const count = (number, noun, plural = `${noun}s`) => `${number.toLocaleString()} ${number === 1 ? noun : plural}`;
const perSong = item => (item.count / item.size).toFixed(1);

// The share of an album's or artist's songs the user has. Only a full set shows 100%.
const share = item => {
    const percent = Math.round((item.songs.length / item.size) * 100);
    return `${item.songs.length < item.size ? Math.min(percent, 99) : percent}%`;
};

const KINDS = [{ id: 'albums', label: 'Albums' }, { id: 'artists', label: 'Artists' }];

const rankOptions = (kind, once) => (once
    ? [
        { id: 'count', label: 'Most songs', hint: 'How many of its songs are in your liked songs or playlists.' },
        {
            id: 'perSong',
            label: 'Share of songs',
            hint: kind === 'albums'
                ? 'How many of the album\'s songs you have, out of all of them. Ties go to the one with more songs.'
                : 'How many of the artist\'s released songs you have, out of all of them. Ties go to the one with more songs.',
        },
    ]
    : [
        { id: 'count', label: 'Most appearances', hint: 'Every time one of its songs is in your liked songs or a playlist.' },
        {
            id: 'perSong',
            label: 'Per song',
            hint: kind === 'albums'
                ? 'Appearances divided by how many songs the album has, so short albums can rank high too.'
                : 'Appearances divided by how many songs the artist has released.',
        },
    ]);

export const mount = async (root, { spotify, user, signal }) => {
    const catalogs = createCatalogs({ spotify });
    let liked = [];
    let own = [];
    let followed = null;
    let followedPlaylists = [];
    let includeFollowed = false;
    let found = new Map();
    let lookup = { state: 'waiting', done: 0, total: 0 };
    let summary = null;
    let kind = 'albums';
    let by = 'count';
    let shown = PAGE_SIZE;
    const artistImages = new Map();
    const failed = [];

    // Page parts

    const status = el('p', { className: 'note', role: 'status' });
    const tabs = el('div', { className: 'tabs', role: 'group', ariaLabel: 'Show' });
    const rankChoice = el('div');
    const followedBox = el('input', { type: 'checkbox', id: 'include-followed' });
    const onceBox = el('input', { type: 'checkbox', id: 'count-once' });
    let once = false;
    const lookupNote = el('p', { className: 'note' });
    const leftOutNote = el('p', { className: 'note' });
    const list = el('ol', { className: 'ranking' });
    const showMore = el('button', {
        type: 'button', className: 'show-more', hidden: true,
        onclick: () => {
            shown += PAGE_SIZE;
            renderList();
        },
    }, 'Show more');

    root.append(
        el('p', {}, 'Counts how often songs from each album and artist appear in your liked songs and playlists. '
            + 'A song that is in your liked songs and in two playlists counts 3 times.'),
        status,
        el('div', { className: 'favorites-controls' },
            tabs,
            rankChoice,
            el('div', { className: 'checks' },
                el('label', { className: 'check', htmlFor: 'count-once' }, onceBox, 'Count each song once, even if it\'s in several playlists'),
                el('label', { className: 'check', htmlFor: 'include-followed' }, followedBox, 'Include playlists you follow'))),
        lookupNote,
        leftOutNote,
        list,
        showMore);

    // Rendering

    const renderControls = () => {
        tabs.replaceChildren(...KINDS.map(({ id, label }) => el('button', {
            type: 'button',
            ariaPressed: String(id === kind),
            onclick: () => {
                kind = id;
                shown = PAGE_SIZE;
                render();
            },
        }, label)));
        rankChoice.replaceChildren(choice({
            name: 'rank-by',
            legend: 'Rank by',
            options: rankOptions(kind, once),
            value: by,
            onChange: id => {
                by = id;
                shown = PAGE_SIZE;
                render();
            },
        }));
    };

    // Artist pictures aren't on songs, so they're asked for when the artists are shown.
    const loadArtistImages = async items => {
        const ids = items.map(({ id }) => id).filter(id => !artistImages.has(id));
        for (let i = 0; i < ids.length; i += ARTISTS_PER_REQUEST) {
            const batch = ids.slice(i, i + ARTISTS_PER_REQUEST);
            batch.forEach(id => artistImages.set(id, null));
            try {
                const { artists } = await spotify.get('/artists', { params: { ids: batch.join(',') }, signal });
                for (const artist of artists.filter(Boolean)) {
                    const images = artist.images ?? [];
                    artistImages.set(artist.id, (images[1] ?? images[0])?.url ?? null);
                }
            } catch {
                // Pictures are extra: the list works without them.
            }
        }
        for (const placeholder of list.querySelectorAll('[data-artist]')) {
            const src = artistImages.get(placeholder.dataset.artist);
            if (src) {
                placeholder.replaceWith(el('img', { src, alt: '', loading: 'lazy', className: 'artist-picture' }));
            }
        }
    };

    const songList = item => {
        const songs = el('ol', { className: 'rank-songs' });
        const details = el('details', {}, el('summary', {}, `Your ${count(item.songs.length, 'song')} from ${kind === 'albums' ? 'this album' : 'this artist'}`), songs);
        // Built when opened, since a long list of these is slow to draw up front.
        details.addEventListener('toggle', () => {
            if (details.open && !songs.childElementCount) {
                songs.append(...item.songs.map(song => el('li', {},
                    el('a', { href: song.url, target: '_blank', rel: 'noopener' }, song.name),
                    el('span', { className: 'note' }, ` ${count(song.count, 'time')}: ${song.sources.join(', ')}`))));
            }
        });
        return details;
    };

    const stats = item => {
        const parts = [];
        if (by === 'perSong') {
            parts.push(once ? share(item) : `${perSong(item)} per song`);
        }
        if (!once) {
            parts.push(count(item.count, 'appearance'));
        }
        parts.push(item.size ? `${item.songs.length} of ${count(item.size, 'song')}` : count(item.songs.length, 'song'));
        return parts.join(' · ');
    };

    const picture = item => {
        const src = kind === 'albums' ? item.image : artistImages.get(item.id);
        const className = kind === 'artists' ? 'artist-picture' : '';
        if (src) {
            return el('img', { src, alt: '', loading: 'lazy', className });
        }
        const placeholder = el('div', { className: `no-cover ${className}`.trim() });
        if (kind === 'artists') {
            placeholder.dataset.artist = item.id;
        }
        return placeholder;
    };

    const row = (item, index) => el('li', { className: 'rank-row' },
            el('span', { className: 'rank-number' }, String(index + 1)),
            picture(item),
            el('div', { className: 'rank-text' },
                el('strong', {}, item.name),
                kind === 'albums' ? el('span', {}, item.artist) : null,
                el('span', { className: 'rank-stats' }, stats(item)),
                el('a', { href: item.url, target: '_blank', rel: 'noopener' }, 'Open in Spotify'),
                songList(item)));

    const renderList = () => {
        const items = sortItems(summary[kind], by, { once });
        const waiting = kind === 'artists' && by === 'perSong' && lookup.state !== 'done';

        if (waiting) {
            list.replaceChildren();
            showMore.hidden = true;
            leftOutNote.textContent = lookup.state === 'failed'
                ? "Couldn't look up how many songs each artist has released, so this ranking isn't available."
                : `Counting the songs each artist has released: ${lookup.done.toLocaleString()} of ${count(lookup.total, 'artist')}. The ranking shows up when this finishes.`;
            return;
        }

        const notes = kind === 'albums'
            ? [`Left out: ${count(summary.leftOut.singles, 'single')}, meaning releases with only one song.`]
            : [`Left out: ${count(summary.leftOut.artists, 'artist')} with only one of your songs.`];
        if (kind === 'artists' && by === 'perSong') {
            const unknown = summary.artists.length - items.length;
            if (unknown > 0) {
                notes.push(`${count(unknown, 'artist')} couldn't be looked up, so they're left out too.`);
            }
        }
        leftOutNote.textContent = notes.join(' ');

        const page = items.slice(0, shown);
        list.replaceChildren(...page.map(row));
        showMore.hidden = items.length <= shown;
        if (kind === 'artists') {
            loadArtistImages(page);
        }
    };

    const renderLookup = () => {
        const why = 'This moves songs you saved from singles and compilations to their albums, '
            + 'and counts the songs each artist has released for the per-song ranking.';
        lookupNote.textContent = {
            waiting: '',
            running: `Looking up your artists' releases: ${lookup.done.toLocaleString()} of ${lookup.total.toLocaleString()}. ${why}`,
            done: '',
            failed: "Spotify's request limit stopped the artist lookups, so some songs from singles may be missing from their albums. Reload the page later to try again.",
        }[lookup.state];
    };

    const render = () => {
        renderControls();
        renderLookup();
        renderList();
    };

    const sources = () => [
        { name: 'Liked songs', tracks: liked },
        ...own,
        ...(includeFollowed && followed ? followed : []),
    ];

    const statusText = () => {
        const all = sources();
        const songs = all.reduce((sum, { tracks }) => sum + tracks.length, 0);
        return [
            `${count(songs, 'song')} in your liked songs and ${count(all.length - 1, 'playlist')}.`,
            failed.length > 0 ? `Couldn't load: ${failed.join(', ')}.` : '',
        ].filter(Boolean).join(' ');
    };

    // Loading

    const loadPlaylists = async (playlists, label) => {
        const loaded = [];
        let done = 0;
        await forEachLimit(playlists, PARALLEL_PLAYLISTS, async playlist => {
            try {
                loaded.push({ name: playlist.name, tracks: await spotify.getPlaylistTracks(playlist.id, { signal }) });
            } catch (error) {
                // Only this playlist is affected, unless the login expired, Spotify's
                // request limit was reached or the user left the tool.
                if (error.status === 401 || error.status === 429 || signal.aborted) {
                    throw error;
                }
                failed.push(playlist.name);
            }
            done += 1;
            status.textContent = `Loading ${label}: ${done} of ${playlists.length}.`;
        });
        return loaded;
    };

    // Looks up every artist with at least 2 of the user's songs, then counts again.
    const runLookup = async () => {
        const titles = artistsToLookUp(summary);
        lookup = { state: 'running', done: 0, total: titles.size };
        renderLookup();
        try {
            const result = await catalogs.load(titles, {
                signal,
                onProgress: ({ done, total }) => {
                    // Saved lookups are skipped, so the count starts where they end.
                    lookup = { state: 'running', done: titles.size - total + done, total: titles.size };
                    renderLookup();
                    if (kind === 'artists' && by === 'perSong') {
                        renderList();
                    }
                },
            });
            result.forEach((entry, id) => found.set(id, entry));
            lookup = { ...lookup, state: 'done' };
        } catch (error) {
            if (signal.aborted || error.status === 401) {
                throw error;
            }
            console.error(error);
            lookup = { ...lookup, state: 'failed' };
        }
        summary = summarize(sources(), found);
        status.textContent = statusText();
        render();
    };

    // One lookup at a time. A second request waits for the first, then only asks for
    // artists that are still missing.
    let lookups = Promise.resolve();
    const lookUpArtists = () => {
        // A failed lookup already reported itself, so the next one still runs.
        lookups = lookups.catch(() => {}).then(runLookup);
        return lookups;
    };

    onceBox.addEventListener('change', () => {
        once = onceBox.checked;
        shown = PAGE_SIZE;
        render();
    });

    followedBox.addEventListener('change', async () => {
        includeFollowed = followedBox.checked;
        try {
            if (includeFollowed && !followed) {
                followedBox.disabled = true;
                followed = await loadPlaylists(followedPlaylists, 'playlists you follow');
                followedBox.disabled = false;
            }
            summary = summarize(sources(), found);
            status.textContent = statusText();
            shown = PAGE_SIZE;
            render();
            if (includeFollowed) {
                await lookUpArtists();
            }
        } catch (error) {
            if (signal.aborted) {
                return;
            }
            console.error(error);
            const reasons = {
                401: 'Your login expired. Reload the page and log in again.',
                429: "Spotify's request limit was reached. Try again later.",
            };
            status.textContent = reasons[error.status] ?? "Couldn't load the playlists you follow. Try again later.";
            includeFollowed = followedBox.checked = false;
            followedBox.disabled = false;
        }
    });

    status.textContent = 'Loading your liked songs and playlists…';
    const [likedTracks, playlists] = await Promise.all([
        spotify.getSavedTracks({ signal }),
        spotify.getPlaylists({ signal }),
    ]);
    liked = likedTracks;
    const withSongs = playlists.filter(({ total }) => total > 0);
    followedPlaylists = withSongs.filter(({ ownerId }) => ownerId !== user.id);
    followedBox.disabled = followedPlaylists.length === 0;
    own = await loadPlaylists(withSongs.filter(({ ownerId }) => ownerId === user.id), 'your playlists');

    summary = summarize(sources(), found);
    status.textContent = statusText();
    render();
    await lookUpArtists();
};
