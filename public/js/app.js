import { el } from './dom.js';
import { clearToken, finishLogin, getToken, logIn } from './session.js';
import { createSpotify } from './spotify.js';
import { tools } from './tools/index.js';

const main = document.getElementById('main');
const account = document.getElementById('account');

const LOGIN_FAILED = 'Login failed. Try again.';
const LOGIN_EXPIRED = 'Your login expired. Log in again to continue.';
const NEW_PERMISSIONS = 'This tool uses permissions you have not approved yet. Log in again to approve them.';
const LIMIT_REACHED = 'This app has reached its Spotify request limit. Try again later.';
const NO_ACCESS = 'Spotify refused this account. The app owner may have to add it to the app in the Spotify dashboard.';
const FAILED = "Couldn't reach Spotify. Reload the page to try again.";

let session = null;
let leaveTool = new AbortController();

const startSession = () => {
    const token = getToken();
    if (!token) {
        return null;
    }
    const spotify = createSpotify(token);
    const user = spotify.getUser();
    // Each place that awaits the user handles the error. This stops the browser
    // from also logging it as unhandled when nothing is waiting yet.
    user.catch(() => {});
    return { spotify, user };
};

const loginButton = () =>
    el('button', { className: 'primary', type: 'button', onclick: logIn }, 'Log in with Spotify');

const message = text => el('p', { className: 'message', role: 'alert' }, text);

const endSession = () => {
    clearToken();
    session = null;
};

const renderAccount = async () => {
    const current = session;
    account.replaceChildren();
    if (!current) {
        return;
    }

    const logOut = () => {
        endSession();
        render();
    };
    const name = el('span');
    account.append(name, el('button', { type: 'button', onclick: logOut }, 'Log out'));

    const user = await current.user.catch(() => null);
    name.textContent = user?.display_name ?? '';
};

const homePage = notice => el('div', { className: 'home' },
    el('h1', {}, 'Tools for your Spotify music'),
    notice ? message(notice) : null,
    session ? null : loginButton(),
    el('ul', { className: 'tools' }, ...tools.map(tool =>
        el('li', {},
            el('a', { href: `#/${tool.id}` },
                el('h2', {}, tool.name),
                el('p', {}, tool.description))))));

const render = async (notice = null) => {
    leaveTool.abort();
    leaveTool = new AbortController();
    const { signal } = leaveTool;

    const tool = tools.find(({ id }) => location.hash === `#/${id}`);
    document.title = tool ? `${tool.name} | Toolbox for Spotify` : 'Toolbox for Spotify';
    renderAccount();

    if (!tool) {
        main.replaceChildren(homePage(notice));
        return;
    }

    const root = el('div');
    const page = [el('a', { className: 'back', href: '#/' }, 'All tools'), el('h1', {}, tool.name)];

    if (!session) {
        main.replaceChildren(...page, notice ? message(notice) : el('p', {}, tool.description), loginButton());
        return;
    }
    main.replaceChildren(...page, root);

    try {
        const [{ mount }, user] = await Promise.all([tool.load(), session.user]);
        if (!signal.aborted) {
            await mount(root, { spotify: session.spotify, user, signal });
        }
    } catch (error) {
        if (signal.aborted) {
            return;
        }
        const missingPermission = error.status === 403 && /scope/i.test(error.message);
        if (error.status === 401 || missingPermission) {
            endSession();
            render(missingPermission ? NEW_PERMISSIONS : LOGIN_EXPIRED);
            return;
        }
        console.error(error);
        const reasons = { 403: NO_ACCESS, 429: LIMIT_REACHED };
        root.replaceChildren(message(reasons[error.status] ?? FAILED));
    }
};

const loginError = await finishLogin();
session = startSession();
window.addEventListener('hashchange', () => render());
render(loginError && LOGIN_FAILED);
