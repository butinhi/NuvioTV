// Tên phim tiếng Việt chính thức từ TMDB. Phim chưa có tên Việt thì giữ tên cũ.
import { tmdb } from './nen-tang.js';
import { pngBrightness } from './do-sang.js';
import { MODELS, runModel, pause } from './thong-tin.js';

const CINEMETA = 'https://v3-cinemeta.strem.io';
const DAY = 86400;
// Gói miễn phí của Cloudflare cho 50 lượt gọi ra ngoài mỗi yêu cầu; phần còn lại tra ở lần hỏi sau.
const LOOKUPS_PER_VIEW = 40;
const NAME_WAIT_MS = 2000;
// Thời gian chờ AI dịch tên; quá thì hiện tên cũ trước, lần tải sau sẽ có.
export const AI_NAME_WAIT_MS = 3500;
// Trang chủ có nhiều hàng nên chờ ít hơn; tên dịch xong muộn sẽ có ở lần mở sau.
const LIST_NAME_WAIT_MS = 1200;
const AI_HEDGE_MS = 1800;
const NAMES_PER_CALL = 12;
// Logo tối hơn mức này (thang 0-255) thì khó đọc trên nền của Nuvio.
const DARK_LOGO = 70;
const LOGOS_TO_TRY = 4;

/** Trả về { name, film }; name là '' nếu TMDB chưa có tên Việt. */
async function findFilm(type, id, env) {
  const found = await tmdb(`/find/${id}`, env, { external_source: 'imdb_id', language: 'vi-VN' });
  const film = (type === 'series' ? found.tv_results : found.movie_results)?.[0];
  if (!film) return { name: '' };
  const name = film.title || film.name || '';
  // Chưa có bản dịch thì TMDB trả lại đúng tên gốc.
  const untranslated = name === (film.original_title || film.original_name);
  return { name: untranslated && film.original_language !== 'vi' ? '' : name.trim(), film };
}

async function vietnameseLogo(type, film, env) {
  const images = await tmdb(`/${type === 'series' ? 'tv' : 'movie'}/${film.id}/images`, env, { include_image_language: 'vi' });
  const logos = (images.logos || []).filter((l) => /\.png$/i.test(l.file_path || '')).slice(0, LOGOS_TO_TRY);
  const bright = await Promise.all(logos.map((l) => isBright(l.file_path)));
  const logo = logos.find((_, i) => bright[i]);
  return logo ? 'https://image.tmdb.org/t/p/w500' + logo.file_path : '';
}

/** Không đo được thì coi như tối: hiện tên bằng chữ luôn đọc được. */
async function isBright(path) {
  try {
    const response = await fetch('https://image.tmdb.org/t/p/w92' + path);
    if (!response.ok) return false;
    return (await pngBrightness(new Uint8Array(await response.arrayBuffer())) ?? 0) >= DARK_LOGO;
  } catch {
    return false;
  }
}

/** TMDB hay ghi "Nhân Quả - Outcome": bỏ phần tên gốc phía sau. */
export function withoutOriginal(name, original) {
  const tail = String(original || '').trim().toLowerCase();
  const match = name.match(/^(.*\S)\s+[-–—]\s+(\S.*)$/);
  return tail && match && match[2].trim().toLowerCase() === tail ? match[1] : name;
}

/** Trả về { name, logo } cho trang chi tiết. Không bao giờ báo lỗi và không chờ lâu, để phim luôn mở được. */
export async function vietnameseName(type, id, env, savedRecord) {
  const look = async () => {
    // Tên nằm chung bản ghi với phần giới thiệu để mỗi phim chỉ tốn một lượt ghi.
    const known = (await savedRecord)?.ten;
    // Bản lưu cũ có logo nhưng chưa đo độ sáng thì tra lại.
    if (known && (known.name ? known.checked || !known.logo : Date.now() < known.until)) return known;
    // Bản ghi riêng của phiên bản cũ.
    const old = known || !env.PHU_DE ? null : await env.PHU_DE.get('ten2:' + id);
    if (old) {
      const result = JSON.parse(old);
      // Chưa có tên chính thức thì chuyển sang bản ghi chung để lưu được tên AI dịch.
      if (result.name && !result.logo) return result;
      if (!result.name) return { ...result, until: Date.now() + DAY * 7000, fresh: true };
    }
    const { name, film } = await findFilm(type, id, env);
    const result = { name, logo: name ? await vietnameseLogo(type, film, env) : '' };
    return { ...result, checked: true, until: Date.now() + DAY * 7000, fresh: true };
  };
  return Promise.race([look().catch(() => ({})), new Promise((resolve) => setTimeout(resolve, NAME_WAIT_MS, {}))]);
}

