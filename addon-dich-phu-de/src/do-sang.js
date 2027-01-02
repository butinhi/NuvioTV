// Đo độ sáng của logo PNG: màn hình phim của Nuvio có nền tối nên logo đen gần như không đọc được.

/** Trả về độ sáng trung bình 0-255 của phần nhìn thấy, hoặc null nếu không đọc được ảnh. */
export async function pngBrightness(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33 || view.getUint32(0) !== 0x89504e47) return null;
  let width, height, depth, color, palette, alphas;
  const parts = [];
  for (let at = 8; at + 12 <= bytes.length;) {
    const size = view.getUint32(at);
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const data = bytes.subarray(at + 8, at + 8 + size);
    if (name === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      depth = bytes[at + 16];
      color = bytes[at + 17];
      if (bytes[at + 20] || width * height > 200000) return null; // ảnh xen kẽ hoặc quá lớn
    } else if (name === 'PLTE') palette = data;
    else if (name === 'tRNS') alphas = data;
    else if (name === 'IDAT') parts.push(data);
    at += size + 12;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color];
  if (!channels || !parts.length || (depth !== 8 && !(depth < 8 && channels === 1))) return null;
  const raw = new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());

  const stride = Math.ceil(width * channels * depth / 8);
  const step = Math.max(1, channels * depth / 8);
  let above = new Uint8Array(stride);
  let sum = 0, weight = 0;
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1);
    const filter = raw[start];
    const row = raw.subarray(start + 1, start + 1 + stride);
    for (let i = 0; i < stride; i++) {
      const left = i >= step ? row[i - step] : 0;
      const up = above[i];
      if (filter === 1) row[i] += left;
      else if (filter === 2) row[i] += up;
      else if (filter === 3) row[i] += (left + up) >> 1;
      else if (filter === 4) row[i] += paeth(left, up, i >= step ? above[i - step] : 0);
    }
    for (let x = 0; x < width; x++) {
      let r, g, b, a = 255;
      if (channels === 1) {
        const value = depth === 8 ? row[x] : (row[(x * depth) >> 3] >> (8 - depth - ((x * depth) & 7))) & ((1 << depth) - 1);
        if (color === 3) {
          [r, g, b] = [palette[value * 3], palette[value * 3 + 1], palette[value * 3 + 2]];
          a = alphas?.[value] ?? 255;
        } else r = g = b = value * 255 / ((1 << depth) - 1);
      } else if (channels === 2) {
        r = g = b = row[x * 2];
        a = row[x * 2 + 1];
      } else {
        const p = x * channels;
        [r, g, b] = [row[p], row[p + 1], row[p + 2]];
        if (channels === 4) a = row[p + 3];
      }
      sum += (0.299 * r + 0.587 * g + 0.114 * b) * a;
      weight += a;
    }
    above = row;
  }
  return weight ? sum / weight : null;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
