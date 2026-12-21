const TOKEN_KEY = 'access_token';
const ROUTE_KEY = 'return_to';

export const getToken = () => sessionStorage.getItem(TOKEN_KEY);

export const clearToken = () => sessionStorage.removeItem(TOKEN_KEY);

// Remembers the open tool so the user lands back on it after logging in.
export const logIn = () => {
    sessionStorage.setItem(ROUTE_KEY, location.hash);
    location.assign('/login');
};

// The server sends the login result back in the URL hash. This stores the token,
// takes it out of the address bar, and returns an error code if login failed.
export const finishLogin = () => {
    const params = new URLSearchParams(location.hash.slice(1));
    const token = params.get('access_token');
    const error = params.get('error');

    if (!token && !error) {
        return null;
    }
    if (token) {
        sessionStorage.setItem(TOKEN_KEY, token);
    }

    history.replaceState(null, '', sessionStorage.getItem(ROUTE_KEY) || '#/');
    sessionStorage.removeItem(ROUTE_KEY);
    return error;
};
