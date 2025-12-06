// ---------------- CONFIG ----------------
const WS_URL = 'wss://omegle-server-5i11.onrender.com'; // <-- PONÉ AQUÍ TU URL si es distinta
const STUN_SERVERS = [{urls: 'stun:stun.l.google.com:19302'}];
// ----------------------------------------

/* DOM */
const connectBtn = document.getElementById('connectBtn');
const nextBtn = document.getElementById('nextBtn');
const leaveBtn = document.getElementById('leaveBtn');
const messagesEl = document.getElementById('messages');
const remoteVideo = document.getElementById('remoteVideo');
const messageInput = document.getElementById('messageInput');
const sendBtn = document.getElementById('sendBtn');
const overlayStatus = document.getElementById('overlayStatus');
const serverUrlEl = document.getElementById('serverUrlEl');
const themeToggle = document.getElementById('themeToggle');

serverUrlEl.textContent = WS_URL;

/* state */
let localStream = null;
let pc = null;
let ws = null;
let partnerConnected = false;

/* helpers */
function logMessage(txt){
  const d = document.createElement('div');
  d.className = 'msg';
  d.textContent = txt;
  messagesEl.prepend(d);
}
function setStatus(txt){ overlayStatus.textContent = txt; }

/* cleanup local stream */
function stopLocalStream(){
  if(localStream){
    localStream.getTracks().forEach(t=>t.stop());
    localStream = null;
  }
  if(remoteVideo) remoteVideo.srcObject = null;
}

/* WebSocket signaling */
function createWebSocket(){
  if(ws && ws.readyState === WebSocket.OPEN) return;

  ws = new WebSocket(WS_URL);

  ws.onopen = () => {
    console.log('WS open');
    logMessage('Conectado al servidor websocket...');
    setStatus('Conectado (esperando pareja)');
    // Tell server we want to start/pair
    ws.send(JSON.stringify({type:'start'}));
  };

  ws.onmessage = async (evt) => {
    let data = null;
    try { data = JSON.parse(evt.data); } catch(e){ console.warn('msg not json', evt.data); return; }

    console.log('WS msg', data);
    if(data.type === 'paired' || data.type === 'partner' || data.type === 'status' && data.status === 'paired'){
      // server says we have a partner
      partnerConnected = true;
      setStatus('Pareado, intercambiando señal...');
      // create peer connection and (if caller) start offer
      if(!pc) await startPeerConnection();
    }
    else if(data.type === 'offer'){
      // remote sent SDP offer
      if(!pc) await startPeerConnection(false);
      await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      ws.send(JSON.stringify({type:'answer', sdp: pc.localDescription}));
    }
    else if(data.type === 'answer'){
      await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
    }
    else if(data.type === 'ice'){
      if(pc && data.candidate){
        try{ await pc.addIceCandidate(data.candidate); }catch(e){ console.warn('ICE add err', e); }
      }
    }
    else if(data.type === 'text'){
      logMessage('Extraño: ' + (data.text||''));
    }
    else if(data.type === 'leave'){
      logMessage('Tu pareja se desconectó.');
      cleanupAfterLeave();
    }
    else if(data.type === 'info'){
      if(data.msg) logMessage(data.msg);
    }
  };

  ws.onclose = () => {
    console.log('WS close');
    logMessage('Conexión WebSocket cerrada.');
    setStatus('Desconectado');
    partnerConnected = false;
  };

  ws.onerror = (e) => {
    console.error('WS error', e);
    logMessage('Error de WebSocket');
    setStatus('Error WS');
  };
}

/* WebRTC */
async function startPeerConnection(makeOffer = true){
  pc = new RTCPeerConnection({iceServers: STUN_SERVERS});

  pc.ontrack = (e) => {
    // show remote
    remoteVideo.srcObject = e.streams[0];
  };

  pc.onicecandidate = (e) => {
    if(e.candidate && ws && ws.readyState === WebSocket.OPEN){
      ws.send(JSON.stringify({type:'ice', candidate: e.candidate}));
    }
  };

  // get local media (we can keep local hidden if you want)
  try{
    localStream = await navigator.mediaDevices.getUserMedia({video:true,audio:true});
    // add tracks to pc
    localStream.getTracks().forEach(t => pc.addTrack(t, localStream));
  }catch(e){
    console.warn('No se pudo acceder a la camara/mic:', e);
    logMessage('No se pudo acceder a la cámara. Permisos denegados o no disponible.');
  }

  if(makeOffer){
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    // send offer to server to forward to partner
    if(ws && ws.readyState === WebSocket.OPEN){
      ws.send(JSON.stringify({type:'offer', sdp: pc.localDescription}));
    }
  }

  setStatus('Intercambiando señal (WebRTC)...');
}

/* UI actions */
connectBtn.addEventListener('click', async () => {
  connectBtn.disabled = true;
  logMessage('Conectando al servidor...');
  createWebSocket();
  // after ws opens it will send start
  nextBtn.disabled = false;
  leaveBtn.disabled = false;
});

nextBtn.addEventListener('click', () => {
  logMessage('Solicitud: siguiente.');
  if(ws && ws.readyState === WebSocket.OPEN){
    ws.send(JSON.stringify({type:'next'}));
    // close current pc if exists
    if(pc){ try{ pc.close(); }catch(e){} pc = null; remoteVideo.srcObject = null; }
    setStatus('Buscando nueva pareja...');
  } else {
    logMessage('No estás conectado al servidor.');
  }
});

leaveBtn.addEventListener('click', () => {
  logMessage('Solicitado salir.');
  if(ws && ws.readyState === WebSocket.OPEN){
    ws.send(JSON.stringify({type:'leave'}));
    ws.close();
  }
  cleanupAfterLeave();
});

sendBtn.addEventListener('click', () => {
  const text = messageInput.value.trim();
  if(!text) return;
  logMessage('Tú: ' + text);
  if(ws && ws.readyState === WebSocket.OPEN){
    ws.send(JSON.stringify({type:'text', text}));
  } else logMessage('No conectado al servidor.');
  messageInput.value = '';
});
messageInput.addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ sendBtn.click(); }});

/* cleanup */
function cleanupAfterLeave(){
  stopLocalStream();
  if(pc){ try{ pc.close(); }catch(e){} pc = null; }
  remoteVideo.srcObject = null;
  connectBtn.disabled = false;
  nextBtn.disabled = true;
  leaveBtn.disabled = true;
  setStatus('Desconectado');
  partnerConnected = false;
}

/* close on page hide */
window.addEventListener('pagehide', cleanupAfterLeave);
window.addEventListener('beforeunload', cleanupAfterLeave);

/* theme */
themeToggle && themeToggle.addEventListener('click', ()=>{
  document.documentElement.classList.toggle('light');
  themeToggle.textContent = document.documentElement.classList.contains('light') ? '🌞' : '🌙';
});
