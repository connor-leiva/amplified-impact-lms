#!/usr/bin/env python3
"""
build.py: packages each course skill in this folder into the one zip a learner uploads.

    python skills/_course/build.py            write downloads/<name>.zip for every skill here
    python skills/_course/build.py --check    exit 1 when a committed zip and its source differ

The zip holds one folder, <name>/, with SKILL.md at its top beside scripts/, references/, assets/
and tests/. sample-run/ (the kept sample output) is never shipped. Standard library only.
"""
import os
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(HERE, "downloads")
SKIP_TOP = {"sample-run"}
JUNK = {"__pycache__", ".DS_Store", "Thumbs.db"}


def skills():
    return sorted(d for d in os.listdir(HERE) if os.path.isfile(os.path.join(HERE, d, "SKILL.md")))


def files(name):
    root = os.path.join(HERE, name)
    out = {}
    for base, dirs, names in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in JUNK and not (base == root and d in SKIP_TOP))
        for n in sorted(names):
            if n in JUNK or n.endswith(".pyc"):
                continue
            path = os.path.join(base, n)
            with open(path, "rb") as f:
                out[name + "/" + os.path.relpath(path, root).replace(os.sep, "/")] = f.read()
    return out


def main():
    check = "--check" in sys.argv
    bad = 0
    for name in skills():
        want = files(name)
        target = os.path.join(DIST, name + ".zip")
        if check:
            if not os.path.exists(target):
                print("MISSING %s" % target)
                bad += 1
                continue
            with zipfile.ZipFile(target) as z:
                have = {i.filename: z.read(i.filename) for i in z.infolist()}
            if have != want:
                diff = sorted(k for k in set(have) | set(want) if have.get(k) != want.get(k))
                print("STALE %s: %s. Run python skills/_course/build.py and commit the zip." % (name, ", ".join(diff[:8])))
                bad += 1
            else:
                print("OK %s.zip matches its source (%d files)." % (name, len(want)))
            continue
        if not os.path.isdir(DIST):
            os.makedirs(DIST)
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            for path in sorted(want):
                info = zipfile.ZipInfo(path, date_time=(2026, 12, 10, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                z.writestr(info, want[path])
        print("Wrote %s (%d files, %d KB)" % (target, len(want), os.path.getsize(target) // 1024))
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
