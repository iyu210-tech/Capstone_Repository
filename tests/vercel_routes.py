"""Match a URL path against the redirects in vercel.json the way Vercel does.

Vercel compiles each redirect `source` with path-to-regexp 6 in strict,
case-sensitive mode, with "/" as the delimiter. Strict matters: there,
"/t/x/:path*" matches "/t/x" and "/t/x/a" but not "/t/x/" itself. A plain
prefix check says otherwise, which is how the first /t/ redirect (V4-03)
passed here and still served the old pages on Vercel.

This covers the parts of path-to-regexp that vercel.json uses: literal text,
":name" with an optional "*", "+" or "?", and "(regex)" groups.
"""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_PATTERN = r"[^\/]+?"
PREFIXES = "./"


def _tokens(source):
    out, path, i = [], "", 0
    while i < len(source):
        ch = source[i]
        name = pattern = None
        j = i + 1
        if ch == ":":
            m = re.match(r"[A-Za-z0-9_]+", source[j:])
            if not m:
                raise ValueError(f"missing parameter name at {i} in {source!r}")
            name, j = m.group(0), j + m.end()
        elif ch == "(":
            depth = 1
            while depth:
                if j >= len(source):
                    raise ValueError(f"unbalanced pattern in {source!r}")
                depth += {"(": 1, ")": -1}.get(source[j], 0)
                j += 1
            pattern = source[i + 1:j - 1]
        if name is None and pattern is None:
            path += ch
            i += 1
            continue
        prefix = ""
        if path and path[-1] in PREFIXES:
            prefix, path = path[-1], path[:-1]
        if path:
            out.append(path)
            path = ""
        modifier = source[j] if j < len(source) and source[j] in "*+?" else ""
        out.append({"prefix": prefix, "pattern": pattern or DEFAULT_PATTERN, "modifier": modifier})
        i = j + len(modifier)
    if path:
        out.append(path)
    return out


def source_regex(source):
    """The regular expression Vercel builds from a redirect source."""
    route = ""
    for t in _tokens(source):
        if isinstance(t, str):
            route += re.escape(t)
            continue
        prefix, pattern, mod = re.escape(t["prefix"]), t["pattern"], t["modifier"]
        if prefix:
            if mod in ("*", "+"):
                route += f"(?:{prefix}((?:{pattern})(?:{prefix}(?:{pattern}))*)){'?' if mod == '*' else ''}"
            else:
                route += f"(?:{prefix}({pattern})){mod}"
        elif mod in ("*", "+"):
            route += f"((?:{pattern}){mod})"
        else:
            route += f"({pattern}){mod}"
    return re.compile(f"^{route}$")


def redirects():
    cfg = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))
    return cfg.get("redirects", [])


def redirect_for(path):
    """The first vercel.json redirect whose source matches path, or None."""
    for r in redirects():
        if source_regex(r["source"]).match(path):
            return r
    return None
