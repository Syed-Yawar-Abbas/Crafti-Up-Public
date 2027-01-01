// OpenUltron neural interface & 3-tier TTS: Edge Neural (@andresaya/edge-tts), ElevenLabs API, Browser Web Speech.
window.CraftiVoice = (function () {
  const synth = window.speechSynthesis;
  const sid = (function () {
    try {
      let s = sessionStorage.getItem('cv-sid');
      if (!s) {
        s = 'ultron-' + Math.random().toString(36).slice(2, 12);
        sessionStorage.setItem('cv-sid', s);
      }
      return s;
    } catch (e) {
      return 'anon';
    }
  })();

  let enabled = true;
  let rec = null;
  let listening = false;
  let busy = false;

  // 3-tier TTS state (Edge Neural default -> ElevenLabs optional -> Browser fallback)
  let ttsConfig = {
    default_provider: 'edge',
    edge_available: true,
    default_edge_voice: 'en-US-ChristopherNeural',
    edge_voices: [
      { id: 'en-US-ChristopherNeural', label: 'Christopher · Deep Commanding (Ultron)' },
      { id: 'en-US-GuyNeural', label: 'Guy · Crisp Broadcast' },
      { id: 'en-GB-RyanNeural', label: 'Ryan · Steady British AI' },
      { id: 'en-US-AriaNeural', label: 'Aria · Clear Assistant' },
    ],
    elevenlabs_configured: false,
    default_elevenlabs_voice: 'pNInz6obpgDQGcFmaJgB',
    elevenlabs_voices: [],
  };
  let selectedVoiceKey = (function () {
    try {
      return localStorage.getItem('cv-voice-selection') || 'edge::en-US-ChristopherNeural';
    } catch (e) {
      return 'edge::en-US-ChristopherNeural';
    }
  })();
  let currentAudio = null;
  let currentObjectUrl = null;
  let speechAbort = null;
  let speakSeq = 0;

  function parseSelection(rawKey) {
    const raw = String(rawKey || '').trim();
    if (raw.includes('::')) {
      const idx = raw.indexOf('::');
      const provider = raw.slice(0, idx);
      const voiceId = raw.slice(idx + 2);
      if (provider === 'edge' || provider === 'elevenlabs' || provider === 'browser') {
        return { provider, voiceId };
      }
    }
    return {
      provider: ttsConfig.default_provider || 'edge',
      voiceId: ttsConfig.default_edge_voice || 'en-US-ChristopherNeural',
    };
  }

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));

  const MIC_SVG =
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="9"/>' +
    '<path d="M12 8v8"/>' +
    '<path d="M8 12h8"/>' +
    '</svg>';

  function stopSpeech() {
    speakSeq++;
    if (speechAbort) {
      try { speechAbort.abort(); } catch (e) {}
      speechAbort = null;
    }
    if (currentAudio) {
      try {
        currentAudio.pause();
        currentAudio.src = '';
      } catch (e) {}
      currentAudio = null;
    }
    if (currentObjectUrl) {
      try { URL.revokeObjectURL(currentObjectUrl); } catch (e) {}
      currentObjectUrl = null;
    }
    if (synth) {
      try { synth.cancel(); } catch (e) {}
    }
    setState(listening ? 'listening' : busy ? 'thinking' : 'idle');
  }

  function pickBrowserVoice() {
    if (!synth) return null;
    const voices = synth.getVoices() || [];
    return (
      voices.find(v => /^en/i.test(v.lang) && /david|george|neural|natural|sundar|oliver/i.test(v.name)) ||
      voices.find(v => /^en/i.test(v.lang)) ||
      null
    );
  }

  function speakBrowserFallback(text, mySeq) {
    if (!enabled || !synth || !text || mySeq !== speakSeq) return;
    try {
      synth.cancel();
      const cleaned = String(text).replace(/\s+/g, ' ').trim();
      const u = new SpeechSynthesisUtterance(cleaned);
      const voice = pickBrowserVoice();
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
      }
      u.rate = 1.05;
      u.pitch = 0.92;
      u.onstart = () => { if (mySeq === speakSeq) setState('speaking'); };
      u.onend = () => { if (mySeq === speakSeq) setState('idle'); };
      u.onerror = () => { if (mySeq === speakSeq) setState('idle'); };
      synth.speak(u);
    } catch (e) {
      if (mySeq === speakSeq) setState('idle');
    }
  }

  async function speak(text, overrideVoiceKey) {
    if (!enabled || !text) return;
    const cleaned = String(text).replace(/\s+/g, ' ').trim();
    if (!cleaned) return;

    stopSpeech();
    const mySeq = speakSeq;
    const chosen = parseSelection(overrideVoiceKey || selectedVoiceKey);

    if (chosen.provider === 'browser') {
      speakBrowserFallback(cleaned, mySeq);
      return;
    }

    const controller = new AbortController();
    speechAbort = controller;
    setState('speaking');

    try {
      const resp = await fetch('/api/ultron/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: cleaned,
          provider: chosen.provider,
          voice_id: chosen.voiceId,
        }),
        signal: controller.signal,
      });
      if (mySeq !== speakSeq || !enabled) return;
      if (!resp.ok) throw new Error('TTS HTTP ' + resp.status);

      const usedProvider = resp.headers.get('X-Ultron-TTS-Provider') || chosen.provider;
      const badge = $('cv-tts-badge');
      if (badge) {
        badge.textContent = usedProvider === 'elevenlabs' ? '11Labs HD' : 'Edge Neural';
        badge.className = 'cv-tts-badge is-hd';
      }

      const blob = await resp.blob();
      if (mySeq !== speakSeq || !enabled) return;

      const url = URL.createObjectURL(blob);
      currentObjectUrl = url;
      const audio = new Audio(url);
      currentAudio = audio;
      audio.onended = () => {
        if (mySeq === speakSeq) {
          if (currentObjectUrl) {
            try { URL.revokeObjectURL(currentObjectUrl); } catch (e) {}
            currentObjectUrl = null;
          }
          currentAudio = null;
          setState('idle');
        }
      };
      audio.onerror = () => {
        if (mySeq === speakSeq) {
          currentAudio = null;
          speakBrowserFallback(cleaned, mySeq);
        }
      };
      await audio.play();
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      if (mySeq === speakSeq && enabled) {
        speakBrowserFallback(cleaned, mySeq);
      }
    }
  }

  function setState(s) {
    const b = $('cv-mic');
    const st = $('cv-status');
    const chosen = parseSelection(selectedVoiceKey);
    const label = chosen.provider === 'elevenlabs' ? '11Labs HD' : chosen.provider === 'browser' ? 'Browser TTS' : 'Edge Neural';
    if (b) {
      b.dataset.s = s;
      b.title =
        s === 'listening' ? 'Ultron listening… click to stop' :
        s === 'thinking' ? 'Ultron processing…' :
        s === 'speaking' ? 'Ultron speaking (' + label + ')…' :
        'Talk to Ultron';
    }
    if (st) {
      st.dataset.s = s;
      st.textContent =
        s === 'listening' ? 'Listening…' :
        s === 'thinking' ? 'Processing…' :
        s === 'speaking' ? 'Speaking' :
        'Online';
    }
  }

  function updateVoiceControls() {
    const badge = $('cv-tts-badge');
    const sel = $('cv-voice');
    const chosen = parseSelection(selectedVoiceKey);
    if (badge) {
      if (chosen.provider === 'elevenlabs' && ttsConfig.elevenlabs_configured) {
        badge.textContent = '11Labs HD';
        badge.className = 'cv-tts-badge is-hd';
      } else if (chosen.provider === 'browser') {
        badge.textContent = 'Browser TTS';
        badge.className = 'cv-tts-badge is-local';
      } else {
        badge.textContent = 'Edge Neural';
        badge.className = 'cv-tts-badge is-hd';
      }
    }
    if (sel) {
      const edgeOpts = (ttsConfig.edge_voices || []).map(v => {
        const key = 'edge::' + v.id;
        return '<option value="' + esc(key) + '"' + (key === selectedVoiceKey ? ' selected' : '') + '>' + esc(v.label) + '</option>';
      }).join('');
      const elevenOpts = ttsConfig.elevenlabs_configured && Array.isArray(ttsConfig.elevenlabs_voices) && ttsConfig.elevenlabs_voices.length
        ? '<optgroup label="ElevenLabs HD (Optional)">' + ttsConfig.elevenlabs_voices.map(v => {
            const key = 'elevenlabs::' + v.id;
            return '<option value="' + esc(key) + '"' + (key === selectedVoiceKey ? ' selected' : '') + '>' + esc(v.label) + '</option>';
          }).join('') + '</optgroup>'
        : '';
      const browserKey = 'browser::default';
      const browserOpt = '<optgroup label="Fallback"><option value="' + browserKey + '"' + (browserKey === selectedVoiceKey ? ' selected' : '') + '>Browser Web Speech (Built-in)</option></optgroup>';
      sel.innerHTML = '<optgroup label="Edge Neural (Free)">' + edgeOpts + '</optgroup>' + elevenOpts + browserOpt;
      sel.disabled = false;
    }
  }

  async function loadVoiceConfig() {
    try {
      const r = await fetch('/api/ultron/voice-config', { cache: 'no-store' });
      if (!r.ok) return;
      const cfg = await r.json();
      if (cfg && typeof cfg === 'object') {
        ttsConfig = cfg;
        const chosen = parseSelection(selectedVoiceKey);
        if (chosen.provider === 'elevenlabs' && !cfg.elevenlabs_configured) {
          selectedVoiceKey = 'edge::' + (cfg.default_edge_voice || 'en-US-ChristopherNeural');
        } else if (!selectedVoiceKey || selectedVoiceKey === 'edge::en-US-ChristopherNeural') {
          const defVoice = cfg.default_edge_voice || 'en-US-ChristopherNeural';
          if (cfg.default_provider === 'elevenlabs' && cfg.elevenlabs_configured) {
            selectedVoiceKey = 'elevenlabs::' + (cfg.default_elevenlabs_voice || 'pNInz6obpgDQGcFmaJgB');
          } else {
            selectedVoiceKey = 'edge::' + defVoice;
          }
        }
        updateVoiceControls();
      }
    } catch (e) {}
  }

  function add(who, html, rawSpeechText) {
    const log = $('cv-log');
    if (!log) return null;
    const d = document.createElement('div');
    d.className = 'cv-m ' + who;
    d.innerHTML = html;
    if (who === 'bot' && rawSpeechText) {
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'cv-replay';
      playBtn.title = 'Play voice response';
      playBtn.setAttribute('aria-label', 'Play Ultron voice response');
      playBtn.textContent = 'Play';
      playBtn.onclick = () => {
        enabled = true;
        const muteBtn = $('cv-mute');
        if (muteBtn) muteBtn.textContent = 'Voice on';
        speak(rawSpeechText);
      };
      d.appendChild(playBtn);
    }
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
    return d;
  }

  function chips(arr) {
    const c = $('cv-chips');
    if (!c) return;
    c.innerHTML = '';
    (arr || []).slice(0, 4).forEach(t => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = t;
      b.onclick = () => ask(t);
      c.appendChild(b);
    });
  }

  function open() {
    const root = $('cv');
    if (root) root.classList.add('open');
  }

  async function ask(text) {
    const clean = String(text || '').trim();
    if (!clean || busy) return;
    busy = true;
    open();
    add('you', esc(clean));
    const bubble = add('bot', '<span class="cv-dot"></span><span class="cv-dot"></span><span class="cv-dot"></span>');
    setState('thinking');
    try {
      const r = await fetch('/api/ultron/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: clean, session_id: sid }),
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const res = await r.json();
      const reply = res.response || res.spoken_response || 'Ultron operational.';
      const toolsUsed = Array.isArray(res.tools_used) ? res.tools_used : [];
      const toolHtml = toolsUsed.length
        ? '<div class="cv-tools">' + toolsUsed.map(t => '<span class="cv-tool">⚡ ' + esc(t.tool) + '</span>').join('') + '</div>'
        : '';
      bubble.innerHTML = toolHtml + esc(reply);

      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'cv-replay';
      playBtn.title = 'Replay with Ultron voice';
      playBtn.setAttribute('aria-label', 'Replay Ultron voice');
      playBtn.textContent = 'Play';
      playBtn.onclick = () => {
        enabled = true;
        const muteBtn = $('cv-mute');
        if (muteBtn) muteBtn.textContent = 'Voice on';
        speak(res.spoken_response || reply);
      };
      bubble.appendChild(playBtn);

      speak(res.spoken_response || reply);

      const harnessUrl = res.data && res.data.harness_url ? res.data.harness_url : '/harness?session=' + encodeURIComponent(res.harness_session_id || sid);
      const harnessBarLink = $('cv-harness-link');
      if (harnessBarLink) harnessBarLink.href = harnessUrl;

      if (res.action === 'highlight_work') {
        window.dispatchEvent(new CustomEvent('crafti:work-updated', { detail: res.data || {} }));
        const link = document.createElement('a');
        link.href = (res.data && res.data.agency_url) || '/agency';
        link.textContent = 'Open Agency View';
        link.style.cssText = 'display:inline-block;margin:8px 6px 0 0;padding:4px 10px;border-radius:99px;border:1px solid rgba(248,113,113,0.45);color:#fecaca;text-decoration:none;font-size:11.5px;background:rgba(239,68,68,0.14);';
        bubble.appendChild(document.createElement('br'));
        bubble.appendChild(link);
      } else if (res.action === 'open_agency' && res.data && res.data.url) {
        const link = document.createElement('a');
        link.href = res.data.url;
        link.textContent = 'Open Agency View';
        link.style.cssText = 'display:inline-block;margin:8px 6px 0 0;padding:4px 10px;border-radius:99px;border:1px solid rgba(248,113,113,0.45);color:#fecaca;text-decoration:none;font-size:11.5px;background:rgba(239,68,68,0.14);';
        bubble.appendChild(document.createElement('br'));
        bubble.appendChild(link);
      }
      if (toolsUsed.length) {
        const dshLink = document.createElement('a');
        dshLink.href = harnessUrl;
        dshLink.textContent = 'Open in Harness';
        dshLink.style.cssText = 'display:inline-block;margin-top:8px;padding:4px 10px;border-radius:99px;border:1px solid rgba(196,181,253,0.45);color:#e9d5ff;text-decoration:none;font-size:11.5px;background:rgba(139,92,246,0.18);';
        if (!(res.action === 'highlight_work' || (res.action === 'open_agency' && res.data && res.data.url))) {
          bubble.appendChild(document.createElement('br'));
        }
        bubble.appendChild(dshLink);
      }
      chips(['Make a website', 'Audit security', 'Treasury balance', 'Stand down']);
    } catch (e) {
      bubble.innerHTML = 'Ultron neural link failed.';
      setState('idle');
    } finally {
      busy = false;
      if ($('cv-mic') && $('cv-mic').dataset.s === 'thinking') setState('idle');
    }
  }

  function listen() {
    if (listening) {
      try { if (rec) rec.stop(); } catch (e) {}
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      open();
      add('bot', 'Speech recognition unavailable. Type your command below.');
      return;
    }
    try {
      rec = new SR();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = 'en-US';
      rec.onstart = () => { listening = true; open(); setState('listening'); };
      rec.onerror = () => { listening = false; setState('idle'); };
      rec.onend = () => { listening = false; setState('idle'); };
      rec.onresult = e => {
        const t = e.results && e.results[0] && e.results[0][0] ? e.results[0][0].transcript : '';
        if (t) { open(); ask(t); }
      };
      rec.start();
    } catch (err) {
      listening = false;
      setState('idle');
    }
  }

  function mount() {
    if ($('cv')) return;
    const css = document.createElement('style');
    css.textContent = `
#cv{
  --cv-accent:#ef4444;
  --cv-accent-2:#f87171;
  --cv-glow:rgba(239,68,68,0.45);
  --cv-panel-bg:rgba(18,10,12,0.97);
  --cv-border:#451a1a;
  --cv-right:28px;
  --cv-bottom:28px;
  position:fixed;
  bottom:var(--cv-bottom);
  right:var(--cv-right);
  z-index:999;
  display:flex;
  flex-direction:column;
  align-items:flex-end;
  gap:12px;
  font-family:"Instrument Sans",system-ui,sans-serif;
  color:#fef2f2;
}
#cv-panel{
  display:none;
  width:368px;
  max-width:calc(100vw - 32px);
  height:500px;
  max-height:calc(100vh - 150px);
  background:var(--cv-panel-bg);
  backdrop-filter:blur(18px);
  border:1px solid var(--cv-border);
  border-radius:16px;
  box-shadow:0 20px 52px rgba(0,0,0,0.7),0 0 40px rgba(239,68,68,0.2);
  flex-direction:column;
  overflow:hidden;
}
#cv.open #cv-panel{display:flex;animation:cvIn .2s cubic-bezier(.2,.8,.2,1)}
@keyframes cvIn{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}
#cv-head{
  display:flex;align-items:center;justify-content:space-between;
  padding:11px 14px;border-bottom:1px solid var(--cv-border);
  background:linear-gradient(135deg,rgba(239,68,68,0.25),rgba(20,10,12,0.95));
}
.cv-brand{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.cv-brand-dot{
  width:9px;height:9px;border-radius:50%;
  background:var(--cv-accent);
  box-shadow:0 0 0 3px rgba(239,68,68,0.25),0 0 12px var(--cv-accent);
}
#cv-title{font-family:"Bricolage Grotesque",sans-serif;font-size:15px;font-weight:700;color:#fff}
#cv-status{font-size:11px;color:#fca5a5}
.cv-tts-badge{font-size:9.5px;font-weight:700;padding:2px 6px;border-radius:99px;letter-spacing:.03em;text-transform:uppercase}
.cv-tts-badge.is-hd{background:rgba(16,185,129,0.2);color:#6ee7b7;border:1px solid rgba(52,211,153,0.4)}
.cv-tts-badge.is-local{background:rgba(255,255,255,0.08);color:#fca5a5;border:1px solid var(--cv-border)}
.cv-actions{display:flex;gap:5px;flex-shrink:0}
#cv-head button{background:rgba(255,255,255,0.05);border:0;color:#fca5a5;cursor:pointer;padding:4px 8px;border-radius:6px;font-size:11.5px}
#cv-head button:hover{background:rgba(239,68,68,0.3);color:#fff}
#cv-voice-bar{display:flex;align-items:center;gap:8px;padding:7px 14px;border-bottom:1px solid rgba(69,26,26,0.75);background:rgba(14,7,9,0.85);font-size:11px;color:#fca5a5}
#cv-voice-bar label{white-space:nowrap;opacity:.85}
#cv-voice{flex:1;min-width:0;background:#1a0c0e;color:#fef2f2;border:1px solid var(--cv-border);border-radius:6px;padding:3px 7px;font:inherit;font-size:11.5px;outline:0}
#cv-log{flex:1;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:8px}
.cv-m{max-width:90%;padding:8px 12px;border-radius:12px;font-size:13px;line-height:1.45}
.cv-m.you{align-self:flex-end;background:linear-gradient(135deg,#dc2626,#ef4444);color:#fff}
.cv-m.bot{align-self:flex-start;background:#261315;border:1px solid rgba(239,68,68,0.25);color:#fecaca}
.cv-tools{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:5px}
.cv-tool{font-size:10px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;padding:1px 6px;border-radius:4px;background:rgba(139,92,246,0.2);border:1px solid rgba(196,181,253,0.35);color:#e9d5ff}
.cv-dsh-link{font-size:10.5px;color:#e9d5ff;text-decoration:none;padding:2px 7px;border-radius:6px;border:1px solid rgba(196,181,253,0.35);background:rgba(139,92,246,0.16);white-space:nowrap}
.cv-dsh-link:hover{background:rgba(139,92,246,0.35);color:#fff}
.cv-replay{display:inline-block;margin-left:8px;padding:1px 7px;border-radius:99px;border:1px solid rgba(248,113,113,0.45);background:rgba(239,68,68,0.16);color:#fecaca;font-size:10.5px;font-weight:600;cursor:pointer;vertical-align:baseline}
.cv-replay:hover{background:rgba(239,68,68,0.38);color:#fff}
.cv-dot{display:inline-block;width:6px;height:6px;margin:0 2px;border-radius:50%;background:#f87171;animation:cvb 1.1s infinite ease-in-out}
.cv-dot:nth-child(2){animation-delay:.15s}
.cv-dot:nth-child(3){animation-delay:.3s}
@keyframes cvb{0%,80%,100%{opacity:.3;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}
#cv-chips{display:flex;gap:6px;flex-wrap:wrap;padding:0 14px 10px}
#cv-chips button{background:rgba(239,68,68,0.1);border:1px solid var(--cv-border);color:#fca5a5;border-radius:99px;padding:4px 10px;cursor:pointer;font-size:11.5px}
#cv-chips button:hover{background:rgba(239,68,68,0.3);color:#fff}
#cv-form{display:flex;align-items:center;border-top:1px solid var(--cv-border);background:rgba(12,6,8,0.9)}
#cv-in{flex:1;background:none;border:0;color:#fff;padding:12px 14px;font:inherit;font-size:13px;outline:0}
#cv-send{background:none;border:0;color:#fca5a5;padding:0 14px;cursor:pointer;font-weight:600}
#cv-send:hover{color:#fff}
#cv-dock{display:flex;align-items:center;gap:10px;background:rgba(18,10,12,0.92);backdrop-filter:blur(12px);border:1px solid var(--cv-border);border-radius:99px;padding:5px 6px 5px 14px;box-shadow:0 10px 28px rgba(0,0,0,0.5),0 0 24px rgba(239,68,68,0.25)}
#cv-toggle{background:none;border:0;color:#fecaca;cursor:pointer;font-weight:600;font-size:12.5px}
#cv-mic{width:46px;height:46px;border-radius:50%;border:1px solid rgba(255,255,255,0.2);cursor:pointer;color:#fff;display:grid;place-items:center;background:linear-gradient(135deg,#dc2626,#f87171);box-shadow:0 0 15px rgba(239,68,68,0.6);transition:transform .16s}
#cv-mic:hover{transform:scale(1.06)}
#cv-mic[data-s=listening]{animation:cvp 1.1s infinite}
#cv-mic[data-s=speaking]{box-shadow:0 0 0 4px rgba(52,211,153,0.45),0 0 20px rgba(239,68,68,0.85)}
@keyframes cvp{0%{box-shadow:0 0 0 0 rgba(239,68,68,0.8)}70%{box-shadow:0 0 0 14px rgba(239,68,68,0)}100%{box-shadow:0 0 0 0 rgba(239,68,68,0)}}`;
    document.head.appendChild(css);

    const welcomeMsg = 'OpenUltron v1.1.0 online with Edge Neural TTS (free), optional ElevenLabs HD, and DeepSeek Harness. Ask about any agent, MCP tool, memory, or treasury, or delegate a task to CEO Elena.';

    const d = document.createElement('div');
    d.id = 'cv';
    d.innerHTML =
      '<div id="cv-panel" role="dialog" aria-label="OpenUltron Neural Interface">' +
        '<div id="cv-head">' +
          '<div class="cv-brand"><span class="cv-brand-dot"></span><b id="cv-title">OpenUltron</b><span class="cv-tts-badge is-hd" id="cv-tts-badge">Edge Neural</span><span id="cv-status" data-s="idle">Online</span></div>' +
          '<div class="cv-actions"><button id="cv-mute" type="button">Voice on</button><button id="cv-x" type="button">Close</button></div>' +
        '</div>' +
        '<div id="cv-voice-bar"><label for="cv-voice">Voice</label><select id="cv-voice" aria-label="Ultron TTS voice"><option value="edge::en-US-ChristopherNeural">Christopher · Deep Commanding (Ultron)</option></select><a class="cv-dsh-link" id="cv-harness-link" href="/harness?session=' + encodeURIComponent(sid) + '">DSH Chat</a></div>' +
        '<div id="cv-log" aria-live="polite"></div>' +
        '<div id="cv-chips"></div>' +
        '<form id="cv-form">' +
          '<input id="cv-in" placeholder="Ask Ultron or say command..." autocomplete="off" maxlength="500">' +
          '<button id="cv-send" type="submit">Send</button>' +
        '</form>' +
      '</div>' +
      '<div id="cv-dock">' +
        '<button id="cv-toggle" type="button"><span id="cv-dock-label">Ultron</span></button>' +
        '<button id="cv-mic" type="button" data-s="idle">' + MIC_SVG + '</button>' +
      '</div>';

    document.body.appendChild(d);
    add('bot', esc(welcomeMsg), welcomeMsg);
    chips(['Make a website', 'Audit security', 'Treasury balance', 'Stand down']);
    updateVoiceControls();
    loadVoiceConfig();

    $('cv-mic').onclick = () => { open(); listen(); };
    $('cv-toggle').onclick = () => d.classList.toggle('open');
    $('cv-x').onclick = () => d.classList.remove('open');
    $('cv-mute').onclick = e => {
      enabled = !enabled;
      e.target.textContent = enabled ? 'Voice on' : 'Voice off';
      if (!enabled) stopSpeech();
    };
    $('cv-voice').onchange = e => {
      selectedVoiceKey = e.target.value;
      try { localStorage.setItem('cv-voice-selection', selectedVoiceKey); } catch (err) {}
      updateVoiceControls();
    };
    $('cv-form').onsubmit = e => {
      e.preventDefault();
      const i = $('cv-in');
      const v = i.value;
      i.value = '';
      ask(v);
    };
  }

  function openWithPrompt(text) {
    open();
    const i = $('cv-in');
    if (i) {
      i.value = String(text || '');
      i.focus();
    }
  }

  return { speak, stopSpeech, ask, open, openWithPrompt, loadVoiceConfig, mount };
})();
