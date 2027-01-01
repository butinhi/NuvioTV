"""Chuẩn bị tiếng Việt trước khi build: bỏ chuỗi bổ sung mà Nuvio gốc đã tự dịch (tránh trùng tên),
liệt kê chuỗi còn tiếng Anh và sửa phông chữ bị cắt dấu. Chạy trên bản sao, không cần commit kết quả."""
import glob
import os
import re
import struct
import xml.etree.ElementTree as ET

RES = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "app", "src", "main", "res")
EXTRA = os.path.join(RES, "values-vi", "strings_bo_sung.xml")


def entries(path):
    return {(e.tag, e.get("name")): "".join(e.itertext()) for e in ET.parse(path).getroot()
            if e.tag in ("string", "plurals", "string-array") and e.get("translatable") != "false"}


upstream = {}
for path in glob.glob(os.path.join(RES, "values-vi", "*.xml")):
    if os.path.abspath(path) != os.path.abspath(EXTRA):
        upstream.update(entries(path))

with open(EXTRA, encoding="utf-8") as file:
    text = file.read()
for tag, name in entries(EXTRA):
    if (tag, name) in upstream:
        text = re.sub(r'\n    <string name="%s">.*?</string>' % re.escape(name), "", text, flags=re.S)
        print("Bản gốc đã dịch:", name)
with open(EXTRA, "w", encoding="utf-8") as file:
    file.write(text)

done = {**upstream, **entries(EXTRA)}
missing = {}
for path in glob.glob(os.path.join(RES, "values", "*.xml")):
    missing.update({key: value for key, value in entries(path).items() if key not in done})
print("Số chuỗi chưa dịch:", len(missing))
for (_, name), value in missing.items():
    print(f"- {name}: {value}")
summary = os.environ.get("GITHUB_STEP_SUMMARY")
if summary and missing:
    with open(summary, "a", encoding="utf-8") as file:
        file.write(f"### ℹ️ Còn {len(missing)} chuỗi chưa dịch sang tiếng Việt\n")
        file.writelines(f"- `{name}`: {value}\n" for (_, name), value in list(missing.items())[:60])


def raise_font_ascent(path):
    """Phông Inter khai báo chiều cao dòng thấp hơn chữ Ẩ, Ể, Ổ nên Android cắt mất dấu phía trên."""
    with open(path, "rb") as file:
        data = bytearray(file.read())
    tables = {}
    for i in range(struct.unpack_from(">H", data, 4)[0]):
        tag, _, offset, _ = struct.unpack_from(">4sLLL", data, 12 + 16 * i)
        tables[tag.decode("latin-1")] = offset
    top = struct.unpack_from(">H", data, tables["OS/2"] + 74)[0]  # usWinAscent: cao bằng chữ cao nhất
    ascent = struct.unpack_from(">h", data, tables["hhea"] + 4)[0]
    if top > ascent:
        struct.pack_into(">h", data, tables["hhea"] + 4, top)
        struct.pack_into(">h", data, tables["OS/2"] + 68, top)  # sTypoAscender
        with open(path, "wb") as file:
            file.write(data)
    print(os.path.basename(path), "chiều cao dòng:", ascent, "->", max(top, ascent))


raise_font_ascent(os.path.join(RES, "font", "inter_variable.ttf"))
