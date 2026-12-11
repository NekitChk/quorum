import { randomUUID, createHash } from 'node:crypto';
import { pool, transaction } from './db.js';
import { fail } from './errors.js';

const required = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max;
const effectiveStatus = `CASE WHEN status='open' AND closes_at<=statement_timestamp()
    THEN 'closed' ELSE status END`;
const closesAtPattern =
    /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:[0-5]\d)$/;

function parseClosesAt(value) {
    if (value === undefined || value === null) return value;
    const message = 'Укажите дату и время завершения с часовым поясом.';
    const match = typeof value === 'string' && closesAtPattern.exec(value);
    if (!match) fail(400, message);
    const date = new Date(value);
    const calendarDay = new Date(match[1] + 'T00:00:00Z');
    if (
        !Number.isFinite(date.getTime()) ||
        !Number.isFinite(calendarDay.getTime()) ||
        calendarDay.toISOString().slice(0, 10) !== match[1] ||
        date.getUTCFullYear() < 1 ||
        date.getUTCFullYear() > 9999
    ) {
        fail(400, message);
    }
    return date.toISOString();
}

async function requireFutureDeadline(db, closesAt) {
    if (closesAt == null) return;
    const { rows: [{ expired }] } = await db.query(
        'SELECT $1::timestamptz<=clock_timestamp() AS expired',
        [closesAt],
    );
    if (expired) fail(400, 'Срок завершения должен быть в будущем.');
}

function voterKey(id, access, browserKey, userId) {
    if (access === 'signed_in' && !userId) fail(401, 'Чтобы ответить на этот опрос, войдите в аккаунт.');
    const identity = access === 'signed_in' ? 'user:' + userId : browserKey;
    return createHash('sha256').update(id + identity).digest('hex');
}

function validateForm(data) {
    if (!required(data?.title, 160)) fail(400, 'Введите название опроса длиной до 160 символов.');
    const desc = data.description ?? '';
    if (typeof desc !== 'string' || desc.length > 1000)
        fail(400, 'Описание может содержать до 1000 символов.');
    if (!Array.isArray(data.questions) || !data.questions.length || data.questions.length > 12)
        fail(400, 'В опросе должно быть от 1 до 12 вопросов.');
    const questions = data.questions.map((q, i) => {
        if (!required(q?.title, 240)) fail(400, 'Проверьте текст вопроса №' + (i + 1) + '.');
        if (
            !Array.isArray(q.options) ||
            q.options.length < 2 ||
            q.options.length > 8 ||
            q.options.some((o) => !required(o, 120))
        )
            fail(400, 'Для каждого вопроса укажите от 2 до 8 вариантов длиной до 120 символов.');
        const options = q.options.map((o) => o.trim());
        if (new Set(options.map((o) => o.toLocaleLowerCase('ru'))).size !== options.length)
            fail(400, 'Варианты ответа в одном вопросе должны различаться.');
        return { title: q.title.trim(), options };
    });
    const responseAccess = data.responseAccess;
    if (responseAccess !== undefined && !['anyone', 'signed_in'].includes(responseAccess))
        fail(400, 'Неизвестный режим доступа к опросу.');
    const closesAt = parseClosesAt(data.closesAt);
    return { title: data.title.trim(), description: desc.trim(), responseAccess, closesAt, questions };
}

async function getOwner(db, id, actor, lock = false) {
    const { rows } = await db.query(
        `SELECT id,title,description,${effectiveStatus} AS status,
            response_access AS "responseAccess",closes_at AS "closesAt"
            FROM surveys WHERE id=$1 AND owner_id=$2` +
            (lock ? ' FOR UPDATE' : ''),
        [id, actor],
    );
    return rows[0] ?? fail(404, 'Опрос не найден.');
}

async function questionsFor(db, id) {
    const { rows } = await db.query(
        `SELECT q.id,q.title,o.id AS option_id,o.label
            FROM questions q
            JOIN options o ON (o.survey_id,o.question_id)=(q.survey_id,q.id)
            WHERE q.survey_id=$1 ORDER BY q.id,o.id`,
        [id],
    );
    const questions = new Map();
    for (const row of rows) {
        if (!questions.has(row.id))
            questions.set(row.id, { id: row.id, title: row.title, options: [] });
        questions.get(row.id).options.push({ id: row.option_id, label: row.label });
    }
    return [...questions.values()];
}