/** Phần giới thiệu trên TMDB cho phim mà Cinemeta chưa có nội dung: { text, vietnamese }, text là '' nếu TMDB cũng chưa có. */
export async function tmdbStory(type, id, env) {
  const { film } = await findFilm(type, id, env);
  if (!film) return { text: '' };
  const overview = (film.overview || '').trim();
  if (overview) return { text: overview, vietnamese: true };
  const english = await tmdb(`/${type === 'series' ? 'tv' : 'movie'}/${film.id}`, env, { language: 'en-US' });
  return { text: (english.overview || '').trim() };
}

/** Danh sách của Cinemeta với tên tiếng Việt. Trả về { body, complete }, hoặc null nếu Cinemeta lỗi. */
export async function vietnameseCatalog(type, rest, env, ctx) {
  const response = await fetch(`${CINEMETA}/catalog/${type}/${rest}.json`);
  if (!response.ok) return null;
  const body = await response.json();
  const films = (body.metas || []).filter((m) => /^tt\d+$/.test(m?.id || ''));
  // Từ khoá tìm kiếm thì vô số, không lưu để khỏi tốn lượt ghi.
  const key = env.PHU_DE && !rest.includes('search=') ? `dsten1:${type}/${rest}` : null;
  const names = JSON.parse((key && await env.PHU_DE.get(key)) || '{}');
  const waiting = films.filter((m) => !(m.id in names));
  const batch = waiting.slice(0, LOOKUPS_PER_VIEW);
  const results = await Promise.allSettled(batch.map((m) => findFilm(type, m.id, env)));
  results.forEach((r, i) => { if (r.status === 'fulfilled') names[batch[i].id] = r.value.name; });
  const found = results.filter((r) => r.status === 'fulfilled').length;
  if (key && found) {
    const current = Object.fromEntries(films.filter((m) => m.id in names).map((m) => [m.id, names[m.id]]));
    await env.PHU_DE.put(key, JSON.stringify(current), { expirationTtl: DAY * 7 });
  }
  for (const film of films) {
    if (!names[film.id]) continue;
    film.name = withoutOriginal(names[film.id], film.name);
    // Logo tiếng Anh che mất tên Việt; không có logo thì Nuvio hiện tên bằng chữ.
    delete film.logo;
  }
  // Tìm kiếm cần nhanh nên không chờ AI.
  const unnamed = rest.includes('search=') ? [] : films.filter((m) => names[m.id] === '');
  const named = await nameWithAi(unnamed, env, ctx);
  return { body, complete: found === waiting.length && named };
}

/** Dịch tên bằng AI và ghi thẳng vào danh sách. Trả về false nếu chưa xong kịp (phần còn lại chạy nền). */
export async function nameWithAi(films, env, ctx) {
  if (!films.length) return true;
  let done = false;
  const job = aiNames(films.map((m) => ({ id: m.id, name: m.name, story: m.description })), env).then((names) => {
    for (const film of films) {
      if (!names[film.id]) continue;
      film.name = names[film.id];
      delete film.logo;
    }
    done = films.every((m) => m.id in names);
  }).catch((error) => console.warn(String(error)));
  ctx.waitUntil(job);
  await Promise.race([job, new Promise((resolve) => setTimeout(resolve, LIST_NAME_WAIT_MS))]);
  return done;
}

