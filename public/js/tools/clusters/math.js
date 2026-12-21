// Clustering and projection for small, dense data: a few thousand songs with up to
// 8 numbers each. Points are arrays of numbers. Everything is deterministic, so the
// same songs and settings always give the same clusters.

// A small seeded random number generator (mulberry32).
export const random = seed => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const squaredDistance = (a, b) => {
    let sum = 0;
    for (let i = 0; i < a.length; i++) {
        const d = a[i] - b[i];
        sum += d * d;
    }
    return sum;
};

const nearest = (point, centroids) => {
    let best = 0;
    let bestDistance = Infinity;
    for (let c = 0; c < centroids.length; c++) {
        const distance = squaredDistance(point, centroids[c]);
        if (distance < bestDistance) {
            best = c;
            bestDistance = distance;
        }
    }
    return [best, bestDistance];
};

// k-means++ start: each new centre is picked with a chance that grows with its
// distance from the centres picked so far, so they start spread out.
const spreadOutStart = (points, k, next) => {
    const centroids = [points[Math.floor(next() * points.length)]];
    const distances = points.map(point => squaredDistance(point, centroids[0]));

    while (centroids.length < k) {
        const total = distances.reduce((sum, d) => sum + d, 0);
        let target = next() * total;
        let index = 0;
        while (index < points.length - 1 && target >= distances[index]) {
            target -= distances[index];
            index++;
        }
        centroids.push(points[index]);
        points.forEach((point, i) => {
            distances[i] = Math.min(distances[i], squaredDistance(point, points[index]));
        });
    }
    return centroids.map(centroid => [...centroid]);
};

const runOnce = (points, k, next, maxRounds) => {
    const dims = points[0].length;
    let centroids = spreadOutStart(points, k, next);
    const labels = new Int32Array(points.length).fill(-1);

    for (let round = 0; round < maxRounds; round++) {
        let changed = false;
        points.forEach((point, i) => {
            const [c] = nearest(point, centroids);
            if (labels[i] !== c) {
                labels[i] = c;
                changed = true;
            }
        });
        if (!changed) {
            break;
        }

        const sums = Array.from({ length: k }, () => new Array(dims).fill(0));
        const counts = new Array(k).fill(0);
        points.forEach((point, i) => {
            counts[labels[i]]++;
            for (let d = 0; d < dims; d++) {
                sums[labels[i]][d] += point[d];
            }
        });
        // An empty cluster keeps its old centre.
        centroids = sums.map((sum, c) => counts[c] ? sum.map(value => value / counts[c]) : centroids[c]);
    }

    let spread = 0;
    points.forEach((point, i) => {
        spread += squaredDistance(point, centroids[labels[i]]);
    });
    return { labels, centroids, spread };
};

// Groups points into k clusters. Runs a few times from different starts and keeps
// the tightest result. Clusters are numbered from largest to smallest.
export const kMeans = (points, k, { seed = 1, tries = 4, maxRounds = 100 } = {}) => {
    k = Math.min(k, points.length);
    const next = random(seed);
    let best = null;
    for (let t = 0; t < tries; t++) {
        const result = runOnce(points, k, next, maxRounds);
        if (!best || result.spread < best.spread) {
            best = result;
        }
    }

    const sizes = new Array(k).fill(0);
    best.labels.forEach(label => sizes[label]++);
    const order = sizes.map((size, c) => c).sort((a, b) => sizes[b] - sizes[a] || a - b);
    const newLabel = new Int32Array(k);
    order.forEach((c, i) => {
        newLabel[c] = i;
    });

    return {
        labels: best.labels.map(label => newLabel[label]),
        centroids: order.map(c => best.centroids[c]),
        sizes: order.map(c => sizes[c]),
        spread: best.spread,
    };
};

