const test = require('node:test');
const assert = require('node:assert/strict');

const math = import('../public/js/tools/clusters/math.js');

// Three tight groups of points in 8 dimensions, with some noise.
const blobs = async () => {
    const { random } = await math;
    const next = random(7);
    const centres = [[10, 10, 10, 10, 10, 10, 10, 10], [50, 80, 20, 50, 50, 50, 50, 50], [90, 20, 90, 90, 90, 90, 90, 90]];
    const sizes = [60, 40, 20];
    const points = [];
    const truth = [];
    centres.forEach((centre, c) => {
        for (let i = 0; i < sizes[c]; i++) {
            points.push(centre.map(v => v + (next() - 0.5) * 10));
            truth.push(c);
        }
    });
    return { points, truth };
};

test('k-means finds clear groups and numbers them from largest to smallest', async () => {
    const { kMeans } = await math;
    const { points, truth } = await blobs();
    const { labels, sizes } = kMeans(points, 3);
    assert.deepEqual(sizes, [60, 40, 20]);
    assert.deepEqual([...labels], truth);
});

test('k-means gives the same result every time', async () => {
    const { kMeans } = await math;
    const { points } = await blobs();
    assert.deepEqual([...kMeans(points, 5).labels], [...kMeans(points, 5).labels]);
});

test('k-means never makes more clusters than there are points', async () => {
    const { kMeans } = await math;
    assert.equal(kMeans([[1, 2], [3, 4]], 5).centroids.length, 2);
});

test('the eigen solver matches a known answer', async () => {
    const { symmetricEigen } = await math;
    const [first, second] = symmetricEigen([[2, 1], [1, 2]]);
    assert.ok(Math.abs(first.value - 3) < 1e-9 && Math.abs(second.value - 1) < 1e-9);
    assert.ok(Math.abs(Math.abs(first.vector[0]) - Math.SQRT1_2) < 1e-9);
});

test('PCA finds the direction the points spread along', async () => {
    const { pca } = await math;
    // Points on the line y = 2x, with a little noise across it.
    const points = Array.from({ length: 50 }, (_, i) => [i, 2 * i + (i % 2 ? 0.5 : -0.5)]);
    const { components, project } = pca(points);
    assert.ok(components[0].share > 0.99);
    assert.ok(components[0].weights[1] > 0 && components[0].weights[0] > 0, 'biggest weight points up');
    assert.ok(Math.abs(components[0].weights[1] / components[0].weights[0] - 2) < 0.01);
    assert.ok(Math.abs(project([0, 0])[0] - project([24.5, 49])[0] + Math.hypot(24.5, 49)) < 0.1);
});

test('separation is high for clear groups and low for random ones', async () => {
    const { kMeans, separation, random } = await math;
    const { points } = await blobs();
    const clear = kMeans(points, 3);
    assert.ok(separation(points, clear.labels, 3) > 0.8);

    const next = random(3);
    const noise = Array.from({ length: 200 }, () => Array.from({ length: 8 }, () => next() * 100));
    const muddled = kMeans(noise, 3);
    assert.ok(separation(noise, muddled.labels, 3) < 0.3);
});

test('cluster descriptions name the two biggest differences from the average', async () => {
    const { describeCluster } = await import('../public/js/tools/clusters/describe.js');
    const average = [50, 50, 50, 50, 50, 50, 50, 50];
    const all = [0, 1, 2, 3, 4, 5, 6, 7];
    assert.equal(describeCluster([50, 80, 50, 20, 50, 50, 55, 50], average, all), 'More energetic, less acoustic');
    assert.equal(describeCluster([50, 50, 50, 50, 50, 50, 50, 30], average, all), 'Slower');
    // Small differences don't count.
    assert.equal(describeCluster([55, 45, 50, 50, 50, 50, 50, 50], average, all), 'Close to your average song');
    // Attributes that were turned off are left out.
    assert.equal(describeCluster([50, 80, 50, 20, 50, 50, 50, 50], average, [0, 3]), 'Less acoustic');
});

test('axis descriptions use the attributes with the largest weights', async () => {
    const { describeAxis } = await import('../public/js/tools/clusters/describe.js');
    // Weights are for the used attributes only: energy, acousticness, tempo.
    assert.equal(describeAxis([0.7, -0.6, 0.1], [1, 3, 7], 8), 'Higher means more energetic, less acoustic.');
    assert.equal(describeAxis([0.1, 0.1, 0.1], [1, 3, 7], 8), 'Higher means a mix of everything.');
});
