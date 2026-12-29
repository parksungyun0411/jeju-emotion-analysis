"""
사전 치환만으로 낸 번역의 BLEU·chrF 측정 (모델·GPU 불필요).

KoBART 번역 모델은 학습·평가한 결과가 없다. 나중에 모델을 평가할 때 비교할 기준선으로,
입력을 그대로 내보낸 경우(복사)와 어절 사전으로 바꾼 경우를 같은 test 문장에서 잰다.

- 같은 문장쌍은 하나만 남긴 뒤 고유 제주어 문장 기준으로 9:1로 나눈다.
- test 에 있는 표준어 문장이 train 에도 있으면 train 에서 뺀다. 어느 방향이든 겹침이 0이다.
- 사전은 train 에서만 뽑는다. 최소 빈도와 개수는 build_dictionary.py 의 기본값을 그대로 쓴다.
- 결과 파일에는 집계 값만 쓰고 원문은 남기지 않는다(AI Hub 라이선스).

사용:
  python3 src/translation/evaluate_dictionary.py --data <xlsx 경로>
"""
import argparse
from pathlib import Path

import numpy as np
import pandas as pd

from build_dictionary import JEJU_COL, STD_COL, _norm_token, mine_substitutions
from train_translation import compute_bleu_chrf
from translate import _apply_dict_to_text

MIN_FREQ, TOP_N = 3, 2000  # build_dictionary.py 기본값


def split_by_sentence(df, test_size=0.1, seed=42):
    """고유 문장쌍을 (train, test)로 나눈다. 두 언어 모두 test 문장이 train 에 없다."""
    pairs = df[[JEJU_COL, STD_COL]].dropna().astype(str).drop_duplicates()
    sentences = np.sort(pairs[JEJU_COL].unique())
    n_test = round(len(sentences) * test_size)
    chosen = np.random.default_rng(seed).choice(sentences, n_test, replace=False)
    is_test = pairs[JEJU_COL].isin(chosen)
    test = pairs[is_test]
    train = pairs[~is_test & ~pairs[STD_COL].isin(test[STD_COL])]
    return train.reset_index(drop=True), test.reset_index(drop=True)


def replacement_counts(sources, targets, mapping):
    """어절 수가 같은 쌍에서 (사전이 바꾼 어절 수, 그대로 둬야 맞았던 어절 수)를 센다."""
    replaced = should_stay = 0
    for source, target in zip(sources, targets):
        source_tokens, target_tokens = source.split(), target.split()
        if len(source_tokens) != len(target_tokens):
            continue
        for s, t in zip(map(_norm_token, source_tokens), map(_norm_token, target_tokens)):
            if s in mapping:
                replaced += 1
                should_stay += s == t
    return replaced, should_stay


def main():
    ap = argparse.ArgumentParser(description="사전 치환 번역 기준선 측정")
    ap.add_argument("--data", required=True)
    ap.add_argument("--out", default="results/translation_dictionary_baseline.txt")
    args = ap.parse_args()

    train, test = split_by_sentence(pd.read_excel(args.data))
    j2s, s2j, _, _, _ = mine_substitutions(train, MIN_FREQ, TOP_N)

    jeju, std = test[JEJU_COL].tolist(), test[STD_COL].tolist()
    same = np.mean([a == b for a, b in zip(jeju, std)])
    lines = [
        "사전 치환 번역 기준선 (src/translation/evaluate_dictionary.py)",
        "",
        f"고유 문장쌍: train {len(train):,}, test {len(test):,} (문장 단위 9:1, seed 42, 겹침 0)",
        f"사전 크기: 제주어→표준어 {len(j2s):,}, 표준어→제주어 {len(s2j):,}"
        f" (train에서만 추출, 최소 빈도 {MIN_FREQ}, 최대 {TOP_N:,})",
        f"test에서 제주어와 표준어 문장이 똑같은 쌍: {same:.1%}",
        "",
        "방향           방식   BLEU   chrF",
    ]
    counts = []
    for name, source, target, mapping in (
        ("제주어→표준어", jeju, std, j2s),
        ("표준어→제주어", std, jeju, s2j),
    ):
        replaced = [_apply_dict_to_text(s, mapping) for s in source]
        for method, output in (("복사", source), ("사전", replaced)):
            bleu, chrf = compute_bleu_chrf(output, target)
            lines.append(f"{name}  {method}  {bleu:6.2f} {chrf:6.2f}")
        counts.append((name, *replacement_counts(source, target, mapping)))
    lines += ["", "어절 수가 같은 test 쌍에서 사전이 바꾼 어절 가운데 그대로 둬야 맞았던 것"]
    lines += [f"{name}  {stay:,}/{n:,} ({stay / n:.1%})" for name, n, stay in counts]

    report = "\n".join(lines) + "\n"
    Path(args.out).write_text(report, encoding="utf-8")
    print(report)


if __name__ == "__main__":
    main()
