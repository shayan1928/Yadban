"""Build the two unsigned extensions and a source archive using only Python 3."""

import argparse
from copy import deepcopy
from hashlib import sha256
from html.parser import HTMLParser
import io
import json
from pathlib import Path, PurePosixPath
import re
from zipfile import ZIP_STORED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / "extension"
BACKGROUND = ["timing.js", "files.js", "ledger.js", "background.js"]
HOSTS = ["http://*/*", "https://*/*"]
RUNTIME = {".html", ".css", ".js", ".png", ".svg", ".woff2", ".txt", ".md"}
SOURCE = RUNTIME | {".mjs", ".py", ".yml", ".yaml", ".jpg", ".webp"}
TEXT = SOURCE - {".png", ".jpg", ".webp", ".woff2"}


def read(path):
    data = path.read_bytes()
    if path.suffix in TEXT or path.name in ("manifest.json", ".gitignore", ".gitattributes"):
        data = data.replace(b"\r\n", b"\n")
    return data


def tree(directory, suffixes):
    """Only include project files, skipping local working copies and private data."""
    if directory.is_symlink():
        raise ValueError(f"Unexpected symbolic link: {directory}")
    for path in directory.rglob("*"):
        rel = path.relative_to(directory)
        if any(part.startswith(".") or part in ("node_modules", "__pycache__", "dist")
               for part in rel.parts):
            continue
        if path.is_symlink() or not path.resolve().is_relative_to(directory):
            raise ValueError(f"Unexpected link: {rel}")
        if path.is_file() and (path.suffix in suffixes or path.name in ("LICENSE", "OFL")):
            yield rel.as_posix(), read(path)


def firefox_manifest(chrome):
    manifest = deepcopy(chrome)
    del manifest["minimum_chrome_version"]
    manifest["background"] = {"scripts": BACKGROUND}
    manifest["options_ui"] = {"page": manifest.pop("options_page"), "open_in_tab": True}
    manifest["browser_specific_settings"] = {
        "gecko": {
            "id": "{8b506068-8312-4f20-b367-29447a22b4f9}",
            "strict_min_version": "142.0",
            "data_collection_permissions": {"required": ["none"]},
        },
        "gecko_android": {"strict_min_version": "142.0"},
    }
    return (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode()


class PageCheck(HTMLParser):
    def __init__(self, page, files):
        super().__init__()
        self.page, self.files = page, files

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == "script" and not attributes.get("src"):
            raise ValueError(f"{self.page} contains an inline script")
        if tag in ("link", "script", "img"):
            resource = attributes.get("href" if tag == "link" else "src")
            if resource and not (tag == "img" and resource.startswith("data:image/")):
                name = str(PurePosixPath(resource.lstrip("/")))
                if name not in self.files:
                    raise ValueError(f"{self.page} references missing or external resource {name}")


def verify(files):
    manifest = json.loads(files["manifest.json"])
    if (manifest["manifest_version"] != 3 or manifest["incognito"] != "not_allowed"
            or manifest.get("host_permissions") or manifest.get("content_scripts")
            or manifest["optional_host_permissions"] != HOSTS
            or manifest["optional_permissions"] != ["downloads"]
            or set(manifest["permissions"]) != {"storage", "alarms", "tabs", "idle", "scripting"}
            or "connect-src 'none'" not in manifest["content_security_policy"]["extension_pages"]):
        raise ValueError("Review the extension's permissions and content security policy")
    if not re.fullmatch(r"[0-9]+(?:\.[0-9]+){1,3}", manifest["version"]):
        raise ValueError("Invalid release version")
    if len(manifest["description"]) > 132:
        raise ValueError("Chrome limits the description to 132 characters")
    background = manifest["background"]
    if "scripts" in background:
        if background["scripts"] != BACKGROUND:
            raise ValueError("Unexpected background load order")
        options_page = manifest["options_ui"]["page"]
    else:
        if background["service_worker"] != BACKGROUND[-1]:
            raise ValueError("Unexpected service worker entry point")
        options_page = manifest["options_page"]
    for name in BACKGROUND + ["chooser.js", options_page, manifest["action"]["default_popup"]]:
        if not files.get(name):
            raise ValueError(f"Missing or empty file: {name}")
    for icons in (manifest["icons"], manifest["action"]["default_icon"]):
        for size, name in icons.items():
            icon = files[name]
            if icon[:8] != b"\x89PNG\r\n\x1a\n" or icon[16:24] != int(size).to_bytes(4, "big") * 2:
                raise ValueError(f"Expected a {size} x {size} PNG icon at {name}")
    for name, data in files.items():
        if name.endswith(".html"):
            parser = PageCheck(name, files)
            parser.feed(data.decode())
            parser.close()
    return manifest


def archive(files):
    # Stored entries remove zlib-version differences between development and CI.
    buffer = io.BytesIO()
    with ZipFile(buffer, "w", ZIP_STORED) as output:
        for name in sorted(files):
            entry = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            output.writestr(entry, files[name])
    with ZipFile(buffer) as check:
        if check.testzip() or set(check.namelist()) != set(files):
            raise ValueError("Archive integrity check failed")
    return buffer.getvalue()


def packages():
    chrome = dict(tree(EXT, RUNTIME))
    chrome["manifest.json"] = read(EXT / "manifest.json")
    manifest = verify(chrome)
    firefox = {**chrome, "manifest.json": firefox_manifest(manifest)}
    verify(firefox)
    source = {f"extension/{name}": data for name, data in chrome.items()}
    for folder in ("docs", "tests", "scripts", ".github"):
        for name, data in tree(ROOT / folder, SOURCE):
            source[f"{folder}/{name}"] = data
    for path in ROOT.iterdir():
        if path.is_file() and not path.is_symlink() and (
                path.suffix == ".md" or path.name in (".gitattributes", ".gitignore", "LICENSE")):
            source[path.name] = read(path)
    prefix = "Yadban-" + manifest["version"]
    return {
        f"{prefix}-chrome.zip": archive(chrome),
        f"{prefix}-firefox.zip": archive(firefox),
        f"{prefix}-source.zip": archive({"Yadban/" + name: data for name, data in source.items()}),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "dist", help="Output folder")
    out = parser.parse_args().out.resolve()
    artifacts = packages()
    out.mkdir(parents=True, exist_ok=True)
    checksums = []
    for name, data in artifacts.items():
        (out / name).write_bytes(data)
        checksums.append(f"{sha256(data).hexdigest()}  {name}\n")
    (out / "SHA256SUMS.txt").write_bytes("".join(checksums).encode("ascii"))
    print("".join(checksums), end="")


if __name__ == "__main__":
    main()
