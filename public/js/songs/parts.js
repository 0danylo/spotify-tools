import { el } from '../dom.js';
import { createGetJson } from '../http.js';
import { ATTRIBUTES } from './attribute-list.js';

const getJson = createGetJson();
const covers = new Map();

// Suggested songs come without a cover. Spotify's public embed data has it, and
// asking there doesn't use up the app's request quota.
const findCover = song => {
    if (!covers.has(song.url)) {
        covers.set(song.url, getJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(song.url)}`)
            .then(({ thumbnail_url }) => thumbnail_url)
            .catch(() => null));
    }
    return covers.get(song.url);
};

export const cover = song => {
    const image = src => el('img', { src, alt: '', loading: 'lazy' });
    if (song.image) {
        return image(song.image);
    }
    const placeholder = el('div', { className: 'no-cover' });
    findCover(song).then(src => src && placeholder.replaceWith(image(src)));
    return placeholder;
};

export const songText = (song, extra) => el('div', { className: 'song-text' },
    el('strong', {}, song.name),
    el('span', {}, song.artists),
    extra);

export const spotifyLink = song =>
    el('a', { href: song.url, target: '_blank', rel: 'noopener' }, 'Open in Spotify');

// Shown wherever song attributes are, since they are estimates.
export const ATTRIBUTE_CAVEAT = 'Song attributes may not be accurate.';
export const attributeNote = () => el('p', { className: 'note' }, ATTRIBUTE_CAVEAT);

export const meters = values => el('dl', { className: 'meters' },
    ...ATTRIBUTES.map(({ label, points, format }, i) => {
        const fill = el('div');
        fill.style.width = `${points(values[i])}%`;
        return el('div', {},
            el('dt', {}, label),
            el('dd', {}, format(values[i])),
            el('div', { className: 'meter', ariaHidden: 'true' }, fill));
    }));

export const comparison = (targetValues, values, gaps) => {
    const row = (type, ...cells) => el('tr', {}, ...cells.map(cell => el(type, {}, cell)));
    return el('table', {},
        el('thead', {}, row('th', 'Attribute', 'Your pick', 'This song', 'Gap')),
        el('tbody', {}, ...ATTRIBUTES.map(({ label, format }, i) =>
            row('td', label, format(targetValues[i]), format(values[i]), `${gaps[i]}`))),
        el('caption', {}, 'Half or double the tempo counts as the same beat.'));
};

// A group of radio buttons. Options are { id, label, hint }.
export const choice = ({ name, legend, options, value, onChange }) => el('fieldset', { className: 'choice' },
    el('legend', {}, legend),
    ...options.map(({ id, label, hint }) => el('label', {},
        el('input', { type: 'radio', name, checked: id === value, onchange: () => onChange(id) }),
        el('span', {}, el('strong', {}, label), ` ${hint}`))));
