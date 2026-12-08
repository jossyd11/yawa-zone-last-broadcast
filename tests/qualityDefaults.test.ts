import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { DEVICE_THRESHOLDS, dataSaverOn, defaultTier, isLowEndDevice, startTier, type DeviceHints } from '../src/core/platform/qualityDefaults';

const desktop: DeviceHints = { coarsePointer: false, deviceMemory: 8, cores: 8 };

describe('quality defaults', () => {
  it('phones and weak devices start on low, everything else on medium', () => {
    expect(defaultTier(desktop)).toBe('medium');
    expect(defaultTier({ ...desktop, coarsePointer: true })).toBe('low');
    expect(defaultTier({ ...desktop, deviceMemory: DEVICE_THRESHOLDS.lowMemoryGb - 1 })).toBe('low');
    expect(defaultTier({ ...desktop, cores: DEVICE_THRESHOLDS.lowCores - 1 })).toBe('low');
    expect(defaultTier({ ...desktop, deviceMemory: DEVICE_THRESHOLDS.lowMemoryGb, cores: DEVICE_THRESHOLDS.lowCores })).toBe('medium');
  });

  it('missing or junk hints never count against a device', () => {
    for (const v of [undefined, NaN, 0, -1, Infinity]) {
      expect(isLowEndDevice({ coarsePointer: false, deviceMemory: v, cores: v })).toBe(false);
    }
  });

  it('a saved choice always wins over the default (unless data saver is on)', () => {
    fc.assert(fc.property(
      fc.constantFrom('low', 'medium', 'high'),
      fc.boolean(), fc.option(fc.integer({ min: 0, max: 16 }), { nil: undefined }), fc.option(fc.integer({ min: 0, max: 32 }), { nil: undefined }),
      (saved, coarse, mem, cores) => startTier(saved, { coarsePointer: coarse, deviceMemory: mem, cores }, false) === saved,
    ));
  });

  it('an unknown saved value falls back to the default', () => {
    expect(startTier('ultra', desktop, false)).toBe('medium');
    expect(startTier(null, { coarsePointer: true }, false)).toBe('low');
  });

  it('data saver always starts on low', () => {
    fc.assert(fc.property(fc.option(fc.constantFrom('low', 'medium', 'high', 'x'), { nil: null }), fc.boolean(),
      (saved, coarse) => startTier(saved, { coarsePointer: coarse }, true) === 'low'));
  });

  it('data saver: the saved setting wins, else the browser hint', () => {
    expect(dataSaverOn('1', { coarsePointer: false })).toBe(true);
    expect(dataSaverOn('0', { coarsePointer: false, saveData: true })).toBe(false);
    expect(dataSaverOn(null, { coarsePointer: false, saveData: true })).toBe(true);
    expect(dataSaverOn('', { coarsePointer: false })).toBe(false);
  });
});
