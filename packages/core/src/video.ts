/**
 * Video embeds (spec §2.5, §3.2, issue #163).
 *
 * A `<!-- video: <url> -->` marker line is a video panel. The URL
 * is classified here, purely (no DOM, no network): a YouTube or
 * Vimeo URL becomes an `<iframe>` embed, a local relative path to
 * an .mp4/.webm becomes a `<video>` element. Anything else is not
 * an embed — the parser renders it as a link instead (never an
 * embed, never raw HTML: raw HTML is not part of the format,
 * spec §2.7, issue #155).
 *
 * The allowlist is deliberately narrow, following the #83 link
 * allowlist precedent: https only (an http iframe is blocked as
 * mixed content on an https page anyway), the YouTube and Vimeo
 * embed hosts only, and local relative paths only for `<video>`.
 * A remote .mp4 over https is NOT embedded — it is a link — so
 * a deck cannot make the reader's browser fetch arbitrary media.
 */
import { escapeHtml } from './markdown.js';

/** A video URL the marker may embed, with the embed source ready. */
export interface VideoEmbed {
  kind: 'youtube' | 'vimeo' | 'local';
  /** The embed source: a youtube-nocookie / player.vimeo.com URL, or the local path verbatim. */
  src: string;
  /** Accessible title for the player (the iframe `title` / video `aria-label` source). */
  title: string;
}

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** Strip the leading C0 controls and spaces browsers strip before parsing (the #83 rule): otherwise `\u0001https:…` would slip through. */
function cleanUrl(url: string): string {
  return url.replace(/^[\u0000-\u0020]+/, '').trim();
}

/** The first whitespace-separated token is the URL; anything after it is ignored (the marker's contract is "URL only"). */
function firstToken(url: string): string {
  return cleanUrl(url).split(/\s+/)[0] ?? '';
}

function youtubeEmbed(url: URL): VideoEmbed | null {
  const host = url.hostname.toLowerCase();
  let id: string | null = null;
  if (YOUTUBE_HOSTS.has(host)) {
    if (url.pathname === '/watch') {
      id = url.searchParams.get('v');
    } else if (url.pathname.startsWith('/embed/') || url.pathname.startsWith('/v/') || url.pathname.startsWith('/shorts/')) {
      id = url.pathname.split('/')[2] ?? null;
    }
  } else if (host === 'youtu.be') {
    id = url.pathname.slice(1).split('/')[0] ?? null;
  } else if (host === 'www.youtube-nocookie.com' && url.pathname.startsWith('/embed/')) {
    id = url.pathname.split('/')[2] ?? null;
  }
  if (id === null || !VIDEO_ID.test(id)) return null;
  // Privacy-enhanced embed: no cookies until the reader presses play.
  return { kind: 'youtube', src: `https://www.youtube-nocookie.com/embed/${id}`, title: 'YouTube video' };
}

function vimeoEmbed(url: URL): VideoEmbed | null {
  const host = url.hostname.toLowerCase();
  if (host !== 'vimeo.com' && host !== 'player.vimeo.com') return null;
  const m = /^\/(\d+)$/.exec(url.pathname) ?? /^\/video\/(\d+)$/.exec(url.pathname);
  if (m === null) return null;
  return { kind: 'vimeo', src: `https://player.vimeo.com/video/${m[1]}`, title: 'Vimeo video' };
}

/**
 * Classify a video-marker URL. Returns the embed when the URL is
 * allowlisted, null when it is not (the parser then renders it as
 * a link, never an embed). An empty URL is null too — the parser
 * treats that as a malformed marker and ignores it (§3.3).
 */
export function classifyVideoUrl(url: string): VideoEmbed | null {
  const token = firstToken(url);
  if (token === '') return null;
  // A scheme that is not https is never an embed: http would be
  // blocked as mixed content, and anything else is not a video.
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(token);
  if (scheme !== null) {
    if ((scheme[1] ?? '').toLowerCase() !== 'https') return null;
    let parsed: URL;
    try {
      parsed = new URL(token);
    } catch {
      return null;
    }
    return youtubeEmbed(parsed) ?? vimeoEmbed(parsed);
  }
  // No scheme: a protocol-relative URL (`//host/…`) is remote, not
  // local — it is a link, never an embed. A relative path to an
  // .mp4/.webm is the local `<video>` case; the extension is
  // checked on the path alone, so a query string or fragment does
  // not change it (`./clip.mp4?t=2` is still a clip).
  if (token.startsWith('//')) return null;
  const path = token.split(/[?#]/)[0] ?? '';
  if (!/\.(mp4|webm)$/i.test(path)) return null;
  return { kind: 'local', src: token, title: 'Video' };
}

/**
 * The poster for a local clip (§2.5, issue #181): `<name>-poster.jpg`
 * beside the clip — the clip's title card, so the player shows it
 * instead of a black box before first play. Derived from the src
 * the same way the browser resolves it (query and fragment stripped,
 * as in the extension check above), so it works wherever the clip
 * does. A deck with no poster file is fine: a failed poster fetch
 * is silent and the player falls back to the black box. Only local
 * clips get one — an iframe embed brings its own thumbnail.
 */
function posterForLocal(src: string): string {
  const path = src.split(/[?#]/)[0] ?? '';
  return path.replace(/\.(mp4|webm)$/i, '-poster.jpg');
}

/**
 * The player markup for an embed. The iframe carries `loading="lazy"`
 * (it loads only when the screen is showing) and a `title` (an
 * iframe without one is an accessibility failure); the `<video>`
 * carries `controls`, `preload="metadata"` and `loading="lazy"`
 * (nothing downloads until the reader presses play — the
 * `lazy-load-video-and-audio` guide: "Pair `loading=\"lazy\"` with
 * `preload=\"metadata\"`"), `playsinline` (iOS), a `poster` (the
 * guide: the poster fetch is deferred with the player until it
 * approaches the viewport, so the title card shows instead of a
 * black box — issue #181), and explicit 16:9 `width`/`height`
 * attributes (the same guide: "Always set explicit `width` and
 * `height` attributes on `<video>` elements" — without them an
 * unloaded video is 300×150 and the layout shifts).
 * The src is HTML-escaped: it sits in an attribute.
 */
export function videoEmbedHtml(embed: VideoEmbed): string {
  const src = escapeHtml(embed.src);
  const title = escapeHtml(embed.title);
  if (embed.kind === 'local') {
    const poster = escapeHtml(posterForLocal(embed.src));
    return (
      `<div class="wd-video"><video controls preload="metadata" loading="lazy" playsinline ` +
      `width="1280" height="720" poster="${poster}" src="${src}" title="${title}"></video></div>`
    );
  }
  return (
    `<div class="wd-video"><iframe src="${src}" title="${title}" loading="lazy" allowfullscreen ` +
    `allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"></iframe></div>`
  );
}