export async function listSurveys(actor) {
    const { rows } = await pool.query(
        `SELECT s.id,s.title,${effectiveStatus} AS status,s.created_at,
            s.response_access AS "responseAccess",s.closes_at AS "closesAt",
            (SELECT count(*)::int FROM questions WHERE survey_id=s.id) AS questions,
            (SELECT count(*)::int FROM responses WHERE survey_id=s.id) AS responses
            FROM surveys s WHERE owner_id=$1 ORDER BY created_at DESC`,
        [actor],
    );
    return rows;
}

export async function hasLegacySurveys(browserKey) {
    const { rowCount } = await pool.query('SELECT 1 FROM surveys WHERE owner_key=$1 LIMIT 1', [browserKey]);
    return rowCount > 0;
}

export async function claimLegacySurveys(userId, browserKey) {
    const { rowCount } = await pool.query(
        'UPDATE surveys SET owner_id=$1,owner_key=NULL WHERE owner_id IS NULL AND owner_key=$2',
        [userId, browserKey],
    );
    return rowCount;
}

export async function ownerView(id, actor) {
    return transaction(async (db) => {
        await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        return { ...(await getOwner(db, id, actor)), questions: await questionsFor(db, id) };
    });
}

export async function saveSurvey(id, actor, data) {
    const form = validateForm(data);
    return transaction(async (db) => {
        const surveyId = id || randomUUID();
        const survey = id ? await getOwner(db, id, actor, true) : null;
        if (survey && survey.status !== 'draft') fail(409, 'Редактировать можно только черновик.');
        await requireFutureDeadline(db, form.closesAt);
        if (id) {
            await db.query(
                `UPDATE surveys SET title=$2,description=$3,response_access=$4,
                    closes_at=CASE WHEN $5::boolean THEN $6::timestamptz ELSE closes_at END
                    WHERE id=$1`,
                [
                    id,
                    form.title,
                    form.description,
                    form.responseAccess ?? survey.responseAccess,
                    form.closesAt !== undefined,
                    form.closesAt ?? null,
                ],
            );
            await db.query('DELETE FROM questions WHERE survey_id=$1', [id]);
        } else {
            await db.query(
                `INSERT INTO surveys(id,owner_id,title,description,response_access,closes_at)
                    VALUES ($1,$2,$3,$4,$5,$6)`,
                [
                    surveyId,
                    actor,
                    form.title,
                    form.description,
                    form.responseAccess ?? 'anyone',
                    form.closesAt ?? null,
                ],
            );
        }
        for (const [i, q] of form.questions.entries()) {
            const questionId = i + 1;
            await db.query(
                'INSERT INTO questions(survey_id,id,title) VALUES ($1,$2,$3)',
                [surveyId, questionId, q.title],
            );
            await db.query(
                `INSERT INTO options(survey_id,question_id,id,label)
                    SELECT $1,$2,n,label FROM unnest($3::text[]) WITH ORDINALITY AS v(label,n)`,
                [surveyId, questionId, q.options],
            );
        }
        return { id: surveyId };
    });
}

export async function changeStatus(id, actor, next) {
    return transaction(async (db) => {
        const s = await getOwner(db, id, actor, true);
        if (!['open', 'closed'].includes(next)) fail(400, 'Неизвестный статус.');
        if (s.status === next) return { status: next };
        if (!((s.status === 'draft' && next === 'open') || (s.status === 'open' && next === 'closed')))
            fail(409, 'Переход между этими статусами невозможен.');
        const { rowCount } = await db.query(
            `UPDATE surveys SET status=$2 WHERE id=$1
                AND ($2<>'open' OR closes_at IS NULL OR closes_at>clock_timestamp())`,
            [id, next],
        );
        if (!rowCount) fail(409, 'Срок завершения прошёл. Измените или уберите его в черновике.');
        return { status: next };
    });
}

