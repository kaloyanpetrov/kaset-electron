'use strict';
// Hidden page that records the playback page's sound (only Kaset's, not the whole PC's) and
// hands it over as 44.1 kHz 16-bit stereo, the format AirPlay speakers take.
const WORKLET = `
const FRAMES = 1024;
class Pcm extends AudioWorkletProcessor {
  constructor() { super(); this.out = new Int16Array(FRAMES * 2); this.n = 0; }
  process([input]) {
    const left = input[0];
    if (!left) return true;
    const right = input[1] || left;
    for (let i = 0; i < left.length; i++) {
      this.out[this.n++] = Math.max(-1, Math.min(1, left[i])) * 32767;
      this.out[this.n++] = Math.max(-1, Math.min(1, right[i])) * 32767;
      if (this.n === this.out.length) {
        this.port.postMessage(this.out.buffer, [this.out.buffer]);
        this.out = new Int16Array(FRAMES * 2);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm', Pcm);`;

let audioPort = null;
let context = null;
let stream = null;

window.addEventListener('message', (e) => {
  if (e.source === window && e.data === 'kaset-audio-port') audioPort = e.ports[0];
});

// Called from the main process with a user gesture, which getDisplayMedia insists on.
window.startCapture = async () => {
  window.stopCapture();
  const s = await navigator.mediaDevices.getDisplayMedia({
    video: true, // getDisplayMedia refuses audio on its own
    audio: { channelCount: 2, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  stream = s;
  const [track] = s.getAudioTracks();
  if (!track) throw new Error('no audio track');
  s.getVideoTracks().forEach((t) => {
    t.enabled = false;
    t.applyConstraints({ width: 16, height: 16, frameRate: 1 }).catch(() => {});
  });
  track.addEventListener('ended', () => stream === s && window.captureBridge.ended());
  // No output device: this page only records, and the PC may not even have speakers.
  context = new AudioContext({ sampleRate: 44100, latencyHint: 'playback', sinkId: { type: 'none' } });
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
  await context.audioWorklet.addModule(url);
  URL.revokeObjectURL(url);
  const node = new AudioWorkletNode(context, 'pcm', { numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
  node.port.onmessage = (e) => audioPort?.postMessage(e.data);
  context.createMediaStreamSource(new MediaStream([track])).connect(node);
  node.connect(context.destination); // keeps the graph running
  await context.resume();
  return true;
};

window.stopCapture = () => {
  const s = stream;
  stream = null;
  s?.getTracks().forEach((t) => t.stop());
  context?.close().catch(() => {});
  context = null;
};