// Eigenvalues and eigenvectors of a symmetric matrix by Jacobi rotations. Returns
// them sorted from largest eigenvalue down. Fine for the 8 x 8 matrices used here.
export const symmetricEigen = matrix => {
    const n = matrix.length;
    const a = matrix.map(row => [...row]);
    const v = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));

    for (let sweep = 0; sweep < 100; sweep++) {
        let off = 0;
        for (let p = 0; p < n; p++) {
            for (let q = p + 1; q < n; q++) {
                off += a[p][q] * a[p][q];
            }
        }
        if (off < 1e-12) {
            break;
        }
        for (let p = 0; p < n; p++) {
            for (let q = p + 1; q < n; q++) {
                if (Math.abs(a[p][q]) < 1e-15) {
                    continue;
                }
                const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
                const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
                const c = 1 / Math.sqrt(t * t + 1);
                const s = t * c;
                for (let k = 0; k < n; k++) {
                    const akp = a[k][p];
                    const akq = a[k][q];
                    a[k][p] = c * akp - s * akq;
                    a[k][q] = s * akp + c * akq;
                }
                for (let k = 0; k < n; k++) {
                    const apk = a[p][k];
                    const aqk = a[q][k];
                    a[p][k] = c * apk - s * aqk;
                    a[q][k] = s * apk + c * aqk;
                }
                for (let k = 0; k < n; k++) {
                    const vkp = v[k][p];
                    const vkq = v[k][q];
                    v[k][p] = c * vkp - s * vkq;
                    v[k][q] = s * vkp + c * vkq;
                }
            }
        }
    }

    return a.map((row, i) => ({ value: row[i], vector: v.map(r => r[i]) }))
        .sort((x, y) => y.value - x.value);
};

// Principal component analysis: finds the directions along which the points differ
// most. Returns those directions (largest first), the share of all the variation
// each one covers, and a function that converts a point to those directions.
export const pca = points => {
    const dims = points[0].length;
    const mean = new Array(dims).fill(0);
    points.forEach(point => point.forEach((value, d) => {
        mean[d] += value / points.length;
    }));

    const covariance = Array.from({ length: dims }, () => new Array(dims).fill(0));
    points.forEach(point => {
        for (let i = 0; i < dims; i++) {
            for (let j = i; j < dims; j++) {
                covariance[i][j] += (point[i] - mean[i]) * (point[j] - mean[j]) / Math.max(points.length - 1, 1);
            }
        }
    });
    for (let i = 0; i < dims; i++) {
        for (let j = 0; j < i; j++) {
            covariance[i][j] = covariance[j][i];
        }
    }

    const eigen = symmetricEigen(covariance);
    const total = eigen.reduce((sum, { value }) => sum + Math.max(value, 0), 0) || 1;
    const components = eigen.map(({ value, vector }) => {
        // Point each direction so its biggest weight is positive. Otherwise a tiny
        // change in the data can flip the whole picture over.
        const biggest = vector.reduce((best, w) => (Math.abs(w) > Math.abs(best) ? w : best), 0);
        return { weights: biggest < 0 ? vector.map(w => -w) : vector, share: Math.max(value, 0) / total };
    });

    const project = point => components.map(({ weights }) =>
        weights.reduce((sum, w, d) => sum + w * (point[d] - mean[d]), 0));

    return { mean, components, project };
};

// Silhouette score from -1 to 1: how much closer songs are to their own cluster
// than to the next nearest one. Uses a sample of songs to stay fast.
export const separation = (points, labels, k, { sample = 600, seed = 1 } = {}) => {
    if (k < 2) {
        return 0;
    }
    const next = random(seed);
    const picks = points.length <= sample
        ? points.map((_, i) => i)
        : Array.from({ length: sample }, () => Math.floor(next() * points.length));

    let total = 0;
    for (const i of picks) {
        const sums = new Array(k).fill(0);
        const counts = new Array(k).fill(0);
        points.forEach((point, j) => {
            if (j !== i) {
                sums[labels[j]] += Math.sqrt(squaredDistance(points[i], point));
                counts[labels[j]]++;
            }
        });
        const own = counts[labels[i]] ? sums[labels[i]] / counts[labels[i]] : 0;
        let other = Infinity;
        for (let c = 0; c < k; c++) {
            if (c !== labels[i] && counts[c]) {
                other = Math.min(other, sums[c] / counts[c]);
            }
        }
        const widest = Math.max(own, other);
        total += counts[labels[i]] && Number.isFinite(other) && widest > 0 ? (other - own) / widest : 0;
    }
    return total / picks.length;
};
