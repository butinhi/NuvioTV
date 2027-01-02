import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

function setup({ key = 'abc' } = {}) {
  const kv = new Map(); const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input); calls.push(url);
    if (url.pathname.includes('/discover/')) return Response.json({ results: [
      { id: 1, title: 'Phim A', name: 'Phim A', release_date: '2026-12-30', overview: 'Nội dung', poster_path: '/a.jpg', backdrop_path: '/b.jpg', genre_ids: [28, 999] },
      { id: 2, title: 'Không có IMDb', release_date: '2026-12-29' }, { id: 3, title: 'Lỗi' },
      { id: 4, title: 'चोर २', original_title: 'चोर २', original_language: 'hi', release_date: '2026-12-16' }] });
    if (url.pathname.endsWith('/movie/1')) return Response.json({ title: 'Film A', external_ids: { imdb_id: 'tt0000001' } });
    if (url.pathname.endsWith('/movie/4')) return Response.json({ title: 'Thief 2', external_ids: { imdb_id: 'tt0000004' } });
    if (url.pathname.endsWith('/movie/3')) return new Response('', { status: 500 });
    return Response.json({ external_ids: { imdb_id: null } });
  };
  const env = { TMDB_API_KEY: key, PHU_DE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v) } };
  const get = async (path) => { const r = await worker.fetch(new Request('https://w.dev' + path), env, { waitUntil() {} }); return { r, body: await r.json() }; };
  return { get, calls };
}

test('danh mục có đủ phim và loạt phim cho từng nền tảng', async () => {
  const { body } = await setup().get('/nen-tang/manifest.json');
  assert.equal(body.catalogs.length, 24);
  assert.ok(body.catalogs.some((c) => c.id === 'netflix' && c.type === 'series'));
});

test('lấy phim mới của nền tảng, bỏ phim thiếu mã IMDb, lần sau dùng bản lưu', async () => {
  const { get, calls } = setup();
  const { body } = await get('/nen-tang/catalog/movie/netflix.json');
  assert.deepEqual(body.metas.map((m) => [m.id, m.name, m.releaseInfo, m.genres]), [['tt0000001', 'Phim A', '2026', ['Hành động']], ['tt0000004', 'Thief 2', '2026', []]]);
  assert.equal(calls[0].searchParams.get('with_watch_providers'), '8');
  const before = calls.length;
  await get('/nen-tang/catalog/movie/netflix.json');
  assert.equal(calls.length, before);
});

test('cuộn tiếp lấy trang sau', async () => {
  const { get, calls } = setup();
  await get('/nen-tang/catalog/series/hbo/skip=20.json');
  assert.equal(calls[0].pathname, '/3/discover/tv');
  assert.equal(calls[0].searchParams.get('page'), '2');
});

test('chưa có khoá thì trả danh sách trống, nền tảng lạ thì 404', async () => {
  const { get } = setup({ key: '' });
  assert.deepEqual((await get('/nen-tang/catalog/movie/apple.json')).body, { metas: [] });
  assert.equal((await get('/nen-tang/catalog/movie/khac.json')).r.status, 404);
});

test('phim mới theo nước lọc theo nước sản xuất, không theo nền tảng', async () => {
  const { get, calls } = setup();
  const { body } = await get('/nen-tang/catalog/movie/viet-nam.json');
  assert.deepEqual(calls.filter((u) => u.pathname.includes('/discover/')).map((u) => u.searchParams.get('page')), ['1', '2']);
  assert.ok(body.metas.length > 0);
  const query = calls[0].searchParams;
  assert.equal(query.get('with_origin_country'), 'VN');
  assert.equal(query.get('with_watch_providers'), null);
  assert.equal(query.get('without_genres'), null);
  await get('/nen-tang/catalog/series/nhat-ban.json');
  const japan = calls.find((u) => u.searchParams.get('with_origin_country') === 'JP').searchParams;
  assert.equal(japan.get('without_genres'), '16,10763,10764,10767');
});

test('bản lưu quá 12 giờ vẫn trả ngay, làm mới phía sau', async () => {
  const jobs = []; const kv = new Map();
  kv.set('nentang8:movie:netflix:1', JSON.stringify({ at: Date.now() - 13 * 3600000, metas: [{ id: 'tt9', type: 'movie', name: 'Cũ' }] }));
  const { calls } = setup();
  const env = { TMDB_API_KEY: 'k', PHU_DE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v) } };
  const r = await worker.fetch(new Request('https://w.dev/nen-tang/catalog/movie/netflix.json'), env, { waitUntil: (p) => jobs.push(p) });
  assert.deepEqual((await r.json()).metas.map((m) => m.name), ['Cũ']);
  assert.equal(r.headers.get('cache-control'), 'max-age=600');
  await Promise.all(jobs);
  assert.ok(calls.length > 0);
  assert.equal(JSON.parse(kv.get('nentang8:movie:netflix:1')).metas[0].name, 'Phim A');
});

test('Cloudflare hết lượt AI thì Gemini dịch tên phim', async () => {
  const jobs = []; const kv = new Map();
  kv.set('nentang8:movie:netflix:1', JSON.stringify({ at: Date.now(), metas: [{ id: 'tt9', type: 'movie', name: 'Hide and Seek', untranslated: true }] }));
  globalThis.fetch = async () => Response.json({ candidates: [{ content: { parts: [{ text: '0|Trốn Tìm' }] } }] });
  const env = { GEMINI_API_KEY: 'k', AI: { run: async () => { throw new Error('4006'); } }, PHU_DE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v) } };
  await worker.fetch(new Request('https://w.dev/nen-tang/catalog/movie/netflix.json'), env, { waitUntil: (p) => jobs.push(p) });
  await Promise.all(jobs);
  assert.equal(kv.get('aiten1:tt9'), 'Trốn Tìm');
});
