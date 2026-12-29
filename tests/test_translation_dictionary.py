"""사전 치환 기준선의 분할과 치환 테스트. 문장은 모두 지어낸 것이다."""
import sys
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src" / "translation"))

from build_dictionary import JEJU_COL, STD_COL, mine_substitutions
from evaluate_dictionary import replacement_counts, split_by_sentence
from translate import _apply_dict_to_text


@pytest.fixture
def pairs():
    # 제주어 문장 100개를 세 번씩 복제한다. 표준어 문장은 두 개씩 같아 분할 경계를 넘을 수 있다.
    rows = [(f"제주 {i}", f"표준 {i // 2}") for i in range(100)] * 3
    return pd.DataFrame(rows, columns=[JEJU_COL, STD_COL])


def test_split_has_no_shared_sentence_in_either_language(pairs):
    train, test = split_by_sentence(pairs)
    assert len(test) == 10
    for column in (JEJU_COL, STD_COL):
        assert not set(train[column]) & set(test[column])
    # 복제한 행은 한 번만 남는다.
    assert not pd.concat([train, test]).duplicated().any()


def test_mined_words_replace_whole_tokens_and_keep_punctuation():
    df = pd.DataFrame({JEJU_COL: ["가가 나나."] * 3 + ["다다 라라"], STD_COL: ["거거 나나."] * 3 + ["더더 라라"]})
    j2s, s2j, *_ = mine_substitutions(df, min_freq=3, top_n=10)
    # 두 언어가 같은 어절과 최소 빈도에 못 미친 어절은 사전에 들어가지 않는다.
    assert (j2s, s2j) == ({"가가": "거거"}, {"거거": "가가"})
    assert _apply_dict_to_text("(가가) 가가나 다다", j2s) == "(거거) 가가나 다다"


def test_replacement_counts_only_aligned_pairs():
    mapping = {"가가": "거거"}
    sources = ["가가 나나", "가가 다다", "가가"]
    targets = ["거거 나나", "가가 다다", "거거 라라"]  # 바꿔야 함, 그대로여야 함, 어절 수가 달라 제외
    assert replacement_counts(sources, targets, mapping) == (2, 1)
