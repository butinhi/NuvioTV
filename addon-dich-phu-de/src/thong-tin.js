// Thông tin phim tiếng Việt: lấy dữ liệu Cinemeta rồi dịch phần giới thiệu, thể loại và tên tập.

import { vietnameseName, withoutOriginal, tmdbStory, aiNames, AI_NAME_WAIT_MS } from './ten-phim.js';

const CINEMETA = 'https://v3-cinemeta.strem.io';
// AI có sẵn trên Cloudflare, có hạn mức miễn phí riêng nên không đụng tới lượt Gemini của phụ đề.
export const MODELS = ['@cf/google/gemma-4-26b-a4b-it', '@cf/aisingapore/gemma-sea-lion-v4-27b-it', '@cf/meta/llama-4-scout-17b-16e-instruct'];
// Màn hình chính của Nuvio chỉ chờ 6 giây, tính cả thời gian mạng.
const STORY_WAIT_MS = 4500;
// Mô hình chính thường mất 1-2 giây nhưng có lúc hơn 10 giây: quá mốc này thì gọi thêm mô hình kế.
const HEDGE_MS = 1800;
const TMDB_STORY_WAIT_MS = 1500;
const EPISODES_PER_CALL = 15;
const EPISODES_PER_VIEW = 60;
const DAY = 86400;

const GENRES = {
  action: 'Hành động', adventure: 'Phiêu lưu', animation: 'Hoạt hình', biography: 'Tiểu sử', comedy: 'Hài',
  crime: 'Tội phạm', documentary: 'Tài liệu', drama: 'Chính kịch', family: 'Gia đình', fantasy: 'Kỳ ảo',
  'film-noir': 'Phim đen', 'game-show': 'Trò chơi truyền hình', history: 'Lịch sử', horror: 'Kinh dị', music: 'Âm nhạc',
  musical: 'Nhạc kịch', mystery: 'Bí ẩn', news: 'Tin tức', 'reality-tv': 'Truyền hình thực tế', romance: 'Lãng mạn',
  'sci-fi': 'Khoa học viễn tưởng', 'science fiction': 'Khoa học viễn tưởng', short: 'Phim ngắn', sport: 'Thể thao',
  'talk-show': 'Tọa đàm', thriller: 'Giật gân', war: 'Chiến tranh', western: 'Viễn Tây',
};

export function metaManifest() {
  return {
    id: 'vn.butinhi.thongtinphim',
    version: '1.0.0',
    name: 'Thông Tin Phim Việt',
    description: 'Giới thiệu phim, thể loại và tên tập bằng tiếng Việt.',
    resources: ['meta'],
    types: ['movie', 'series'],
    idPrefixes: ['tt'],
    catalogs: [],
  };
}

