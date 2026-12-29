"""FastAPI 서비스가 모델 파일 없이 뜨고 정해 둔 안내를 내는지 확인한다.

실제 모델은 올리지 않는다. 모델이 있을 때의 흐름은 정해진 값을 돌려주는 가짜 서비스로 본다.
"""
import pytest
from fastapi.testclient import TestClient

from app import main
from app.services.emotion_service import EmotionService
from app.services.translation_service import TranslationService

EMOTION = {"label": "행복", "label_id": 1, "scores": {"행복": 1.0}}


class FakeTranslation:
    def translate(self, text, direction):
        return f"{direction}:{text}"


class FakeEmotion:
    def __init__(self):
        self.calls = []

    def predict(self, text, std_text=None):
        self.calls.append((text, std_text))
        return EMOTION


@pytest.fixture
def client(monkeypatch, tmp_path):
    # 로컬에 학습한 모델이 있어도 결과가 같도록 빈 폴더를 본다.
    monkeypatch.setattr(main, "emotion_service", EmotionService(artifacts_dir=str(tmp_path / "emotion")))
    monkeypatch.setattr(
        main, "translation_service", TranslationService(artifacts_dir=str(tmp_path / "translation")))
    return TestClient(main.app)


def test_app_starts_without_models(client):
    health = client.get("/api/health").json()
    assert health["status"] == "ok"
    assert [health["services"][name]["available"] for name in ("translation", "emotion")] == [False, False]
    assert client.get("/").status_code == 200


@pytest.mark.parametrize("path", ["/api/translate", "/api/emotion", "/api/chat"])
def test_missing_models_answer_503(client, path):
    response = client.post(path, json={"text": "혼저옵서예"})
    assert response.status_code == 503
    assert "아티팩트를 찾을 수 없습니다" in response.json()["detail"]


@pytest.mark.parametrize("body", [{"text": " "}, {"text": "혼저옵서예", "direction": "en"}])
def test_bad_input_answers_400_before_looking_for_models(client, body):
    assert client.post("/api/translate", json=body).status_code == 400


def test_chat_keeps_translation_when_only_emotion_is_missing(client, monkeypatch):
    monkeypatch.setattr(main, "translation_service", FakeTranslation())
    response = client.post("/api/chat", json={"text": "혼저옵서예"})
    assert response.json() == {"translation": "j2s:혼저옵서예", "emotion": None}


def test_chat_feeds_translation_to_emotion_only_for_jeju_input(client, monkeypatch):
    emotion = FakeEmotion()
    monkeypatch.setattr(main, "translation_service", FakeTranslation())
    monkeypatch.setattr(main, "emotion_service", emotion)
    assert client.post("/api/chat", json={"text": "가", "direction": "j2s"}).json()["emotion"] == EMOTION
    assert client.post("/api/chat", json={"text": "나", "direction": "s2j"}).json()["emotion"] is None
    assert emotion.calls == [("가", "j2s:가")]
