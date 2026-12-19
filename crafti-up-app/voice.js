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
    b.dataset.s = s; b.title = s === 'listening' ? 'Listening…' : s === 'speaking' ? 'Speaking…' : 'Talk to Yawar';
  }
  function add(who, html) {
    const log = $('cv-log'); if (!log) return null;
    const d = document.createElement('div'); d.className = 'cv-m ' + who; d.innerHTML = html;
    log.appendChild(d); log.scrollTop = log.scrollHeight; return d;
  }
  function chips(list) {
    const c = $('cv-chips'); if (!c) return;
    c.innerHTML = (list || []).slice(0, 4).map(s => `<button type="button">${esc(s)}</button>`).join('');
    c.querySelectorAll('button').forEach(b => b.onclick = () => ask(b.textContent));
  }
  function open() { $('cv').classList.add('open'); setTimeout(() => $('cv-in') && $('cv-in').focus(), 50); }
  function navigate(url) {
    if (!url) return;
    const here = location.pathname + location.hash;
    if (url.startsWith('/console') && location.pathname === '/console') { location.hash = url.split('#')[1] || 'org'; }
    else if (url !== here) setTimeout(() => { location.href = url; }, 700);
  }
  async function ask(text) {
    text = (text || '').trim(); if (!text || busy) return;
    busy = true; open();
    add('you', esc(text));
    const wait = add('bot', '<span class="cv-dots">…</span>');
    try {
      const r = await fetch('/api/voice/command', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({transcript: text, session_id: sid})});
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      const reply = d.reply || d.spoken_response || 'I did not catch that.';
      wait.innerHTML = esc(reply);
      chips(d.suggestions);
      speak(reply);
      if (d.action === 'navigate' && d.data && d.data.url) navigate(d.data.url);
      if (d.action === 'open_boardroom') navigate('/console#boardroom');
      window.dispatchEvent(new CustomEvent('crafti:assistant', {detail: d}));
    } catch (e) {
      wait.innerHTML = '<span style="color:#ff6b8b">I could not reach the server. Try again in a moment.</span>';
    }
    busy = false;
  }
  function listen() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { open(); add('bot', 'Speech recognition is not supported in this browser. Type instead, or try Chrome.'); return; }
    if (listening) { rec && rec.stop(); return; }
    synth && synth.cancel();
    rec = new SR(); rec.lang = 'en-US'; rec.interimResults = false; rec.continuous = false;
    rec.onstart = () => { listening = true; setState('listening'); open(); };
    rec.onresult = e => ask(e.results[0][0].transcript);
    rec.onerror = e => { listening = false; setState('idle'); if (e.error === 'not-allowed') add('bot', 'Please allow microphone access.'); };
    rec.onend = () => { listening = false; const m = $('cv-mic'); if (m && m.dataset.s === 'listening') setState('idle'); };
    rec.start();
  }
  function mount() {
    const css = document.createElement('style');
    css.textContent = `#cv{position:fixed;right:22px;bottom:22px;z-index:60;display:flex;flex-direction:column;align-items:flex-end;gap:12px;font:13px/1.45 "Instrument Sans",system-ui,sans-serif;color:#f1ecfb}
#cv-panel{display:none;width:min(360px,calc(100vw - 32px));height:min(480px,70vh);flex-direction:column;background:#0f0c1cf2;backdrop-filter:blur(14px);border:1px solid #241f3a;border-radius:16px;overflow:hidden}
#cv.open #cv-panel{display:flex}
#cv-head{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;border-bottom:1px solid #241f3a;color:#8f88ab}
#cv-head b{color:#f1ecfb;font-weight:600}#cv-head button{background:none;border:0;color:#8f88ab;cursor:pointer;font-size:12px;margin-left:10px}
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
    d.innerHTML = '<div id="cv-panel" role="dialog" aria-label="Yawar assistant"><div id="cv-head"><b>Yawar</b><span><button id="cv-mute" type="button">Voice on</button><button id="cv-x" type="button" aria-label="Close">Close</button></span></div><div id="cv-log" aria-live="polite"></div><div id="cv-chips"></div><form id="cv-form"><input id="cv-in" placeholder="Ask or give a command" autocomplete="off" maxlength="500" aria-label="Message Yawar"><button id="cv-send" type="submit">Send</button></form></div><button id="cv-mic" aria-label="Talk to Yawar" data-s="idle">🎤</button>';
    document.body.appendChild(d);
    add('bot', 'Hello, I am Yawar. Ask about the treasury, agents or ledger, or tell me to make a payment or run a board debate.');
    chips(['Give me a status briefing', 'Who is the CEO?', 'Deposit 250 via NayaPay']);
    $('cv-mic').onclick = () => { open(); listen(); };
    $('cv-x').onclick = () => d.classList.remove('open');
    $('cv-mute').onclick = e => { enabled = !enabled; e.target.textContent = enabled ? 'Voice on' : 'Voice off'; if (!enabled && synth) synth.cancel(); };
    $('cv-form').onsubmit = e => { e.preventDefault(); const i = $('cv-in'); const v = i.value; i.value = ''; ask(v); };
    addEventListener('keydown', e => { if (e.key === 'Escape') d.classList.remove('open'); });
    if (synth) synth.getVoices();
  }
  return {speak, ask, mount};
})();
