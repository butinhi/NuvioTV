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
