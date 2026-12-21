import { ATTRIBUTES } from '../../songs/attribute-list.js';

export const METHODS = {
    total: {
        label: 'Closest overall',
        hint: 'Adds up the differences across all 8 attributes.',
        difference: gaps => gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length,
    },
    largest: {
        label: 'Close on everything',
        hint: 'Uses only the attribute that differs most, so one big mismatch pushes a song down.',
        difference: gaps => Math.max(...gaps),
    },
};

// How many points apart two songs are on each attribute.
export const getGaps = (a, b) => ATTRIBUTES.map(({ gap }, i) => gap(a[i], b[i]));

// Sorts songs from most to least similar to the target. Songs without attributes
// are left out.
export const rank = (target, songs, attributes, method) => {
    const targetValues = attributes.get(target.id);

    return songs
        .filter(song => song.key !== target.key && attributes.get(song.id))
        .map(song => {
            const gaps = getGaps(targetValues, attributes.get(song.id));
            return { song, gaps, match: 100 - METHODS[method].difference(gaps), total: METHODS.total.difference(gaps) };
        })
        .sort((a, b) => b.match - a.match || a.total - b.total);
};
