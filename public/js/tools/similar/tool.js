import { el } from '../../dom.js';
import { ATTRIBUTES } from '../../songs/attribute-list.js';
import { attributes, loadCatalog, loadRecent } from '../../songs/catalog.js';
import { search, unique } from '../../songs/library.js';
import { attributeNote, choice, comparison, cover, meters, songText, spotifyLink } from '../../songs/parts.js';
import { METHODS, rank } from './match.js';
import { createSuggestions } from './suggestions.js';

const PAGE_SIZE = 50;
const MAX_MATCHES = 25;

const LISTS = [
    { id: 'recent', label: 'Recently played' },
    { id: 'short_term', label: '4 weeks', top: true },
    { id: 'medium_term', label: '6 months', top: true },
    { id: 'long_term', label: 'Past year', top: true },
];

const SOURCES = [
    { id: 'library', label: 'Your library', hint: 'Liked songs, your own playlists, your most played and recent plays.' },
    { id: 'new', label: 'New songs', hint: 'Songs that are not in your library.' },
];

const suggestions = createSuggestions({ attributes });

const count = (number, noun) => `${number.toLocaleString()} ${noun}${number === 1 ? '' : 's'}`;

export const mount = async (root, { spotify, user, signal }) => {
    // The song lists to choose from. A most played list is null until it loads.
    const lists = { recent: [], short_term: null, medium_term: null, long_term: null };
    let listId = 'recent';
    let shownCount = PAGE_SIZE;
    let songs = [];
    let selected = null;
    let source = 'library';
    let method = 'total';
    let libraryState = 'loading';
    let attributeState = 'waiting';
    let suggestionState = 'waiting';
    let failedPlaylists = [];
    const openComparisons = new Set();

    const status = el('p', { className: 'note', role: 'status' });
    const retry = el('button', { type: 'button', hidden: true }, 'Try again');
    const view = el('div');
    const credit = el('p', { className: 'note credit' },
        'Song attributes and new songs come from ',
        el('a', { href: 'https://reccobeats.com', target: '_blank', rel: 'noopener' }, 'ReccoBeats'),
        '. The IDs of your songs are sent there to look them up, without your name or account.');
    root.append(status, retry, view, credit);

    const checked = () => songs.filter(({ id }) => attributes.get(id) || attributes.isMissing(id)).length;

    const isLoading = () => libraryState === 'loading' || attributeState === 'loading';
    const hasFailed = () => libraryState === 'failed' || attributeState === 'failed';

    const updateStatus = () => {
        const parts = [];
        if (libraryState === 'loading') {
            parts.push(`Loading your songs. ${count(songs.length, 'song')} so far.`);
        } else if (libraryState === 'failed') {
            parts.push(`Couldn't load all of your songs. ${count(songs.length, 'song')} loaded.`);
        } else if (attributeState === 'loading') {
            parts.push(`Looking up song attributes: ${checked().toLocaleString()} of ${count(songs.length, 'song')}.`);
        } else if (attributeState === 'done') {
            const missing = songs.filter(({ id }) => attributes.isMissing(id)).length;
            parts.push(`${count(songs.length, 'song')} in your library.`);
            if (missing > 0) {
                parts.push(`${count(missing, 'song')} can't be compared because ReccoBeats doesn't have ${missing === 1 ? 'it' : 'them'}.`);
            }
        }
        if (attributeState === 'failed') {
            parts.push("Couldn't reach ReccoBeats, so some songs are missing from the results.");
        }
        if (failedPlaylists.length > 0) {
            parts.push(`Couldn't load: ${failedPlaylists.join(', ')}.`);
        }
        status.textContent = parts.join(' ');
        retry.hidden = isLoading() || !hasFailed();
    };

    // Choosing a song

    const searchBox = el('input', {
        type: 'search', id: 'song-search', placeholder: 'Title or artist', autocomplete: 'off',
    });
    const tabs = el('div', { className: 'tabs', role: 'group', ariaLabel: 'Song lists' });
    const listNote = el('p', { className: 'note list-note' });
    const list = el('ul', { className: 'songs' });
    const showMore = el('button', {
        type: 'button', className: 'show-more',
        onclick: () => {
            shownCount += PAGE_SIZE;
            renderList();
        },
    }, 'Show more');
    const historyNote = el('p', { className: 'note' },
        'Spotify only shares your last 50 plays. This page saves each play it sees in this browser, so the list grows every time you come back.');
    const picker = el('div', {},
        el('label', { className: 'search-label', htmlFor: 'song-search' }, 'Search your songs'),
        searchBox, tabs, listNote, list, showMore, historyNote);

    const listTitle = (found, query) => {
        if (query) {
            if (found.length > 0) {
                return `${found.length.toLocaleString()} ${found.length === 1 ? 'match' : 'matches'}`;
            }
            return libraryState === 'loading' ? 'No matches yet. Your songs are still loading.' : 'No matches';
        }
        if (!lists[listId]) {
            return 'Loading…';
        }
        if (found.length === 0) {
            return listId === 'recent' ? 'No recent plays yet.' : 'Spotify has no most played songs for this period yet.';
        }
        return count(found.length, 'song');
    };

    const tab = ({ id, label, top }) => el('button', {
        type: 'button',
        ariaLabel: top ? `Most played: ${label}` : label,
        ariaPressed: String(id === listId),
        onclick: () => {
            listId = id;
            shownCount = PAGE_SIZE;
            renderList();
        },
    }, label);

    const renderTabs = () => tabs.replaceChildren(
        ...LISTS.filter(({ top }) => !top).map(tab),
        el('span', { className: 'tabs-group' }, 'Most played:', ...LISTS.filter(({ top }) => top).map(tab)));

    const renderList = () => {
        const query = searchBox.value.trim();
        const found = query ? search(songs, query) : lists[listId] ?? [];
        const shown = found.slice(0, shownCount);

        renderTabs();
        tabs.hidden = Boolean(query);
        listNote.textContent = listTitle(found, query);
        list.replaceChildren(...shown.map(song => el('li', {},
            el('button', { type: 'button', className: 'song', onclick: () => select(song) },
                cover(song),
                songText(song, attributes.isMissing(song.id) ? el('em', {}, 'No data, so it can\'t be compared') : null)))));
        showMore.hidden = shown.length >= found.length;
        historyNote.hidden = Boolean(query) || listId !== 'recent';
    };
    searchBox.addEventListener('input', () => {
        shownCount = PAGE_SIZE;
        renderList();
    });

    // Showing similar songs

    const matchRow = ({ song, gaps, match }) => {
        const largest = gaps.indexOf(Math.max(...gaps));
        const details = el('details', { open: openComparisons.has(song.id) },
            el('summary', {}, `Biggest gap: ${ATTRIBUTES[largest].label}, ${gaps[largest]}`),
            comparison(attributes.get(selected.id), attributes.get(song.id), gaps));
        details.addEventListener('toggle', () =>
            details.open ? openComparisons.add(song.id) : openComparisons.delete(song.id));

        return el('li', { className: 'match' },
            el('div', { className: 'song' }, cover(song), songText(song),
                el('span', { className: 'match-score' }, `${Math.round(match)}%`)),
            el('div', { className: 'match-actions' },
                el('button', { type: 'button', onclick: () => select(song) }, 'Find similar'),
                spotifyLink(song)),
            details);
    };

    const matches = el('ol', { className: 'matches' });
    const matchesNote = el('p', { className: 'note', role: 'status' });
    const findMore = el('button', { type: 'button', className: 'find-more', onclick: () => loadSuggestions(selected) });

    const newSongs = () => {
        const keys = new Set(songs.map(({ key }) => key));
        const isrcs = new Set(songs.map(({ isrc }) => isrc).filter(Boolean));
        return suggestions.get(selected).filter(({ key, isrc }) => !keys.has(key) && !isrcs.has(isrc));
    };

    const getMatchesNote = found => {
        if (source === 'library') {
            if (isLoading()) {
                return 'Still comparing. These results may change.';
            }
            return found > 0 ? '' : 'No other songs in your library to compare with.';
        }
        if (suggestionState === 'loading') {
            return 'Looking for new songs…';
        }
        if (suggestionState === 'failed') {
            return "Couldn't get new songs from ReccoBeats.";
        }
        return found > 0
            ? `The closest of ${count(found, 'new song')}. They can be any genre or language, because the attributes don't cover that.`
            : 'No new songs found for this one.';
    };

    const renderMatches = () => {
        const ranked = rank(selected, source === 'new' ? newSongs() : songs, attributes, method);
        matches.replaceChildren(...ranked.slice(0, MAX_MATCHES).map(matchRow));
        matchesNote.textContent = getMatchesNote(ranked.length);

        findMore.hidden = source !== 'new' || suggestionState === 'loading';
        findMore.textContent = suggestionState === 'failed' ? 'Try again' : 'Look for closer matches';
    };

    const loadSuggestions = async song => {
        const isCurrent = () => selected === song && !signal.aborted;
        suggestionState = 'loading';
        renderMatches();
        try {
            await suggestions.load(song, { signal });
            if (isCurrent()) {
                suggestionState = 'done';
            }
        } catch (error) {
            if (isCurrent()) {
                console.error(error);
                suggestionState = 'failed';
            }
        }
        if (isCurrent()) {
            renderMatches();
        }
    };

    // Shows matches from the chosen source, and looks for new songs the first time.
    const showMatches = () => {
        if (source === 'new' && suggestionState === 'waiting') {
            loadSuggestions(selected);
        } else {
            renderMatches();
        }
    };

    const renderSelected = () => {
        const back = el('button', { type: 'button', className: 'change-song', onclick: () => select(null) }, 'Choose another song');
        const header = el('div', { className: 'selected' }, cover(selected), songText(selected, spotifyLink(selected)));
        const page = [back, header];

        if (attributes.get(selected.id)) {
            page.push(
                meters(attributes.get(selected.id)),
                attributeNote(),
                el('div', { className: 'choices' },
                    choice({
                        name: 'source', legend: 'Where to look', options: SOURCES, value: source,
                        onChange: id => {
                            source = id;
                            showMatches();
                        },
                    }),
                    choice({
                        name: 'method', legend: 'How to compare', value: method,
                        options: Object.entries(METHODS).map(([id, text]) => ({ id, ...text })),
                        onChange: id => {
                            method = id;
                            renderMatches();
                        },
                    })),
                el('h2', {}, 'Most similar songs'), matchesNote, matches, findMore);
            showMatches();
        } else if (attributes.isMissing(selected.id)) {
            page.push(el('p', { className: 'message' }, "ReccoBeats doesn't have this song, so it can't be compared."));
        } else if (attributeState === 'failed') {
            page.push(el('p', { className: 'message' }, "Couldn't load this song's attributes."));
        } else {
            page.push(el('p', { className: 'note' }, "Loading this song's attributes…"));
        }
        view.replaceChildren(...page);
    };

    const select = async song => {
        selected = song;
        suggestionState = song && suggestions.get(song).length > 0 ? 'done' : 'waiting';
        openComparisons.clear();
        if (!song) {
            view.replaceChildren(picker);
            renderList();
            return;
        }
        renderSelected();
        window.scrollTo(0, 0);

        // Don't make the user wait for the whole library to see this song.
        if (!attributes.get(song.id) && !attributes.isMissing(song.id)) {
            await loadAttributes([song]);
            if (selected === song && !signal.aborted) {
                renderSelected();
            }
        }
    };

    // Loading

    const loadAttributes = async wanted => {
        try {
            await attributes.load(wanted, {
                signal,
                onProgress: () => {
                    updateStatus();
                    if (selected && attributes.get(selected.id) && matches.isConnected) {
                        renderMatches();
                    }
                },
            });
            return true;
        } catch (error) {
            if (!signal.aborted) {
                console.error(error);
                attributeState = 'failed';
                updateStatus();
            }
            return false;
        }
    };

    const addSongs = more => {
        songs = unique([...songs, ...more]);
        updateStatus();
        if (!selected && searchBox.value.trim()) {
            renderList();
        }
    };

    const addTopSongs = (range, top) => {
        lists[range] = top;
        if (!selected && listId === range) {
            renderList();
        }
    };

    const run = async () => {
        libraryState = 'loading';
        attributeState = 'waiting';
        failedPlaylists = [];
        updateStatus();

        try {
            failedPlaylists = await loadCatalog({ spotify, user, signal, onSongs: addSongs, onTopSongs: addTopSongs });
            libraryState = 'done';
        } catch (error) {
            if (error.status === 401 || error.status === 403 || signal.aborted) {
                throw error;
            }
            console.error(error);
            libraryState = 'failed';
        }

        attributeState = 'loading';
        updateStatus();
        if (await loadAttributes(songs)) {
            attributeState = 'done';
        }
        if (signal.aborted) {
            return;
        }
        updateStatus();
        if (!selected) {
            renderList();
        } else if (matches.isConnected) {
            renderMatches();
        } else {
            renderSelected();
        }
    };

    status.textContent = 'Loading your recently played songs…';
    lists.recent = await loadRecent({ spotify, user, signal });
    songs = lists.recent;
    select(null);

    await run();
    while (hasFailed() && !signal.aborted) {
        await new Promise(resolve => {
            retry.onclick = resolve;
        });
        await run();
    }
};
