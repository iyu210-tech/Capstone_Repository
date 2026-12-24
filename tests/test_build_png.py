"""The preview images in docs/og/ are whole PNG files of the size links ask for.

build_site.py no longer draws them; they are plain files now.
"""

import struct
import zlib

import pytest

from build_fixtures import REPO

SIGNATURE = b"\x89PNG\r\n\x1a\n"
IMAGES = sorted((REPO / "docs" / "og").glob("*.png"))


def chunks(data):
    pos, out = 8, []
    while pos < len(data):
        n = struct.unpack(">I", data[pos:pos + 4])[0]
        tag, body = data[pos + 4:pos + 8], data[pos + 8:pos + 8 + n]
        crc = struct.unpack(">I", data[pos + 8 + n:pos + 12 + n])[0]
        assert crc == zlib.crc32(tag + body) & 0xFFFFFFFF, tag
        out.append((tag, body))
        pos += 12 + n
    return out


def test_there_are_previews():
    assert IMAGES


@pytest.mark.parametrize("path", IMAGES, ids=lambda p: p.name)
def test_committed_previews_are_1200_by_630(path):
    data = path.read_bytes()
    assert data.startswith(SIGNATURE)
    parts = chunks(data)
    assert parts[0][0] == b"IHDR" and parts[-1][0] == b"IEND"
    assert struct.unpack(">II", parts[0][1][:8]) == (1200, 630)
