import express from 'express';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, pool } from './db.js';
import { publishLoop } from './events.js';
import { apiRouter } from './routes/api.js';

const app = express();
const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const indexFile = fileURLToPath(new URL('../public/index.html', import.meta.url));

app.disable('x-powered-by');
app.use(express.static(publicDir, { index: false }));

app.get(
    ['/', '/login', '/register', '/new', '/survey/:id', '/edit/:id', '/p/:id'],
    (req, res) => res.sendFile(indexFile),
);

app.get('/health', async (req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true });
});

app.use('/api', apiRouter);

app.use((error, req, res, next) => {
    const status = error.status || 500;
    if (status >= 500) console.error(error);
    const message =
        error.type === 'entity.parse.failed' ? 'Incorrect JSON syntax' : error.message;
    res.status(status).json({
        error: status < 500 ? message : 'Internal server error',
        code: status < 500 ? error.code : undefined,
    });
});

const tlsDir = process.env.TLS_DIR;
const server = tlsDir
    ? createServer({
        key: await readFile(join(tlsDir, 'privkey.pem')),
        cert: await readFile(join(tlsDir, 'fullchain.pem')),
    }, app)
    : app;

await migrate();
server.listen(Number(process.env.PORT || 3000), process.env.HOST || '0.0.0.0', () =>
    console.log('REST API ready'),
);
publishLoop().catch((error) => {
    console.error(error);
    process.exit(1);
});
