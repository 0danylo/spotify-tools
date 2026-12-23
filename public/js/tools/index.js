// Every tool in the app. To add one, create a folder next to this file and list
// it here. The sidebar, the home page list and the line under each tool's title come from
// this array.
//
// load() returns a module that exports:
//   mount(root, { spotify, user, signal })
// It draws the tool inside root. signal aborts when the user leaves the tool, so
// pass it to every Spotify call.
export const tools = [
    {
        id: 'collage',
        name: 'Playlist collages',
        description: 'Make a cover for each of your playlists from the albums that appear in it most.',
        load: () => import('./collage/tool.js'),
    },
    {
        id: 'similar',
        name: 'Similar songs',
        description: 'Pick a song and find ones that sound like it, from your library or new to you.',
        load: () => import('./similar/tool.js'),
    },
    {
        id: 'clusters',
        name: 'Song clusters',
        description: 'Group your songs by how they sound, not by genre, and explore the groups in a 3D map.',
        load: () => import('./clusters/tool.js'),
    },
    {
        id: 'favorites',
        name: 'Your top albums and artists',
        description: 'Rank albums and artists by how often their songs appear in your liked songs and playlists.',
        load: () => import('./favorites/tool.js'),
    },
];
