import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

function setup({ key = 'abc' } = {}) {
  const kv = new Map(); const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input); calls.push(url);
    if (url.pathname.includes('/discover/')) return Response.json({ results: [
      { id: 1, title: 'Phim A', name: 'Phim A', release_date: '2026-12-30', overview: 'Nội dung', poster_path: '/a.jpg', backdrop_path: '/b.jpg', genre_ids: [28, 999] },
      { id: 2, title: 'Không có IMDb', release_date: '2026-12-29' }, { id: 3, title: 'Lỗi' }] });
    if (url.pathname.endsWith('/1/external_ids')) return Response.json({ imdb_id: 'tt0000001' });
    if (url.pathname.endsWith('/3/external_ids')) return new Response('', { status: 500 });
    return Response.json({ imdb_id: null });
  };
  const env = { TMDB_API_KEY: key, PHU_DE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v) } };
  const get = async (path) => { const r = await worker.fetch(new Request('https://w.dev' + path), env, { waitUntil() {} }); return { r, body: await r.json() }; };
  return { get, calls };
}

test('danh mục có đủ phim và loạt phim cho từng nền tảng', async () => {
  const { body } = await setup().get('/nen-tang/manifest.json');
  assert.equal(body.catalogs.length, 12);
  assert.ok(body.catalogs.some((c) => c.id === 'netflix' && c.type === 'series'));
});

test('lấy phim mới của nền tảng, bỏ phim thiếu mã IMDb, lần sau dùng bản lưu', async () => {
  const { get, calls } = setup();
  const { body } = await get('/nen-tang/catalog/movie/netflix.json');
  assert.deepEqual(body.metas.map((m) => [m.id, m.name, m.releaseInfo, m.genres]), [['tt0000001', 'Phim A', '2026', ['Hành động']]]);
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
