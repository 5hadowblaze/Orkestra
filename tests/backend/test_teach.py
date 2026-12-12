"""Test which transcription path is reported. No provider requests leave the process."""
def test_upload_transcription_and_existing_narration(monkeypatch, tmp_path):
    monkeypatch.setenv("ORKESTRA_PREVIEW", "1")
    monkeypatch.setenv("FEATHERLESS_API_KEY", "test-only")
    from backend import teach
    from orkestra import watcher
    monkeypatch.setattr(teach, "_key", lambda: "test-only")
    monkeypatch.setattr(teach.tempfile, "mkdtemp", lambda **kw: str(tmp_path))
    monkeypatch.setattr(teach, "flow", {})
    monkeypatch.setattr(teach, "_fal", lambda audio: "Demo transcript")
    monkeypatch.setattr(watcher, "watch", lambda *a, **kw: {"steps": ["Open the claim"]})
    body = {"frames": ["data:image/jpeg;base64,AAAA"], "audio": "stub"}
    result = teach.api_recording(body)["learned"]
    assert result["transcribed_by"] == "fal" and result["narration"] == "Demo transcript"
    result = teach.api_recording(dict(body, narration="Already provided"))["learned"]
    assert result["transcribed_by"] == "supplied transcript"
    assert "fal" not in result["source"]
