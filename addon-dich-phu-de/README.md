# Dịch Phụ Đề Việt

Addon phụ đề cho Nuvio / Stremio: lấy phụ đề OpenSubtitles và dịch sang tiếng Việt bằng Gemini.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/butinhi/NuvioTV/tree/stable/addon-dich-phu-de)

- `GEMINI_API_KEY`: lấy tại https://aistudio.google.com/app/apikey
- `MAT_KHAU`: tự đặt, chỉ gồm chữ không dấu và số

Link addon: `https://<địa-chỉ-worker>/<MAT_KHAU>/manifest.json`. Kiểm tra: `https://<địa-chỉ-worker>/<MAT_KHAU>/kiem-tra`

## Thông tin phim tiếng Việt

`https://<địa-chỉ-worker>/<MAT_KHAU>/phim/manifest.json` dịch phần giới thiệu, thể loại và tên tập (dữ liệu Cinemeta) bằng Workers AI. Đặt addon này **trên** Cinemeta trong Nuvio.
Không đặt `MAT_KHAU` thì bỏ phần đó khỏi link.

Nhánh chính: `stable`. Mỗi lần đẩy lên nhánh này, Cloudflare tự cài lại hai addon.

## Phim mới các nền tảng

`/nen-tang/manifest.json`: phim và loạt phim mới trên Netflix, HBO Max, Apple TV+, Disney+, Prime Video. Cần `TMDB_API_KEY`.
This product uses the TMDB API but is not endorsed or certified by TMDB. Dữ liệu nền tảng do JustWatch cung cấp.

## Mã khóa

Tạo Secret tên `MA_KHOA` trong Cloudflare (Settings → Variables and Secrets) để khóa thuyết minh, dịch phụ đề, thông tin phim tiếng Việt và phim mới các nền tảng. Xem phim không cần mã. Xóa `MA_KHOA` là mở khóa cho mọi người. Đổi `MA_KHOA`, `GEMINI_API_KEY` hoặc `TMDB_API_KEY` thì các TV phải nhập lại mã.

## Giọng đọc Hoài My và Nam Minh

Tạo tài nguyên **Speech** gói miễn phí F0 trên Azure, rồi thêm hai Secret trong Cloudflare: `AZURE_SPEECH_KEY` (Key 1) và `AZURE_SPEECH_REGION` (ví dụ `southeastasia`). Chưa có khóa thì Nuvio Windows đọc bằng giọng An.
