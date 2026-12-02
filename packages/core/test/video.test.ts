import { describe, expect, it } from 'vitest';
import { classifyVideoUrl, videoEmbedHtml } from '../src/video.js';

describe('classifyVideoUrl — YouTube (issue #163)', () => {
  it('accepts watch URLs, any subdomain, v in any position, extra params', () => {
    expect(classifyVideoUrl('https://www.youtube.com/watch?v=jNQXAC9IVRw')).toEqual({
      kind: 'youtube',
      src: 'https://www.youtube-nocookie.com/embed/jNQXAC9IVRw',
      title: 'YouTube video',
    });
    expect(classifyVideoUrl('https://youtube.com/watch?v=jNQXAC9IVRw')).toMatchObject({ kind: 'youtube' });
    expect(classifyVideoUrl('https://m.youtube.com/watch?v=jNQXAC9IVRw')).toMatchObject({ kind: 'youtube' });
    expect(classifyVideoUrl('https://www.youtube.com/watch?list=PLx&t=10s&v=jNQXAC9IVRw')).toMatchObject({
      kind: 'youtube',
      src: 'https://www.youtube-nocookie.com/embed/jNQXAC9IVRw',
    });
    expect(classifyVideoUrl('https://www.youtube.com/watch?v=jNQXAC9IVRw&t=42s')).toMatchObject({ kind: 'youtube' });
  });

  it('accepts youtu.be, /embed/, /v/, /shorts/, and the nocookie embed form', () => {
    for (const url of [
      'https://youtu.be/jNQXAC9IVRw',
      'https://www.youtube.com/embed/jNQXAC9IVRw',
      'https://www.youtube.com/v/jNQXAC9IVRw',
      'https://www.youtube.com/shorts/jNQXAC9IVRw',
      'https://www.youtube-nocookie.com/embed/jNQXAC9IVRw',
    ]) {
      expect(classifyVideoUrl(url)).toEqual({
        kind: 'youtube',
        src: 'https://www.youtube-nocookie.com/embed/jNQXAC9IVRw',
        title: 'YouTube video',
      });
    }
  });

  it('is case-insensitive on the scheme and host', () => {
    expect(classifyVideoUrl('HTTPS://WWW.YOUTUBE.COM/watch?v=jNQXAC9IVRw')).toMatchObject({ kind: 'youtube' });
  });

  it('rejects a watch URL with no v, a short ID, or an http scheme', () => {
    expect(classifyVideoUrl('https://www.youtube.com/watch')).toBeNull();
    expect(classifyVideoUrl('https://www.youtube.com/watch?v=jNQXAC9IVR')).toBeNull();
    expect(classifyVideoUrl('https://www.youtube.com/watch?v=jNQXAC9IVRwX')).toBeNull();
    // http would be blocked as mixed content on an https page.
    expect(classifyVideoUrl('http://www.youtube.com/watch?v=jNQXAC9IVRw')).toBeNull();
  });
});

describe('classifyVideoUrl — Vimeo (issue #163)', () => {
  it('accepts vimeo.com/ID and player.vimeo.com/video/ID', () => {
    expect(classifyVideoUrl('https://vimeo.com/123456789')).toEqual({
      kind: 'vimeo',
      src: 'https://player.vimeo.com/video/123456789',
      title: 'Vimeo video',
    });
    expect(classifyVideoUrl('https://player.vimeo.com/video/123456789')).toMatchObject({ kind: 'vimeo' });
  });

  it('rejects a non-numeric ID and a channel path', () => {
    expect(classifyVideoUrl('https://vimeo.com/abc')).toBeNull();
    expect(classifyVideoUrl('https://vimeo.com/channels/staffpicks/123456789')).toBeNull();
  });
});

