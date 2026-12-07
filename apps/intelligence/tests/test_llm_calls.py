"""Model-call cost tracking: every timed_call is stored (llm_calls), costed when the model is priced."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app.config import settings
from app.learning import llm_calls, store
from app.observability import add_usage, request_id_var, set_call_sink, timed_call, user_id_var

PRICES = '{"gpt-test": {"input": 1.0, "output": 4.0}}'


@pytest.fixture(autouse=True)
def priced(monkeypatch):
    monkeypatch.setattr(settings, "llm_prices_json", PRICES)
    set_call_sink(llm_calls.record)
    yield
    set_call_sink(llm_calls.record)


def _rows():
    return store.fetchall("SELECT * FROM llm_calls ORDER BY created_at")


def test_add_usage_reads_openai_and_jev_shapes():
    fields: dict = {}
    add_usage(fields, SimpleNamespace(prompt_tokens=100, completion_tokens=20, total_tokens=120))
    assert fields == {"tokens": 120, "input_tokens": 100, "output_tokens": 20}
    add_usage(fields, {"prompt_tokens": 7, "completion_tokens": 3, "total_tokens": 10})
    assert fields["tokens"] == 10
    add_usage(fields, SimpleNamespace(input_tokens=50, output_tokens=5))  # JEV: no total
    assert fields == {"tokens": 55, "input_tokens": 50, "output_tokens": 5}
    before = dict(fields)
    add_usage(fields, None)
    assert fields == before


def test_timed_call_stores_a_costed_row_with_request_and_user():
    rid, uid = request_id_var.set("req-1"), user_id_var.set("user-1")
    try:
        with timed_call("brain_insights", "openai", "gpt-test") as fields:
            add_usage(fields, {"prompt_tokens": 1_000, "completion_tokens": 500, "total_tokens": 1_500})
            fields["questions"] = 3
    finally:
        request_id_var.reset(rid)
        user_id_var.reset(uid)
    [row] = _rows()
    assert (row["kind"], row["provider"], row["model"], bool(row["ok"])) == ("brain_insights", "openai", "gpt-test", True)
    assert (row["request_id"], row["user_id"]) == ("req-1", "user-1")
    assert (row["input_tokens"], row["output_tokens"], row["total_tokens"]) == (1_000, 500, 1_500)
    assert row["cost_usd"] == pytest.approx((1_000 * 1.0 + 500 * 4.0) / 1_000_000)
    assert '"questions": 3' in row["extra_json"]


def test_unpriced_models_get_no_guessed_cost():
    with timed_call("kitchen_circle_agent", "openai", "gpt-unknown") as fields:
        add_usage(fields, {"prompt_tokens": 10, "completion_tokens": 10})
    assert _rows()[0]["cost_usd"] is None


def test_failed_calls_are_recorded_and_still_raise():
    with pytest.raises(TimeoutError):
        with timed_call("jev_rank", "jev", "jev-1"):
            raise TimeoutError
    [row] = _rows()
    assert not row["ok"] and row["error"] == "TimeoutError"


def test_a_broken_sink_never_breaks_the_call():
    def boom(_fields):
        raise RuntimeError("db down")

    set_call_sink(boom)
    with timed_call("brain_insights", "openai", "gpt-test") as fields:
        fields["tokens"] = 1
    assert fields["ok"] is True  # the call went through


def test_prune_drops_rows_past_retention(monkeypatch):
    monkeypatch.setattr(settings, "llm_calls_retention_days", 30)
    with timed_call("a", "openai", "gpt-test"):
        pass
    llm_calls.prune(datetime.now(timezone.utc) + timedelta(days=31))
    assert _rows() == []


def test_summary_groups_by_kind_model_day_and_user():
    for uid, kind in (("u1", "brain_insights"), ("u1", "brain_insights"), ("u2", "kitchen_circle_agent")):
        token = user_id_var.set(uid)
        try:
            with timed_call(kind, "openai", "gpt-test") as fields:
                add_usage(fields, {"prompt_tokens": 1_000_000, "completion_tokens": 0})
        finally:
            user_id_var.reset(token)
    out = llm_calls.summary(7)
    assert out["total"]["calls"] == 3
    assert out["total"]["cost_usd"] == pytest.approx(3.0)
    assert out["by_kind"][0] == {**out["by_kind"][0], "key": "brain_insights", "calls": 2, "cost_usd": 2.0}
    assert [u["key"] for u in out["top_users"]] == ["u1", "u2"]
    assert out["priced_models"] == ["gpt-test"]


def test_llm_costs_route(client):
    with timed_call("a", "openai", "gpt-test"):
        pass
    resp = client.get("/api/learn/llm-costs?days=1")
    assert resp.status_code == 200
    assert resp.json()["total"]["calls"] == 1


def test_bad_price_json_means_no_costs(monkeypatch):
    monkeypatch.setattr(settings, "llm_prices_json", "{not json")
    assert llm_calls.cost_usd("gpt-test", 10, 10) is None
