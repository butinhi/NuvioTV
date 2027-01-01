"""Bỏ chuỗi bổ sung mà Nuvio gốc đã tự dịch (tránh trùng tên khi build) và liệt kê chuỗi còn tiếng Anh."""
import glob
import os
import re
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
