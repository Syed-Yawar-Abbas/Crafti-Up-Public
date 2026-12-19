// Shared voice control: speech-to-text in, spoken (text-to-speech) replies out.
window.CraftiVoice = (function () {
  const synth = window.speechSynthesis;
  let enabled = true, rec = null, listening = false;
  function speak(text) {
    if (!enabled || !synth || !text) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = 1;
    const v = synth.getVoices().find(v => /en[-_]US/.test(v.lang)) ; if (v) u.voice = v;
    u.onstart = () => setState('speaking'); u.onend = () => setState('idle');
    synth.speak(u);
  }
  async function ask(text) {
    try {
      const r = await fetch('/api/voice/command', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({transcript: text})});
      const d = await r.json();
      const reply = d.spoken_response || 'I did not catch that.';
      const t = document.getElementById('cv-text'); if (t) t.textContent = reply;
      speak(reply);
      const l = reply.toLowerCase();
      if (/stripe|payment terminal/.test(l) && location.pathname === '/') location.href = '/console#bank';
      else if (/boardroom session/.test(l) && location.pathname === '/') location.href = '/console#boardroom';
    } catch (e) { speak('I could not reach the server.'); }
  }
  function setState(s) {
    const b = document.getElementById('cv-mic'); if (!b) return;
    b.dataset.s = s; b.title = s === 'listening' ? 'Listening…' : s === 'speaking' ? 'Speaking…' : 'Talk to Yawar';
  }
  function listen() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { speak('Speech recognition is not supported in this browser. Try Chrome.'); return; }
    if (listening) { rec && rec.stop(); return; }
    synth && synth.cancel();
    rec = new SR(); rec.lang = 'en-US'; rec.interimResults = false; rec.continuous = false;
    rec.onstart = () => { listening = true; setState('listening'); };
    rec.onresult = e => { const t = e.results[0][0].transcript; const u = document.getElementById('cv-you'); if (u) u.textContent = 'You: ' + t; ask(t); };
    rec.onerror = e => { listening = false; setState('idle'); if (e.error === 'not-allowed') speak('Please allow microphone access.'); };
    rec.onend = () => { listening = false; if (document.getElementById('cv-mic').dataset.s === 'listening') setState('idle'); };
    rec.start();
  }
  function mount() {
    const css = document.createElement('style');
    css.textContent = `#cv{position:fixed;right:22px;bottom:22px;z-index:50;display:flex;align-items:center;gap:12px;font:13px system-ui,sans-serif;color:#f1ecfb}
#cv-box{max-width:280px;background:#0f0c1cdd;backdrop-filter:blur(14px);border:1px solid #241f3a;border-radius:12px;padding:8px 12px;display:none}
#cv:hover #cv-box,#cv.has #cv-box{display:block}#cv-you{color:#8f88ab}
#cv-mic{width:56px;height:56px;border-radius:50%;border:0;cursor:pointer;color:#0a0912;font-size:22px;background:#ffe9b8;box-shadow:0 0 0 0 #ffe9b855}
#cv-mic[data-s=listening]{background:#ff6b8b;animation:cvp 1.1s infinite}#cv-mic[data-s=speaking]{background:#7cf0c9;animation:cvp 1.6s infinite}
@keyframes cvp{70%{box-shadow:0 0 0 16px #ffffff00}}`;
    document.head.appendChild(css);
    const d = document.createElement('div'); d.id = 'cv';
    d.innerHTML = '<div id="cv-box"><div id="cv-you">Press the mic and speak.</div><div id="cv-text"></div></div><button id="cv-mic" aria-label="Talk to Yawar" data-s="idle">🎤</button>';
    document.body.appendChild(d);
    document.getElementById('cv-mic').onclick = () => { d.classList.add('has'); listen(); };
    if (synth) synth.getVoices();
  }
  return {speak, ask, mount};
})();