/** Trả về { meta, complete }. Dịch lỗi thì vẫn trả bản gốc để phim luôn mở được. */
export async function vietnameseMeta(type, id, env, ctx, askGemini, { episodes = true } = {}) {
  const key = 'meta3:' + id;
  const savedJob = env.PHU_DE ? env.PHU_DE.get(key) : Promise.resolve(null);
  const [response, savedText, known] = await Promise.all([
    fetch(`${CINEMETA}/meta/${type}/${encodeURIComponent(id)}.json`),
    savedJob,
    vietnameseName(type, id, env, savedJob.then((text) => text && JSON.parse(text))),
  ]);
  if (!response.ok) return null;
  const meta = (await response.json()).meta;
  if (!meta || !meta.id) return null;

  const saved = savedText ? JSON.parse(savedText) : {};
  saved.episodes ||= {};
  let story = (meta.description || '').trim();
  let foundStory = false;
  if (isPlaceholder(story)) {
    // Giữ kết quả 3 ngày: phim sắp chiếu thường được bổ sung nội dung sau.
    if (!saved.tmdb || Date.now() > saved.tmdb.until) {
      const looked = await Promise.race([tmdbStory(type, id, env).catch(() => null), new Promise((resolve) => setTimeout(resolve, TMDB_STORY_WAIT_MS, null))]);
      if (looked) {
        saved.tmdb = { ...looked, until: Date.now() + DAY * 3000 };
        foundStory = true;
      }
    }
    if (saved.tmdb?.text) {
      story = meta.description = saved.tmdb.text;
      if (saved.tmdb.vietnamese) {
        saved.source = story;
        saved.description = story;
      }
    }
  }
  const needsStory = story && (saved.source !== story || hasStrayLetters(saved.description, story));
  const waiting = (meta.videos || [])
    .filter((v) => v.id && (v.name || v.overview || v.description) && !saved.episodes[v.id])
    // Mùa chính trước, tập đặc biệt (mùa 0) sau cùng.
    .sort((a, b) => (a.season || 999) - (b.season || 999) || (a.episode || 0) - (b.episode || 0));

  const { fresh, ...vietnamese } = known;
  if (fresh) saved.ten = { ...vietnamese };
  // Phim chưa có tên Việt chính thức thì để AI dịch tên.
  let named = Boolean(vietnamese.name);
  const nameJob = named ? null : aiNames([{ id, name: meta.name, story }], env, { save: false, kept: saved.ten?.ai }).then((names) => {
    if (!(id in names)) return;
    named = true;
    if (names[id]) vietnamese.name = names[id];
    if (saved.ten) saved.ten.ai = names[id] || '=';
  }).catch((error) => console.warn(id, String(error)));
  if (nameJob) ctx.waitUntil(nameJob);

  let storyJob = Promise.resolve();
  let polish = Promise.resolve();
  if (needsStory) {
    const prompt = storyPrompt(meta, story);
    const use = (answer) => {
      saved.source = story;
      saved.description = cleanStory(answer);
    };
    const best = askModel(env, MODELS[0], prompt);
    const backup = pause(HEDGE_MS, best).then(() => ask(prompt, MODELS.slice(1), env, askGemini));
    storyJob = Promise.any([best, backup]).then(use, (error) => {
      throw new Error(error.errors.map((e) => e.message).join('; '));
    });
    // Bản của mô hình chính hay hơn: xong muộn thì vẫn lưu đè cho lần sau.
    polish = storyJob.then(() => best).then(use);
  }
  const jobs = [storyJob, polish, nameJob];
  const batch = episodes ? waiting.slice(0, EPISODES_PER_VIEW) : [];
  for (let i = 0; i < batch.length; i += EPISODES_PER_CALL) jobs.push(episodeJob(meta, batch.slice(i, i + EPISODES_PER_CALL), saved, env, askGemini));
  if (needsStory || batch.length || fresh || foundStory) {
    ctx.waitUntil(Promise.allSettled(jobs).then(async (results) => {
      for (const r of results) if (r.status === 'rejected') console.warn(id, String(r.reason));
      // Ghi một lần khi mọi việc xong: gói miễn phí chỉ có 1.000 lượt ghi mỗi ngày.
      const text = JSON.stringify(saved);
      const empty = !saved.description && !saved.ten && !saved.tmdb && !Object.keys(saved.episodes).length;
      if (env.PHU_DE && text !== savedText && !empty) await env.PHU_DE.put(key, text, { expirationTtl: DAY * 180 });
    }));
  }
  // Chỉ chờ phần giới thiệu; tên tập dịch nền và có ở lần mở sau.
  const limit = (job, ms) => Promise.race([job, new Promise((resolve) => setTimeout(resolve, ms))]);
  await Promise.all([limit(storyJob.catch(() => {}), STORY_WAIT_MS), limit(nameJob, AI_NAME_WAIT_MS)]);

  applyTranslation(meta, saved, story);
  // Đổi tên sau cùng: lời nhắc dịch ở trên cần tên gốc.
  if (vietnamese.name) {
    meta.name = withoutOriginal(vietnamese.name, meta.name);
    // Logo tiếng Anh che mất tên Việt; không có logo thì Nuvio hiện tên bằng chữ.
    if (vietnamese.logo) meta.logo = vietnamese.logo;
    else delete meta.logo;
  }
  return { meta, translated: !story || saved.source === story, complete: named && (!story || saved.source === story) && !waiting.length };
}

