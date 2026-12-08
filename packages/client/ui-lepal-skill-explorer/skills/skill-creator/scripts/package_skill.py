#!/usr/bin/env python3
"""Package a skill directory as a zip that LePal Skill Explorer can import.

Adapted from Anthropic's skills/skill-creator (Apache-2.0). See ../NOTICE.
The archive root contains the skill directory, matching the Import tab contract.
"""

from __future__ import annotations

import fnmatch
import re
import sys
import zipfile
from pathlib import Path

EXCLUDE_DIRS = {"__pycache__", "node_modules"}
EXCLUDE_GLOBS = {"*.pyc"}
EXCLUDE_FILES = {".DS_Store"}


def validate_skill(skill_path: Path) -> tuple[bool, str]:
    """Validate the frontmatter and name without requiring PyYAML."""
    skill_md = skill_path / "SKILL.md"
    if not skill_md.is_file():
        return False, "SKILL.md not found"
    content = skill_md.read_text(encoding="utf-8")
    if not content.startswith("---"):
        return False, "No YAML frontmatter found"
    match = re.match(r"^---\r?\n(.*?)\r?\n---", content, re.DOTALL)
    if match is None:
        return False, "Invalid frontmatter format"
    frontmatter = match.group(1)
    name = None
    description = None
    for line in frontmatter.splitlines():
        if line.startswith("name:"):
            name = line[len("name:"):].strip().strip('"').strip("'")
        elif line.startswith("description:"):
            description = line[len("description:"):].strip().strip('"').strip("'")
    if not name:
        return False, "Missing 'name' in frontmatter"
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", name) or len(name) > 64:
        return False, "Name must be kebab-case and at most 64 characters"
    if not description:
        return False, "Missing 'description' in frontmatter"
    if "<" in description or ">" in description:
        return False, "Description cannot contain angle brackets"
    if len(description) > 1024:
        return False, "Description must be at most 1024 characters"
    return True, "Skill is valid!"


def should_exclude(relative_path: Path) -> bool:
    """Skip build residue and the optional eval workspace."""
    parts = relative_path.parts
    if any(part in EXCLUDE_DIRS for part in parts):
        return True
    if len(parts) > 1 and parts[1] == "evals":
        return True
    return relative_path.name in EXCLUDE_FILES or any(
        fnmatch.fnmatch(relative_path.name, pattern) for pattern in EXCLUDE_GLOBS
    )


def package_skill(skill_path: Path, output_dir: Path | None = None) -> Path | None:
    """Validate and package one skill directory as `<name>.zip`."""
    skill_path = skill_path.resolve()
    if not skill_path.is_dir():
        print(f"Error: skill directory not found: {skill_path}", file=sys.stderr)
        return None
    valid, message = validate_skill(skill_path)
    if not valid:
        print(f"Validation failed: {message}", file=sys.stderr)
        return None
    print(f"Valid: {message}")

    output_path = (output_dir or Path.cwd()).resolve()
    output_path.mkdir(parents=True, exist_ok=True)
    archive = output_path / f"{skill_path.name}.zip"
    try:
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zip_file:
            for file_path in sorted(skill_path.rglob("*")):
                if not file_path.is_file():
                    continue
                relative = file_path.relative_to(skill_path.parent)
                if should_exclude(relative):
                    continue
                zip_file.write(file_path, relative)
                print(f"Added: {relative}")
    except OSError as error:
        print(f"Error creating zip: {error}", file=sys.stderr)
        return None
    print(f"Packaged: {archive}")
    return archive


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python scripts/package_skill.py <skill-directory> [output-directory]", file=sys.stderr)
        return 2
    archive = package_skill(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None)
    return 0 if archive is not None else 1


if __name__ == "__main__":
    raise SystemExit(main())
