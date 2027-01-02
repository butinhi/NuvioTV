import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import worker from '../src/worker.js';
import { pngBrightness } from '../src/do-sang.js';
import { withoutOriginal } from '../src/ten-phim.js';

/** Ảnh PNG 4x2 một màu, nửa trên trong suốt. */
function png(value) {
  const chunk = (name, data) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(data.length); head.write(name, 4);
    return Buffer.concat([head, data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.from([0, 0, 0, 4, 0, 0, 0, 2, 8, 6, 0, 0, 0]);
  const row = (a) => [0, ...Array(4).fill([value, value, value, a]).flat()];
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.from([...row(0), ...row(255)]))), chunk('IEND', Buffer.alloc(0))]));
}

function setup({ films = 2, key = 'abc', broken = false, logo = false, ai = null } = {}) {
  const kv = new Map(); const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input); calls.push(url.pathname);
    if (url.hostname.includes('cinemeta')) {
      if (broken) return new Response('', { status: 500 });
      if (url.pathname.startsWith('/meta/')) return Response.json({ meta: { id: 'tt1', type: 'movie', name: 'Up', logo: 'goc' } });
      return Response.json({ metas: Array.from({ length: films }, (_, i) => ({ id: `tt${i + 1}`, type: 'movie', name: `Film ${i + 1}`, logo: 'goc' })), hasMore: true });
    }
    if (url.pathname.endsWith('/images')) return Response.json({ logos: (logo || []).map((file_path) => ({ file_path })) });
    if (url.hostname === 'image.tmdb.org') return new Response(png(url.pathname.endsWith('den.png') ? 0 : 240));
    if (url.pathname.endsWith('/tt2')) return Response.json({ movie_results: [{ title: '원제', original_title: '원제', original_language: 'ko' }] });
    return Response.json({ movie_results: [{ title: 'Vút Bay', original_title: 'Up', original_language: 'en' }] });
  };
  const env = { TMDB_API_KEY: key, ...(ai && { AI: { run: ai } }), PHU_DE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v) } };
  const get = async (path) => { const r = await worker.fetch(new Request('https://w.dev' + path), env, { waitUntil() {} }); return { r, body: await r.json() }; };
  return { get, calls, kv };
}

test('danh sách có tên Việt, phim chưa có tên Việt giữ tên cũ, lần sau dùng bản lưu', async () => {
  const { get, calls } = setup();
  const { body, r } = await get('/ten-viet/catalog/movie/top/skip=50.json');
  assert.deepEqual(body.metas.map((m) => m.name), ['Vút Bay', 'Film 2']);
  assert.deepEqual(body.metas.map((m) => m.logo), [undefined, 'goc']);
  assert.equal(body.hasMore, true);
  assert.equal(calls[0], '/catalog/movie/top/skip=50.json');
  assert.equal(r.headers.get('cache-control'), 'max-age=14400');
  const before = calls.length;
  assert.equal((await get('/ten-viet/catalog/movie/top/skip=50.json')).body.metas[0].name, 'Vút Bay');
  assert.equal(calls.length, before + 1);
});

test('danh sách dài tra tên dần, không vượt hạn mức Cloudflare', async () => {
  const { get, calls } = setup({ films: 60 });
  assert.equal((await get('/ten-viet/catalog/movie/top.json')).r.headers.get('cache-control'), 'max-age=60');
  assert.ok(calls.length <= 50);
  const second = await get('/ten-viet/catalog/movie/top.json');
  assert.equal(second.body.metas[59].name, 'Vút Bay');
  assert.equal(second.r.headers.get('cache-control'), 'max-age=14400');
});

test('tìm kiếm không lưu; từ khoá có dấu giữ nguyên', async () => {
  const { get, calls, kv } = setup();
  await get('/ten-viet/catalog/movie/top/search=l%C3%A0ng%20qu%C3%AA.json');
  assert.equal(calls[0], '/catalog/movie/top/search=l%C3%A0ng%20qu%C3%AA.json');
  assert.equal(kv.size, 0);
});

test('thiếu khoá thì giữ tên gốc, Cinemeta lỗi thì báo lỗi để app dùng danh sách gốc', async () => {
  assert.equal((await setup({ key: '' }).get('/ten-viet/catalog/movie/top.json')).body.metas[0].name, 'Film 1');
  assert.equal((await setup({ broken: true }).get('/ten-viet/catalog/movie/top.json')).r.status, 502);
});

test('trang chi tiết dùng tên Việt', async () => {
  const { get, calls } = setup();
  const { meta } = (await get('/phim/meta/movie/tt1.json')).body;
  assert.deepEqual([meta.name, meta.logo], ['Vút Bay', undefined]);
  const before = calls.length;
  await get('/phim/meta/movie/tt1.json');
  assert.equal(calls.length, before + 1);
});

test('có logo tiếng Việt thì dùng logo đó', async () => {
  const { meta } = (await setup({ logo: ['/den.png', '/vi.png'] }).get('/phim/meta/movie/tt1.json')).body;
  assert.equal(meta.logo, 'https://image.tmdb.org/t/p/w500/vi.png');
});

test('phim chưa có tên Việt được AI dịch tên, bỏ logo cũ, chỉ dịch một lần', async () => {
  let asked = 0;
  const ai = async (model, { messages }) => { asked++; assert.ok(messages[0].content.includes('0|Film 2|')); return { response: '0|"Phim Hai"' }; };
  const { get } = setup({ ai });
  const { body, r } = await get('/ten-viet/catalog/movie/top.json');
  assert.deepEqual(body.metas.map((m) => [m.name, m.logo]), [['Vút Bay', undefined], ['Phim Hai', undefined]]);
  assert.equal(r.headers.get('cache-control'), 'max-age=14400');
  await get('/ten-viet/catalog/movie/top.json');
  assert.equal(asked, 1);
});