/** Cinemeta hay để câu giữ chỗ như "Plot kept under wraps" khi phim chưa có nội dung. */
function isPlaceholder(story) {
  if (!story) return true;
  return story.length < 160 && (/under wraps|^(n\/a|tb[ad]|coming soon|add a plot)\b/i.test(story)
    || /^(the )?(official |full )?(plot|story|storyline|details|synopsis|description|overview|summary)( (details|summary|synopsis|description))?,? (is |are |has |have )?(currently |still |yet )*(not\b|unknown|unavailable|undisclosed|tb[ad]\b|to be (announced|revealed|determined)|(being )?kept)/i.test(story)
    || /^no (plot|synopsis|description|overview|summary)\b/i.test(story));
}

function applyTranslation(meta, saved, story) {
  if (saved.description && saved.source === story) meta.description = saved.description;
  if (meta.country) meta.country = String(meta.country).split(/,\s*/).map((c) => COUNTRIES[c] || c).join(', ');
  // Giữ nguyên meta.language: Nuvio dùng nó để nhận ra tiếng gốc của phim.
  // Các trạng thái khác Nuvio tự dịch.
  if (meta.status === 'Upcoming') meta.status = 'Sắp chiếu';
  if (typeof meta.awards === 'string') meta.awards = awards(meta.awards);
  for (const field of ['genres', 'genre']) if (Array.isArray(meta[field])) meta[field] = meta[field].map(genre);
  for (const link of meta.links || []) if (link.category === 'Genres') link.name = genre(link.name);
  for (const video of meta.videos || []) {
    for (const field of ['name', 'title']) {
      if (video[field]) video[field] = String(video[field]).replace(/^Episode (\d+)$/i, 'Tập $1');
    }
    const done = saved.episodes[video.id];
    if (!done) continue;
    if (done[0]) {
      video.name = done[0];
      if (video.title) video.title = done[0];
    }
    if (done[1]) video.overview = video.description = done[1];
  }
}

function genre(name) {
  return GENRES[String(name).toLowerCase()] || name;
}

async function episodeJob(meta, episodes, saved, env, askGemini) {
  const answer = await ask(episodePrompt(meta, episodes), MODELS, env, askGemini);
  for (const row of answer.split('\n')) {
    const [number, name, ...rest] = row.split('|');
    const episode = /^\s*\d+\s*$/.test(number) && episodes[Number(number)];
    if (!episode || !name) continue;
    saved.episodes[episode.id] = [name.trim(), rest.join('|').trim()];
  }
}

function storyPrompt(meta, story) {
  return `Dịch phần giới thiệu phim dưới đây sang tiếng Việt tự nhiên, trôi chảy như trên trang xem phim. Dịch theo ý, không bám từng chữ, câu gọn và đúng ngữ pháp tiếng Việt. Giữ nguyên tên riêng.
Chỉ trả về đúng đoạn đã dịch: không tiêu đề, không nhắc lại tên phim, không định dạng, không giải thích.
Ngữ cảnh: ${meta.type === 'series' ? 'phim bộ' : 'phim'} "${meta.name}", thể loại ${(meta.genres || []).join(', ')}.

${story}`;
}

