'use strict';
// Buffer between the captured audio, which arrives in bursts on the sound card's clock, and
// the AirPlay stream, which must get a packet every 352 frames on the network clock.
const FRAME_BYTES = 4; // 16-bit stereo
const bytes = (ms) => Math.round(44.1 * ms) * FRAME_BYTES;

class PcmQueue {
  constructor({ startMs = 120, maxMs = 600 } = {}) {
    this.start = bytes(startMs);
    this.max = bytes(maxMs);
    this.chunks = [];
    this.length = 0;
    this.filling = true;
  }

  push(chunk) {
    this.chunks.push(chunk);
    this.length += chunk.length;
    // The two clocks drift apart slowly; drop the oldest audio rather than fall behind.
    if (this.length > this.max) this._take(this.length - this.start);
  }

  /** Exactly `size` bytes: audio when there is enough, silence while the buffer refills. */
  read(size) {
    if (this.filling && this.length >= Math.max(this.start, size)) this.filling = false;
    if (!this.filling && this.length < size) this.filling = true;
    return this.filling ? Buffer.alloc(size) : this._take(size);
  }

  _take(size) {
    const out = Buffer.alloc(size);
    let done = 0;
    while (done < size) {
      const head = this.chunks[0];
      const n = Math.min(head.length, size - done);
      head.copy(out, done, 0, n);
      done += n;
      if (n === head.length) this.chunks.shift();
      else this.chunks[0] = head.subarray(n);
    }
    this.length -= size;
    return out;
  }
}

module.exports = { PcmQueue };
