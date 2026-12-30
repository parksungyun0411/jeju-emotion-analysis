"""scripts/run_goal.sh 가 실패한 단계에서 멈추고, 목표에 못 미치면 실패로 끝나는지 확인한다. 학습은 돌리지 않는다."""
import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parents[1] / "scripts" / "run_goal.sh"


@pytest.mark.parametrize("failing, steps, code", [
    ("dual", ["dual"], 1),
    ("koelectra", ["dual", "koelectra"], 1),
    ("ensemble", ["dual", "koelectra", "ensemble"], 1),
    ("verify", ["dual", "koelectra", "ensemble", "verify", "hard-mining", "verify"], 1),
    ("none", ["dual", "koelectra", "ensemble", "verify", "hard-mining", "verify"], 0),
])
def test_run_goal_stops_at_the_failed_step(tmp_path, failing, steps, code):
    (tmp_path / "scripts").mkdir()
    shutil.copy(SCRIPT, tmp_path / "scripts")
    # 부른 단계를 적고, 정한 단계에서만 실패하는 가짜 python3.
    fake = tmp_path / "bin" / "python3"
    fake.parent.mkdir()
    fake.write_text(
        '#!/bin/bash\n'
        'step=verify; [ "$2" = --step ] && step="$3"\n'
        'echo "$step" | tee -a "$CALLS"\n'
        f'[ "$step" != {failing} ]\n'
    )
    fake.chmod(0o755)
    calls = tmp_path / "calls"
    env = {**os.environ, "PATH": f"{fake.parent}:{os.environ['PATH']}", "CALLS": str(calls)}
    done = subprocess.run(["bash", str(tmp_path / "scripts" / "run_goal.sh")], env=env, capture_output=True, text=True)
    assert calls.read_text().split() == steps
    assert done.returncode == code, done.stdout
