// Danh mục phim mới theo nền tảng (Netflix, HBO Max, Apple TV+...). Dữ liệu: TMDB, thông tin nền tảng do JustWatch cung cấp.

import { nameWithAi, withoutOriginal } from './ten-phim.js';

const TMDB = 'https://api.themoviedb.org/3';
const IMAGE = 'https://image.tmdb.org/t/p';
// Danh sách ở Mỹ đầy đủ nhất; nhiều nền tảng chưa có dữ liệu cho Việt Nam.
const REGION = 'US';
const PAGE_SIZE = 20;
// Quá 12 giờ thì vẫn trả bản cũ ngay rồi làm mới phía sau, để TV không phải chờ.
const FRESH_MS = 12 * 3600 * 1000;
const KEEP_SECONDS = 7 * 24 * 3600;

// Mã nhà cung cấp trên TMDB; một nền tảng có thể đổi mã khi đổi gói hoặc đổi tên.
export const PLATFORMS = {
  'tat-ca': { name: 'Mới trên các nền tảng', ids: '8|1899|350|337|9|2303|15' },
  netflix: { name: 'Netflix mới', ids: '8' },
  hbo: { name: 'HBO Max mới', ids: '1899' },
  apple: { name: 'Apple TV+ mới', ids: '350' },
  disney: { name: 'Disney+ mới', ids: '337' },
  prime: { name: 'Prime Video mới', ids: '9' },
};

// Phim mới theo nước sản xuất, không kể nền tảng. Phim Việt và Thái ít người chấm điểm trên TMDB nên đặt mức thấp.
// Phim Việt có mã IMDb còn ít, nên lấy trong ba năm và gộp hai trang cho đủ một hàng.
const ANIMATION = '16';
export const COUNTRIES = {
  'han-quoc': { name: 'Hàn Quốc mới', country: 'KR', votes: [5, 3] },
  'trung-quoc': { name: 'Trung Quốc mới', country: 'CN', votes: [5, 3] },
  'nhat-ban': { name: 'Nhật Bản mới', country: 'JP', votes: [5, 2], without: ANIMATION },
  anime: { name: 'Anime mới', country: 'JP', votes: [3, 5], genre: ANIMATION },
  'viet-nam': { name: 'Việt Nam mới', country: 'VN', votes: [1, 1], days: 1095, pages: 2 },
  'thai-lan': { name: 'Thái Lan mới', country: 'TH', votes: [2, 1] },
};
// Bỏ tin tức, truyền hình thực tế và tọa đàm phát hằng ngày, kẻo chúng chiếm hết danh sách.
const NOT_DRAMA = '10763,10764,10767';

const GENRES = {
  28: 'Hành động', 12: 'Phiêu lưu', 16: 'Hoạt hình', 35: 'Hài', 80: 'Tội phạm', 99: 'Tài liệu', 18: 'Chính kịch',
  10751: 'Gia đình', 14: 'Kỳ ảo', 36: 'Lịch sử', 27: 'Kinh dị', 10402: 'Âm nhạc', 9648: 'Bí ẩn', 10749: 'Lãng mạn',
  878: 'Khoa học viễn tưởng', 10770: 'Phim truyền hình', 53: 'Giật gân', 10752: 'Chiến tranh', 37: 'Viễn Tây',
  10759: 'Hành động & Phiêu lưu', 10762: 'Thiếu nhi', 10763: 'Tin tức', 10764: 'Truyền hình thực tế',
  10765: 'Khoa học viễn tưởng & Kỳ ảo', 10766: 'Phim dài tập', 10767: 'Tọa đàm', 10768: 'Chiến tranh & Chính trị',
};

export function platformManifest() {
  return {
    id: 'vn.butinhi.nentang',
    version: '1.1.0',
    name: 'Phim Mới Các Nền Tảng',
    description: 'Phim và loạt phim mới trên Netflix, HBO Max, Apple TV+, Disney+, Prime Video và phim mới châu Á: Hàn Quốc, Trung Quốc, Nhật Bản, Việt Nam, Thái Lan. Dữ liệu: TMDB và JustWatch.',
    resources: ['catalog'],
    types: ['movie', 'series'],
    idPrefixes: ['tt'],
    catalogs: Object.entries({ ...PLATFORMS, ...COUNTRIES }).flatMap(([id, { name }]) =>
      ['movie', 'series'].map((type) => ({ type, id, name, pageSize: PAGE_SIZE, extra: [{ name: 'skip' }] }))),
  };
}

/** Trả về { metas, complete }; complete là false khi còn tên phim đang dịch nền. */
export async function platformCatalog(type, id, skip, env, ctx) {
  const platform = PLATFORMS[id];
  const country = COUNTRIES[id];
  if (!platform && !country) return null;
  const excluded = country && [country.without, type === 'series' && NOT_DRAMA].filter(Boolean).join(',');
  const page = Math.ceil(Math.max(0, skip) / PAGE_SIZE) + 1;
  const key = `nentang8:${type}:${id}:${page}`;
  const saved = env.PHU_DE ? await env.PHU_DE.get(key) : null;
  const load = () => loadPage({ type, id, page, key, platform, country, excluded }, env);
  if (saved) {
    const { at, metas } = JSON.parse(saved);
    const stale = Date.now() - at > FRESH_MS;
    if (stale) ctx.waitUntil(load().catch((error) => console.warn('Làm mới ' + key, String(error))));
    return { ...(await finish(metas, env, ctx)), stale };
  }
  return finish(await load(), env, ctx);
}

