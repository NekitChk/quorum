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
const badge = (status) => `<span class="badge ${status}">${statuses[status]}</span>`;
const labels = new Intl.PluralRules('ru');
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
            warn(e.message);
            button.disabled = false;
        }
    };
}

async function dashboard() {
    const list = await api('/surveys');
    root.innerHTML = '<h1>Мои опросы</h1><button id="new">Опубликовать шаблон</button>' + errorBox
        + list.map(s => '<p><a href="/survey/' + s.id + '">' + escape(s.title) + '</a></p>').join('');
    el('#new').onclick = async () => {
        try {
            const draft = await api('/surveys', 'POST', sample);
            await api('/surveys/' + draft.id + '/status', 'PATCH', { status: 'open' });
            location.assign('/survey/' + draft.id);
        } catch (error) { warn(error.message); }
    };
}

async function manage() {
    const survey = await api('/surveys/' + id + '/results');
    root.innerHTML = home + '<h1>' + escape(survey.title) + '</h1><p><a href="/p/' + id + '">Ссылка для участников</a></p>'
        + '<p>Получено анкет: ' + survey.received + '</p>'
        + survey.questions.map(q => '<h2>' + escape(q.title) + '</h2>'
            + q.options.map(o => '<p>' + escape(o.label) + ' · ' + o.votes + '</p>').join('')).join('');
}

try {
    if (page === 'p') await vote();
    else if (page === 'survey') await manage();
    else await dashboard();
} catch (error) {
    errorPage(error);
}
