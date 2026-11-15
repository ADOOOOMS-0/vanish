// Read container timestamps on the server; never trust a client-supplied duration.
export function videoDuration(bytes, mime) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes),
    view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (mime === "video/mp4" || mime === "video/quicktime") {
    function scan(start, end) {
      for (let p = start; p + 8 <= end; ) {
        let size = view.getUint32(p),
          header = 8;
        const type = String.fromCharCode(...data.subarray(p + 4, p + 8));
        if (size === 1) {
          if (p + 16 > end) break;
          size = Number(view.getBigUint64(p + 8));
          header = 16;
        }
        if (size === 0) size = end - p;
        if (size < header || p + size > end) break;
        const body = p + header;
        if (type === "mvhd") {
          const v = data[body];
          if (v === 0 && body + 20 <= p + size) {
            const scale = view.getUint32(body + 12);
            return scale ? view.getUint32(body + 16) / scale : 0;
          }
          if (v === 1 && body + 32 <= p + size) {
            const scale = view.getUint32(body + 20);
            return scale ? Number(view.getBigUint64(body + 24)) / scale : 0;
          }
        }
        if (type === "moov") {
          const result = scan(body, p + size);
          if (result) return result;
        }
        p += size;
      }
      return 0;
    }
    return scan(0, data.length);
  }
  if (mime === "video/webm") {
    if (
      data[0] !== 0x1a ||
      data[1] !== 0x45 ||
      data[2] !== 0xdf ||
      data[3] !== 0xa3
    )
      return 0;
    let scale = 1000000,
      duration = 0,
      maxTime = 0,
      lastTime = 0,
      lastDelta = 33,
      foundBlock = false;
    function vint(p, id = false) {
      if (p >= data.length) return null;
      let mask = 128,
        len = 1;
      while (len <= 8 && !(data[p] & mask)) {
        mask >>= 1;
        len++;
      }
      if (len > 8 || p + len > data.length) return null;
      let value = id ? data[p] : data[p] & (mask - 1);
      for (let i = 1; i < len; i++) value = value * 256 + data[p + i];
      return { len, value };
    }
    function uint(a, b) {
      let v = 0;
      for (let i = a; i < b; i++) v = v * 256 + data[i];
      return v;
    }
    function parse(start, end, cluster = 0, depth = 0) {
      if (depth > 8) return;
      for (let p = start; p < end; ) {
        const id = vint(p, true);
        if (!id) break;
        const length = vint(p + id.len);
        if (!length) break;
        const a = p + id.len + length.len,
          b = Math.min(end, a + length.value);
        if (b < a) break;
        if ([0x18538067, 0x1549a966, 0x1f43b675, 0xa0].includes(id.value))
          parse(a, b, id.value === 0x1f43b675 ? 0 : cluster, depth + 1);
        else if (id.value === 0x2ad7b1) scale = uint(a, b);
        else if (id.value === 0x4489 && [4, 8].includes(b - a))
          duration = b - a === 4 ? view.getFloat32(a) : view.getFloat64(a);
        else if (id.value === 0xe7) cluster = uint(a, b);
        else if ([0xa3, 0xa1].includes(id.value)) {
          const track = vint(a);
          if (track && a + track.len + 2 <= b) {
            foundBlock = true;
            const time = cluster + view.getInt16(a + track.len);
            if (time > lastTime && time - lastTime < 1000)
              lastDelta = time - lastTime;
            lastTime = Math.max(lastTime, time);
            maxTime = Math.max(maxTime, time);
          }
        }
        if (b <= p) break;
        p = b;
      }
    }
    parse(0, data.length);
    return ((duration || (foundBlock ? maxTime + lastDelta : 0)) * scale) / 1e9;
  }
  return 0;
}
export function validImage(bytes, mime) {
  const a = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (mime === "image/jpeg")
    return a[0] === 255 && a[1] === 216 && a[2] === 255;
  if (mime === "image/png")
    return a[0] === 137 && a[1] === 80 && a[2] === 78 && a[3] === 71;
  if (mime === "image/webp")
    return (
      String.fromCharCode(...a.subarray(0, 4)) === "RIFF" &&
      String.fromCharCode(...a.subarray(8, 12)) === "WEBP"
    );
  return false;
}
