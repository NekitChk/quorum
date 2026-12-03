import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { pool, transaction } from './db.js';
import { fail } from './errors.js';

const derive = promisify(scrypt);
const sessionCookie = 'quorum_session';
const sessionDays = 30;
const dayMs = 86400000;
const digest = (token) => createHash('sha256').update(token).digest('hex');
const cookieOptions = (req) => ({
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    path: '/',
});

function passwordKey(password, salt) {
    return derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
}

export async function identify(req, res, next) {
    const cookies = req.headers.cookie || '';
    let browser = /(?:^|;\s*)quorum=([a-f0-9]{64})(?:;|$)/.exec(cookies)?.[1];
    if (!browser) {
        browser = randomBytes(32).toString('hex');
        res.cookie('quorum', browser, { ...cookieOptions(req), maxAge: 90 * dayMs });
    }
    req.browserKey = digest(browser);
    const token = /(?:^|;\s*)quorum_session=([a-f0-9]{64})(?:;|$)/.exec(cookies)?.[1];
    req.user = null;
    if (token) {
        req.sessionHash = digest(token);
        const { rows } = await pool.query(
            `SELECT u.id,u.login
                FROM sessions s JOIN users u ON u.id=s.user_id
                WHERE s.token_hash=$1 AND s.expires_at>now()`,
            [req.sessionHash],
        );
        req.user = rows[0] ?? null;
    }
    next();
}

export function requireUser(req, res, next) {
    if (!req.user) fail(401, 'Войдите в аккаунт.');
    next();
}

function credentials(body) {
    const login = typeof body?.login === 'string' ? body.login.trim().toLowerCase() : '';
    if (!/^[a-zа-яё0-9_.-]{3,40}$/u.test(login))
        fail(400, 'Логин должен содержать от 3 до 40 букв, цифр, точек, дефисов или подчёркиваний.');
    const password = body?.password;
    if (typeof password !== 'string' || password.length < 8 || password.length > 128)
        fail(400, 'Пароль должен содержать от 8 до 128 символов.');
    return { login, password };
}

async function startSession(db, userId, previousHash) {
    const token = randomBytes(32).toString('hex');
    await db.query('DELETE FROM sessions WHERE token_hash=$1 OR expires_at<=now()', [previousHash]);
    await db.query(
        'INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+make_interval(days => $3::integer))',
        [digest(token), userId, sessionDays],
    );
    return token;
}

function sendSession(req, res, token, user, status) {
    res.cookie(sessionCookie, token, { ...cookieOptions(req), maxAge: sessionDays * dayMs });
    res.status(status).json({ user });
}

export async function register(req, res) {
    const { login, password } = credentials(req.body);
    const salt = randomBytes(16).toString('hex');
    const hash = await passwordKey(password, salt);
    const user = { id: randomUUID(), login };
    const token = await transaction(async (db) => {
        const result = await db.query(
            'INSERT INTO users(id,login,password_salt,password_hash) VALUES ($1,$2,$3,$4) ON CONFLICT (login) DO NOTHING',
            [user.id, login, salt, hash.toString('hex')],
        );
        if (!result.rowCount) fail(409, 'Этот логин уже занят.');
        return startSession(db, user.id, req.sessionHash);
    });
    sendSession(req, res, token, user, 201);
}

export async function login(req, res) {
    const { login, password } = credentials(req.body);
    const { rows: [account] } = await pool.query(
        'SELECT id,login,password_hash,password_salt FROM users WHERE login=$1',
        [login],
    );
    const key = await passwordKey(password, account?.password_salt ?? '00000000000000000000000000000000');
    if (!account || !timingSafeEqual(key, Buffer.from(account.password_hash, 'hex')))
        fail(401, 'Неверный логин или пароль.');
    const token = await transaction((db) => startSession(db, account.id, req.sessionHash));
    sendSession(req, res, token, { id: account.id, login: account.login }, 200);
}

export async function logout(req, res) {
    if (req.sessionHash) await pool.query('DELETE FROM sessions WHERE token_hash=$1', [req.sessionHash]);
    res.clearCookie(sessionCookie, cookieOptions(req));
    res.sendStatus(204);
}
