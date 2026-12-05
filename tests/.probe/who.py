import re,sys
html=open(sys.argv[1]).read()
chunks=sorted(set(re.findall(r'/_next/static/chunks/([\w-]+\.js)', html)))
mods={}
for c in chunks:
    s=open("out/_next/static/chunks/"+c).read()
    starts=[(m.start(), m.group(1)) for m in re.finditer(r'[,\[](\d{2,7}),(?:\w+|\([\w,]*\))=>\{', s)]
    for i,(pos,mid) in enumerate(starts):
        end=starts[i+1][0] if i+1<len(starts) else len(s)
        mods[mid]=(c, s[pos:end])
print(len(chunks),"chunks",len(mods),"modules")
def hint(m):
    t=mods[m][1]
    strs=re.findall(r'"([A-Za-z][\w .:/-]{8,40})"', t)
    return f"{m}({len(t)//1024}K {mods[m][0][:6]}: {strs[:3]})"
targets=[mid for mid,(c,t) in mods.items() if ("PDFDocument" in t and len(t)>40000) or "shiftjis" in t]
print("targets", [hint(m) for m in targets])
def importers(tid):
    pat=re.compile(r'\.\w\('+tid+r'\)')
    return [mid for mid,(c,t) in mods.items() if mid!=tid and pat.search(t)]
for tid in targets[:3]:
    print("\nchain for", tid)
    seen={tid}; frontier=[tid]
    for depth in range(10):
        nxt=[]
        for f in frontier:
            for i in importers(f):
                if i not in seen: seen.add(i); nxt.append(i); print("  "*depth, hint(i), "imports", f)
        frontier=nxt
        if not frontier: break
