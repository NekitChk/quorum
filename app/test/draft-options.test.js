import assert from 'node:assert/strict';
import test from 'node:test';

test('rejects options that differ only by case', async () => {
    const base = process.env.BASE_URL || 'http://localhost:3000';
    const response = await fetch(base + '/api/surveys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Встреча', questions: [{ title: 'Где?', options: ['Онлайн', 'онлайн'] }] }),
    });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /должны различаться/);
});
