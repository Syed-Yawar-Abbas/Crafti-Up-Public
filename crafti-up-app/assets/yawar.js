(function(){
const l=document.createElement('link');l.rel='stylesheet';l.href='/assets/yawar.css';document.head.appendChild(l);
const h=document.createElement('div');
h.innerHTML=`<button class="yw-btn" id="yw-open" aria-expanded="false" aria-controls="yw"><i></i>Ask Yawar</button>
<section class="yw" id="yw" aria-label="Yawar, Chief of Operations"><h3>Yawar<small>Chief of Operations</small></h3>
<div class="yw-log" id="yw-log" aria-live="polite"><div class="bot">Hello, Chairman. Ask me for a status check or to start a board debate.</div></div>
<form class="yw-row" id="yw-form"><input id="yw-in" placeholder="Type a message" autocomplete="off" aria-label="Message to Yawar"><button type="button" id="yw-mic" title="Speak" aria-label="Speak">Mic</button><button type="submit">Send</button></form></section>`;
document.body.appendChild(h);
const $=s=>document.getElementById(s),log=$('yw-log');
const say=(t,me)=>{const d=document.createElement('div');d.className=me?'me':'bot';d.textContent=t;log.appendChild(d);log.scrollTop=log.scrollHeight};
$('yw-open').onclick=()=>{const on=$('yw').classList.toggle('on');$('yw-open').setAttribute('aria-expanded',on);if(on)$('yw-in').focus()};
async function send(t){say(t,1);try{const r=await fetch('/api/voice/command',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({transcript:t})});const j=await r.json();say(j.spoken_response||'No response.')}catch(e){say('I could not reach the server.')}}
$('yw-form').onsubmit=e=>{e.preventDefault();const v=$('yw-in').value.trim();if(!v)return;$('yw-in').value='';send(v)};
$('yw-mic').onclick=()=>{const S=window.SpeechRecognition||window.webkitSpeechRecognition;if(!S){say('Speech recognition is not supported in this browser.');return}
const r=new S();r.lang='en-US';r.onresult=e=>send(e.results[0][0].transcript);r.onerror=e=>say('Speech error: '+e.error);r.start();say('Listening...')};
})();
