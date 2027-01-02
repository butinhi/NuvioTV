// Khóa các tính năng tiếng Việt bằng mã chủ addon tự đặt trong Cloudflare (Secret tên MA_KHOA).
// Chưa đặt mã thì mọi thứ mở như trước. TV đổi mã lấy thẻ một lần rồi chỉ gửi thẻ; đổi mã là mọi thẻ cũ hết hiệu lực.

export const OPEN = 'mo';

const secretCode = (env) => normalize(env.MA_KHOA);
// Gõ trên TV dễ nhầm chữ hoa, nên không phân biệt hoa thường.
const normalize = (text) => String(text ?? '').trim().normalize('NFC').toLowerCase();

export const isLocked = (env) => secretCode(env) !== '';

/** Trộn thêm key bí mật của máy chủ, để không ai đoán mã rồi tự tính ra thẻ. */
async function passFor(env) {
  return hmac(`${secretCode(env)}\n${env.GEMINI_API_KEY || ''}\n${env.TMDB_API_KEY || ''}`, 'nuvio-the-1');
}

async function hmac(key, text) {
  const bytes = new TextEncoder();
  const imported = await crypto.subtle.importKey('raw', bytes.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signed = await crypto.subtle.sign('HMAC', imported, bytes.encode(text));
  return [...new Uint8Array(signed)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// So sánh bản băm nên thời gian trả lời không để lộ mã đúng được bao nhiêu ký tự.
const same = async (a, b) => (await hmac('so-sanh', a)) === (await hmac('so-sanh', b));

export async function isAllowed(request, url, env) {
  if (!isLocked(env)) return true;
  const given = request.headers.get('x-khoa') || url.searchParams.get('khoa') || '';
  return given !== '' && same(given, await passFor(env));
}

/** Nhận { code } để đổi lấy thẻ, hoặc { pass } để hỏi thẻ còn dùng được không. */
export async function unlock(request, env) {
  if (!isLocked(env)) return { status: 200, body: { pass: OPEN } };
  const body = await request.json().catch(() => null);
  if (typeof body?.pass === 'string' && body.pass) {
    const pass = await passFor(env);
    return (await same(body.pass, pass)) ? { status: 200, body: { pass } } : { status: 401, body: { error: 'the-cu' } };
  }
  const code = normalize(body?.code).slice(0, 200);
  if (!code) return { status: 401, body: { error: 'can-ma' } };
  if (!(await mayTry(request, env))) return { status: 429, body: { error: 'thu-qua-nhieu' } };
  return (await same(code, secretCode(env))) ? { status: 200, body: { pass: await passFor(env) } } : { status: 401, body: { error: 'sai-ma' } };
}

/** Chặn dò mã: mỗi địa chỉ mạng chỉ được thử vài lần mỗi phút. */
async function mayTry(request, env) {
  if (!env.THU_MA) return true;
  const { success } = await env.THU_MA.limit({ key: request.headers.get('cf-connecting-ip') || 'chung' });
  return success;
}
