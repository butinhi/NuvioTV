// Giọng đọc tiếng Việt của Microsoft (Azure Speech). Khóa nằm trên Cloudflare; app chỉ nhận thẻ dùng trong 10 phút
// rồi gọi thẳng Microsoft cho nhanh.
const DEFAULT_REGION = 'southeastasia';

export async function speechAccess(env) {
  const key = (env.AZURE_SPEECH_KEY || '').trim();
  const region = (env.AZURE_SPEECH_REGION || DEFAULT_REGION).trim().toLowerCase().replace(/\s+/g, '');
  if (!key) return { status: 503, body: { error: 'chua-co-khoa' }, note: 'Chưa nhập AZURE_SPEECH_KEY. Thuyết minh dùng giọng An của Windows.' };
  if (!/^[a-z0-9]+$/.test(region)) return { status: 502, body: { error: 'sai-vung' }, note: 'AZURE_SPEECH_REGION không đúng, ví dụ đúng: southeastasia.' };
  try {
    const response = await fetch(`https://${region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`, { method: 'POST', headers: { 'ocp-apim-subscription-key': key }, body: '' });
    if (response.ok) return { status: 200, body: { token: await response.text(), region }, note: `Dùng được, vùng ${region}.` };
    return { status: 502, body: { error: 'khoa-loi' }, note: `Microsoft từ chối (mã ${response.status}). Kiểm tra AZURE_SPEECH_KEY và AZURE_SPEECH_REGION có cùng một tài nguyên không.` };
  } catch (error) {
    return { status: 502, body: { error: 'mat-mang' }, note: 'Không gọi được Microsoft ở vùng ' + region + '. Kiểm tra lại AZURE_SPEECH_REGION.' };
  }
}