export async function removeSurvey(id, actor) {
    await transaction(async (db) => {
        if ((await getOwner(db, id, actor, true)).status !== 'draft')
            fail(409, 'Можно удалить только черновик.');
        await db.query('DELETE FROM surveys WHERE id=$1', [id]);
    });
}

export async function publicView(id, browserKey, userId) {
    const { rows } = await pool.query(
        `SELECT id,title,description,${effectiveStatus} AS status,
            response_access AS "responseAccess",closes_at AS "closesAt"
            FROM surveys WHERE id=$1 AND status <> 'draft'`,
        [id],
    );
    if (!rows.length) fail(404, 'Опрос не найден или ещё не опубликован.');
    const survey = rows[0];
    if (survey.status === 'closed' && survey.responseAccess === 'signed_in' && !userId)
        fail(401, 'Приём ответов завершён.', 'survey_closed');
    const key = voterKey(survey.id, survey.responseAccess, browserKey, userId);
    const { rowCount } = await pool.query(
        'SELECT 1 FROM responses WHERE survey_id=$1 AND voter_key=$2',
        [id, key],
    );
    return { ...survey, submitted: rowCount > 0, questions: await questionsFor(pool, id) };
}

export async function submit(id, browserKey, userId, answers) {
    return transaction(async (db) => {
        const { rows } = await db.query(
            `SELECT id,${effectiveStatus} AS status,response_access FROM surveys WHERE id=$1 FOR SHARE`,
            [id],
        );
        if (!rows.length || rows[0].status === 'draft') fail(404, 'Опрос не найден.');
        if (rows[0].status !== 'open') fail(409, 'Приём ответов завершён.', 'survey_closed');
        const key = voterKey(rows[0].id, rows[0].response_access, browserKey, userId);
        const questions = await questionsFor(db, id);
        if (!Array.isArray(answers) || answers.length !== questions.length)
            fail(400, 'Ответьте на каждый вопрос.');
        const byQuestion = new Map(answers.map((a) => [a?.questionId, a?.optionId]));
        for (const q of questions)
            if (!q.options.some((o) => o.id === byQuestion.get(q.id)))
                fail(400, 'Проверьте выбранные варианты.');

        const responseId = randomUUID();
        // Проверяем срок в том же запросе, который сохраняет время отправки.
        const { rows: [response] } = await db.query(
            `WITH accepted_time AS (
                SELECT statement_timestamp() AS submitted_at
                FROM surveys WHERE id=$2 AND (closes_at IS NULL OR statement_timestamp()<closes_at)
            ), saved AS (
                INSERT INTO responses(id,survey_id,voter_key,submitted_at)
                SELECT $1,$2,$3,submitted_at FROM accepted_time
                ON CONFLICT (survey_id,voter_key) DO NOTHING RETURNING id
            )
            SELECT EXISTS(SELECT 1 FROM accepted_time) AS in_time, EXISTS(SELECT 1 FROM saved) AS saved`,
            [responseId, id, key],
        );
        if (!response.in_time) fail(409, 'Приём ответов завершён.', 'survey_closed');
        if (!response.saved) fail(409, 'Ваш ответ на этот опрос уже принят.');
        for (const q of questions)
            await db.query(
                'INSERT INTO answers(survey_id,response_id,question_id,option_id) VALUES($1,$2,$3,$4)',
                [id, responseId, q.id, byQuestion.get(q.id)],
            );
        return { responseId };
    });
}

export async function results(id, actor) {
    return transaction(async (db) => {
        await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        const survey = await getOwner(db, id, actor);
        const questions = await questionsFor(db, id);
        const {
            rows: [counts],
        } = await db.query(
            `SELECT count(*)::int AS received,
                count(c.response_id)::int AS counted FROM responses r
                LEFT JOIN counted_responses c ON c.response_id=r.id WHERE r.survey_id=$1`,
            [id],
        );
        const totals = (await db.query('SELECT * FROM option_totals WHERE survey_id=$1', [id])).rows;
        for (const q of questions)
            for (const o of q.options) {
                o.votes = totals.find((t) => t.question_id === q.id && t.option_id === o.id)?.votes ?? 0;
                o.percent = counts.counted ? Math.round((o.votes * 100) / counts.counted) : 0;
            }
        return { ...survey, ...counts, questions };
    });
}
