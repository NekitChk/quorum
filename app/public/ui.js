const root = document.querySelector('#app');
const [page = '', id] = location.pathname.split('/').slice(1);
const home = '<a class="back" href="/">← Мои опросы</a>';
const escape = (value) =>
    String(value ?? '').replace(
        /[&<>"']/g,
        (c) =>
            ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;',
            })[c],
    );
const statuses = { draft: 'Черновик', open: 'Идёт сбор', closed: 'Завершён' };
const accessLabels = { anyone: 'Все, у кого есть ссылка', signed_in: 'Только вошедшие пользователи' };
const badge = (status) => `<span class="badge ${status}">${statuses[status]}</span>`;
const labels = new Intl.PluralRules('ru');
const deadlineFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });

function localDateTime(value) {
    if (!value) return '';
    const date = new Date(value);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function deadlineText(closesAt) {
    if (!closesAt) return '';
    return `<p class="meta">Срок сбора · <time datetime="${escape(closesAt)}">${deadlineFormat.format(new Date(closesAt))}</time></p>`;
}

function numberLabel(n, forms) {
    const index = { one: 0, few: 1, many: 2 }[labels.select(n)] ?? 2;
    return n + ' ' + forms[index];
}
const questionsLabel = (n) => numberLabel(n, ['вопрос', 'вопроса', 'вопросов']);
const answersLabel = (n) => numberLabel(n, ['ответ', 'ответа', 'ответов']);
const sample = {
    title: 'Как проведём проектный семинар?',
    description: 'Выберем удобное время и формат следующей встречи команды.',
    questions: [
        { title: 'Какой формат удобнее?', options: ['В аудитории', 'Онлайн', 'Смешанный'] },
        { title: 'Когда лучше встретиться?', options: ['Утром', 'Днём', 'Вечером'] },
    ],
};
async function api(url, method = 'GET', body) {
    const response = await fetch('/api' + url, {
        method,
        cache: 'no-store',
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = response.status === 204 ? null : await response.json();
    if (!response.ok)
        throw Object.assign(new Error(result?.error || 'Не удалось выполнить запрос.'), {
            status: response.status,
            code: result?.code,
        });
    return result;
}
const el = (selector) => root.querySelector(selector);
function warn(message) {
    const field = el('#error');
    if (field) {
        field.hidden = !message;
        field.textContent = message;
    }
}
const errorBox = '<p id="error" class="notice" role="alert" hidden></p>';
function toast(message) {
    document.querySelector('#toast').textContent = message;
    setTimeout(() => {
        document.querySelector('#toast').textContent = '';
    }, 2500);
}
function errorPage(error) {
    root.innerHTML = `
        <div class="narrow">
            ${home}
            <div class="panel">
                <h2>Не удалось открыть страницу</h2>
                <p class="sub">${escape(error.message)}</p>
            </div>
        </div>`;
}
function returnPath() {
    const path = new URLSearchParams(location.search).get('next') || '/';
    const [pathname] = path.split('?');
    return /^\/(?:new|(?:p|edit|survey)\/[a-f0-9-]+)?$/i.test(pathname) ? path : '/';
}

function authLink(target, next = location.pathname + location.search) {
    return '/' + target + '?next=' + encodeURIComponent(next);
}

function accountNav(user) {
    const nav = document.querySelector('#account');
    if (!user) {
        if (page !== 'login' && page !== 'register')
            nav.innerHTML = `<a href="${authLink('login')}">Войти</a>`;
        return;
    }
    nav.innerHTML = `<a href="/" title="Мои опросы">${escape(user.login)}</a><button type="button">Выйти</button>`;
    nav.querySelector('button').onclick = async ({ currentTarget }) => {
        currentTarget.disabled = true;
        try {
            await api('/auth/logout', 'POST', {});
            location.replace(page === 'p' ? location.pathname : '/');
        } catch (e) {
            toast(e.message);
            currentTarget.disabled = false;
        }
    };
}

function signInPrompt() {
    root.innerHTML = `
        <section class="panel auth-card">
            <h1>${page === 'p' ? 'Войдите, чтобы ответить' : 'Мои опросы'}</h1>
            <p class="sub">${page === 'p'
                ? 'Автор принимает ответы только от вошедших пользователей.'
                : 'Войдите в аккаунт, чтобы создавать опросы и смотреть результаты.'}</p>
            <div class="actions">
                <a class="button" href="${authLink('login')}">Войти</a>
                <a class="quiet" href="${authLink('register')}">Зарегистрироваться</a>
            </div>
        </section>`;
}

function authForm() {
    const register = page === 'register';
    const next = returnPath();
    root.innerHTML = `
        <section class="panel auth-card">
            <h1>${register ? 'Регистрация' : 'Вход'}</h1>
            <form id="credentials">
                <label class="field">Логин
                    <input name="login" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="40" required>
                </label>
                <label class="field">Пароль
                    <input type="password" name="password" autocomplete="${register ? 'new-password' : 'current-password'}"
                        minlength="8" maxlength="128" required>
                </label>
                ${register ? '<p class="meta">Логин — от 3 до 40 символов. Пароль — от 8 до 128.</p>' : ''}
                ${errorBox}
                <div class="actions">
                    <button class="button" type="submit">${register ? 'Зарегистрироваться' : 'Войти'}</button>
                    <a class="textbtn" href="${authLink(register ? 'login' : 'register', next)}">${register ? 'Уже есть аккаунт' : 'Создать аккаунт'}</a>
                </div>
            </form>
        </section>`;
    const form = el('#credentials');
    form.onsubmit = async (event) => {
        event.preventDefault();
        const button = form.querySelector('button');
        button.disabled = true;
        try {
            await api('/auth/' + page, 'POST', {
                login: form.elements.login.value,
                password: form.elements.password.value,
            });
            location.replace(next);
        } catch (e) {
            warn(e.message);
            button.disabled = false;
        }
    };
}

async function dashboard(hasLegacySurveys) {
    const list = await api('/surveys');
    const cards = list
        .map((survey) => {
            const date = new Date(survey.created_at).toLocaleDateString('ru-RU');
            return `
                <a class="cardlink" href="/survey/${survey.id}">
                    ${badge(survey.status)}
                    <h3>${escape(survey.title)}</h3>
                    <p class="meta">${questionsLabel(survey.questions)} · ${answersLabel(survey.responses)} · ${date}</p>
                </a>`;
        })
        .join('');

    root.innerHTML = `
        <div class="hero">
            <div>
                <h1>Мои опросы</h1>
                <p class="sub">Создавайте анкеты и следите за ответами.</p>
            </div>
            <a class="button" href="/new">＋ Создать опрос</a>
        </div>
        ${hasLegacySurveys ? `
            <section class="panel legacy">
                <p>В этом браузере есть опросы, созданные до регистрации. Добавьте их в свой аккаунт.</p>
                <button id="claim" class="quiet">Привязать мои опросы</button>
            </section>` : ''}
        <div class="layout">
            <section class="panel">
                <div class="sectionhead">
                    <h2>Все опросы</h2>
                    <span class="counter">${list.length}</span>
                </div>
                ${cards || `
                    <div class="empty">
                        <span class="sheet-icon" aria-hidden="true">☷</span>
                        <h3>Пока нет опросов</h3>
                        <p>Начните с чистого листа или возьмите шаблон с двумя готовыми вопросами.</p>
                    </div>`}
            </section>
            <aside class="template">
                <span class="kicker">Готовый шаблон</span>
                <h2>${sample.title}</h2>
                <p class="meta">2 вопроса · один вариант ответа</p>
                <div class="mini">
                    <strong>${sample.questions[0].title}</strong>
                    ${sample.questions[0].options.map((o) => '<span>' + o + '</span>').join('')}
                </div>
                <a class="button" href="/new?template=seminar">Использовать шаблон</a>
            </aside>
        </div>`;
    if (!hasLegacySurveys) return;

    el('#claim').onclick = async ({ currentTarget }) => {
        currentTarget.disabled = true;
        try {
            await api('/surveys/claim', 'POST', {});
            location.reload();
        } catch (e) {
            toast(e.message);
            currentTarget.disabled = false;
        }
    };
}

const blankQuestion = () => ({ title: '', options: ['', ''] });

async function editor() {
    const isEditing = page === 'edit';
    const surveyPath = isEditing ? '/surveys/' + id : '/surveys';
    let model = { title: '', description: '', questions: [blankQuestion()] };
    let initialDeadline = '';
    if (isEditing) {
        const s = await api(surveyPath);
        if (s.status !== 'draft') {
            location.replace('/survey/' + id);
            return;
        }
        initialDeadline = localDateTime(s.closesAt);
        model = {
            title: s.title,
            description: s.description,
            responseAccess: s.responseAccess,
            questions: s.questions.map((q) => ({
                title: q.title,
                options: q.options.map((o) => o.label),
            })),
        };
    } else if (new URLSearchParams(location.search).get('template') === 'seminar') {
        model = structuredClone(sample);
    }
    root.innerHTML = `
        <div class="narrow">
            ${home}
            <div class="hero">
                <div>
                    <span class="kicker">Конструктор</span>
                    <h1>${isEditing ? 'Изменить опрос' : 'Новый опрос'}</h1>
                </div>
            </div>
            <form id="builder" class="stack">
                <div class="panel">
                    <label class="field">Название опроса
                        <input name="title" maxlength="160" placeholder="Например, планы на семинар" required>
                    </label>
                    <label class="field">Описание <small> · необязательно</small>
                        <textarea name="description" maxlength="1000"></textarea>
                    </label>
                    <label class="field">Кто может ответить
                        <select name="responseAccess">
                            <option value="anyone">${accessLabels.anyone}</option>
                            <option value="signed_in">${accessLabels.signed_in}</option>
                        </select>
                        <small>Можно изменить до публикации.</small>
                    </label>
                    <label class="field">Завершить сбор <small>· необязательно</small>
                        <input type="datetime-local" name="closesAt">
                        <small>Укажите дату и время по часовому поясу браузера.</small>
                    </label>
                </div>
                <div id="questions" class="stack"></div>
                ${errorBox}
                <div class="actions editorfoot">
                    <button type="button" class="quiet" id="add-q">＋ Добавить вопрос</button>
                    <button type="submit" class="button">Сохранить черновик</button>
                </div>
            </form>
        </div>`;
    const form = el('#builder');
    const questions = el('#questions');
    const addQuestion = el('#add-q');
    form.elements.title.value = model.title;
    form.elements.description.value = model.description;
    form.elements.responseAccess.value = model.responseAccess ?? 'anyone';
    form.elements.closesAt.value = initialDeadline;

    function paint() {
        questions.innerHTML = model.questions
            .map((q, i) => `
                <section class="panel" data-q="${i}">
                    <div class="sectionhead">
                        <span class="smalltitle">Вопрос ${i + 1}</span>
                        ${model.questions.length > 1
                            ? '<button class="textbtn" type="button" data-do="del-q">Удалить вопрос</button>'
                            : ''}
                    </div>
                    <label class="field">Текст вопроса
                        <input data-title maxlength="240" required value="${escape(q.title)}">
                    </label>
                    <h3>Варианты ответа</h3>
                    ${q.options
                        .map((o, j) => `
                            <div class="optline">
                                <span class="dot" aria-hidden="true"></span>
                                <input aria-label="Вариант ${j + 1}" data-option="${j}" required
                                    maxlength="120" value="${escape(o)}" placeholder="Вариант ${j + 1}">
                                ${q.options.length > 2 ? `
                                    <button aria-label="Удалить вариант ${j + 1}" class="x" type="button"
                                        data-do="del-option" data-index="${j}">×</button>` : ''}
                            </div>`)
                        .join('')}
                    ${q.options.length < 8
                        ? '<button class="textbtn" type="button" data-do="add-option">＋ Добавить вариант</button>'
                        : ''}
                </section>`)
            .join('');
        addQuestion.hidden = model.questions.length >= 12;
    }
    paint();
    questions.addEventListener('input', ({ target }) => {
        const q = model.questions[Number(target.closest('[data-q]').dataset.q)];
        if (target.hasAttribute('data-title')) q.title = target.value;
        else if (target.hasAttribute('data-option'))
            q.options[Number(target.dataset.option)] = target.value;
    });
    questions.addEventListener('click', ({ target }) => {
        const button = target.closest('[data-do]');
        if (!button) return;
        const i = Number(button.closest('[data-q]').dataset.q);
        const q = model.questions[i];
        if (button.dataset.do === 'del-q') model.questions.splice(i, 1);
        if (button.dataset.do === 'del-option') q.options.splice(Number(button.dataset.index), 1);
        if (button.dataset.do === 'add-option') q.options.push('');
        paint();
        if (button.dataset.do === 'add-option')
            el(`[data-q="${i}"] [data-option="${q.options.length - 1}"]`).focus();
    });
    addQuestion.onclick = () => {
        model.questions.push(blankQuestion());
        paint();
        el(`[data-q="${model.questions.length - 1}"] [data-title]`).focus();
    };
    form.onsubmit = async (event) => {
        event.preventDefault();
        const button = form.querySelector('[type=submit]');
        button.disabled = true;
        try {
            const body = {
                title: form.elements.title.value,
                description: form.elements.description.value,
                responseAccess: form.elements.responseAccess.value,
                questions: model.questions,
            };
            const deadline = form.elements.closesAt.value;
            if (deadline !== initialDeadline) {
                const date = deadline ? new Date(deadline) : null;
                if (date && (!Number.isFinite(date.getTime()) || localDateTime(date) !== deadline))
                    throw new Error('Укажите допустимое местное время.');
                body.closesAt = date ? date.toISOString() : null;
            }
            const saved = await api(surveyPath, isEditing ? 'PUT' : 'POST', body);
            location.assign('/survey/' + saved.id);
        } catch (e) {
            warn(e.message);
            button.disabled = false;
        }
    };
}

async function manage() {
    const s = await api('/surveys/' + id);
    const draft = s.status === 'draft';
    const address = location.origin + '/p/' + id;
    root.innerHTML = `
        <div class="narrow">
            ${home}
            <div class="hero">
                <div>
                    ${badge(s.status)}
                    <h1 style="margin-top:12px">${escape(s.title)}</h1>
                    ${s.description ? `<p class="sub copy">${escape(s.description)}</p>` : ''}
                </div>
            </div>
            <div class="access-info">
                <p>Кто может ответить · ${accessLabels[s.responseAccess]}</p>
                ${deadlineText(s.closesAt)}
            </div>
            <div class="stack">
                ${draft ? `
                    <section class="panel">
                        <h2 class="blocktitle">Вопросы черновика</h2>
                        ${s.questions
                            .map((q, i) => `
                                <div class="cardlink">
                                    <h3>${i + 1}. ${escape(q.title)}</h3>
                                    <p class="muted">${q.options.map((o) => escape(o.label)).join(' · ')}</p>
                                </div>`)
                            .join('')}
                        <div class="actions">
                            <button class="button" id="open">Опубликовать</button>
                            <a class="quiet" href="/edit/${id}">Редактировать</a>
                            <button class="textbtn" id="delete">Удалить черновик</button>
                        </div>
                    </section>` : `
                    <section class="panel">
                        <h2 class="blocktitle">Ссылка для участников</h2>
                        <div class="share">
                            <input aria-label="Ссылка на опрос" readonly value="${escape(address)}">
                            <button class="quiet" id="copy">Скопировать</button>
                            <a class="quiet" href="/p/${id}" target="_blank" rel="noopener">Открыть ↗</a>
                        </div>
                    </section>
                    <div class="sectionhead resultshead">
                        <h2>Результаты</h2>
                        ${s.status === 'open' ? '<button id="close" class="textbtn">Завершить сбор</button>' : ''}
                    </div>
                    <div id="results" class="stack"></div>`}
                ${errorBox}
            </div>
        </div>`;
    const change = async (target, method, body, leave) => {
        target.disabled = true;
        try {
            await api('/surveys/' + id + (method === 'PATCH' ? '/status' : ''), method, body);
            if (leave) location.assign('/');
            else location.reload();
        } catch (e) {
            warn(e.message);
            target.disabled = false;
        }
    };
    if (draft) {
        el('#open').onclick = (e) => change(e.target, 'PATCH', { status: 'open' });
        el('#delete').onclick = (e) => {
            if (confirm('Удалить этот черновик?')) change(e.target, 'DELETE', undefined, true);
        };
        return;
    }
    el('#copy').onclick = async () => {
        try {
            await navigator.clipboard.writeText(address);
            toast('Ссылка скопирована');
        } catch {
            el('.share input').select();
            toast('Скопируйте выделенную ссылку');
        }
    };
    if (el('#close'))
        el('#close').onclick = (e) => {
            if (confirm('Завершить сбор? После этого отправить ответ будет нельзя.'))
                change(e.target, 'PATCH', { status: 'closed' });
        };
    let last = '';
    async function refresh() {
        try {
            const r = await api('/surveys/' + id + '/results');
            if (r.status !== s.status) {
                location.reload();
                return;
            }
            const snapshot = JSON.stringify(r);
            if (last !== snapshot) {
                el('#results').innerHTML = `
                    <section class="slab">
                        <span class="kicker">Получено анкет</span>
                        <div class="number">${r.received}</div>
                        <p>Учтено в результатах: ${r.counted} из ${r.received}${r.received > r.counted ? ' · идёт обработка' : ''}</p>
                    </section>
                    ${r.questions
                        .map((q, i) => `
                            <section class="panel">
                                <span class="kicker">Вопрос ${i + 1}</span>
                                <h2>${escape(q.title)}</h2>
                                ${q.options
                                    .map((o) => `
                                        <div class="barline">
                                            <div class="row">
                                                <strong>${escape(o.label)}</strong>
                                                <span>${o.votes} · ${o.percent}%</span>
                                            </div>
                                            <div class="track"><span style="width:${o.percent}%"></span></div>
                                        </div>`)
                                    .join('')}
                            </section>`)
                        .join('')}`;
                last = snapshot;
            }
            warn('');
        } catch (e) {
            warn(e.message);
        }
        setTimeout(refresh, 2000);
    }
    await refresh();
}

function receipt(title, surveyTitle, message) {
    root.innerHTML = `
        <div class="narrow panel confirm">
            ${surveyTitle ? `<span class="kicker">${escape(surveyTitle)}</span>` : ''}
            <h1>${title}</h1>
            ${message ? `<p class="muted">${message}</p>` : ''}
        </div>`;
}

async function vote() {
    const s = await api('/public/' + id);
    if (s.submitted) return receipt('Ваш ответ принят', s.title, 'Спасибо за участие в опросе.');
    if (s.status === 'closed') return receipt('Сбор завершён', s.title);
    root.innerHTML = `
        <div class="narrow">
            <div class="hero">
                <div>
                    <span class="kicker">Анкета · ${questionsLabel(s.questions.length)}</span>
                    <h1>${escape(s.title)}</h1>
                    <p class="sub copy">${escape(s.description)}</p>
                    ${deadlineText(s.closesAt)}
                </div>
            </div>
            <form class="stack" id="ballot">
                ${s.questions
                    .map((q, i) => `
                        <fieldset class="panel">
                            <legend><span class="kicker">Вопрос ${i + 1}</span>${escape(q.title)}</legend>
                            <div class="qoptions">
                                ${q.options
                                    .map((o) => `
                                        <label class="option"><input type="radio" name="q${q.id}" value="${o.id}" required>${escape(o.label)}</label>`)
                                    .join('')}
                            </div>
                        </fieldset>`)
                    .join('')}
                ${errorBox}
                <div class="actions">
                    <button class="button" type="submit">Отправить ответ</button>
                </div>
            </form>
        </div>`;
    const form = el('#ballot');
    form.onsubmit = async (event) => {
        event.preventDefault();
        const button = form.querySelector('button');
        button.disabled = true;
        try {
            const answers = s.questions.map((q) => ({
                questionId: q.id,
                optionId: Number(form.elements['q' + q.id].value),
            }));
            await api('/public/' + id + '/responses', 'POST', { answers });
            receipt('Ваш ответ принят', s.title, 'Спасибо за участие в опросе.');
        } catch (e) {
            if (e.code === 'survey_closed') return receipt('Сбор завершён', s.title);
            if (e.status === 401) return signInPrompt();
            warn(e.message);
            button.disabled = false;
        }
    };
}

try {
    const session = await api('/auth/me');
    accountNav(session.user);
    if (page === 'login' || page === 'register') {
        if (session.user) location.replace(returnPath());
        else authForm();
    } else if (page === 'p') await vote();
    else if (!session.user) signInPrompt();
    else if (page === 'new' || page === 'edit') await editor();
    else if (page === 'survey') await manage();
    else await dashboard(session.hasLegacySurveys);
} catch (e) {
    if (e.code === 'survey_closed') receipt('Сбор завершён');
    else if (e.status === 401) signInPrompt();
    else errorPage(e);
}
