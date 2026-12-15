# SPDX-License-Identifier: AGPL-3.0-only
"""Stage one build for testing or adopt an authenticated pair from native-origins.js.

The producer invokes this explicitly; consumer installation never runs it.
All writers take the same nonblocking checkout lock before touching either tree.
Updates are fail-closed while individual files are copied, with component.json
published last. An interrupted update can be repeated with --replace after the
same bounded input verification. No unknown members are removed or overwritten.
"""

import argparse
import hashlib
import json
import os
import re
import shutil
import stat
import sys
import tempfile
import time
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path

sys.dont_write_bytecode = True
import build


def regular(path):
    info = path.lstat()
    if (
        not stat.S_ISREG(info.st_mode)
        or info.st_nlink != 1
        or getattr(info, "st_file_attributes", 0) & 1024
    ):
        raise ValueError(
            "Expected one regular unredirected package asset: " + str(path)
        )
    return info


def directory(path):
    if path.exists():
        info = path.lstat()
        if (
            not stat.S_ISDIR(info.st_mode)
            or getattr(info, "st_file_attributes", 0) & 1024
        ):
            raise ValueError("Redirected package asset directory")
    else:
        path.mkdir()


def notice_members(platform):
    """Derive the closed notice roster for the pinned archives from build.POLICY.

    The producer selects archive members before collect_notices runs. These
    pins emit only root notices, plus the generated SQLite dedication. The
    headers' nested LICENSE selector emits nothing; nodeLicense supplies it
    separately. A new nested notice requires reviewing that dependency pin.
    """
    expected = {"sqlite-dedication.txt": None}
    for name, spec in build.POLICY["sources"].items():
        if spec.get("platform", platform) != platform:
            continue
        single = spec["format"] == "file"
        selected = [spec["filename"]] if single else spec["include"]
        for path in selected:
            if "/" not in path and re.match(
                r"(?i)^(licen[sc]e|copying|copyright|notice|authors)([.\-_]|$)",
                path,
            ):
                expected[name + "/" + path] = spec["sha256"] if single else None
    return expected