/** Bỏ tiêu đề, dấu định dạng và ngoặc kép mà AI hay thêm vào. */
function cleanStory(answer) {
  const parts = answer.trim().split(/\n\s*\n/);
  if (parts.length > 1 && (/^(\*\*|#)/.test(parts[0]) || parts[0].endsWith(':'))) parts.shift();
  return parts.join('\n\n').replace(/\*\*/g, '').trim().replace(/^["“]([\s\S]*)["”]$/, '$1').trim();
}

const COUNTRIES = {
  'United States': 'Mỹ', USA: 'Mỹ', 'United Kingdom': 'Anh', UK: 'Anh', France: 'Pháp', Germany: 'Đức', 'West Germany': 'Tây Đức',
  Italy: 'Ý', Spain: 'Tây Ban Nha', Japan: 'Nhật Bản', 'South Korea': 'Hàn Quốc', China: 'Trung Quốc', 'Hong Kong': 'Hồng Kông',
  Taiwan: 'Đài Loan', Thailand: 'Thái Lan', Vietnam: 'Việt Nam', India: 'Ấn Độ', Canada: 'Canada', Australia: 'Úc', Russia: 'Nga',
  'Soviet Union': 'Liên Xô', Mexico: 'Mexico', Brazil: 'Brazil', Ireland: 'Ireland', 'New Zealand': 'New Zealand', Sweden: 'Thụy Điển',
  Denmark: 'Đan Mạch', Norway: 'Na Uy', Finland: 'Phần Lan', Netherlands: 'Hà Lan', Belgium: 'Bỉ', Switzerland: 'Thụy Sĩ', Austria: 'Áo',
  Poland: 'Ba Lan', 'Czech Republic': 'Séc', Hungary: 'Hungary', Turkey: 'Thổ Nhĩ Kỳ', Greece: 'Hy Lạp', Portugal: 'Bồ Đào Nha',
  'South Africa': 'Nam Phi', Indonesia: 'Indonesia', Philippines: 'Philippines', Singapore: 'Singapore', Malaysia: 'Malaysia',
};

function awards(text) {
  return text
    .replace(/Nominated for (\d+) /g, 'Đề cử $1 giải ')
    .replace(/Won (\d+) /g, 'Đoạt $1 giải ')
    .replace(/(\d+) wins?\b/g, '$1 chiến thắng')
    .replace(/(\d+) nominations?\b/g, '$1 đề cử')
    .replace(/ & /g, ' và ')
    .replace(/Oscars\b/g, 'Oscar').replace(/Golden Globes\b/g, 'Quả Cầu Vàng').replace(/Golden Globe\b/g, 'Quả Cầu Vàng')
    .replace(/Primetime Emmys?\b/g, 'Emmy')
    .replace(/(\S) total\b/g, '$1 tổng cộng');
}

function episodePrompt(meta, episodes) {
  const rows = episodes.map((v, i) => `${i}|${oneLine(v.name)}|${oneLine(v.overview || v.description)}`).join('\n');
  return `Dịch tên tập và tóm tắt tập của phim bộ "${meta.name}" sang tiếng Việt tự nhiên, ngắn gọn. Chỉ giữ nguyên tên người và địa danh. Tên tập luôn phải dịch sang tiếng Việt, ví dụ "Please Remain Calm" thành "Xin hãy bình tĩnh", "Episode 5" thành "Tập 5".
Mỗi dòng có dạng SỐ|TÊN TẬP|TÓM TẮT. Trả về đúng từng dòng với đúng SỐ và đúng dạng đó. Tóm tắt trống thì để trống. Không thêm gì khác.

${rows}`;
}

function oneLine(text) {
  return String(text || '').replace(/[\s|]+/g, ' ').trim().slice(0, 500);
}

const VIETNAMESE = /[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;

async function ask(prompt, models, env, askGemini) {
  let reason = 'chưa gắn AI của Cloudflare';
  for (const model of env.AI ? models : []) {
    try {
      return await askModel(env, model, prompt);
    } catch (error) {
      reason = error.message;
    }
    console.warn(reason);
  }
  const problem = { text: '' };
  const text = await askGemini(prompt, env, problem);
  if (text && VIETNAMESE.test(text)) return text;
  throw new Error(`${reason}; Gemini: ${problem.text || 'không dịch'}`);
}

/** AI thỉnh thoảng chèn chữ Hy Lạp, Nga, Trung, Hàn, Thái vào giữa câu tiếng Việt ("âmδu"). */
export function hasStrayLetters(text, source) {
  const stray = /[\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Arabic}]/u;
  return stray.test(text || '') && !stray.test(source);
}

async function askModel(env, model, prompt) {
  if (!env.AI) throw new Error('chưa gắn AI của Cloudflare');
  let text;
  try {
    text = await runModel(env, model, prompt);
  } catch (error) {
    throw new Error(`${model}: ${error.message || error}`);
  }
  if (!VIETNAMESE.test(text)) throw new Error(`${model} không trả về tiếng Việt`);
  if (hasStrayLetters(text, prompt)) throw new Error(`${model} lẫn chữ nước khác`);
  return text;
}

/** Chờ hết thời gian, hoặc dừng chờ ngay khi việc kia thất bại. */
export function pause(ms, job) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    job.catch(() => { clearTimeout(timer); resolve(); });
  });
}

