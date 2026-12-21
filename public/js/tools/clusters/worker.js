import { kMeans, separation } from './math.js';

// Runs the clustering off the main thread, so the page stays responsive while
// the slider moves.
self.onmessage = ({ data: { id, points, k } }) => {
    const result = kMeans(points, k);
    self.postMessage({ id, ...result, separation: separation(points, result.labels, result.centroids.length) });
};
