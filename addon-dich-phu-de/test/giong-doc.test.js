import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

const ask = (env) => worker.fetch(new Request('https://w.dev/giong-doc', { method: 'POST' }), env, { waitUntil() {} });

test('đổi khóa Azure lấy thẻ tạm, không lộ khóa', async () => {
  const calls = [];
  globalThis.fetch = async (url, options) => { calls.push([String(url), options.headers['ocp-apim-subscription-key']]); return new Response('the-tam'); };
  const r = await ask({ AZURE_SPEECH_KEY: 'bi-mat', AZURE_SPEECH_REGION: ' East Asia ' });
  assert.deepEqual(await r.json(), { token: 'the-tam', region: 'eastasia' });
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.deepEqual(calls, [['https://eastasia.api.cognitive.microsoft.com/sts/v1.0/issueToken', 'bi-mat']]);
});

test('chưa có khóa, khóa sai, vùng lạ hoặc thiếu mã thì không gọi bừa', async () => {
  globalThis.fetch = async () => new Response('no', { status: 401 });
  assert.equal((await ask({})).status, 503);
  const wrong = await ask({ AZURE_SPEECH_KEY: 'bi-mat' });
  assert.equal(wrong.status, 502);
  assert.ok(!(await wrong.text()).includes('bi-mat'));
  globalThis.fetch = async () => { throw new Error('không được gọi'); };
  assert.deepEqual(await (await ask({ AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'evil.com/' })).json(), { error: 'sai-vung' });
  assert.equal((await ask({ AZURE_SPEECH_KEY: 'k', MA_KHOA: 'x' })).status, 401);
});
