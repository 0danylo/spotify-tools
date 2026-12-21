const MAX_RETRIES = 5;
const MAX_WAIT_SECONDS = 30;

export class HttpError extends Error {
    constructor(status, { message, reason } = {}) {
        super(message || `Request failed with status ${status}`);
        this.status = status;
        this.reason = reason;
    }
}

const wait = seconds => new Promise(resolve => setTimeout(resolve, seconds * 1000));

// Fetches JSON and waits out rate limits. Tests pass their own fetch and sleep.
export const createGetJson = ({ fetch = (...args) => globalThis.fetch(...args), sleep = wait } = {}) =>
    async (url, { headers, signal } = {}) => {
        for (let attempt = 0; ; attempt++) {
            const response = await fetch(url, { headers, signal });
            if (response.ok) {
                return response.json();
            }

            const { error } = await response.json().catch(() => ({}));
            // Browsers may hide Retry-After, so fall back to 1, 2, 4... seconds.
            const seconds = Number(response.headers.get('Retry-After')) || 2 ** attempt;
            // Spotify asks apps not to retry once their quota is used up.
            const canRetry = response.status === 429 && error?.reason !== 'QUOTA_EXCEEDED';

            if (!canRetry || attempt >= MAX_RETRIES || seconds > MAX_WAIT_SECONDS) {
                throw new HttpError(response.status, error ?? {});
            }
            await sleep(seconds);
        }
    };
