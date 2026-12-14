"""Shared parsers for the LePal skill-creator scripts.

Adapted from Anthropic's skills/skill-creator (Apache-2.0). See ../NOTICE.
"""

from pathlib import Path


def parse_skill_md(skill_path: Path) -> tuple[str, str, str]:
    """Return (name, description, full_content) from a SKILL.md file."""
    content = (skill_path / "SKILL.md").read_text(encoding="utf-8")
    lines = content.splitlines()
    if not lines or lines[0].strip() != "---":
        raise ValueError("SKILL.md missing frontmatter (no opening ---)")

    end_idx = None
    for index, line in enumerate(lines[1:], start=1):
        if line.strip() == "---":
            end_idx = index
            break
    if end_idx is None:
        raise ValueError("SKILL.md missing frontmatter (no closing ---)")

    name = ""
    description = ""
    frontmatter = lines[1:end_idx]
    index = 0
    while index < len(frontmatter):
        line = frontmatter[index]
        if line.startswith("name:"):
            name = line[len("name:"):].strip().strip('"').strip("'")
        elif line.startswith("description:"):
            value = line[len("description:"):].strip()
            if value in (">", "|", ">-", "|-"):
                continuation = []
                index += 1
                while index < len(frontmatter) and (
                    frontmatter[index].startswith("  ") or frontmatter[index].startswith("\t")
                ):
                    continuation.append(frontmatter[index].strip())
                    index += 1
                description = " ".join(continuation)
                continue
            description = value.strip('"').strip("'")
        index += 1

    return name, description, content
