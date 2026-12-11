// Shared constants. Keep these UUIDs in sync with firmware/include/config.h.
export const UUIDS = {
  customService: '5f1b0001-7a3c-4d2e-9b6f-1a2b3c4d5e6f',
  rx: '5f1b0002-7a3c-4d2e-9b6f-1a2b3c4d5e6f',
  tx: '5f1b0003-7a3c-4d2e-9b6f-1a2b3c4d5e6f',
  caps: '5f1b0004-7a3c-4d2e-9b6f-1a2b3c4d5e6f'
};

export const DEFAULTS = {
  maxSpm: 180,
  minSpm: 10,
  rampMs: 400,
  stepMs: 50,
  tickMs: 50,
  namePrefixes: ['TC-Rate', 'LVS-']
};

export const STORAGE = {
  wsUrl: 'tcrate.wsUrl',
  offset: 'tcrate.offset',
  gain: 'tcrate.gain',
  lastWave: 'tcrate.lastWave'
};
