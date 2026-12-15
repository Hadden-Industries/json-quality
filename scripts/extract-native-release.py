# SPDX-License-Identifier: AGPL-3.0-only
"""Verify the native subset of a released npm archive against checkout-owned pins."""
import gzip
import hashlib
import io
import json
import sys
import tarfile
from pathlib import Path


def extract(pins):
    request = json.loads(pins.read_bytes())
    prefix = "package/native/prebuilt/"
    expected = {
        prefix + platform + "/" + member: digest
        for platform, members in request["files"].items()
        for member, digest in members.items()
    }
    # Include space for tar headers and padding above the 20 MB package bound.
    # Bound decompression before tarfile interprets any extended headers.
    limit = request["maximumUnpackedBytes"]
    tar_limit = limit + 5_000_000
    with gzip.GzipFile(fileobj=sys.stdin.buffer, mode="rb") as stream:
        raw = stream.read(tar_limit + 1)
    if len(raw) > tar_limit:
        raise ValueError("Released package exceeds the tar expansion bound")
    seen = set()
    selected = {}
    total = 0
    manifest = None
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:") as archive:
        for entry in archive:
            name = entry.name
            total += entry.size
            if (
                entry.type not in (tarfile.REGTYPE, tarfile.AREGTYPE)
                or entry.issparse()
                or entry.size < 0
                or total > limit
                or len(seen) >= 4096
                or name.casefold() in seen
                or not name.startswith("package/")
                or len(name) > 520
                or "\\" in name
                or ":" in name
                or any(ord(char) < 32 for char in name)
                or any(
                    part in ("", ".", "..") or part.endswith((" ", "."))
                    for part in name.split("/")
                )
            ):
                raise ValueError("Invalid released package member")
            seen.add(name.casefold())
            if name == "package/package.json":
                manifest = json.loads(archive.extractfile(entry).read())
                if (
                    manifest["name"] != request["packageName"]
                    or manifest["version"] != request["version"]
                ):
                    raise ValueError("Released package identity differs")
            if not name.casefold().startswith(prefix):
                continue
            if name not in expected:
                raise ValueError("Unexpected released native member")
            data = archive.extractfile(entry).read()
            if hashlib.sha256(data).hexdigest() != expected[name]:
                raise ValueError("Released native member differs from the original build")
            host = name == prefix + "linux-x64/json-quality-native"
            if host and not entry.mode & 0o111:
                raise ValueError("Released Linux host is not executable")
            selected[name] = (data, 0o755 if host else 0o644)
    if manifest is None or selected.keys() != expected.keys():
        raise ValueError("Incomplete released package")
    # Never ask tarfile to create paths, restore ownership or apply archive modes.
    for name, (data, mode) in selected.items():
        path = pins.parent / name.removeprefix(prefix)
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("xb") as output:
            output.write(data)
        path.chmod(mode)


if __name__ == "__main__":
    extract(Path(sys.argv[1]))
