# SPDX-License-Identifier: AGPL-3.0-only
"""Stage one build for testing or adopt an authenticated pair from native-origins.js.

The producer invokes this explicitly; consumer installation never runs it.
Updates are fail-closed while individual files are copied, with component.json
published last. An interrupted update can be repeated with --replace after the
same bounded input verification. No unknown members are removed or overwritten.
"""

import argparse
import hashlib
import json
import shutil
import stat
import sys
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
    expected_members = {
        "component.json", "build-evidence.json", "notice-inventory.json",
        "THIRD-PARTY-NOTICES.txt", *manifest["artifacts"],
        *("notices/" + item["path"] for item in notices["originalFiles"]),
    }
    if not notices["originalFiles"] or len(expected_members) != (
        4 + len(manifest["artifacts"]) + len(notices["originalFiles"])
    ):
        raise ValueError("Missing or repeated producer notice")
    if set(members) != expected_members:
        raise ValueError("Unexpected producer member")
    for notice in notices["originalFiles"]:
        path, digest = members["notices/" + notice["path"]]
        if digest != notice["sha256"] or regular(path).st_size != notice["bytes"]:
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
        else:
            regular(path)
    return destination


def publish(destination, members, manifests):
    """Write all payloads before publishing the identifying manifests."""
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
        shutil.copyfile(original, target)
        target.chmod(stat.S_IMODE(regular(original).st_mode))
        if build.digest(target) != digest:
            raise ValueError("Package asset readback mismatch")


def stage_pair(request, replace):
    """The reviewed Node adapter authenticates origins. Bind the last copy to its hashes."""
    if not replace:
        raise ValueError("Pair adoption requires explicit --replace")
    origins = request["origins"]
    platforms = ("win32-x64", "linux-x64")
    if origins["schemaVersion"] != 2 or set(origins["platforms"]) != set(platforms):
        raise ValueError("Expected exactly two original components")
    trees = {}
    for platform in platforms:
        actual, members, _, _ = inspect(Path(request["sources"][platform]))
        hashes = {name: digest for name, (_, digest) in members.items()}
        if actual != platform or hashes != origins["platforms"][platform]["files"]:
            raise ValueError("Original production inventory changed")
        trees[platform] = (prepare(platform, members, replace), members)
    target = build.ROOT / "production-origins.json"
    marker = build.ROOT / "production-origins.incomplete.json"
    if target.exists() or target.is_symlink():
        regular(target)
    if marker.exists():
        regular(marker)
        if json.loads(marker.read_text(encoding="utf-8")) != origins:
            raise ValueError("Preserved a different incomplete native update")
    else:
        with marker.open("x", encoding="utf-8", newline="\n") as output:
            output.write(json.dumps(origins, indent=2) + "\n")
    for manifests in (False, True):
        for destination, members in trees.values():
            publish(destination, members, manifests)
    for platform, (destination, _) in trees.items():
        actual, members, _, _ = inspect(destination)
        hashes = {name: digest for name, (_, digest) in members.items()}
        if actual != platform or hashes != origins["platforms"][platform]["files"]:
            raise ValueError("Incomplete staged pair")
    regular(marker)
    if json.loads(marker.read_text(encoding="utf-8")) != origins:
        raise ValueError("Pending native origins changed")
    marker.replace(target)
    print(json.dumps({"state": "staged", "platforms": platforms}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--artifacts", type=Path)
    source.add_argument("--pair", type=Path)
    parser.add_argument("--replace", action="store_true")
    parser.add_argument("--verify-only", action="store_true")
    args = parser.parse_args()
    if args.pair:
        if args.verify_only:
            parser.error("--pair is an explicit adoption operation")
        return stage_pair(json.loads(args.pair.read_text(encoding="utf-8")), args.replace)
    platform, members, expected, total = inspect(args.artifacts)
    if args.verify_only:
        print(json.dumps({name: digest for name, (_, digest) in members.items()}))
        return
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
