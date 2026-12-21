// Songs are compared in whole points from 0 to 100, the same numbers the page
// shows. ReccoBeats gives every attribute as 0 to 1, except tempo.
const toPoints = value => Math.round(value * 100);

// 60 BPM or slower is 0 points and 180 BPM or faster is 100, so 1.2 BPM is a point.
const tempoToPoints = bpm => toPoints(Math.min(Math.max((bpm - 60) / 120, 0), 1));

// The same beat is often measured at half or double speed, even on two releases of
// one song, so 70 and 140 BPM count as equal.
const tempoGap = (a, b) =>
    Math.min(Math.round(Math.min(Math.abs(a - b), Math.abs(2 * a - b), Math.abs(a - 2 * b)) / 1.2), 100);

// The order here is the order of the numbers in a song's attribute list.
export const ATTRIBUTES = [
    { key: 'danceability', label: 'Danceability' },
    { key: 'energy', label: 'Energy' },
    { key: 'valence', label: 'Valence (happiness)' },
    { key: 'acousticness', label: 'Acousticness' },
    { key: 'instrumentalness', label: 'Instrumentalness' },
    { key: 'liveness', label: 'Liveness' },
    { key: 'speechiness', label: 'Speechiness' },
    { key: 'tempo', label: 'Tempo', points: tempoToPoints, gap: tempoGap, format: bpm => `${Math.round(bpm)} BPM` },
].map(attribute => ({
    points: toPoints,
    gap: (a, b) => Math.abs(toPoints(a) - toPoints(b)),
    format: value => `${toPoints(value)}`,
    ...attribute,
}));
