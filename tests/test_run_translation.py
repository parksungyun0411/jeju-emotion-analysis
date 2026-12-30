"""scripts/run_translation.sh 가 학습에 실패했을 때 예전 보고서로 목표를 판정하지 않는지 확인한다. 학습은 돌리지 않는다."""
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1]
VERIFY = "src/translation/verify_translation.py"


def report(chrf):
    return f"-- Test\n  [전체] n=10  BLEU=50.00  chrF={chrf}\n"


@pytest.mark.parametrize("train_code, new_chrf, code, judged", [
    (1, None, 1, False),   # 학습 실패. 예전 보고서는 목표를 넘긴 값이다.
    (0, None, 1, False),   # 학습은 끝났는데 보고서를 새로 쓰지 않았다.
    (0, "85.00", 0, True),
    (0, "60.00", 1, True),
])
def test_run_translation_judges_only_a_new_report(tmp_path, train_code, new_chrf, code, judged):
    for name in ("scripts/run_translation.sh", VERIFY):
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(ROOT / name, tmp_path / name)
    out = tmp_path / "results_translation" / "translation_report.txt"
    out.parent.mkdir()
    out.write_text(report("90.00"), encoding="utf-8")
    new_report = tmp_path / "new_report.txt"
    if new_chrf:
        new_report.write_text(report(new_chrf), encoding="utf-8")

    # 학습 대신 정한 보고서를 쓰고 정한 코드로 끝나는 가짜 python3. 판정 스크립트는 실제로 돌린다.
    fake = tmp_path / "bin" / "python3"
    fake.parent.mkdir()
    fake.write_text(
        "#!/bin/bash\n"
        'if [ "$1" = src/translation/verify_translation.py ]; then exec "$REAL_PYTHON" "$@"; fi\n'
        "echo train\n"
        '[ -f new_report.txt ] && cp new_report.txt results_translation/translation_report.txt\n'
        f"exit {train_code}\n"
    )
    fake.chmod(0o755)
    env = {
        **os.environ,
        "PATH": f"{fake.parent}:{os.environ['PATH']}",
        "REAL_PYTHON": shutil.which("python3"),
        "PYTHONIOENCODING": "utf-8",
    }
    done = subprocess.run(
        ["bash", str(tmp_path / "scripts" / "run_translation.sh")], env=env, capture_output=True, text=True)
    assert done.returncode == code, done.stdout + done.stderr
    assert ("GOAL 달성" in done.stdout) == (new_chrf == "85.00"), done.stdout
    assert ("chrF ≥" in done.stdout) == judged, done.stdout
