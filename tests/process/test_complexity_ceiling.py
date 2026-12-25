"""Proves that Ruff enforces the complexity ceiling, by linting generated functions through pyproject.toml."""

import json
import shutil
import subprocess
import sys
from pathlib import Path

import tomllib

ROOT = Path(__file__).resolve().parents[2]
CONFIG = ROOT / "pyproject.toml"
CEILING = tomllib.loads(CONFIG.read_text(encoding="utf-8"))["tool"]["ruff"]["lint"]["mccabe"]["max-complexity"]
RUFF = [shutil.which("ruff")] if shutil.which("ruff") else [sys.executable, "-m", "ruff"]


def _fn(branches: int) -> str:
    body = "".join(f"    if x == {i}:\n        return {i}\n" for i in range(branches))
    return f"def f(x):\n{body}    return -1\n"


def _run(*args: str, code: str = "") -> subprocess.CompletedProcess:
    version = subprocess.run([*RUFF, "--version"], capture_output=True, text=True, check=False)
    assert version.returncode == 0, f"ruff is not installed or not runnable: {version.stderr.strip()}"
    out = subprocess.run([*RUFF, *args], input=code, capture_output=True, text=True, cwd=ROOT, check=False)
    # Exit 0 is clean, 1 is findings, 2 is a ruff error. Without this check a ruff that never ran
    # returns nothing, and the "passes" test would pass for the wrong reason.
    assert out.returncode in (0, 1), f"ruff failed (exit {out.returncode}): {out.stderr.strip()}"
    return out


def _lint_command() -> list[str]:
    # The command people run, so that a weaker flag in package.json fails a test here.
    program, *args = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["scripts"]["lint:py"].split()
    assert program == "ruff"
    return args


def _c901(code: str) -> list[str]:
    # The project's own rule selection (no --select), so dropping C901 from pyproject.toml fails a test below.
    out = _run(*_lint_command(), "--config", str(CONFIG), "--output-format", "concise", "--stdin-filename", "scripts/probe.py", "-", code=code)
    return [line for line in out.stdout.splitlines() if "C901" in line]


def test_function_at_ceiling_passes():
    assert _c901(_fn(CEILING - 1)) == []


def test_one_branch_over_ceiling_fails():
    assert len(_c901(_fn(CEILING))) == 1


def test_a_noqa_comment_does_not_hide_a_function():
    assert len(_c901(_fn(CEILING).replace("def f(x):", "def f(x):  # noqa: C901"))) == 1
    assert len(_c901("# ruff: noqa\n" + _fn(CEILING))) == 1


def test_ceiling_is_at_most_10():
    assert CEILING <= 10, "raising the ceiling needs the owner's written approval"


def test_the_python_scripts_are_linted_and_under_the_ceiling():
    files = _run("check", "--show-files").stdout.splitlines()
    assert sum("/scripts/" in f for f in files) >= 20, "ruff does not see scripts/*.py"
    # Without pyproject.toml, so that an exclusion or a per-file ignore added there cannot hide a function.
    out = _run("check", "--isolated", "--ignore-noqa", "--no-respect-gitignore", "--select", "C901",
               "--config", "lint.mccabe.max-complexity=10", "--output-format", "concise", "scripts", "tests", "audit_harness")
    assert [line for line in out.stdout.splitlines() if "C901" in line] == []
