import { describe, expect, it } from 'vitest';
import { parseBackground } from '../src/background.js';

describe('parseBackground (issue #166)', () => {
  it('classifies #hex colours of 3, 4, 6 and 8 digits', () => {
    expect(parseBackground('#0B2545')).toEqual({ kind: 'color', value: '#0B2545' });
    expect(parseBackground('#fff')).toEqual({ kind: 'color', value: '#fff' });
    expect(parseBackground('#ffffffff')).toEqual({ kind: 'color', value: '#ffffffff' });
    expect(parseBackground('#abcd')).toEqual({ kind: 'color', value: '#abcd' });
  });

  it('classifies functional colours', () => {
    expect(parseBackground('rgb(11, 37, 69)')).toEqual({ kind: 'color', value: 'rgb(11, 37, 69)' });
    expect(parseBackground('hsl(200, 50%, 40%)')).toEqual({ kind: 'color', value: 'hsl(200, 50%, 40%)' });
    expect(parseBackground('color-mix(in srgb, red 50%, blue)')).toEqual({
      kind: 'color',
      value: 'color-mix(in srgb, red 50%, blue)',
    });
  });

  it('classifies a named colour', () => {
    expect(parseBackground('darkblue')).toEqual({ kind: 'color', value: 'darkblue' });
  });

  it('classifies a relative image path', () => {
    expect(parseBackground('./images/title.jpg')).toEqual({ kind: 'image', value: './images/title.jpg' });
    expect(parseBackground('images/title-bg.svg')).toEqual({ kind: 'image', value: 'images/title-bg.svg' });
    expect(parseBackground('./clip.png?v=2')).toEqual({ kind: 'image', value: './clip.png?v=2' });
  });

  it('classifies an https image URL', () => {
    expect(parseBackground('https://example.com/bg.jpg')).toEqual({
      kind: 'image',
      value: 'https://example.com/bg.jpg',
    });
  });

  it('unwraps an optional url(...) wrapper', () => {
    expect(parseBackground('url(./images/title.jpg)')).toEqual({ kind: 'image', value: './images/title.jpg' });
    expect(parseBackground('url("./images/title.jpg")')).toEqual({ kind: 'image', value: './images/title.jpg' });
    expect(parseBackground("url('#0B2545')")).toEqual({ kind: 'color', value: '#0B2545' });
  });

  it('rejects http, protocol-relative and data: values', () => {
    expect(parseBackground('http://example.com/bg.jpg')).toBeNull();
    expect(parseBackground('//example.com/bg.jpg')).toBeNull();
    expect(parseBackground('data:image/png;base64,abcd')).toBeNull();
  });

  it('rejects an empty value', () => {
    expect(parseBackground('')).toBeNull();
    expect(parseBackground('   ')).toBeNull();
    expect(parseBackground('url()')).toBeNull();
  });
});