/** Trả về { mã phim: tên Việt }, '' nghĩa là tên riêng nên giữ nguyên. Phim dịch lỗi thì không có trong kết quả. */
export async function aiNames(films, env, { save = true, kept } = {}) {
  const names = {};
  const saved = kept ? [kept] : await Promise.all(films.map((f) => env.PHU_DE ? env.PHU_DE.get('aiten1:' + f.id) : null));
  const waiting = films.filter((f, i) => {
    // '=' là tên riêng giữ nguyên; '' là bản cũ từng bị AI chép lại nguyên văn nên dịch lại.
    if (!saved[i]) return true;
    names[f.id] = saved[i] === '=' ? '' : saved[i];
    return false;
  });
  if (!env.AI) {
    for (const film of waiting) names[film.id] = '';
    return names;
  }
  const groups = [];
  for (let i = 0; i < waiting.length; i += NAMES_PER_CALL) groups.push(waiting.slice(i, i + NAMES_PER_CALL));
  const results = await Promise.allSettled(groups.map((group) => translateGroup(group, env)));
  for (const r of results) {
    if (r.status === 'rejected') {
      console.warn(String(r.reason));
      continue;
    }
    Object.assign(names, r.value);
    if (save && env.PHU_DE) await Promise.all(Object.entries(r.value).map(([id, name]) => env.PHU_DE.put('aiten1:' + id, name || '=', { expirationTtl: DAY * (name ? 180 : 3) })));
  }
  return names;
}

async function translateGroup(group, env) {
  const prompt = namePrompt(group);
  const run = (model) => check(model, () => runModel(env, model, prompt));
  const check = async (model, answer) => {
    const names = readNames(await answer(), group);
    const kept = Object.values(names).filter((name) => !name).length;
    if (group.length > 2 && kept > group.length / 2) throw new Error(model + ' chép lại tên gốc');
    if (!Object.keys(names).length) throw new Error(model + ' không dịch được tên');
    return names;
  };
  const best = run(MODELS[0]);
  return Promise.any([best, pause(AI_HEDGE_MS, best).then(() => run(MODELS[1])).catch(() => run(MODELS[2]))])
    // Cloudflare hết lượt miễn phí trong ngày thì nhờ Gemini.
    .catch(() => env.askGemini ? check('Gemini', async () => (await env.askGemini(prompt)) || '') : Promise.reject(new Error('hết lượt AI dịch tên')));
}

function namePrompt(group) {
  const line = (text, max) => String(text || '').replace(/[\s|]+/g, ' ').trim().slice(0, max);
  return `Đặt tên tiếng Việt cho các phim dưới đây, ngắn gọn, tự nhiên như tên phim phát hành ở Việt Nam, đúng nghĩa tên gốc và hợp nội dung.
Tên gốc có thể là tiếng Anh, Tây Ban Nha, Ba Lan hay tiếng khác: đều phải dịch sang tiếng Việt. Tên người, địa danh, thương hiệu thì giữ nguyên trong tên phim. Nếu cả tên phim chỉ là tên riêng thì chép lại y nguyên.
Ví dụ: "Hide and Seek" thành "Trốn Tìm", "The Lost City" thành "Thành Phố Mất Tích", "Maria's Secret" thành "Bí Mật Của Maria", còn "Maria" giữ nguyên.
Mỗi dòng có dạng SỐ|TÊN PHIM|NỘI DUNG. Với mỗi dòng chỉ trả về SỐ|TÊN TIẾNG VIỆT, không thêm gì khác.

${group.map((f, i) => `${i}|${line(f.name, 120)}|${line(f.story, 200)}`).join('\n')}`;
}

function readNames(answer, group) {
  const names = {};
  for (const row of answer.split('\n')) {
    const match = row.match(/^\s*(\d+)\s*\|\s*([^|]+)/);
    const film = match && group[Number(match[1])];
    if (!film) continue;
    const name = match[2].replace(/\*\*/g, '').trim().replace(/^["“](.*)["”]$/, '$1').trim();
    if (!name || name.length > 120) continue;
    names[film.id] = name.toLowerCase() === String(film.name).trim().toLowerCase() ? '' : name;
  }
  return names;
}