test('AI giữ nguyên tên riêng thì không đổi; AI lỗi thì giữ tên cũ và hỏi lại sớm', async () => {
  const same = await setup({ ai: async () => ({ response: '0|Film 2' }) }).get('/ten-viet/catalog/movie/top.json');
  assert.deepEqual([same.body.metas[1].name, same.body.metas[1].logo], ['Film 2', 'goc']);
  const failed = await setup({ ai: async () => { throw new Error('hết hạn mức'); } }).get('/ten-viet/catalog/movie/top.json');
  assert.equal(failed.body.metas[1].name, 'Film 2');
  assert.equal(failed.r.headers.get('cache-control'), 'max-age=60');
});

test('mỗi phim chỉ tốn một lượt ghi, mở lại không ghi thêm', async () => {
  let puts = 0; const kv = new Map(); const jobs = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.pathname.startsWith('/meta/')) return Response.json({ meta: { id: 'tt1', type: 'movie', name: 'Up', description: 'A story.' } });
    return Response.json({ movie_results: [{ id: 9, title: 'Up', original_title: 'Up', original_language: 'en' }] });
  };
  const env = {
    TMDB_API_KEY: 'k',
    PHU_DE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { puts++; kv.set(k, v); } },
    AI: { run: async (m, { messages }) => ({ response: messages[0].content.startsWith('Đặt tên') ? '0|Vút Bay' : 'Một câu chuyện được kể.' }) },
  };
  for (let i = 0; i < 2; i++) {
    const r = await worker.fetch(new Request('https://w.dev/phim/meta/movie/tt1.json'), env, { waitUntil: (p) => jobs.push(p) });
    const { meta } = await r.json();
    assert.deepEqual([meta.name, meta.description], ['Vút Bay', 'Một câu chuyện được kể.']);
    await Promise.all(jobs);
    assert.equal(puts, 1);
  }
});

test('kho lưu hết hạn mức thì addon vẫn trả phim', async () => {
  const { get } = setup({});
  const broken = async () => { throw new Error('KV 429'); };
  const ctx = { waitUntil() {} };
  const env = { TMDB_API_KEY: 'k', PHU_DE: { get: broken, put: broken } };
  const meta = await (await worker.fetch(new Request('https://w.dev/phim/meta/movie/tt1.json'), env, ctx)).json();
  assert.equal(meta.meta.name, 'Vút Bay');
  const list = await (await worker.fetch(new Request('https://w.dev/ten-viet/catalog/movie/top.json'), env, ctx)).json();
  assert.equal(list.metas[0].name, 'Vút Bay');
});

test('logo đen thì hiện tên bằng chữ', async () => {
  assert.equal(await pngBrightness(png(0)), 0);
  assert.equal(Math.round(await pngBrightness(png(240))), 240);
  const { meta } = (await setup({ logo: ['/den.png'] }).get('/phim/meta/movie/tt1.json')).body;
  assert.deepEqual([meta.name, meta.logo], ['Vút Bay', undefined]);
});

test('bỏ tên gốc phía sau tên Việt', () => {
  assert.equal(withoutOriginal('Nhân Quả - Outcome', 'Outcome'), 'Nhân Quả');
  assert.equal(withoutOriginal('Cuộc Chiến - Phần 2', 'The War'), 'Cuộc Chiến - Phần 2');
});

test('Cinemeta chưa có nội dung thì lấy của TMDB', async () => {
  let overview = 'Cậu bé phù thủy.';
  let plot = 'Plot kept under wraps.';
  const asked = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.pathname.startsWith('/meta/')) return Response.json({ meta: { id: 'tt1', type: 'series', name: 'HP', description: plot } });
    if (url.pathname === '/3/tv/7') return Response.json({ overview: 'A wizard boy.' });
    return Response.json({ tv_results: [{ id: 7, name: 'HP', original_name: 'HP', original_language: 'en', overview }] });
  };
  const view = async () => {
    const env = { TMDB_API_KEY: 'k', AI: { run: async (m, { messages }) => { asked.push(messages[0].content); return { response: 'Một cậu bé phù thủy nhỏ.' }; } } };
    const r = await worker.fetch(new Request('https://w.dev/phim/meta/series/tt1.json'), env, { waitUntil() {} });
    return (await r.json()).meta.description;
  };
  assert.equal(await view(), 'Cậu bé phù thủy.');
  overview = '';
  assert.equal(await view(), 'Một cậu bé phù thủy nhỏ.');
  assert.ok(asked.some((p) => p.includes('A wizard boy.')));
  plot = 'The story of a girl who is known by everyone in town and runs away.';
  asked.length = 0;
  await view();
  assert.ok(asked.some((p) => p.includes(plot)));
});

test('bản dịch lẫn chữ nước khác thì bỏ, dùng mô hình kế', async () => {
  globalThis.fetch = async () => Response.json({ meta: { id: 'tt1', type: 'movie', name: 'X', description: 'A bigger plot.' } });
  const env = { AI: { run: async (model) => ({ response: model.includes('gemma-4') ? 'Một âmδu lớn hơn.' : 'Một âm mưu lớn hơn.' }) } };
  const r = await worker.fetch(new Request('https://w.dev/phim/meta/movie/tt1.json'), env, { waitUntil() {} });
  assert.equal((await r.json()).meta.description, 'Một âm mưu lớn hơn.');
});
