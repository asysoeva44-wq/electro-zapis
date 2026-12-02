import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';

describe('loadConfig publicUrl', () => {
  it('is null when neither PUBLIC_URL nor RENDER_EXTERNAL_URL is set', () => {
    expect(loadConfig({}).publicUrl).toBeNull();
  });

  it('falls back to RENDER_EXTERNAL_URL when PUBLIC_URL is unset', () => {
    expect(loadConfig({ RENDER_EXTERNAL_URL: 'https://electro-zapis.onrender.com' }).publicUrl).toBe('https://electro-zapis.onrender.com');
  });

  it('prefers PUBLIC_URL over RENDER_EXTERNAL_URL', () => {
    const cfg = loadConfig({ PUBLIC_URL: 'https://zapis.example.ru/', RENDER_EXTERNAL_URL: 'https://electro-zapis.onrender.com' });
    expect(cfg.publicUrl).toBe('https://zapis.example.ru/');
  });

  it('reads PORT and falls back to 3000', () => {
    expect(loadConfig({ PORT: '10000' }).port).toBe(10000);
    expect(loadConfig({}).port).toBe(3000);
  });
});
