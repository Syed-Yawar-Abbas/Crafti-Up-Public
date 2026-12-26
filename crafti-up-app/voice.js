// Shared assistant: chat panel with memory (session id), voice in, spoken replies out.
window.CraftiVoice = (function () {
  const synth = window.speechSynthesis;
  const sid = (function () { try { let s = sessionStorage.getItem('cv-sid'); if (!s) { s = 's' + Math.random().toString(36).slice(2, 12); sessionStorage.setItem('cv-sid', s); } return s; } catch (e) { return 'anon'; } })();
  let enabled = true, rec = null, listening = false, busy = false;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

  function speak(text) {
    if (!enabled || !synth || !text) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = 1;
    u.onstart = () => setState('speaking'); u.onend = () => setState('idle');
    synth.speak(u);
  }
  function setState(s) {
    const b = $('cv-mic'); if (!b) return;
    b.dataset.s = s; b.title = s === 'listening' ? 'Listening…' : s === 'speaking' ? 'Speaking…' : 'Talk to Jarvis';
  }
  function add(who, html) {
    const log = $('cv-log'); if (!log) return null;
    const d = document.createElement('div'); d.className = 'cv-m ' + who; d.innerHTML = html;
    log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
  }
  function chips(arr) {
    const c = $('cv-chips'); if (!c) return;
    c.innerHTML = '';
    arr.forEach(t => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = t;
      b.onclick = () => { ask(t); };
      c.appendChild(b);
    });
  }
  function open() {
    const p = $('cv-panel'); if (p) p.parentElement.classList.add('open');
  }
  function listen() {
    if (listening) { if (rec) rec.stop(); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { open(); add('bot', 'Speech recognition is not supported in this browser. Type instead, or try Chrome.'); return; }
    rec = new SR(); rec.continuous = false; rec.interimResults = false; rec.lang = 'en-US';
    rec.onstart = () => { listening = true; setState('listening'); };
    rec.onerror = e => { listening = false; setState('idle'); if (e.error === 'not-allowed') add('bot', 'Please allow microphone access.'); };
    rec.onend = () => { listening = false; const m = $('cv-mic'); if (m && m.dataset.s === 'listening') setState('idle'); };
    rec.onresult = e => {
      const t = e.results[0][0].transcript;
      if (t) { open(); ask(t); }
    };
    rec.start();
  }
  async function ask(text) {
    if (!text || busy) return;
    busy = true; open();
    const y = add('you', esc(text));
    const l = add('bot', '<span class="cv-dot"></span><span class="cv-dot"></span><span class="cv-dot"></span>');
    try {
      const r = await fetch('/api/voice/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: text, session_id: sid })
      });
      if (!r.ok) throw new Error('Gateway Offline');
      const res = await r.json();
      l.innerHTML = esc(res.reply || res.text || 'Response received.');
      if (res.reply) speak(res.reply);
    } catch (e) {
      l.innerHTML = 'Sorry, the Jarvis integration is currently rebooting. Please make sure the local server is running.';
    } finally {
      busy = false;
    }
  }
  function mount() {
    if ($('cv')) return;
    const css = document.createElement('style');
    css.textContent = `
#cv{position:fixed;bottom:24px;right:24px;z-index:999999;font-family:system-ui,-apple-system,sans-serif;color:#e1dbff}
#cv-panel{display:none;position:absolute;bottom:72px;right:0;width:340px;height:450px;background:#0d0b18;border:1px solid #241f3a;border-radius:16px;box-shadow:0 8px 32px rgba(0,0,0,0.6);flex-direction:column;overflow:hidden}
#cv.open #cv-panel{display:flex}
#cv-head{display:flex;justify-content:between;align-items:center;padding:12px 14px;border-bottom:1px solid #241f3a;background:#141224;justify-content:space-between}
#cv-head b{color:#ffe9b8;font-size:15px}
#cv-head span{display:flex;gap:8px}
#cv-head button{background:none;border:0;color:#857eb5;cursor:pointer;font-size:12px;padding:2px 6px;border-radius:4px}
#cv-head button:hover{color:#fff;background:#241f3a}
#cv-log{flex:1;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:8px}
.cv-m{max-width:88%;padding:7px 11px;border-radius:12px;word-wrap:break-word}.cv-m.you{align-self:flex-end;background:#ffe9b8;color:#0a0912}.cv-m.bot{align-self:flex-start;background:#1a1630}
#cv-chips{display:flex;gap:6px;flex-wrap:wrap;padding:0 14px 8px}#cv-chips button{background:none;border:1px solid #241f3a;color:#c9c2e0;border-radius:99px;padding:3px 10px;cursor:pointer;font:inherit;font-size:12px}#cv-chips button:hover{border-color:#ffe9b8;color:#fff}
#cv-form{display:flex;border-top:1px solid #241f3a}#cv-in{flex:1;background:none;border:0;color:inherit;padding:12px 14px;font:inherit;outline:0}
#cv-send{background:none;border:0;color:#ffe9b8;padding:0 14px;cursor:pointer;font:inherit;font-weight:600}
#cv-mic{width:56px;height:56px;border-radius:50%;border:0;cursor:pointer;color:#0a0912;font-size:22px;background:#ffe9b8;box-shadow:0 0 0 0 #ffe9b855}
#cv-mic[data-s=listening]{background:#ff6b8b;animation:cvp 1.1s infinite}#cv-mic[data-s=speaking]{background:#7cf0c9;animation:cvp 1.6s infinite}
@keyframes cvp{70%{box-shadow:0 0 0 16px #ffffff00}}`;
    document.head.appendChild(css);
    const d = document.createElement('div'); d.id = 'cv';
    d.innerHTML = '<div id="cv-panel" role="dialog" aria-label="Jarvis assistant"><div id="cv-head"><b>Jarvis</b><span><button id="cv-mute" type="button">Voice on</button><button id="cv-x" type="button" aria-label="Close">Close</button></span></div><div id="cv-log" aria-live="polite"></div><div id="cv-chips"></div><form id="cv-form"><input id="cv-in" placeholder="Ask Jarvis a command..." autocomplete="off" maxlength="500" aria-label="Message Jarvis"><button id="cv-send" type="submit">Send</button></form></div><button id="cv-mic" aria-label="Talk to Jarvis" data-s="idle">🎤</button>';
    document.body.appendChild(d);
    add('bot', 'Hello, I am Jarvis — your local AI assistant. How may I serve you today?');
    chips(['Give me a status briefing', 'Who is the CEO?', 'Check the boardroom agents']);
    $('cv-mic').onclick = () => { open(); listen(); };
    $('cv-x').onclick = () => d.classList.remove('open');
    $('cv-mute').onclick = e => { enabled = !enabled; e.target.textContent = enabled ? 'Voice on' : 'Voice off'; if (!enabled && synth) synth.cancel(); };
    $('cv-form').onsubmit = e => { e.preventDefault(); const i = $('cv-in'); const v = i.value; i.value = ''; ask(v); };
    addEventListener('keydown', e => { if (e.key === 'Escape') d.classList.remove('open'); });
    if (synth) synth.getVoices();
  }
  return {speak, ask, mount};
})();
