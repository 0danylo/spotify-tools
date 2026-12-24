import { kMeans, separation } from './math.js';

// Runs the clustering off the main thread, so the page stays responsive while
// the slider moves.
self.onmessage = ({ data: { id, points, k, seed, tries } }) => {
    const result = kMeans(points, k, { seed, tries });
    self.postMessage({ id, ...result, separation: separation(points, result.labels, result.centroids.length) });
};
