// Push-to-talk voice over WebRTC, played through a walkie-talkie filter.
// Signalling goes through the game server (the 'rtc' message), audio goes peer to peer.
//
// One side calls, the other answers: the player with the lower id adds the audio
// transceiver and makes the offer; the other side upgrades the offered transceiver to
// send as well. This avoids offer glare entirely. Signals are handled strictly in order,
// and anything that arrives before the connection (or its remote description) exists is
// kept until it can be used.

import { audio } from './audio.js';

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];

export class Voice {
  constructor(net, { onState } = {}) {
    this.net = net;
    this.onState = onState || (() => {});
    this.pc = null;
    this.mic = null;
    this.track = null;
    this.caller = false;
    this.talking = false;
    this.status = 'off';
    this.remoteEl = null;
    this.remoteSrc = null;
    this.pendingStream = null;
    this.peerId = null;
    this.early = [];
    this.lateCandidates = [];
    this.queue = Promise.resolve();
  }

  /** Start a connection with the partner. Called when an online game starts. */
  start(myId, peerId) {
    if (!this.net.online || !peerId) return;
    this.stop(true);
    this.peerId = peerId;
    this.caller = myId < peerId;
    const pc = (this.pc = new RTCPeerConnection({ iceServers: ICE }));
    pc.onicecandidate = (e) => e.candidate && this.net.send({ t: 'rtc', data: { candidate: e.candidate } });
    pc.ontrack = (e) => this.attachRemote(e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      this.status = pc.connectionState;
      this.onState(this.status);
      // A dropped network path: the caller asks for fresh candidates.
      if (pc.connectionState === 'failed' && this.caller && pc === this.pc) pc.restartIce();
    };
    if (this.caller) {
      pc.onnegotiationneeded = async () => {
        try {
          await pc.setLocalDescription();
          this.net.send({ t: 'rtc', data: { description: pc.localDescription } });
        } catch (err) {
          console.warn('voice offer', err);
        }
      };
      // Reuse a microphone captured for an earlier connection (after a restart or a rejoin).
      pc.addTransceiver(this.track || 'audio', { direction: 'sendrecv', streams: this.mic ? [this.mic] : [] });
    }
    // Replay anything the partner sent before this connection existed.
    const early = this.early;
    this.early = [];
    for (const d of early) this.onSignal(d);
  }

  /** Signals are handled one at a time, in the order they arrived. */
  onSignal(data) {
    this.queue = this.queue.then(() => this.handleSignal(data)).catch((err) => console.warn('voice signal', err));
    return this.queue;
  }

  async handleSignal(data) {
    if (!data) return;
    const pc = this.pc;
    if (!pc) {
      // The partner can start a moment before we do.
      this.early.push(data);
      return;
    }
    if (data.description) {
      const d = data.description;
      if (d.type === 'offer' && this.caller) return; // Only the caller makes offers.
      await pc.setRemoteDescription(d);
      if (d.type === 'offer') {
        // Send as well as receive on the offered audio line, with the mic if we already have it.
        for (const t of pc.getTransceivers()) {
          if (t.receiver.track?.kind !== 'audio') continue;
          t.direction = 'sendrecv';
          if (this.track && t.sender.track !== this.track) await t.sender.replaceTrack(this.track);
        }
        await pc.setLocalDescription();
        this.net.send({ t: 'rtc', data: { description: pc.localDescription } });
      }
      const waiting = this.lateCandidates;
      this.lateCandidates = [];
      for (const c of waiting) await pc.addIceCandidate(c).catch((err) => console.warn('ice', err));
    } else if (data.candidate) {
      if (!pc.remoteDescription) {
        // A candidate can overtake the description it belongs to.
        this.lateCandidates.push(data.candidate);
        return;
      }
      await pc.addIceCandidate(data.candidate).catch((err) => console.warn('ice', err));
    }
  }

  attachRemote(stream) {
    // The audio context only exists after a user gesture: keep the stream until then.
    this.pendingStream = stream;
    if (!audio.ctx) return;
    this.pendingStream = null;
    // Chrome only feeds remote WebRTC audio into Web Audio while a media element plays it.
    if (!this.remoteEl) {
      this.remoteEl = new Audio();
      this.remoteEl.muted = true;
      this.remoteEl.autoplay = true;
    }
    this.remoteEl.srcObject = stream;
    this.remoteEl.play().catch(() => {});
    if (this.remoteSrc) this.remoteSrc.disconnect();
    this.remoteSrc = audio.ctx.createMediaStreamSource(stream);
    this.remoteSrc.connect(audio.radioChain());
  }

  /** Attach a stream that arrived before audio was unlocked. Cheap to call every frame. */
  flush() {
    if (this.pendingStream && audio.ctx) this.attachRemote(this.pendingStream);
  }

  /** Ask for the microphone the first time the player presses the talk key. */
  async ensureMic() {
    if (this.track) return true;
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      this.track = this.mic.getAudioTracks()[0];
      this.track.enabled = false;
      // Put the mic on the audio line. Without a line yet (no offer received), the
      // answer will pick the track up when the offer arrives.
      const tr = this.pc?.getTransceivers().find((t) => t.receiver.track?.kind === 'audio');
      if (tr) await tr.sender.replaceTrack(this.track);
      return true;
    } catch (err) {
      console.warn('mic', err);
      return false;
    }
  }

  async setTalking(on) {
    if (on === this.talking) return this.talking;
    if (on) {
      const ok = await this.ensureMic();
      if (!ok) return false;
    }
    this.talking = on;
    if (this.track) this.track.enabled = on;
    this.net.send({ t: 'ptt', on });
    audio.squelch(on);
    return on;
  }

  stop(keepEarly = false) {
    if (!keepEarly) this.early = [];
    this.lateCandidates = [];
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
    this.pendingStream = null;
    if (this.remoteSrc) {
      this.remoteSrc.disconnect();
      this.remoteSrc = null;
    }
    this.status = 'off';
  }
}
