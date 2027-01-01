import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

function setup({ episodes = 0, ai = true, slow = 0 } = {}) {
  const kv = new Map(); let jobs = []; const calls = [];
  const meta = () => ({ id: 'tt1', type: 'series', name: 'Show', description: 'A story.', country: 'United States, France', awards: 'Nominated for 7 Oscars. 21 wins & 43 nominations total', genres: ['Crime', 'Lạ'],
    links: [{ name: 'Crime', category: 'Genres', url: 'u' }, { name: 'Ann', category: 'Cast', url: 'u' }],
    videos: Array.from({ length: episodes }, (_, i) => ({ id: `tt1:1:${i + 1}`, season: 1, episode: i + 1, name: `Ep ${i + 1}`, overview: `Plot ${i + 1}` })) });
  globalThis.fetch = async (url) => String(url).includes('/catalog/') ? Response.json({ metas: [{ id: 'tt1', type: 'series' }] })
    : String(url).includes('cinemeta')
    ? (String(url).includes('tt404') ? new Response('{}') : Response.json({ meta: meta() })) : new Response('{}', { status: 429 });
  const env = { GEMINI_API_KEY: 'k', PHU_DE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v) },
    AI: { run: async (model, { messages }) => {
      if (!ai) throw new Error('hết hạn mức');
      if (messages[0].content.startsWith('Đặt tên')) return { response: '0|Show' };
      calls.push(model);
      if (slow && model.includes('gemma-4')) {
        await new Promise((r) => setTimeout(r, slow));
        return { response: 'Bản dịch hay hơn.' };
      }
      const p = messages[0].content;
      return p.includes('TÊN TẬP')
        ? { choices: [{ message: { content: p.split('khác.\n\n')[1].replaceAll('Ep', 'Tập số').replaceAll('Plot', 'Cốt truyện') } }] }
        : { response: '**Show (2020)**\n\n"Một câu chuyện được kể."' };
    } } };
  const get = async (path) => {
    const response = await worker.fetch(new Request('https://w.dev' + path), env, { waitUntil: (p) => jobs.push(p) });
    const body = await response.json(); await Promise.all(jobs); jobs = [];
    return { response, body };
  };
  return { get, kv, calls, env };
}

test('dịch giới thiệu, thể loại; lần sau dùng bản đã lưu', async () => {
  const { get, calls } = setup();
  const { body, response } = await get('/phim/meta/series/tt1.json');
  assert.equal(body.meta.description, 'Một câu chuyện được kể.');
  assert.deepEqual(body.meta.genres, ['Tội phạm', 'Lạ']);
  assert.deepEqual(body.meta.links.map((l) => l.name), ['Tội phạm', 'Ann']);
  assert.equal(body.meta.name, 'Show');
  assert.equal(body.meta.country, 'Mỹ, Pháp');
  assert.equal(body.meta.awards, 'Đề cử 7 giải Oscar. 21 chiến thắng và 43 đề cử tổng cộng');
  assert.equal(response.headers.get('cache-control'), 'max-age=86400');
  await get('/phim/meta/series/tt1.json');
  assert.equal(calls.length, 1);
});

test('tên tập dịch nền, phim dài dịch dần', async () => {
  const { get } = setup({ episodes: 70 });
  assert.equal((await get('/phim/meta/series/tt1.json')).response.headers.get('cache-control'), 'max-age=60');
  const second = (await get('/phim/meta/series/tt1.json')).body.meta.videos;
  assert.equal(second[59].name, 'Tập số 60');
  assert.equal(second[59].overview, 'Cốt truyện 60');
  assert.equal((await get('/phim/meta/series/tt1.json')).body.meta.videos[69].name, 'Tập số 70');
});

test('AI lỗi vẫn trả thông tin gốc', async () => {
  const { get, kv } = setup({ ai: false, episodes: 2 });
  const { body, response } = await get('/phim/meta/series/tt1.json');
  assert.equal(body.meta.description, 'A story.');
  assert.equal(response.headers.get('cache-control'), 'max-age=60');
  assert.equal(kv.size, 0);
});

test('phim không có trên Cinemeta', async () => {
  const { get } = setup();
  assert.equal((await get('/phim/meta/movie/tt404.json')).response.status, 404);
});

test('AI chính chậm: mô hình dự phòng trả lời kịp, lần sau dùng bản hay hơn', async () => {
  const { get } = setup({ slow: 6000 });
  const original = Date.now();
  const pending = get('/phim/meta/series/tt1.json');
  const { body } = await pending;
  assert.equal(body.meta.description, 'Một câu chuyện được kể.');
  assert.ok(Date.now() - original < 8000);
  assert.equal((await get('/phim/meta/series/tt1.json')).body.meta.description, 'Bản dịch hay hơn.');
});

test('dịch sẵn phim phổ biến theo lịch, không dịch lại', async () => {
  const { env, calls, kv } = setup();
  const jobs = []; const ctx = { waitUntil: (p) => jobs.push(p) };
  await worker.scheduled({}, env, ctx); await Promise.all(jobs);
  assert.equal(calls.length, 1);
  assert.ok(kv.has('meta3:tt1'));
  await worker.scheduled({}, env, ctx);
  assert.equal(calls.length, 1);
});
