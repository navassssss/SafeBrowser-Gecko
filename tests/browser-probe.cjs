// adb reverse tcp:18766 tcp:18766, then open http://127.0.0.1:18766/ in the test APK.
const http = require('node:http');
const script = `
(async () => {
 const results = {};
 for (const name of ['AudioContext','RTCPeerConnection','MediaSource']) {
   try { new window[name](); results[name] = 'ALLOWED'; } catch(e) { results[name] = e.name; }
 }
 try { speechSynthesis.speak(new SpeechSynthesisUtterance('test')); results.speech = 'ALLOWED'; }
 catch(e) { results.speech = e.name; }
 try { await new Audio().play(); results.detachedAudio = 'ALLOWED'; } catch(e) { results.detachedAudio = e.name; }
 try { await fetch('/voice'); results.audioFetch = 'ALLOWED'; } catch(e) { results.audioFetch = 'blocked'; }
 results.textFetch = await (await fetch('/text')).text();
 results.canvas = !!document.createElement('canvas').getContext('2d');
 results.gameEngine = await new Promise(resolve => {
   const s = document.createElement('script'); s.src = '/phaser.min.js';
   s.onload = () => resolve('ALLOWED'); s.onerror = () => resolve('blocked'); document.head.appendChild(s);
 });
 const iframe = document.createElement('iframe'); iframe.src = 'https://poki.com/game'; document.body.appendChild(iframe);
 await new Promise(r => setTimeout(r, 100)); results.gameEmbedHidden = iframe.hidden;
 const host = document.createElement('div'); document.body.appendChild(host);
 const shadow = host.attachShadow({mode:'closed'}); const audio = document.createElement('audio'); shadow.appendChild(audio);
 try { await audio.play(); results.shadowAudio = 'ALLOWED'; } catch(e) { results.shadowAudio = e.name; }
 document.getElementById('result').textContent = JSON.stringify(results);
 await fetch('/report', {method:'POST', body:JSON.stringify(results)});
})().catch(e => fetch('/report', {method:'POST',body:JSON.stringify({error:String(e), stack:e.stack})}));`;
const server = http.createServer((req, res) => {
    if (req.url === '/report') {
        let body = ''; req.on('data', chunk => body += chunk); req.on('end', () => {
            console.log('BROWSER_RESULT ' + body); res.end('ok');
        }); return;
    }
    if (req.url === '/probe.js') { res.setHeader('Content-Type', 'application/javascript'); res.end(script); return; }
    if (req.url === '/phaser.min.js') { res.setHeader('Content-Type', 'application/javascript'); res.end('window.gameStarted=true;'); return; }
    if (req.url === '/voice') { res.setHeader('Content-Type', 'audio/mpeg'); res.end('test'); return; }
    if (req.url === '/text') { res.setHeader('Content-Type', 'text/plain'); res.end('text works'); return; }
    res.setHeader('Content-Type', 'text/html');
    res.setHeader('Content-Security-Policy', "script-src 'self'; object-src 'none'");
    res.end('<!doctype html><title>Blocking regression probe</title><h1>Parent page remains accessible</h1><pre id="result">Running</pre><script src="/probe.js"></script>');
});
server.listen(18766, '127.0.0.1', () => console.log('Probe server listening on 18766'));