describe('classifyVideoUrl — local files (issue #163)', () => {
  it('accepts a relative .mp4 / .webm path, in any case, with a query or fragment', () => {
    expect(classifyVideoUrl('./videos/clip.mp4')).toEqual({ kind: 'local', src: './videos/clip.mp4', title: 'Video' });
    expect(classifyVideoUrl('clip.webm')).toMatchObject({ kind: 'local', src: 'clip.webm' });
    expect(classifyVideoUrl('./CLIP.MP4')).toMatchObject({ kind: 'local' });
    expect(classifyVideoUrl('./clip.mp4?t=2')).toMatchObject({ kind: 'local', src: './clip.mp4?t=2' });
    expect(classifyVideoUrl('./clip.mp4#t=2')).toMatchObject({ kind: 'local' });
    expect(classifyVideoUrl('/videos/clip.mp4')).toMatchObject({ kind: 'local' });
  });

  it('accepts a semicolon in the path: the marker never splits on `;`', () => {
    expect(classifyVideoUrl('./clip;v2.mp4')).toMatchObject({ kind: 'local' });
  });

  it('rejects a remote .mp4, a protocol-relative URL, and a non-video extension', () => {
    expect(classifyVideoUrl('https://example.com/clip.mp4')).toBeNull();
    expect(classifyVideoUrl('//cdn.example.com/clip.mp4')).toBeNull();
    expect(classifyVideoUrl('./clip.mov')).toBeNull();
    expect(classifyVideoUrl('./clip.avi')).toBeNull();
    expect(classifyVideoUrl('./clip.png')).toBeNull();
  });

  it('rejects anything that is not a video URL, and an empty URL', () => {
    expect(classifyVideoUrl('https://example.com/page')).toBeNull();
    expect(classifyVideoUrl('javascript:alert(1)')).toBeNull();
    expect(classifyVideoUrl('data:text/html,<b>x</b>')).toBeNull();
    expect(classifyVideoUrl('')).toBeNull();
    expect(classifyVideoUrl('   ')).toBeNull();
  });
});

describe('videoEmbedHtml (issue #163)', () => {
  it('renders a YouTube iframe to the nocookie embed, lazy, titled, fullscreen-capable', () => {
    const html = videoEmbedHtml({
      kind: 'youtube',
      src: 'https://www.youtube-nocookie.com/embed/jNQXAC9IVRw',
      title: 'YouTube video',
    });
    expect(html).toBe(
      '<div class="wd-video"><iframe src="https://www.youtube-nocookie.com/embed/jNQXAC9IVRw" title="YouTube video" loading="lazy" allowfullscreen allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"></iframe></div>',
    );
  });

  it('renders a Vimeo iframe the same way', () => {
    const html = videoEmbedHtml({ kind: 'vimeo', src: 'https://player.vimeo.com/video/123456789', title: 'Vimeo video' });
    expect(html).toContain('src="https://player.vimeo.com/video/123456789"');
    expect(html).toContain('title="Vimeo video"');
    expect(html).toContain('loading="lazy"');
  });

  it('renders a local video with controls, lazy metadata preload, playsinline, and explicit 16:9 size', () => {
    const html = videoEmbedHtml({ kind: 'local', src: './videos/clip.mp4', title: 'Video' });
    expect(html).toBe(
      '<div class="wd-video"><video controls preload="metadata" loading="lazy" playsinline width="1280" height="720" poster="./videos/clip-poster.jpg" src="./videos/clip.mp4" title="Video"></video></div>',
    );
  });

  it('derives the poster from the clip path, keeping the query string off it (issue #181)', () => {
    const html = videoEmbedHtml({ kind: 'local', src: './videos/clip.webm?x=1#t=2', title: 'Video' });
    expect(html).toContain('poster="./videos/clip-poster.jpg"');
    expect(html).toContain('src="./videos/clip.webm?x=1#t=2"');
  });

  it('an iframe embed gets no poster attribute (issue #181)', () => {
    const html = videoEmbedHtml({
      kind: 'youtube',
      src: 'https://www.youtube-nocookie.com/embed/jNQXAC9IVRw',
      title: 'YouTube video',
    });
    expect(html).not.toContain('poster=');
  });

  it('escapes the src: a quote or ampersand in the path cannot break out of the attribute', () => {
    const html = videoEmbedHtml({ kind: 'local', src: './a"b.mp4?x=1&y=2', title: 'Video' });
    expect(html).toContain('src="./a&quot;b.mp4?x=1&amp;y=2"');
    expect(html).not.toContain('src="./a"b.mp4');
  });
});