async function loadPage({ type, page, key, platform, country, excluded }, env) {

  const kind = type === 'series' ? 'tv' : 'movie';
  const date = type === 'series' ? 'first_air_date' : 'primary_release_date';
  const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const pages = country?.pages || 1;
  const discover = (number) => tmdb(`/discover/${kind}`, env, {
    language: 'vi-VN',
    ...(platform ? {
      watch_region: REGION,
      with_watch_providers: platform.ids,
      with_watch_monetization_types: 'flatrate',
      // Bỏ các mục gần như không ai biết, vốn chiếm đầu danh sách khi xếp theo ngày.
      'vote_count.gte': type === 'series' ? '5' : '15',
    } : {
      with_origin_country: country.country,
      'vote_count.gte': String(country.votes[type === 'series' ? 1 : 0]),
      ...(country.genre && { with_genres: country.genre }),
      ...(excluded && { without_genres: excluded }),
    }),
    [`${date}.gte`]: day(-(country?.days || 365)),
    [`${date}.lte`]: day(0),
    sort_by: `${date}.desc`,
    include_adult: 'false',
    page: String(number),
  });
  const first = (page - 1) * pages + 1;
  const results = (await Promise.all(Array.from({ length: pages }, (_, i) => discover(first + i)))).flatMap((found) => found.results || []);
  const metas = (await Promise.all(results.map((item) => toMeta(item, type, kind, env).catch(() => null)))).filter(Boolean);
  if (metas.length && env.PHU_DE) await env.PHU_DE.put(key, JSON.stringify({ at: Date.now(), metas }), { expirationTtl: KEEP_SECONDS });
  return metas;
}

async function finish(items, env, ctx) {
  const metas = items.map(({ untranslated, ...meta }) => meta);
  const complete = await nameWithAi(metas.filter((_, i) => items[i].untranslated), env, ctx);
  return { metas, complete };
}

async function toMeta(item, type, kind, env) {
  // Nuvio và các addon khác nhận phim theo mã IMDb.
  const english = await tmdb(`/${kind}/${item.id}`, env, { language: 'en-US', append_to_response: 'external_ids' });
  const imdb = english.external_ids?.imdb_id;
  if (!/^tt\d+$/.test(imdb || '')) return null;
  const released = item.release_date || item.first_air_date || '';
  return {
    id: imdb,
    type,
    ...readableName(item, english),
    poster: item.poster_path ? `${IMAGE}/w342${item.poster_path}` : `https://images.metahub.space/poster/medium/${imdb}/img`,
    background: item.backdrop_path ? `${IMAGE}/w1280${item.backdrop_path}` : undefined,
    description: item.overview || undefined,
    releaseInfo: released.slice(0, 4),
    released: released ? `${released}T00:00:00.000Z` : undefined,
    genres: (item.genre_ids || []).map((g) => GENRES[g]).filter(Boolean),
  };
}

// Chưa có tên Việt thì TMDB trả tên gốc (chữ Hàn, Ả Rập...), nên dùng tên tiếng Anh cho dễ đọc.
function readableName(item, english) {
  const name = item.title || item.name;
  const untranslated = name === (item.original_title || item.original_name);
  if (!untranslated || item.original_language === 'vi') return { name: withoutOriginal(name, english.title || english.name) };
  return { name: english.title || english.name || name, untranslated: true };
}

export async function tmdb(path, env, params = {}) {
  const key = (env.TMDB_API_KEY || '').trim();
  if (!key) throw new Error('chưa nhập TMDB_API_KEY trên Cloudflare');
  const url = new URL(TMDB + path);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  // TMDB phát hai loại khoá: khoá v3 ngắn và mã truy cập v4 rất dài.
  const headers = { accept: 'application/json' };
  if (key.length > 60) headers.authorization = `Bearer ${key}`;
  else url.searchParams.set('api_key', key);
  const response = await fetch(url, { headers });
  if (response.status === 401) throw new Error('TMDB_API_KEY sai');
  if (!response.ok) throw new Error(`TMDB báo lỗi ${response.status}`);
  return response.json();
}

/** Dùng cho trang kiểm tra: mã nền tảng còn đúng không và có phim không. */
export async function checkPlatforms(env, ctx) {
  try {
    const providers = (await tmdb('/watch/providers/movie', env, { watch_region: REGION })).results || [];
    const names = new Map(providers.map((p) => [String(p.provider_id), p.provider_name]));
    const { metas } = await platformCatalog('movie', 'netflix', 0, env, ctx);
    return {
      ok: metas.length > 0,
      text: Object.values(PLATFORMS).slice(1).map((p) => `${p.name}: ${names.get(p.ids) || 'KHÔNG THẤY MÃ'}`).join(', ')
        + `. Netflix mới nhất: ${metas.slice(0, 5).map((m) => m.name).join(', ') || 'trống'}`,
    };
  } catch (error) {
    return { ok: false, text: String(error.message || error) };
  }
}
