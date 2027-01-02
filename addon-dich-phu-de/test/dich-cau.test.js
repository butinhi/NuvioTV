import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

const ask = async (env, body) => {
  const r = await worker.fetch(new Request('https://w.dev/dich-cau', { method: 'POST', body: JSON.stringify(body) }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
};

test('dịch câu trong phim: giữ thứ tự, xuống dòng, bỏ định dạng; gửi ngữ cảnh', async () => {
  let sent = '';
  globalThis.fetch = async (url, options) => {
    sent = JSON.parse(options.body).contents[0].parts[0].text;
    return Response.json({ candidates: [{ content: { parts: [{ text: '1|Tạm biệt.⏎Hẹn gặp lại.\n0|Chào anh.' }] } }] });
  };
  const { status, body } = await ask({ GEMINI_API_KEY: 'k' }, { name: 'Up', context: ['Who is it?'], lines: ['<i>Hello.</i>', 'Bye.\nSee you.'] });
  assert.equal(status, 200);
  assert.deepEqual(body.lines, ['Chào anh.', 'Tạm biệt.\nHẹn gặp lại.']);
  assert.ok(sent.includes('0|Hello.\n1|Bye.⏎See you.'));
  assert.ok(sent.includes('Who is it?'));
});

test('Gemini hết lượt thì dùng AI của Cloudflare; không có gì thì báo lỗi để app thử lại', async () => {
  globalThis.fetch = async () => new Response('', { status: 429 });
  const env = { GEMINI_API_KEY: 'k', AI: { run: async () => ({ response: '0|Chào.' }) } };
  assert.deepEqual((await ask(env, { lines: ['Hi.'] })).body.lines, ['Chào.']);
  assert.equal((await ask({ GEMINI_API_KEY: 'k' }, { lines: ['Hi.'] })).status, 503);
});

test('từ chối yêu cầu quá lớn hoặc sai dạng', async () => {
  assert.equal((await ask({}, { lines: Array(61).fill('a') })).status, 400);
  assert.equal((await ask({}, { lines: [1] })).status, 400);
  assert.equal((await ask({}, {})).status, 400);
});