def inspect(artifacts):
    """Validate the entire input before consulting or modifying the destination."""
    source = artifacts.resolve(strict=True)
    if source != artifacts.absolute() or not source.is_dir():
        raise ValueError(
            "Supply an exact absolute unredirected producer artifact directory"
        )
    for name in ("component.json", "build-evidence.json"):
        if regular(source / name).st_size > 134217728:
            raise ValueError("Oversized component metadata")
    manifest = json.loads((source / "component.json").read_text(encoding="utf-8"))
    evidence = json.loads((source / "build-evidence.json").read_text(encoding="utf-8"))
    inputs = build.input_identities()
    expected = hashlib.sha256(
        json.dumps(inputs, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    if (
        manifest["cohort"] != build.COHORT
        or manifest["sourceInputsSha256"] != expected
        or evidence["sourceInputsSha256"] != expected
        or evidence["sourceInputs"] != inputs
    ):
        raise ValueError(
            "Producer component does not match the current native/control inputs"
        )
    platform = manifest["platform"]
    if platform not in ("win32-x64", "linux-x64") or evidence["platform"] != platform:
        raise ValueError("Unsupported component platform")
    if set(manifest["artifacts"]) != set(build.component_names(platform)):
        raise ValueError("Expected the engine, addon and standalone host")
    members = {}
    total = 0
    for path in sorted(source.rglob("*")):
        if path.is_dir():
            directory(path)
            continue
        info = regular(path)
        total += info.st_size
        if len(members) >= 128 or info.st_size > 134217728 or total > 268435456:
            raise ValueError(
                "Producer asset group exceeds its finite package capability"
            )
        name = path.relative_to(source).as_posix()
        digest = build.digest(path)
        if (
            name != "build-evidence.json"
            and evidence["artifactFiles"].get(name) != digest
        ):
            raise ValueError("Producer artifact drift: " + name)
        members[name] = (path, digest)
    if set(members) != set(evidence["artifactFiles"]) | {"build-evidence.json"}:
        raise ValueError("Incomplete producer artifact census")
    notices = json.loads((source / "notice-inventory.json").read_text(encoding="utf-8"))
    expected_notices = notice_members(platform)
    if notices["schemaVersion"] != 1 or sorted(
        notice["path"] for notice in notices["originalFiles"]
    ) != sorted(expected_notices):
        raise ValueError("Unexpected producer notice inventory")
    expected_members = {
        "component.json", "build-evidence.json", "notice-inventory.json",
        "THIRD-PARTY-NOTICES.txt", *manifest["artifacts"],
        *("notices/" + path for path in expected_notices),
    }
    if set(members) != expected_members:
        raise ValueError("Unexpected producer member")
    for notice in notices["originalFiles"]:
        path, digest = members["notices/" + notice["path"]]
        pinned = expected_notices[notice["path"]]
        if (
            digest != notice["sha256"]
            or (pinned is not None and digest != pinned)
            or not regular(path).st_size == notice["bytes"] <= 1048576
        ):
            raise ValueError("Original notice identity differs")
    # Windows loses POSIX execute bits on extraction. The ZIP reader checks
    # the original mode there and the Linux packer verifies it again.
    if platform == "linux-x64" and sys.platform != "win32":
        if not regular(source / "json-quality-native").st_mode & 0o111:
            raise ValueError("Linux host is not executable")
    for name, identity in manifest["artifacts"].items():
        if (
            members[name][1] != identity["sha256"]
            or regular(source / name).st_size != identity["bytes"]
        ):
            raise ValueError("Manifest binary identity differs")
    return platform, members, expected, total


def prepare(platform, members, replace):
    """Refuse foreign destination members before starting either copy."""
    parent = build.ROOT / "prebuilt"
    directory(parent)
    destination = parent / platform
    if destination.exists() and not replace:
        raise ValueError("Component already exists; use explicit --replace")
    directory(destination)
    for path in destination.rglob("*"):
        if path.is_dir():
            directory(path)
        elif path.relative_to(destination).as_posix() not in members:
            raise ValueError(
                "Unknown existing package asset; preserved without modification"
            )
    # Check the actual target names too. A directory can occupy a file slot,
    # including via a different spelling on a case-insensitive filesystem.
    for name in members:
        target = destination / name
        if target.exists() or target.is_symlink():
            regular(target)
    return destination


def publish(destination, members, manifests, *, check_expiry=None):
    """Write payloads before manifests. Only a provider-backed pair has a deadline."""
    order = sorted(name for name in members if (name == "component.json") == manifests)
    for name in order:
        original, digest = members[name]
        target = destination / name
        for ancestor in reversed(target.parents):
            if ancestor == destination or ancestor.is_relative_to(destination):
                directory(ancestor)
        if target.exists():
            regular(target)
        regular(original)
        if build.digest(original) != digest:
            raise ValueError("Producer source changed during staging")
        if check_expiry is not None:
            check_expiry()
        shutil.copyfile(original, target)
        target.chmod(stat.S_IMODE(regular(original).st_mode))
        if build.digest(target) != digest:
            raise ValueError("Package asset readback mismatch")


@contextmanager
def staging_lock():
    """Use a stable file that neither staging mode replaces, with no lockfile to retire."""
    # Closing the descriptor releases the lock, including on process termination.
    # The marker is a resumable request, not proof that its writer has stopped.
    with (build.ROOT / "stage.py").open("rb") as owner:
        try:
            if os.name == "nt":
                import msvcrt

                # Windows byte-range locks are mandatory. Lock beyond EOF so a
                # contender can still load this script and report the conflict.
                owner.seek(1 << 30)
                msvcrt.locking(owner.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(owner.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as error:
            raise RuntimeError("Cannot obtain exclusive native staging lock") from error
        yield


def publish_marker(pending, marker):
    """Atomically rename without clobbering another marker or creating a second link."""
    if os.name == "nt":
        pending.rename(marker)
        return
    # POSIX rename can overwrite the destination. The supported Linux glibc
    # hosts expose renameat2, which Python's os.rename cannot request directly.
    # Fail closed if the library or filesystem lacks no-replace semantics.
    import ctypes

    rename = ctypes.CDLL(None, use_errno=True).renameat2
    rename.argtypes = [
        ctypes.c_int,
        ctypes.c_char_p,
        ctypes.c_int,
        ctypes.c_char_p,
        ctypes.c_uint,
    ]
    rename.restype = ctypes.c_int
    at_fdcwd, rename_noreplace = -100, 1
    if rename(
        at_fdcwd, os.fsencode(pending), at_fdcwd, os.fsencode(marker), rename_noreplace
    ):
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error), marker)


def begin_pair(marker, origins):
    """Resume the same pair or publish a complete marker without replacing a rival."""
    if marker.exists() or marker.is_symlink():
        regular(marker)
        if json.loads(marker.read_text(encoding="utf-8")) != origins:
            raise ValueError("Preserved a different incomplete native update")
        return
    data = (json.dumps(origins, indent=2) + "\n").encode("utf-8")
    # Serialize beside the target so publication stays on one filesystem.
    # The private directory owns cleanup even on a short write or interrupt.
    with tempfile.TemporaryDirectory(dir=marker.parent, prefix=".native-pair-") as work:
        pending = Path(work) / marker.name
        with pending.open("xb") as output:
            if output.write(data) != len(data):
                raise OSError("Incomplete native marker write")
            output.flush()
            os.fsync(output.fileno())
        if pending.read_bytes() != data:
            raise ValueError("Native marker readback mismatch")
        publish_marker(pending, marker)
    regular(marker)


def pair_expiry_guard(platforms):
    """Bind the first selected upload expiry to both wall time and elapsed time."""
    # Sample elapsed time first so clock sampling cannot extend the window.
    # A clock rollback must not revive a pair already expired during copying.
    started = time.monotonic_ns()
    observed = time.time_ns()
    epoch = datetime(1970, 1, 1, tzinfo=UTC)
    deadlines = []
    for platform, origin in platforms.items():
        try:
            expiry = datetime.fromisoformat(origin["expiresAt"])
            delta = expiry - epoch  # Reject timestamps without a timezone.
        except (KeyError, TypeError, ValueError) as error:
            raise ValueError(f"{platform} native artifact expiry is invalid") from error
        deadlines.append(((delta // timedelta(microseconds=1)) * 1000, platform))
    expires, platform = min(deadlines)
    cutoff = started + (expires - observed)

    def require_live():
        if time.time_ns() >= expires or time.monotonic_ns() >= cutoff:
            raise ValueError(f"{platform} native artifact expired before adoption")

    return require_live


def stage_pair(request, replace, *, restore=False):
    """The reviewed Node adapter authenticates origins. Bind the last copy to its hashes."""
    if not restore and not replace:
        raise ValueError("Pair adoption requires explicit --replace")
    with staging_lock():
        _adopt_locked_pair(request, restore=restore, replace=replace)


def _adopt_locked_pair(request, *, restore, replace):
    """Keep the lock through preflight, both readbacks and any origin update."""
    origins = request["origins"]
    platforms = ("win32-x64", "linux-x64")
    if origins["schemaVersion"] != 2 or set(origins["platforms"]) != set(platforms):
        raise ValueError("Expected exactly two original components")
    target = build.ROOT / "production-origins.json"
    marker = build.ROOT / "production-origins.incomplete.json"
    if restore:
        # A published archive outlives Actions retention. Restore may only
        # reproduce the exact pair already pinned by this checkout.
        def guard():
            regular(target)
            if json.loads(target.read_bytes()) != origins:
                raise ValueError("Native restoration pins changed")
            if marker.exists() or marker.is_symlink():
                raise ValueError("Incomplete native adoption")
    else:
        guard = pair_expiry_guard(origins["platforms"])
    guard()
    verified = {}
    for platform in platforms:
        actual, members, _, _ = inspect(Path(request["sources"][platform]))
        hashes = {name: digest for name, (_, digest) in members.items()}
        if actual != platform or hashes != origins["platforms"][platform]["files"]:
            raise ValueError("Original production inventory changed")
        verified[platform] = members
    trees = {
        platform: (prepare(platform, members, replace=replace), members)
        for platform, members in verified.items()
    }
    if target.exists() or target.is_symlink():
        regular(target)
    guard()
    if not restore:
        begin_pair(marker, origins)
    for manifests in (False, True):
        for destination, members in trees.values():
            publish(destination, members, manifests, check_expiry=guard)
    for platform, (destination, _) in trees.items():
        actual, members, _, _ = inspect(destination)
        hashes = {name: digest for name, (_, digest) in members.items()}
        if actual != platform or hashes != origins["platforms"][platform]["files"]:
            raise ValueError("Incomplete staged pair")
    if restore:
        guard()
        return
    regular(marker)
    if json.loads(marker.read_text(encoding="utf-8")) != origins:
        raise ValueError("Pending native origins changed")
    guard()
    marker.replace(target)
    print(json.dumps({"state": "staged", "platforms": platforms}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--artifacts", type=Path)
    source.add_argument("--pair", type=Path)
    source.add_argument("--restore-pair", type=Path)
    parser.add_argument("--replace", action="store_true")
    parser.add_argument("--verify-only", action="store_true")
    args = parser.parse_args()
    if args.pair or args.restore_pair:
        if args.verify_only:
            parser.error("--pair is an explicit adoption operation")
        return stage_pair(
            json.loads((args.pair or args.restore_pair).read_bytes()),
            args.replace,
            restore=args.restore_pair is not None,
        )
    platform, members, expected, total = inspect(args.artifacts)
    if args.verify_only:
        print(json.dumps({name: digest for name, (_, digest) in members.items()}))
        return
    with staging_lock():
        destination = prepare(platform, members, args.replace)
        for manifests in (False, True):
            publish(destination, members, manifests)
    print(
        json.dumps(
            {
                "state": "staged",
                "destination": str(destination),
                "platform": platform,
                "sourceInputsSha256": expected,
                "files": len(members),
                "bytes": total,
                "qualification": "Pending installed, final review and rights qualification",
            }
        )
    )


if __name__ == "__main__":
    main()
