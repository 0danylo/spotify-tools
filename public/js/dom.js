// Builds an element. Strings are added as text, never as HTML, so playlist and
// song names are safe to pass in.
export const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(child => child !== null && child !== undefined));
    return node;
};
