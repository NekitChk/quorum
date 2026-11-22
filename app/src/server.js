import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const voters = new Set();
const totals = [0, 0];
const form = '<form method="post"><p>Где встречаемся?</p><button name="option" value="0">В аудитории</button><button name="option" value="1">Онлайн</button></form>';

createServer(async (req, res) => {
    if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true }));
    }
    if (req.url !== '/p/seminar') {
        res.writeHead(404);
        return res.end();
    }
    const voter = /(?:^|;\s*)quorum=([a-f0-9-]+)(?:;|$)/.exec(req.headers.cookie || '')?.[1] || randomUUID();
    res.setHeader('Set-Cookie', 'quorum=' + voter + '; Path=/; HttpOnly; SameSite=Lax');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.method === 'POST') {
        let data = '';
        for await (const chunk of req) {
            data += chunk;
            if (data.length > 64) { res.writeHead(413); return res.end(); }
        }
        const option = new URLSearchParams(data).get('option');
        if (!['0', '1'].includes(option)) { res.writeHead(400); return res.end(); }
        if (voters.has(voter)) { res.writeHead(409); return res.end('Ваш ответ уже принят.'); }
        voters.add(voter);
        totals[Number(option)]++;
        console.log('ballots in memory:', voters.size); // TODO: keep ballots across restarts
        res.writeHead(303, { Location: '/p/seminar' });
        return res.end();
    }
    if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
    res.end(voters.has(voter) ? 'Ответ принят. В аудитории: ' + totals[0] + ', онлайн: ' + totals[1] : form);
}).listen(Number(process.env.PORT || 3000));
