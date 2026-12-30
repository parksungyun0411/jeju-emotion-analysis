"""분할, 게이트 결합, 앙상블, 라벨 번호 대응 테스트.

GPU, 사전학습 모델, 학습 파일 없이 돈다. 인코더는 임베딩 하나짜리 가짜로 바꾸고 데이터는 직접 만든다.
모델 성능은 확인하지 않는다.
"""
import ast
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest
import torch
import torch.nn as nn
from transformers import BertConfig, BertModel, ElectraConfig, ElectraModel

import jeju_kr_bert as jkb
from app.services.emotion_service import EmotionService

ROOT = Path(__file__).resolve().parents[1]
# 학습 파일의 감정번호×gpt감정 교차표 기준(README "감정 번호 1·2의 이름").
EXPECTED_LABELS = {0: "중립", 1: "행복", 2: "슬픔", 3: "분노", 4: "놀람", 5: "공포", 6: "혐오"}


# ─── 분할 ──────────────────────────────────────────────────────────────────

@pytest.fixture
def rows():
    """감정 번호 i가 100*(i+1)행인 표. row는 원래 행 번호다."""
    labels = np.repeat(np.arange(7), [100 * (i + 1) for i in range(7)])
    return pd.DataFrame({"row": np.arange(len(labels)), "감정번호": labels})


