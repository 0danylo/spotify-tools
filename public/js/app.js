import { el } from './dom.js';
import {
    clearOwnClientId, clearToken, finishLogin, getOwnClientId, getToken, isClientId, logIn, redirectURI, setOwnClientId,
} from './session.js';
import { createSpotify } from './spotify.js';
import { tools } from './tools/index.js';

const main = document.getElementById('main');
const account = document.getElementById('account');
const toolNav = document.getElementById('tool-nav');

const LOGIN_FAILED = 'Login failed. Try again.';
const LOGIN_EXPIRED = 'Your login expired. Log in again to continue.';
const NEW_PERMISSIONS = 'This tool uses permissions you have not approved yet. Log in again to approve them.';
const LIMIT_REACHED = 'This app has reached its Spotify request limit. Try again later.';
const NO_ACCESS = 'Spotify refused this account. The app owner may have to add it to the app in the Spotify dashboard.';
const NOT_ADDED = "Spotify refused this account because it isn't on the list of people this site's Spotify app allows. You can still log in with your own Spotify app below.";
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
    // Each place that awaits the user handles the error. This also stops the browser
    // from logging it as unhandled when nothing is waiting yet. Spotify accepts the
    // login of someone the owner hasn't added and only refuses their first request,
    // so this is where they find out.
    user.catch(error => {
        if (isNotAdded(error) && session?.user === user) {
            endSession();
            render(NOT_ADDED);
        }
    });
    return { spotify, user };
};

const isNotAdded = error => error?.status === 403 && /registered/i.test(error.message);

const loginButton = () =>
    el('button', { className: 'primary', type: 'button', onclick: logIn }, 'Log in with Spotify');

// Steps for making your own Spotify app, so people the owner hasn't added can log in.
const ownAppPanel = open => {
    const input = el('input', { type: 'text', placeholder: 'Client ID', spellcheck: false, autocomplete: 'off' });
    const error = el('p', { className: 'own-app-error', role: 'alert' });
    const save = event => {
        event.preventDefault();
        const id = input.value.trim();
        if (!isClientId(id)) {
            error.textContent = "A Client ID is 32 letters and numbers. Copy it from your app's settings in the dashboard.";
            return;
        }
        setOwnClientId(id);
        render();
    };
    return el('details', { className: 'own-app', open },
        el('summary', {}, 'Use your own Spotify app'),
        el('p', {}, 'Make your own Spotify app to log in without being added. That requires Spotify Premium.'),
        el('ol', {},
            el('li', {}, 'Open the ',
                el('a', { href: 'https://developer.spotify.com/dashboard', target: '_blank', rel: 'noopener' }, 'Spotify developer dashboard'),
                ' and create an app.'),
            el('li', {}, 'Add this redirect URI: ', el('code', {}, redirectURI())),
            el('li', {}, 'Under the APIs it uses, pick Web API, then save.'),
            el('li', {}, "Copy the Client ID from the app's settings and paste it here.")),
        el('form', { className: 'own-app-form', onsubmit: save },
            input,
            el('button', { type: 'submit' }, 'Use this app')),
        error,
        el('p', { className: 'note' }, 'The Client ID is saved in this browser only.'));
};

// The login button, plus either the own-app steps or a way back to this site's app.
const loginArea = notice => {
    if (!getOwnClientId()) {
        const notAdded = notice === NOT_ADDED;
        return [
            loginButton(),
            // Most people aren't on the list, so they find out before Spotify refuses them.
            notAdded ? null : el('p', { className: 'login-note' },
                "Spotify only lets this site's app log in people its owner has added. "
                + "If you haven't been added, use your own Spotify app instead."),
            ownAppPanel(notAdded),
        ].filter(Boolean);
    }
    const useSiteApp = () => {
        clearOwnClientId();
        render();
    };
    return [loginButton(), el('p', { className: 'own-app-on' }, 'Logging in with your own Spotify app. ',
        el('button', { type: 'button', className: 'link', onclick: useSiteApp }, "Use this site's app instead"))];
};

const message = text => el('p', { className: 'message', role: 'alert' }, text);

const endSession = () => {
    clearToken();
    session = null;
};

// Every tool, stacked in the sidebar so all of them are always in view.
// Names only. Each tool's page says what it does.
const toolLinks = tools.map(tool => el('a', { href: `#/${tool.id}` }, tool.name));
toolNav.replaceChildren(...toolLinks.map(link => el('li', {}, link)));

const markCurrentTool = current => {
    toolLinks.forEach((link, i) => {
        if (tools[i] === current) {
            link.setAttribute('aria-current', 'page');
        } else {
            link.removeAttribute('aria-current');
        }
    });
};

const renderAccount = async () => {
    const current = session;
    account.hidden = !current;
    account.replaceChildren();
    if (!current) {
        return;
    }

    const logOut = () => {
        endSession();
        render();
    };
    const name = el('span', { className: 'account-name' });
    account.append(
        el('h2', { id: 'account-label' }, 'Account'),
        el('div', { className: 'account-row' }, name, el('button', { type: 'button', onclick: logOut }, 'Log out')));

    const user = await current.user.catch(() => null);
    name.textContent = user?.display_name ?? '';
};

const homePage = notice => el('div', { className: 'home' },
    el('h1', {}, 'Tools for your Spotify music'),
    notice ? message(notice) : null,
    ...(session ? [] : loginArea(notice)),
    // What each tool does, since the sidebar only has their names.
    el('ul', { className: 'tool-list' }, ...tools.map(tool => el('li', {},
        el('a', { href: `#/${tool.id}` }, tool.name),
        el('p', {}, tool.description)))));

const render = async (notice = null) => {
    leaveTool.abort();
    leaveTool = new AbortController();
    const { signal } = leaveTool;

    const tool = tools.find(({ id }) => location.hash === `#/${id}`);
    document.title = tool ? `${tool.name} | Toolbox for Spotify` : 'Toolbox for Spotify';
    markCurrentTool(tool);
    renderAccount();

    if (!tool) {
        main.replaceChildren(homePage(notice));
        return;
    }

    const root = el('div');
    const page = [el('h1', {}, tool.name), el('p', { className: 'lede' }, tool.description)];

    if (!session) {
        main.replaceChildren(...page, ...(notice ? [message(notice)] : []), ...loginArea(notice));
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
        if (error.status === 401 || missingPermission || isNotAdded(error)) {
            endSession();
            render(isNotAdded(error) ? NOT_ADDED : missingPermission ? NEW_PERMISSIONS : LOGIN_EXPIRED);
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
