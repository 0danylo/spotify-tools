import { createGetJson } from '../http.js';
import { forEachLimit } from '../pool.js';
import { ATTRIBUTES } from './attribute-list.js';

// Spotify stopped giving small apps these numbers in 2024. ReccoBeats serves the
// same ones for free and looks songs up by Spotify ID or by ISRC, the code that
// identifies a recording.
const API = 'https://api.reccobeats.com/v1/audio-features';
const BATCH_SIZE = 40;
const PARALLEL_BATCHES = 2;
const STORAGE_KEY = 'song_attributes';

const inBatches = items => {
    const batches = [];
    for (let i = 0; i < items.length; i += BATCH_SIZE) {
        batches.push(items.slice(i, i + BATCH_SIZE));
    }
    return batches;
};

const readSaved = storage => {
    try {
        return Object.entries(JSON.parse(storage.getItem(STORAGE_KEY)) ?? {});
    } catch {
        return [];
    }
};

// Keeps the attributes of every song looked up so far, in the order of ATTRIBUTES.
// A song's attributes never change, so they are also saved in the browser.
export const createAttributes = ({ storage = globalThis.localStorage, ...options } = {}) => {
    const getJson = createGetJson(options);
    const known = new Map(readSaved(storage));
    const missing = new Set();
    const notRemembered = new Set();

    const save = () => {
        const remembered = [...known].filter(([id]) => !notRemembered.has(id));
        try {
            storage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(remembered)));
        } catch {
            // Storage is full or blocked. The app still works, it just asks again next time.
        }
    };

    // Looks songs up by one kind of code and returns the ones that weren't found.
    const lookUp = async (songs, codeOf, codeOfResult, { signal, onProgress }) => {
        const notFound = [];

        await forEachLimit(inBatches(songs), PARALLEL_BATCHES, async batch => {
            const { content } = await getJson(`${API}?ids=${batch.map(codeOf).join(',')}`, { signal });
            const results = new Map(content.map(result => [codeOfResult(result), result]));

            for (const song of batch) {
                const values = ATTRIBUTES.map(({ key }) => results.get(codeOf(song))?.[key]);
                if (values.every(Number.isFinite)) {
                    known.set(song.id, values);
                } else {
                    notFound.push(song);
                }
            }
            onProgress();
        });
        return notFound;
    };

    // Pass remember: false for songs that aren't worth saving in the browser.
    const load = async (songs, { signal, onProgress = () => {}, remember = true } = {}) => {
        const wanted = songs.filter(({ id }) => !known.has(id) && !missing.has(id));
        if (wanted.length === 0) {
            return;
        }
        if (!remember) {
            wanted.forEach(({ id }) => notRemembered.add(id));
        }

        try {
            const notFound = await lookUp(
                wanted, song => song.id, result => result.href.split('/').pop(), { signal, onProgress });
            const stillMissing = await lookUp(
                notFound.filter(song => song.isrc), song => song.isrc, result => result.isrc, { signal, onProgress });

            for (const song of [...notFound.filter(({ isrc }) => !isrc), ...stillMissing]) {
                missing.add(song.id);
            }
            onProgress();
        } finally {
            save();
        }
    };

    return { load, get: id => known.get(id), isMissing: id => missing.has(id) };
};
