import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

const ctx = { waitUntil() {} };
const call = (env, path, options) => worker.fetch(new Request('https://w.dev' + path, options), env, ctx);
const post = (env, path, body, headers) => call(env, path, { method: 'POST', body: JSON.stringify(body), headers });
const locked = () => ({ MA_KHOA: 'Nha-Toi-2027', GEMINI_API_KEY: 'k' });
const subtitles = [{ id: 1, url: 'https://s.strem.io/1', lang: 'vie' }, { id: 2, url: 'https://s.strem.io/2', lang: 'eng' }];

test('chưa đặt mã thì mở như trước', async () => {
  const r = await post({}, '/mo-khoa', {});
  assert.deepEqual([r.status, await r.json()], [200, { pass: 'mo' }]);
  globalThis.fetch = async () => Response.json({ subtitles });
  assert.equal((await (await call({}, '/subtitles/movie/tt1.json')).json()).subtitles.length, 2);
});

test('đúng mã thì được thẻ, không phân biệt hoa thường; đổi mã thì thẻ cũ hỏng', async () => {
  const env = locked();
  assert.equal((await post(env, '/mo-khoa', {})).status, 401);
  assert.equal((await post(env, '/mo-khoa', { code: 'sai' })).status, 401);
  const { pass } = await (await post(env, '/mo-khoa', { code: ' nha-toi-2027 ' })).json();
  assert.match(pass, /^[0-9a-f]{64}$/);
  assert.equal((await post(env, '/mo-khoa', { pass })).status, 200);
  assert.equal((await post({ ...env, MA_KHOA: 'khac' }, '/mo-khoa', { pass })).status, 401);
  assert.equal((await post(env, '/mo-khoa', { pass: 'mo' })).status, 401);
});

test('không có thẻ: không dịch, không gọi AI, vẫn xem được dữ liệu gốc', async () => {
  const env = locked(); const calls = [];
  globalThis.fetch = async (url) => { calls.push(String(url)); return Response.json({ subtitles }); };
  for (const headers of [{}, { 'x-khoa': 'sai' }, { 'x-khoa': 'mo' }]) {
    assert.equal((await post(env, '/dich-cau', { lines: ['Hi.'] }, headers)).status, 401);
    assert.equal((await call(env, '/dich.srt?u=https%3A%2F%2Fs.strem.io%2F2', { headers })).status, 401);
    const film = await call(env, '/phim/meta/movie/tt1.json', { headers });
    assert.deepEqual([film.status, film.headers.get('location'), film.headers.get('cache-control')], [302, 'https://v3-cinemeta.strem.io/meta/movie/tt1.json', 'no-store']);
    assert.equal((await call(env, '/ten-viet/catalog/movie/top/skip=20.json', { headers })).headers.get('location'), 'https://v3-cinemeta.strem.io/catalog/movie/top/skip=20.json');
    assert.deepEqual(await (await call(env, '/nen-tang/catalog/movie/netflix.json', { headers })).json(), { metas: [] });
  }
  const page = await (await call(env, '/kiem-tra')).text();
  assert.ok(page.includes('Đã khóa') && !page.includes('Nha-Toi'));
  assert.deepEqual(calls, []);
  const list = (await (await call(env, '/subtitles/movie/tt1.json')).json()).subtitles;
  assert.deepEqual(list.map((s) => s.id), ['vi-1']);
});

test('có thẻ thì dùng được, kể cả thẻ nằm trong link phụ đề', async () => {
  const env = locked();
  const { pass } = await (await post(env, '/mo-khoa', { code: 'nha-toi-2027' })).json();
  globalThis.fetch = async (url) => String(url).includes('strem.io') ? Response.json({ subtitles })
    : Response.json({ candidates: [{ content: { parts: [{ text: '0|Chào.' }] } }] });
  assert.equal((await post(env, '/dich-cau', { lines: ['Hi.'] }, { 'x-khoa': pass })).status, 200);
  const list = (await (await call(env, '/subtitles/movie/tt1.json', { headers: { 'x-khoa': pass } })).json()).subtitles;
  assert.ok(list[1].url.endsWith('&khoa=' + pass));
  assert.notEqual((await call(env, list[1].url.replace('https://w.dev', ''))).status, 401);
});

test('thử sai nhiều lần thì bị chặn, kể cả khi lần sau đúng', async () => {
  const env = { ...locked(), THU_MA: { limit: async () => ({ success: false }) } };
  assert.equal((await post(env, '/mo-khoa', { code: 'nha-toi-2027' })).status, 429);
});

test('trang kiểm tra đưa link kèm thẻ khi đúng mã, link đó dùng được', async () => {
  const env = locked();
  globalThis.fetch = async (url) => String(url).includes('strem.io') ? Response.json({ subtitles }) : Response.json({ candidates: [{ content: { parts: [{ text: '0|Chào.' }] } }] });
  const form = (ma) => call(env, '/kiem-tra', { method: 'POST', body: new URLSearchParams({ ma }) });
  assert.ok(!(await (await form('sai')).text()).includes('khoa='));
  const good = await form('nha-toi-2027');
  assert.equal(good.headers.get('cache-control'), 'no-store');
  const [, query] = (await good.text()).match(/w\.dev\/manifest\.json(\?khoa=[0-9a-f]{64})"/);
  assert.equal((await call(env, '/manifest.json' + query)).status, 200);
  const list = (await (await call(env, '/subtitles/movie/tt1.json' + query)).json()).subtitles;
  assert.ok(list.some((s) => s.id === 'ai-2'));
});