const TOP_LISTS = ['movie/top', 'series/top', 'movie/imdbRating', 'series/imdbRating'];

/** Chạy định kỳ: dịch sẵn vài phim phổ biến chưa có bản dịch, để màn hình chính hiện tiếng Việt ngay.
 * Không dịch tên tập và không dùng Gemini, để dành lượt miễn phí cho lúc xem phim. */
export async function translatePopular(env, ctx, limit = 5) {
  if (!env.PHU_DE) return 0;
  const list = TOP_LISTS[Math.floor(Date.now() / 600000) % TOP_LISTS.length];
  const response = await fetch(`${CINEMETA}/catalog/${list}.json`);
  if (!response.ok) return 0;
  const films = ((await response.json()).metas || []).slice(0, 50);
  const done = new Set(JSON.parse((await env.PHU_DE.get('popular3:' + list)) || '[]'));
  const waiting = films.filter((f) => /^tt\d+$/.test(f.id) && !done.has(f.id)).slice(0, limit);
  if (!waiting.length) return 0;
  const results = await Promise.allSettled(waiting.map((f) => vietnameseMeta(f.type, f.id, env, ctx, async () => null, { episodes: false })));
  results.forEach((r, i) => { if (r.status === 'fulfilled' && r.value?.translated) done.add(waiting[i].id); });
  // Chỉ giữ các phim còn trong danh sách.
  const current = films.map((f) => f.id).filter((id) => done.has(id));
  await env.PHU_DE.put('popular3:' + list, JSON.stringify(current), { expirationTtl: DAY * 30 });
  return waiting.length;
}

/** Dùng cho trang kiểm tra: thử từng mô hình AI của Cloudflare, kèm thời gian. */
export async function checkMetaAi(env) {
  const sample = { type: 'movie', name: 'The Shawshank Redemption', genres: ['Drama'] };
  const story = 'A banker convicted of uxoricide forms a friendship over a quarter century with a hardened convict, while maintaining his innocence and trying to remain hopeful through simple compassion.';
  const results = await Promise.all(MODELS.map(async (model) => {
    const started = Date.now();
    try {
      const text = cleanStory(await runModel(env, model, storyPrompt(sample, story)));
      return { model, ok: VIETNAMESE.test(text), text, ms: Date.now() - started };
    } catch (error) {
      return { model, ok: false, text: String(error.message || error), ms: Date.now() - started };
    }
  }));
  return results;
}

export async function runModel(env, model, prompt) {
  const result = await env.AI.run(model, {
    messages: [{ role: 'user', content: prompt }],
    max_tokens: 3000,
    temperature: 0.3,
    // Các mô hình biết suy luận sẽ trả lời ngay thay vì nghĩ lâu.
    chat_template_kwargs: { enable_thinking: false },
  });
  const text = result?.response ?? result?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text) throw new Error('trả lời trống: ' + JSON.stringify(result).slice(0, 200));
  return text;
}
