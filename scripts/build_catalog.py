#!/usr/bin/env python3
"""솔개의 공방 소개페이지 원본 데이터 생성 및 점검 스크립트.

사용 예:
  python scripts/build_catalog.py
  python scripts/build_catalog.py --check --check-links
  python scripts/build_catalog.py --sync-source
"""

from __future__ import annotations

import argparse
import datetime
import json
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT / "catalog_config.json"

HEADER_RE = re.compile(r"^■\s*(.+?)\s*\[(.+?)\]\s*$")
UPDATED_RE = re.compile(
    r"^최종\s*갱신\s*:\s*([0-9]{4}\.[0-9]{2}\.[0-9]{2})(?:\s*\(([^)]+)\))?\s*$"
)
META_VERSION_RE = re.compile(
    r'<meta\s+[^>]*name=["\']app-version["\'][^>]*content=["\']([^"\']+)["\']',
    re.IGNORECASE,
)
META_VERSION_ALT_RE = re.compile(
    r'<meta\s+[^>]*content=["\']([^"\']+)["\'][^>]*name=["\']app-version["\']',
    re.IGNORECASE,
)


def read_text_auto(path: Path) -> str:
    raw = path.read_bytes()
    for enc in ("utf-8-sig", "utf-8", "cp949", "euc-kr"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    raise ValueError(f"인코딩을 판별할 수 없습니다: {path}")


def parse_source_text(text: str) -> dict:
    lines = text.splitlines()
    title = ""
    intro: list[str] = []
    programs: list[dict] = []
    current: dict | None = None

    for raw_line in lines:
        stripped = raw_line.strip()
        if not stripped:
            continue

        if not title and current is None:
            title = stripped
            continue

        header_match = HEADER_RE.match(stripped)
        if header_match:
            if current is not None:
                programs.append(current)
            current = {
                "name": header_match.group(1).strip(),
                "type": header_match.group(2).strip(),
                "updatedDate": "",
                "version": "",
                "features": [],
            }
            continue

        if current is None:
            intro.append(stripped)
            continue

        updated_match = UPDATED_RE.match(stripped)
        if updated_match:
            current["updatedDate"] = updated_match.group(1).strip()
            current["version"] = (updated_match.group(2) or "").strip()
            continue

        if stripped.startswith("-"):
            feature = stripped[1:].strip()
            if feature:
                current["features"].append(feature)
        elif current["features"]:
            current["features"][-1] = f"{current['features'][-1]} {stripped}"

    if current is not None:
        programs.append(current)

    return {
        "title": title,
        "intro": intro,
        "programs": programs,
    }


def get_git_commit_date(repo_path: Path) -> str | None:
    if not (repo_path / ".git").exists():
        return None
    try:
        res = subprocess.run(
            ["git", "-C", str(repo_path), "log", "-1", "--format=%cd", "--date=short"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
            timeout=10,
        )
        out = res.stdout.strip()
        if re.match(r"^\d{4}-\d{2}-\d{2}$", out):
            return out.replace("-", ".")
    except Exception:
        return None
    return None


def get_project_version(repo_path: Path, version_source: dict | None, fallback: str) -> str:
    if not version_source or not repo_path.exists():
        return fallback

    vtype = version_source.get("type")
    rel_path = version_source.get("path", "")
    target = repo_path / rel_path
    if not target.exists():
        return fallback

    try:
        content = read_text_auto(target)
    except Exception:
        return fallback

    if vtype == "file":
        val = content.strip().splitlines()[0].strip() if content.strip() else ""
        if not val:
            return fallback
        prefix = version_source.get("prefix", "")
        if prefix and not val.lower().startswith(prefix.lower()):
            return f"{prefix}{val}"
        return val

    if vtype == "html_meta":
        m = META_VERSION_RE.search(content) or META_VERSION_ALT_RE.search(content)
        if m:
            return m.group(1).strip()

    return fallback


def check_text_warnings(parsed: dict, config_map: dict[str, dict]) -> list[str]:
    warnings: list[str] = []
    if not parsed["title"]:
        warnings.append("제목이 비어 있습니다.")
    if not parsed["intro"]:
        warnings.append("상단 안내 문구가 비어 있습니다.")

    all_text = "\n".join(
        [parsed["title"], *parsed["intro"]]
        + [f for p in parsed["programs"] for f in p["features"]]
    )
    typo_hints = [
        ("개인용으로써", "'개인용으로서' (자격/지위 조사) 표기를 권장합니다."),
        ("배포시에는", "'배포 시에는' 띄어쓰기를 권장합니다."),
        ("코드진행", "'코드 진행' 띄어쓰기 통일을 권장합니다."),
        ("음원파일", "'음원 파일' 띄어쓰기를 권장합니다."),
        ("음악영상", "'음악 영상' 띄어쓰기를 권장합니다."),
        ("변환해줍니다", "'변환해 줍니다' 띄어쓰기를 권장합니다."),
    ]
    for pattern, hint in typo_hints:
        if pattern in all_text:
            warnings.append(f"맞춤법/띄어쓰기 참고: '{pattern}' -> {hint}")

    seen_names = set()
    for p in parsed["programs"]:
        name = p["name"]
        seen_names.add(name)
        if name not in config_map:
            warnings.append(f"catalog_config.json에 등록되지 않은 프로그램입니다: {name}")
        if not p["features"]:
            warnings.append(f"설명 항목이 비어 있습니다: {name}")

    for cfg_name in config_map:
        if cfg_name not in seen_names:
            warnings.append(f"본문.txt에 없는 설정 프로그램입니다: {cfg_name}")

    return warnings


def check_links(items: list[dict]) -> list[str]:
    issues: list[str] = []
    for item in items:
        url = item.get("url")
        if not url:
            continue
        req = urllib.request.Request(
            url,
            method="HEAD",
            headers={"User-Agent": "SolgaeAppsCatalogChecker/1.0"},
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                if resp.status >= 400:
                    issues.append(f"{item['name']} 링크 응답 오류: HTTP {resp.status} ({url})")
        except urllib.error.HTTPError as exc:
            if exc.code == 405:
                try:
                    req_get = urllib.request.Request(
                        url, headers={"User-Agent": "SolgaeAppsCatalogChecker/1.0"}
                    )
                    with urllib.request.urlopen(req_get, timeout=10) as resp2:
                        if resp2.status >= 400:
                            issues.append(
                                f"{item['name']} 링크 응답 오류: HTTP {resp2.status} ({url})"
                            )
                except Exception as exc2:
                    issues.append(f"{item['name']} 링크 접속 실패: {exc2} ({url})")
            else:
                issues.append(f"{item['name']} 링크 응답 오류: HTTP {exc.code} ({url})")
        except Exception as exc:
            issues.append(f"{item['name']} 링크 접속 실패: {exc} ({url})")
    return issues


def sync_source_file(source_path: Path, item_map: dict[str, dict]) -> bool:
    original = read_text_auto(source_path).replace("\r\r\n", "\r\n")
    lines = original.splitlines()
    new_lines: list[str] = []
    current_name: str | None = None
    changed = False

    for line in lines:
        stripped = line.strip()
        header_match = HEADER_RE.match(stripped)
        if header_match:
            current_name = header_match.group(1).strip()
            new_lines.append(line)
            continue

        if current_name and UPDATED_RE.match(stripped) and current_name in item_map:
            item = item_map[current_name]
            lead_ws = line[: len(line) - len(line.lstrip(" \t"))]
            replacement = f"{lead_ws}최종 갱신: {item['updatedDisplay']}"
            if replacement != line:
                changed = True
            new_lines.append(replacement)
            continue

        new_lines.append(line)

    if changed:
        with source_path.open("w", encoding="utf-8", newline="\r\n") as fp:
            fp.write("\n".join(new_lines) + "\n")
    return changed


def main() -> int:
    parser = argparse.ArgumentParser(description="솔개의 공방 소개페이지 원본 데이터 생성기")
    parser.add_argument("--check", action="store_true", help="본문 및 메타데이터 점검 결과 출력")
    parser.add_argument("--check-links", action="store_true", help="등록된 외부 URL 접속 확인")
    parser.add_argument(
        "--sync-source",
        action="store_true",
        help="로컬 프로젝트에서 읽은 최신 갱신일/버전을 본문.txt에도 동기화",
    )
    parser.add_argument(
        "--no-write",
        action="store_true",
        help="data/apps.json 및 아이콘 복사 없이 점검만 수행",
    )
    args = parser.parse_args()

    config = json.loads(read_text_auto(CONFIG_PATH))
    source_path = ROOT / config["sourceText"]
    output_path = ROOT / config["outputJson"]
    base_url = config["baseUrl"].rstrip("/") + "/"

    source_text = read_text_auto(source_path)
    parsed = parse_source_text(source_text)
    config_map = {entry["name"]: entry for entry in config["programs"]}

    warnings = check_text_warnings(parsed, config_map)

    built_items: list[dict] = []
    for p in parsed["programs"]:
        name = p["name"]
        cfg = config_map.get(name, {})
        repo_rel = cfg.get("localRepo")
        repo_path = (ROOT / repo_rel).resolve() if repo_rel else Path("__nonexistent__")

        git_date = get_git_commit_date(repo_path)
        updated_date = git_date or p["updatedDate"] or datetime.date.today().strftime("%Y.%m.%d")

        fallback_version = cfg.get("defaultVersion") or p["version"] or ""
        version = get_project_version(repo_path, cfg.get("versionSource"), fallback_version)

        updated_display = f"{updated_date} ({version})" if version else updated_date

        icon_rel = cfg.get("icon", "")
        icon_src_rel = cfg.get("iconSource")
        if not args.no_write and icon_rel and icon_src_rel:
            src_icon = (ROOT / icon_src_rel).resolve()
            dst_icon = ROOT / icon_rel
            if src_icon.exists():
                dst_icon.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src_icon, dst_icon)
            elif not dst_icon.exists():
                warnings.append(f"아이콘 원본을 찾을 수 없습니다: {src_icon}")

        status = cfg.get("status", "active")
        url = cfg.get("url") if status == "active" else None

        built_items.append(
            {
                "id": cfg.get("id", name.lower().replace(" ", "-")),
                "name": name,
                "type": p["type"],
                "status": status,
                "statusLabel": cfg.get("statusLabel"),
                "url": url,
                "icon": icon_rel,
                "updatedDate": updated_date,
                "version": version,
                "updatedDisplay": updated_display,
                "features": p["features"],
            }
        )

    catalog = {
        "schemaVersion": 1,
        "generatedAt": datetime.datetime.now(
            datetime.timezone(datetime.timedelta(hours=9))
        ).isoformat(timespec="seconds"),
        "baseUrl": base_url,
        "title": parsed["title"],
        "intro": parsed["intro"],
        "programs": built_items,
    }

    if args.sync_source and not args.no_write:
        item_map = {item["name"]: item for item in built_items}
        updated_src = sync_source_file(source_path, item_map)
        print(f"본문.txt 갱신일/버전 동기화: {'변경 반영됨' if updated_src else '이미 최신 상태'}")

    if not args.no_write:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(
            json.dumps(catalog, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print(f"원본 데이터 생성 완료: {output_path} ({len(built_items)}개 프로그램)")

    if args.check or warnings:
        if warnings:
            print("\n[점검 안내]")
            for w in warnings:
                print(f" - {w}")
        elif args.check:
            print("\n[점검 안내] 문제 없음")

    link_issues: list[str] = []
    if args.check_links:
        link_issues = check_links(built_items)
        if link_issues:
            print("\n[링크 점검 오류]")
            for issue in link_issues:
                print(f" - {issue}")
        else:
            print("\n[링크 점검] 모든 공개 URL 정상 응답 확인")

    print("\n[반영 요약]")
    for item in built_items:
        status_note = f" ({item['statusLabel']})" if item.get("statusLabel") else ""
        link_note = item["url"] or "링크 없음"
        print(f" - {item['name']} [{item['type']}]{status_note}: {item['updatedDisplay']} | {link_note}")

    return 1 if link_issues else 0


if __name__ == "__main__":
    sys.exit(main())
