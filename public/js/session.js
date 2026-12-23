// Logs in with Spotify's authorization code flow with PKCE, which runs entirely in
// the browser: no server and no client secret.
const CLIENT_ID = 'b73bb6d645664a5c8648994b4b95a763';

// Every permission the tools use. Add to this list when a new tool needs more.
const SCOPES = ['playlist-read-private', 'user-library-read', 'user-read-recently-played', 'user-top-read'];

const TOKEN_KEY = 'access_token';
const ROUTE_KEY = 'return_to';
const VERIFIER_KEY = 'pkce_verifier';
const STATE_KEY = 'pkce_state';

// Spotify sends the user back to the app's own address: the folder index.html is in,
// with no query or hash. That exact address has to be a redirect URI in the dashboard.
const redirectURI = () => new URL('./', location.href).href;

const randomString = length => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    return Array.from(crypto.getRandomValues(new Uint8Array(length)), b => chars[b % chars.length]).join('');
};

const challengeFor = async verifier => {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return btoa(String.fromCharCode(...new Uint8Array(hash)))
        .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const getToken = () => sessionStorage.getItem(TOKEN_KEY);

export const clearToken = () => sessionStorage.removeItem(TOKEN_KEY);

// Remembers the open tool so the user lands back on it after logging in.
export const logIn = async () => {
    const verifier = randomString(64);
    const state = randomString(16);
    sessionStorage.setItem(ROUTE_KEY, location.hash);
    sessionStorage.setItem(VERIFIER_KEY, verifier);
    sessionStorage.setItem(STATE_KEY, state);

    location.assign('https://accounts.spotify.com/authorize?' + new URLSearchParams({
        response_type: 'code',
        client_id: CLIENT_ID,
        scope: SCOPES.join(' '),
        redirect_uri: redirectURI(),
        state,
        code_challenge_method: 'S256',
        code_challenge: await challengeFor(verifier),
    }));
};

// Spotify sends the login result back in the query string. This trades the code for
// a token, takes the result out of the address bar, and returns an error code if
// login failed (null when there was no login to finish or it worked).
export const finishLogin = async () => {
    const params = new URLSearchParams(location.search);
    const code = params.get('code');
    let error = params.get('error');
    if (!code && !error) {
        return null;
    }

    const verifier = sessionStorage.getItem(VERIFIER_KEY);
    const state = sessionStorage.getItem(STATE_KEY);
    sessionStorage.removeItem(VERIFIER_KEY);
    sessionStorage.removeItem(STATE_KEY);

    if (!error && (!verifier || params.get('state') !== state)) {
        error = 'state_mismatch';
    }
    if (!error) {
        try {
            const response = await fetch('https://accounts.spotify.com/api/token', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({
                    grant_type: 'authorization_code',
                    code,
                    redirect_uri: redirectURI(),
                    client_id: CLIENT_ID,
                    code_verifier: verifier,
                }),
            });
            const body = await response.json();
            if (response.ok && body.access_token) {
                sessionStorage.setItem(TOKEN_KEY, body.access_token);
            } else {
                error = body.error || 'invalid_token';
            }
        } catch {
            error = 'invalid_token';
        }
    }

    history.replaceState(null, '', redirectURI() + (sessionStorage.getItem(ROUTE_KEY) || '#/'));
    sessionStorage.removeItem(ROUTE_KEY);
    return error;
};
