// Optional, single-turn clarification. The UI owns consent and the final decision.
(() => {
  const fallback = "Voice is unavailable. Please choose on screen.";
  let busy = false;

  async function readyRun(signal) {
    if (!window.isSecureContext || document.documentElement.dataset.preview === "1" ||
        !window.RTCPeerConnection || !navigator.mediaDevices?.getUserMedia) return null;
    try {
      const response = await fetch("/api/realtime/available", {
        signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
        cache: "no-store", redirect: "error"
      });
      if (!response.ok) return null;
      const data = await response.json();
      return data.available === true && Number.isSafeInteger(data.run) ? data.run : null;
    } catch {
      return null;
    }
  }

  async function available() {
    return !busy && (await readyRun(new AbortController().signal)) !== null;
  }

  // Call directly from the live voice consent button. The server owns the question.
  async function start({run, signal, onStatus, onTranscript, onChoice, onError}) {
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    if (busy || !Number.isSafeInteger(run) || !navigator.userActivation?.isActive) {
      throw new Error(fallback);
    }
    busy = true;
    const controller = new AbortController();
    let peer, events, stream, player, remote, timer, replyTimer;
    let stopped = false, listening = false, asked = false, connected = false;
    let questionShown = false, commitSent = false, replyId = null;

    function stop() {
      if (stopped) return;
      stopped = true;
      busy = false;
      clearTimeout(timer);
      clearTimeout(replyTimer);
      signal?.removeEventListener("abort", stop);
      window.removeEventListener("pagehide", stop);
      controller.abort();
      stream?.getTracks().forEach(track => track.stop());
      remote?.stop();
      if (player) {
        player.pause();
        player.srcObject = null;
      }
      events?.close();
      peer?.close();
    }

    function fail() {
      if (stopped) return;
      stop();
      if (connected) onError?.(fallback);
    }

    function showQuestion(text) {
      if (questionShown || !text?.trim()) return;
      questionShown = true;
      onTranscript?.(text.trim(), "assistant");
    }

    // WebRTC sends silence while muted. Discard it before the reply and explicitly
    // commit one turn for transcription, without generating a second model response.
    function finishReply() {
      if (stopped || commitSent) return;
      try {
        stream.getAudioTracks()[0].enabled = false;
        commitSent = true;
        events.send(JSON.stringify({type: "input_audio_buffer.commit"}));
        onStatus?.("Checking your reply…");
      } catch {
        fail();
      }
    }

    function message({data}) {
      if (stopped) return;
      try {
        const event = JSON.parse(data);
        switch (event.type) {
          case "session.created":
            if (asked) return;
            asked = true;
            events.send(JSON.stringify({type: "response.create"}));
            onStatus?.("Asking the question…");
            break;
          case "response.output_audio_transcript.done":
            showQuestion(event.transcript);
            break;
          case "output_audio_buffer.stopped":
            if (!asked || listening) return;
            listening = true;
            events.send(JSON.stringify({type: "input_audio_buffer.clear"}));
            stream.getAudioTracks()[0].enabled = true;
            replyTimer = setTimeout(finishReply, 5000);
            onStatus?.("Listening for 5 seconds. Say yes or no.");
            break;
          case "input_audio_buffer.committed":
            // Only the first acknowledged input after our commit can provide a choice.
            if (commitSent && !replyId && typeof event.item_id === "string" && event.item_id.trim()) {
              replyId = event.item_id;
            }
            break;
          case "conversation.item.input_audio_transcription.completed": {
            if (!replyId || event.item_id !== replyId) return;
            const text = event.transcript.trim();
            const choice = /^(yes|no)[.!]?$/i.exec(text);
            stop();
            onTranscript?.(text, "user");
            if (choice) onChoice?.(choice[1].toLowerCase());
            else onError?.("I didn’t catch a clear yes or no. Please choose on screen.");
            break;
          }
          case "response.done": {
            if (event.response.status !== "completed") return fail();
            const answer = event.response.output?.find(item => item.type === "message" && item.role === "assistant");
            showQuestion(answer?.content?.find(part => part.type === "output_audio")?.transcript);
            break;
          }
          case "conversation.item.input_audio_transcription.failed":
            if (replyId && event.item_id === replyId) fail();
            break;
          case "error":
            fail();
        }
      } catch {
        fail();
      }
    }

    async function connect() {
      if (await readyRun(controller.signal) !== run || stopped) throw new Error(fallback);
      // Permission prompts can't be cancelled. Release a late grant even after abort.
      const media = await navigator.mediaDevices.getUserMedia({audio: true, video: false});
      if (stopped) {
        media.getTracks().forEach(track => track.stop());
        return;
      }
      stream = media;
      const [mic] = stream.getAudioTracks();
      mic.enabled = false;
      mic.onended = fail;
      peer = new RTCPeerConnection();
      player = new Audio();
      peer.ontrack = ({track, streams}) => {
        if (stopped || remote) return track.stop();
        remote = track;
        remote.onended = fail;
        try {
          player.srcObject = streams[0] || new MediaStream([track]);
          player.play().catch(fail);
        } catch {
          fail();
        }
      };
      peer.onconnectionstatechange = () => {
        if (["failed", "closed", "disconnected"].includes(peer.connectionState)) fail();
      };
      peer.addTrack(mic, stream);
      events = peer.createDataChannel("oai-events");
      events.onmessage = message;
      events.onclose = events.onerror = fail;
      const offer = await peer.createOffer();
      if (stopped) return;
      await peer.setLocalDescription(offer);
      if (stopped) return;
      const response = await fetch("/api/realtime/session", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({run, consent: true, sdp: offer.sdp}),
        signal: controller.signal, redirect: "error", referrerPolicy: "same-origin"
      });
      if (!response.ok) throw new Error(fallback);
      const sdp = await response.text();
      if (!stopped) await peer.setRemoteDescription({type: "answer", sdp});
    }

    try {
      const cancelled = new Promise((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(new Error(fallback)), {once: true});
      });
      signal?.addEventListener("abort", stop, {once: true});
      window.addEventListener("pagehide", stop, {once: true});
      timer = setTimeout(fail, 30000);
      onStatus?.("Connecting to OpenAI…");
      await Promise.race([connect(), cancelled]);
      if (stopped) throw new Error(fallback);
      connected = true;
      return {stop};
    } catch {
      stop();
      if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      throw new Error(fallback);
    }
  }

  window.OrkestraVoice = {available, start};
})();
