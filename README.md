# Spotify tools

A set of small tools for your Spotify playlists. Log in once and use any of them.

Spotify only lets the site's own app log in people its owner has added. Anyone else can make their own Spotify app (this requires Spotify Premium) and paste its Client ID under "Use your own Spotify app" on the login page.

## Tools

- **Playlist collages**: makes a new cover for each of your playlists from the albums that appear in it most. Each collage is 600 x 600 and can be downloaded as a JPEG, or saved or copied with a right-click.
- **Similar songs**: pick a song and see which songs are closest to it, either in your library or among songs you don't have yet. It compares 8 attributes: danceability, energy, valence, acousticness, instrumentalness, liveness, speechiness and tempo (half and double speed count as the same beat). Your library is your liked songs, your own playlists, your most played songs over the past 4 weeks, 6 months and year, and your recent plays. Spotify only shares the last 50 plays, so the app saves each play it sees in your browser and the recent list grows over time. Spotify no longer gives these attributes to small apps, so they come from [ReccoBeats](https://reccobeats.com), which is free and has no key. They are estimates and may not be accurate, and the app says so wherever it shows them. The new songs come from there too: the app collects about 200 suggestions per pick and ranks them with the same comparison.
- **Song clusters**: groups your songs by the same 8 attributes, with no genre information, using k-means. Pick 2 to 12 clusters and they are worked out again right away. k-means starts from random songs (a fixed seed, best of 4 starts), so it can settle on a worse grouping: "Look for better clusters" tries 20 more starts and keeps the result only if songs sit closer to their cluster's middle. Up to 8 clusters can be colored at once (all of them by default), and you pick how many. You can also turn attributes off, for example tempo or liveness, to see how the groups change. A rotatable 3D cube (or a 2D chart) shows every song. Its axes are either attributes or PCA axes, which squeeze the 8 attributes into the 3 directions where your songs differ most. Each cluster gets a short description, its average attributes, and its most typical songs. A separation score says how distinct the groups are.
- **Top albums and artists**: ranks albums and artists by how often their songs appear in your liked songs and your own playlists (playlists you follow are optional). A song counts once per place it appears, or just once if you choose; then "Per song" becomes the share of the album's or artist's songs you have, with ties going to more songs. Editions of an album (deluxe, remastered) count as one, and songs you saved from a single or a compilation count toward the album they're on. "Per song" divides by how many songs the album has, or how many songs the artist has released, which the app looks up per artist and keeps in your browser for 30 days. Singles and artists with only one of your songs are left out.

<img width="1268" height="501" alt="image" src="https://github.com/user-attachments/assets/6dab9029-c3d4-4eed-a94d-d2ccedc2df96" />
<img width="1457" height="958" alt="image" src="https://github.com/user-attachments/assets/4a2fd621-d0e8-4365-bf4a-d164c120c389" />

## Add a tool

1. Create `public/js/tools/<name>/tool.js` and export `mount(root, { spotify, user, signal })`. It draws the tool inside `root`.
2. Add an entry to `public/js/tools/index.js`. The sidebar, the home page list and the description under each tool's title come from that list.
3. If the tool uses a new Spotify permission, add it to `SCOPES` in `public/js/session.js`.

`spotify` is the shared API client in `public/js/spotify.js`. It handles login, paging and rate limits. Pass `signal` to every call so requests stop when the user leaves the tool.

## Run locally

1. In the Spotify dashboard, add `http://127.0.0.1:3000/` as a redirect URI. Spotify does not accept `localhost`.
2. Run `npm run dev` and open http://127.0.0.1:3000/.

There is no server and no client secret: login uses Spotify's authorization code flow with PKCE, all in the browser. Every push to `main` runs the tests and publishes `public/` and `icons/` to https://0danylo.github.io/spotify-tools/ (see `.github/workflows/pages.yml`). That address is also a redirect URI in the dashboard.

Run the tests with `npm test`. Node 22.9 or newer is required.
