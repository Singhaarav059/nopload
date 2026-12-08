#!/usr/bin/env python3
"""Measure each machine (raw and gzip -9) and write the numbers into machines.html."""
import gzip, json, pathlib, re

here = pathlib.Path(__file__).resolve().parent.parent
names = ["compress", "merge", "split", "tojpg", "cutout", "convert", "protect", "ocr", "core"]
kb = {}
for n in names:
    b = (here / "m" / f"{n}.js").read_bytes()
    kb[n] = [len(b), len(gzip.compress(b, 9))]
    print(f"{n:9s} {len(b):6d} B raw  {kb[n][1]:6d} B gzip  ({kb[n][1]/1024:.2f} KB)")
page = here / "machines.html"
s = page.read_text()
s = re.sub(r"const KB=\{.*?\};", "const KB=" + json.dumps(kb) + ";", s, count=1)
page.write_text(s)
