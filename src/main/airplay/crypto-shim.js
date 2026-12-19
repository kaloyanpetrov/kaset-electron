'use strict';
// AirPlay 2 encrypts everything with ChaCha20-Poly1305. Node has it, but Electron is built
// on BoringSSL, which doesn't offer it through createCipheriv ("Unknown cipher"). This adds
// just that one algorithm, backed by @noble/ciphers, and leaves all others alone.
const crypto = require('crypto');
const { syncBuiltinESMExports } = require('module');
const { chacha20poly1305 } = require('@noble/ciphers/chacha.js');

const NAME = 'chacha20-poly1305';
const TAG = 16;

// Each message is passed to update() in one piece, so the work can wait until final().
class Cipher {
  constructor(keyBytes, nonce) {
    this.key = keyBytes;
    this.nonce = nonce;
    this.parts = [];
  }
  setAAD(aad) {
    this.aad = aad;
    return this;
  }
  update(data) {
    this.parts.push(Buffer.from(data));
    return Buffer.alloc(0);
  }
  final() {
    const sealed = Buffer.from(chacha20poly1305(this.key, this.nonce, this.aad).encrypt(Buffer.concat(this.parts)));
    this.tag = sealed.subarray(sealed.length - TAG);
    return sealed.subarray(0, sealed.length - TAG);
  }
  getAuthTag() {
    return this.tag;
  }
}

// The library uses what update() returns and only then calls final() to check the tag,
// so here the work, and the check, happen in update().
class Decipher {
  constructor(keyBytes, nonce) {
    this.key = keyBytes;
    this.nonce = nonce;
  }
  setAAD(aad) {
    this.aad = aad;
    return this;
  }
  setAuthTag(tag) {
    this.tag = tag;
    return this;
  }
  update(data) {
    return Buffer.from(chacha20poly1305(this.key, this.nonce, this.aad).decrypt(Buffer.concat([data, this.tag])));
  }
  final() {
    return Buffer.alloc(0);
  }
}

function install() {
  const { createCipheriv, createDecipheriv } = crypto;
  crypto.createCipheriv = (name, k, iv, opts) => (name === NAME ? new Cipher(k, iv) : createCipheriv(name, k, iv, opts));
  crypto.createDecipheriv = (name, k, iv, opts) => (name === NAME ? new Decipher(k, iv) : createDecipheriv(name, k, iv, opts));
  // ES modules that import { createCipheriv } from 'node:crypto' see the new functions too.
  syncBuiltinESMExports();
}

module.exports = { install, Cipher, Decipher };
