// Runs the app locally: the login routes from api/index.js plus the files in public/.
// Vercel doesn't use this file.
const path = require('path');
const express = require('express');
const app = require('./api/index.js');

app.use(express.static(path.join(__dirname, 'public')));

const port = process.env.PORT || 3000;
app.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
