// Puts clusters and PCA axes into words.

// How to say that something has more or less of each attribute, in ATTRIBUTES order.
const WORDS = [
    ['more danceable', 'less danceable'],
    ['more energetic', 'calmer'],
    ['happier', 'sadder'],
    ['more acoustic', 'less acoustic'],
    ['more instrumental', 'more vocal'],
    ['more live-sounding', 'more studio-like'],
    ['more spoken word', 'less spoken word'],
    ['faster', 'slower'],
];

// A cluster has to differ from the average song by at least this many points on an
// attribute before its description mentions it.
export const NOTABLE_DIFFERENCE = 8;

// The biggest ways a list of amounts (one per attribute) leans, in words. Only the
// attributes listed in `used` count.
export const lean = (amounts, used, { limit, threshold = 0 }) => used
    .map(i => ({ i, amount: amounts[i] }))
    .filter(({ amount }) => Math.abs(amount) >= threshold && amount !== 0)
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    .slice(0, limit)
    .map(({ i, amount }) => WORDS[i][amount > 0 ? 0 : 1]);

const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1);

// centroid and average are in points (0 to 100) for all 8 attributes.
export const describeCluster = (centroid, average, used) => {
    const words = lean(centroid.map((value, i) => value - average[i]), used, { limit: 2, threshold: NOTABLE_DIFFERENCE });
    return words.length > 0 ? capitalize(words.join(', ')) : 'Close to your average song';
};

// weights are a PCA component's weights for the used attributes, in `used` order.
export const describeAxis = (weights, used, attributeCount) => {
    const full = new Array(attributeCount).fill(0);
    used.forEach((attribute, d) => {
        full[attribute] = weights[d];
    });
    const words = lean(full, used, { limit: 3, threshold: 0.2 });
    return `Higher means ${words.length > 0 ? words.join(', ') : 'a mix of everything'}.`;
};
