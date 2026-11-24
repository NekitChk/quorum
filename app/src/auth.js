import { createHash, randomBytes } from 'node:crypto';

const dayMs = 86400000;
const digest = (token) => createHash('sha256').update(token).digest('hex');
const cookieOptions = (req) => ({
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    path: '/',
});

export async function identify(req, res, next) {
    const cookies = req.headers.cookie || '';
    let browser = /(?:^|;\s*)quorum=([a-f0-9]{64})(?:;|$)/.exec(cookies)?.[1];
    if (!browser) {
        browser = randomBytes(32).toString('hex');
        res.cookie('quorum', browser, { ...cookieOptions(req), maxAge: 90 * dayMs });
    }
    req.browserKey = digest(browser);
    next();
}