def test_split_is_712_for_every_label(rows):
    train, val, test = jkb.stratified_split_712(rows)
    for label in range(7):
        n = 100 * (label + 1)
        counts = [int((part["감정번호"] == label).sum()) for part in (train, val, test)]
        assert counts == [n * 7 // 10, n // 10, n * 2 // 10]


def test_split_uses_every_row_once(rows):
    parts = jkb.stratified_split_712(rows)
    assert sorted(pd.concat(parts)["row"]) == list(rows["row"])


def test_split_is_fixed_by_seed(rows):
    # 앙상블은 dual과 koelectra를 따로 학습해 test 확률을 합치므로, 같은 시드의 분할이 같아야 한다.
    first = jkb.stratified_split_712(rows, seed=42)
    second = jkb.stratified_split_712(rows, seed=42)
    for a, b in zip(first, second):
        pd.testing.assert_frame_equal(a, b)
    other_test = jkb.stratified_split_712(rows, seed=43)[2]
    assert list(other_test["row"]) != list(first[2]["row"])


# ─── 게이트 결합 ───────────────────────────────────────────────────────────

class FakeEncoder(nn.Module):
    def __init__(self, hidden=4):
        super().__init__()
        self.config = SimpleNamespace(hidden_size=hidden)
        self.emb = nn.Embedding(10, hidden)

    def forward(self, input_ids, attention_mask):
        return SimpleNamespace(last_hidden_state=self.emb(input_ids))


@pytest.fixture
def dual_model(monkeypatch):
    torch.manual_seed(0)
    monkeypatch.setattr(jkb.AutoModel, "from_pretrained", lambda name: FakeEncoder())
    return jkb.DualGatedClassifier("fake").eval()


JEJU = torch.tensor([[1, 2, 3], [4, 5, 6]])
STD = torch.tensor([[7, 8, 9], [2, 1, 0]])
MASK = torch.ones_like(JEJU)


def test_gate_mixes_both_cls_vectors(dual_model):
    _, logits, g = dual_model(JEJU, MASK, STD, MASK)
    h_j = dual_model.encoder.emb(JEJU[:, 0])
    h_s = dual_model.encoder.emb(STD[:, 0])
    expected_g = torch.sigmoid(dual_model.gate(torch.cat([h_j, h_s], dim=-1)))
    torch.testing.assert_close(g, expected_g)
    torch.testing.assert_close(
        logits, dual_model.classifier(expected_g * h_j + (1 - expected_g) * h_s))
    assert logits.shape == (2, 7)


@pytest.mark.parametrize("bias, weight_jeju", [(50.0, 1.0), (0.0, 0.5), (-50.0, 0.0)])
def test_gate_bias_decides_which_side_is_used(dual_model, bias, weight_jeju):
    nn.init.zeros_(dual_model.gate.weight)
    nn.init.constant_(dual_model.gate.bias, bias)
    _, logits, _ = dual_model(JEJU, MASK, STD, MASK)
    h_j = dual_model.encoder.emb(JEJU[:, 0])
    h_s = dual_model.encoder.emb(STD[:, 0])
    torch.testing.assert_close(
        logits, dual_model.classifier(weight_jeju * h_j + (1 - weight_jeju) * h_s))


# ─── 단일 모델 드롭아웃 ────────────────────────────────────────────────────

class ModelReady(Exception):
    """학습을 시작하기 직전의 모델을 들고 run_step_single을 빠져나온다."""


@pytest.mark.parametrize("config_class, model_class", [(BertConfig, BertModel), (ElectraConfig, ElectraModel)])
def test_single_model_layers_use_the_dropout_in_hp(tmp_path, monkeypatch, config_class, model_class):
    # 2026-12 이전 판은 모델을 만든 뒤 config만 바꿔서, dropout=0.2로 기록하고 실제로는 0.1로 학습했다.
    encoder = tmp_path / "encoder"
    config = config_class(vocab_size=10, hidden_size=8, num_hidden_layers=2, num_attention_heads=2,
                          intermediate_size=8, hidden_dropout_prob=0.1, attention_probs_dropout_prob=0.1)
    model_class(config).save_pretrained(encoder)
    rows = pd.DataFrame({"제주어 문장": "가", "표준어 문장": "나", "감정번호": np.repeat(np.arange(7), 10)})

    def tokenizer(texts, **kwargs):
        return {"input_ids": [[1]] * len(texts), "attention_mask": [[1]] * len(texts)}

    def stop(model, train_loader, hp):
        raise ModelReady(model)

    monkeypatch.setattr(jkb.pd, "read_excel", lambda path: rows)
    monkeypatch.setattr(jkb.AutoTokenizer, "from_pretrained", lambda name: tokenizer)
    monkeypatch.setattr(jkb, "make_optimizer_scheduler", stop)
    with pytest.raises(ModelReady) as ready:
        jkb.run_step_single("s", "x.xlsx", "제주어 문장", str(encoder), {**jkb.DEFAULT_HP, "dropout": 0.2}, tmp_path)

    model = ready.value.args[0]
    dropouts = {name: m.p for name, m in model.named_modules() if isinstance(m, nn.Dropout)}
    attention = {name: p for name, p in dropouts.items() if name.endswith("attention.self.dropout")}
    assert set(attention.values()) == {0.1}  # 어텐션 확률의 드롭아웃은 따로 있는 설정이라 그대로 둔다.
    hidden = {name: p for name, p in dropouts.items() if name not in attention}
    assert len(hidden) >= 6 and set(hidden.values()) == {0.2}, hidden
    assert model.config.hidden_dropout_prob == 0.2


# ─── 앙상블 ────────────────────────────────────────────────────────────────

def save_probs(path, probs, labels):
    np.savez(path, probs=probs, labels=labels)
    return path


def test_ensemble_weights_dual_and_single_by_alpha(tmp_path):
    labels = np.arange(7)
    p_dual = np.eye(7)[labels]                # 모두 맞힘
    p_single = np.eye(7)[(labels + 1) % 7]    # 모두 틀림
    metrics = jkb.run_step_ensemble(
        "step7_ensemble",
        save_probs(tmp_path / "dual.npz", p_dual, labels),
        save_probs(tmp_path / "single.npz", p_single, labels),
        tmp_path,
    )
    assert metrics["f1_macro"] == 1.0
    # α가 0.5를 넘어야 dual 쪽 답이 모두 이긴다. 0.05 간격 격자에서 처음 넘는 값이 0.55다.
    alpha = EmotionService(artifacts_dir=str(tmp_path))._parse_alpha()
    assert alpha == pytest.approx(0.55)
    saved = np.load(tmp_path / "step7_ensemble_probs.npz")["probs"]
    np.testing.assert_allclose(saved, 0.55 * p_dual + 0.45 * p_single)


def test_ensemble_rejects_different_test_sets(tmp_path):
    labels = np.arange(7)
    dual = save_probs(tmp_path / "dual.npz", np.eye(7), labels)
    single = save_probs(tmp_path / "single.npz", np.eye(7), labels[::-1])
    with pytest.raises(AssertionError, match="labels mismatch"):
        jkb.run_step_ensemble("step7_ensemble", dual, single, tmp_path)


# ─── 라벨 번호 대응 ────────────────────────────────────────────────────────

def emotion_dicts(path):
    """파일 안에서 0~6을 문자열에 대응시킨 dict 리터럴을 모두 찾는다."""
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if not isinstance(node, ast.Dict):
            continue
        try:
            value = ast.literal_eval(node)
        except ValueError:
            continue
        if set(value) == set(range(7)) and all(isinstance(v, str) for v in value.values()):
            yield value


def test_every_script_uses_the_same_label_numbers():
    found = {}
    for folder in ("src", "app"):
        for path in sorted((ROOT / folder).rglob("*.py")):
            dicts = list(emotion_dicts(path))
            if dicts:
                found[path.relative_to(ROOT).as_posix()] = dicts
    assert {"src/jeju_kr_bert.py", "src/automation.py", "app/services/emotion_service.py"} <= set(found)
    for name, dicts in found.items():
        assert all(d == EXPECTED_LABELS for d in dicts), name


def test_report_prints_each_label_with_its_own_name(tmp_path):
    # 감정 번호 i를 i+1번 넣으면 보고서의 support로 이름과 번호의 짝을 확인할 수 있다.
    labels = [i for i in range(7) for _ in range(i + 1)]
    jkb.save_report(tmp_path, "r", {}, [], jkb._metrics(labels, labels), labels, labels)
    per_class = (tmp_path / "r_report.txt").read_text(encoding="utf-8").split("Per-class:")[1]
    support = {}
    for line in per_class.splitlines():
        cells = line.split()
        if len(cells) == 5 and cells[0] in EXPECTED_LABELS.values():
            support[cells[0]] = int(cells[4])
    assert support == {name: i + 1 for i, name in EXPECTED_LABELS.items()}
