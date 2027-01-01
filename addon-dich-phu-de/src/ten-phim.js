// Tên phim tiếng Việt chính thức từ TMDB. Phim chưa có tên Việt thì giữ tên cũ.
import { tmdb } from './nen-tang.js';

const CINEMETA = 'https://v3-cinemeta.strem.io';
const DAY = 86400;
// Gói miễn phí của Cloudflare cho 50 lượt gọi ra ngoài mỗi yêu cầu; phần còn lại tra ở lần hỏi sau.
const LOOKUPS_PER_VIEW = 40;
const NAME_WAIT_MS = 2000;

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
  const logo = (images.logos || []).find((l) => /\.png$/i.test(l.file_path || ''));
  return logo ? 'https://image.tmdb.org/t/p/w500' + logo.file_path : '';
}

/** Trả về { name, logo } cho trang chi tiết. Không bao giờ báo lỗi và không chờ lâu, để phim luôn mở được. */
export async function vietnameseName(type, id, env) {
  const look = async () => {
    const key = 'ten2:' + id;
    const saved = env.PHU_DE ? await env.PHU_DE.get(key) : null;
    if (saved !== null) return JSON.parse(saved);
    const { name, film } = await findFilm(type, id, env);
    const result = { name, logo: name ? await vietnameseLogo(type, film, env) : '' };
    if (env.PHU_DE) await env.PHU_DE.put(key, JSON.stringify(result), { expirationTtl: DAY * (name ? 180 : 7) });
    return result;
  };
  return Promise.race([look().catch(() => ({})), new Promise((resolve) => setTimeout(resolve, NAME_WAIT_MS, {}))]);
}

/** Danh sách của Cinemeta với tên tiếng Việt. Trả về { body, complete }, hoặc null nếu Cinemeta lỗi. */
export async function vietnameseCatalog(type, rest, env) {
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
    film.name = names[film.id];
    // Logo tiếng Anh che mất tên Việt; không có logo thì Nuvio hiện tên bằng chữ.
    delete film.logo;
  }
  return { body, complete: found === waiting.length };
}
