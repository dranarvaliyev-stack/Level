"""The gateway, with a stand-in for the model: no key and no paid request is needed."""
import anthropic
import httpx
import pytest
from anthropic.types.beta import BetaMessage

ASK = {"messages": [{"role": "user", "content": "Which district is greenest?"}]}


def reply(stop="tool_use"):
    return BetaMessage.model_validate({"id": "msg_1", "type": "message", "role": "assistant", "model": "claude-opus-5-6", "stop_reason": stop, "stop_sequence": None, "usage": {"input_tokens": 1, "output_tokens": 1},
                                       "content": [{"type": "thinking", "thinking": "", "signature": "sig"}, {"type": "tool_use", "id": "tu_1", "name": "rank_districts", "input": {"by": "canopy", "order": "best"}}]})


class Fake:
    def __init__(self, result):
        self.result, self.calls = result, []
        self.beta = self.messages = self

    async def create(self, **k):
        self.calls.append(k)
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


@pytest.fixture
def model(monkeypatch):
    from app.config import settings
    from app.routers import assistant

    monkeypatch.setattr(settings(), "anthropic_api_key", "test")
    f = Fake(reply())
    monkeypatch.setattr(assistant, "client", lambda: f)
    return f


def test_without_a_key_it_says_so(api):
    assert api.get("/assistant").json() == {"available": False} and api.post("/assistant", json=ASK).status_code == 503


def test_request_and_reply(api, model):
    r = api.post("/assistant", json=ASK).json()
    k = model.calls[0]
    assert k["model"] == "claude-opus-5-6" and k["fallbacks"] == "default" and k["output_config"] == {"effort": "medium"} and "thinking" not in k
    assert len(k["tools"]) == 11 and "Never call a place safe" in k["system"]
    # the thinking block must travel back untouched, or the next turn is refused
    assert r["stop_reason"] == "tool_use" and r["content"][0] == {"type": "thinking", "thinking": "", "signature": "sig"}
    nxt = ASK["messages"] + [{"role": "assistant", "content": r["content"]}, {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "tu_1", "content": "{}"}]}]
    assert api.post("/assistant", json={"messages": nxt}).status_code == 200
    assert model.calls[1]["messages"][1]["content"] == r["content"]


def test_limits_and_shapes(api, model):
    assert api.post("/assistant", json={"messages": [{"role": "user", "content": "x" * 2001}]}).status_code == 413
    assert api.post("/assistant", json={"messages": [{"role": "assistant", "content": "hi"}]}).status_code == 422
    assert api.post("/assistant", json={"messages": [{"role": "user", "content": [{"type": "document", "source": {}}]}]}).status_code == 422
    assert api.post("/assistant", json={"messages": []}).status_code == 422
    assert not model.calls


@pytest.mark.parametrize("err,code", [(anthropic.RateLimitError, 429), (anthropic.AuthenticationError, 503), (anthropic.InternalServerError, 502), (anthropic.BadRequestError, 400)])
def test_errors_become_plain_messages(api, model, err, code):
    status = {429: 429, 503: 401, 502: 500, 400: 400}[code]
    model.result = err("boom secret", response=httpx.Response(status, request=httpx.Request("POST", "https://x")), body=None)
    r = api.post("/assistant", json=ASK)
    assert r.status_code == code and "secret" not in r.text


def test_tool_definitions_are_strict_objects():
    from app.routers.assistant import spec
    for t in spec()["tools"]:
        s = t["input_schema"]
        assert s["type"] == "object" and s["additionalProperties"] is False and len(t["description"]) > 40
