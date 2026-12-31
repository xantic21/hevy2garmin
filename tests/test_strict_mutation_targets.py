"""The check of the negative controls names a control whose file has moved."""

import importlib.util
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "tools" / "maintenance" / "strict_mutations.py"


def test_a_moved_target_file_names_the_control(monkeypatch):
    spec = importlib.util.spec_from_file_location("strict_mutations", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "M", [("X1 moved", "no/such/file.ts", "a", "b", None)])
    assert module.missing_targets() == ["X1 moved: no/such/file.ts (no such file)"]
