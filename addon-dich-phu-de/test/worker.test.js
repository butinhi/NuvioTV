import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

const { parseSrt } = worker;

const srt = (n) => Array.from({ length: n }, (_, i) =>
  `${i + 1}\r\n00:00:${String(i % 60).padStart(2, '0')},000 --> 00:00:${String(i % 60).padStart(2, '0')},900\r\n<i>Line ${i}</i>\r\nsecond\r\n`).join('\r\n');

function setup({ count = 1500, gemini, delay = 0 } = {}) {
  const kv = new Map(); const jobs = []; const calls = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes('opensubtitles')) return Response.json({ subtitles: [
      { id: '1', lang: 'eng', url: 'https://subs5.strem.io/file/1', subtitleFileName: 'Movie.DVDRip.srt' },
      { id: '2', lang: 'eng', url: 'https://subs5.strem.io/file/2', subtitleFileName: 'Movie.1080p.BluRay-ABC.srt' },
      { id: '3', lang: 'vie', url: 'https://subs5.strem.io/file/3', subtitleFileName: 'Movie.vi.srt' },
      { id: '4', lang: 'fre', url: 'https://subs5.strem.io/file/4', subtitleFileName: 'x' }] });
    if (url.includes('strem.io')) return new Response(srt(count));
    calls.push(url);
    if (gemini) return gemini(url);
    await new Promise((r) => setTimeout(r, delay));
    const text = JSON.parse(init.body).contents[0].parts[0].text.split('Cần dịch:\n')[1];
    return Response.json({ candidates: [{ content: { parts: [{ text: text.replaceAll('Line', 'Dòng') }] } }] });
  };
  const env = { GEMINI_API_KEY: 'k', MAT_KHAU: 'abc', PHU_DE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v) } };
  const get = (path) => worker.fetch(new Request('https://w.dev' + path), env, { waitUntil: (p) => jobs.push(p) });
  return { get, kv, jobs, calls, env };
}
const SUB = '/abc/dich.srt?n=Movie&u=' + encodeURIComponent('https://subs5.strem.io/file/2');

test('mật khẩu bảo vệ addon', async () => {
  const { get } = setup();
  assert.equal((await get('/manifest.json')).status, 404);
  assert.equal((await get('/abcd/manifest.json')).status, 404);
  assert.deepEqual((await (await get('/abc/manifest.json')).json()).resources, ['subtitles']);
});

test('bản Việt có sẵn đứng trước, bản khớp file phim đứng đầu nhóm AI', async () => {
  const { get } = setup();
  const { subtitles } = await (await get('/abc/subtitles/series/tt1%3A1%3A2/filename=Movie.1080p.BluRay-ABC.mkv.json')).json();
  assert.deepEqual(subtitles.map((s) => s.id), ['vi-3', 'ai-2', 'ai-1']);
  assert.ok(subtitles.every((s) => s.lang === 'vie'));
});

test('dịch đủ, đúng thứ tự và lưu lại', async () => {
  const { get, jobs, calls } = setup();
  const text = await (await get(SUB)).text();
  await Promise.all(jobs);
  const cues = parseSrt(text);
  assert.equal(cues.length, 1500);
  cues.forEach((c, i) => assert.equal(c.text, `Dòng ${i}\nsecond`));
  assert.equal(calls.length, 10);
  assert.equal(parseSrt(await (await get(SUB)).text()).length, 1500);
  assert.equal(calls.length, 10);
});

test('hết lượt thì thử model khác rồi báo lỗi trên phụ đề', async () => {
  const { get, calls } = setup({ count: 20, gemini: () => new Response('{}', { status: 429 }) });
  const text = await (await get(SUB)).text();
  assert.match(text, /hết lượt Gemini/);
  assert.equal(calls.length, 3);
});

test('từ chối địa chỉ lạ', async () => {
  const { get } = setup();
  assert.equal((await get('/abc/dich.srt?u=' + encodeURIComponent('https://evil.com/strem.io'))).status, 400);
});

test('Gemini chậm vẫn trả lời trước hạn 25 giây và lưu cho lần sau', async () => {
  const { get, jobs, kv } = setup({ count: 100, delay: 22000 });
  const start = Date.now();
  const text = await (await get(SUB)).text();
  assert.ok(Date.now() - start < 21000);
  assert.match(text, /đợi 30 giây/);
  await Promise.all(jobs);
  assert.equal(kv.size, 1);
});
