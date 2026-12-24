const test = require('node:test');
const assert = require('node:assert/strict');

const layouts = import('../public/js/tools/collage/layouts.js');

const track = (cover, duration_ms = 1000) => ({
    duration_ms,
    album: { images: [{ url: `${cover}-640` }, { url: `${cover}-300` }, { url: `${cover}-64` }] }
});

test('every layout covers the whole canvas once', async () => {
    const { Formats, getLocations } = await layouts;

    for (const [name, format] of Object.entries(Formats)) {
        const locations = getLocations(format);
        const unit = Math.min(...locations.map(([, , size]) => size));
        const cells = new Set();

        for (const [x, y, size] of locations) {
            assert.ok(x + size <= 300 && y + size <= 300, `${name} goes off the canvas`);
            for (let cx = x; cx < x + size; cx += unit) {
                for (let cy = y; cy < y + size; cy += unit) {
                    const cell = `${cx},${cy}`;
                    assert.ok(!cells.has(cell), `${name} draws ${cell} twice`);
                    cells.add(cell);
                }
            }
        }
        assert.equal(cells.size, (300 / unit) ** 2, `${name} leaves gaps`);
    }
});

test('orders covers by song count, then by playing time', async () => {
    const { getTopCovers } = await layouts;
    const { urls } = getTopCovers([
        track('short', 1000), track('long', 5000), track('top'), track('top'), track('mid', 3000)
    ]);
    assert.deepEqual(urls, ['top-300', 'long-300', 'mid-300', 'short-300']);
});

test('skips removed songs, local files and episodes without an album', async () => {
    const { getTopCovers } = await layouts;
    const { urls } = getTopCovers([null, undefined, {}, { album: null }, { album: { images: [] } }, track('a')]);
    assert.deepEqual(urls, ['a-300']);
});

test('handles a playlist with no covers', async () => {
    const { getTopCovers } = await layouts;
    assert.deepEqual(getTopCovers([]).urls, []);
});

test('gives the largest image of each cover for drawing', async () => {
    const { getTopCovers } = await layouts;
    const { urls, large } = getTopCovers([track('b'), track('a'), track('a'), track('c'), track('d')]);
    assert.equal(urls[0], 'a-300');
    assert.deepEqual(large, urls.map(url => url.replace('-300', '-640')));
});
