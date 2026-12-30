"""데이터가 없거나 처리하지 못한 행이 있을 때 스크립트가 성공(0)으로 끝나지 않는지 확인한다. API 는 부르지 않는다."""
import importlib
import os
import subprocess
import sys
from pathlib import Path

import pandas as pd
import pytest

SRC = Path(__file__).parents[1] / "src"
# 그림과 HTTP 패키지는 이 테스트에 필요 없고 CI 에도 깔지 않으므로 빈 모듈로 대신한다.
STUBS = {
    "requests.py": "",
    "seaborn.py": "",
    "matplotlib/__init__.py": "",
    "matplotlib/pyplot.py": "rcParams = {}\n",
}


@pytest.fixture
def stubs(tmp_path):
    folder = tmp_path / "stubs"
    for name, text in STUBS.items():
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_text(text)
    return folder


@pytest.mark.parametrize("script, key, message", [
    ("automation.py", "", "OPENAI_API_KEY"),
    ("automation.py", "fake", "입력 파일을 찾을 수 없습니다"),
    ("multi_sentence_handler.py", "", "OPENAI_API_KEY"),
    ("multi_sentence_handler.py", "fake", "입력 파일을 찾을 수 없습니다"),
    ("jeju_multilabel_emotion_model.py", "", "최종데이터_균형"),
    ("multilabel_emotion_model.py", "", "최종데이터_균형"),
    ("emotion_detail_analysis.py", "", "최종데이터_균형"),
    ("scripts/check_files.py", "", "최종데이터_균형"),
    ("scripts/check_file_structure.py", "", "merged_jeju_dedup"),
])
def test_missing_input_is_not_success(tmp_path, stubs, script, key, message):
    work = tmp_path / "work"
    work.mkdir()
    env = {**os.environ, "PYTHONPATH": str(stubs), "OPENAI_API_KEY": key, "PYTHONIOENCODING": "utf-8"}
    done = subprocess.run([sys.executable, str(SRC / script)], cwd=work, env=env, capture_output=True, text=True)
    assert message in done.stdout + done.stderr
    assert "완료" not in done.stdout, done.stdout
    assert done.returncode == 1, done.stdout + done.stderr
    assert list(work.iterdir()) == []


@pytest.mark.parametrize("module, input_file, emotions, code", [
    ("automation", "제주어_표준어_전처리완성1.xlsx", [1, -1], 1),
    ("automation", "제주어_표준어_전처리완성1.xlsx", [1, 0], None),
    ("multi_sentence_handler", "merged_jeju_dedup.xlsx", [1, -1], 1),
    ("multi_sentence_handler", "merged_jeju_dedup.xlsx", [1, 0], None),
])
def test_unclassified_rows_are_not_success(tmp_path, stubs, monkeypatch, capsys, module, input_file, emotions, code):
    monkeypatch.syspath_prepend(str(stubs))
    monkeypatch.syspath_prepend(str(SRC))
    for name in ("requests", "config", module):
        monkeypatch.delitem(sys.modules, name, raising=False)
    monkeypatch.setenv("OPENAI_API_KEY", "fake")
    monkeypatch.chdir(tmp_path)
    Path(input_file).touch()
    script = importlib.import_module(module)
    worker = script.JejuEmotionClassifier if module == "automation" else script.MultiSentenceProcessor
    monkeypatch.setattr(worker, "process_excel_file", lambda *a, **k: pd.DataFrame({"감정번호": emotions}))
    if code is None:
        script.main()
        return
    with pytest.raises(SystemExit) as done:
        script.main()
    assert done.value.code == code
    assert "분류하지 못한 행" in capsys.readouterr().out
