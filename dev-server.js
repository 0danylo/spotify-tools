// Serves public/ at http://127.0.0.1:3000 for local testing, with icons/ (next to public/) at
// /icons/. The live site is the same files on GitHub Pages. Add http://127.0.0.1:3000/ as a
// redirect URI to log in here.
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, 'public');
const icons = path.join(__dirname, 'icons');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const inIcons = url.startsWith('/icons/');
    let file = inIcons ? path.join(__dirname, url) : path.join(root, url);
    if (!file.startsWith(inIcons ? icons + path.sep : root)) {
        res.writeHead(403).end();
        return;
    }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
        file = path.join(file, 'index.html');
    }
    fs.readFile(file, (error, data) => {
        if (error) {
            res.writeHead(404).end('Not found');
            return;
        }
        res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' }).end(data);
    });
}).listen(3000, '127.0.0.1', () => console.log('http://127.0.0.1:3000/'));
