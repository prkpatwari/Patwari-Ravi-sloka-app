const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
  'www.youtu.be',
]);

const SUPPORTED_VIDEO_EXTENSIONS = [
  '.mp4',
  '.mov',
  '.webm',
  '.m4v',
  '.mkv',
  '.3gp',
  '.ogv',
  '.avi',
];

export interface ParsedYouTubeUrl {
  valid: boolean;
  videoId?: string;
  canonicalUrl?: string;
  embedUrl?: string;
  error?: string;
}

/**
 * Strictly validates and extracts an 11-character YouTube video ID.
 * Only permits http/https URLs targeting official YouTube domains.
 */
export function parseYouTubeUrl(rawUrl: string): ParsedYouTubeUrl {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Paste a YouTube video link to continue.' };
  }

  let parsed: URL;
  try {
    // Allow users who omit https:// for youtube.com / youtu.be links
    const withScheme = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : /^(www\.|m\.|music\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)\//i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;
    parsed = new URL(withScheme);
  } catch {
    return { valid: false, error: 'Enter a valid YouTube URL (for example, https://youtu.be/...).' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'Only http:// or https:// YouTube links are allowed.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return {
      valid: false,
      error: 'Please enter a link from youtube.com, youtu.be, or music.youtube.com.',
    };
  }

  let candidateId: string | null = null;
  const pathParts = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    candidateId = pathParts[0] ?? null;
  } else if (parsed.pathname === '/watch') {
    candidateId = parsed.searchParams.get('v');
  } else if (
    pathParts.length >= 2 &&
    ['embed', 'shorts', 'live', 'v'].includes(pathParts[0].toLowerCase())
  ) {
    candidateId = pathParts[1];
  } else {
    candidateId = parsed.searchParams.get('v');
  }

  if (!candidateId || !YOUTUBE_VIDEO_ID_RE.test(candidateId)) {
    return {
      valid: false,
      error: 'Could not find a valid YouTube video ID in that link.',
    };
  }

  return {
    valid: true,
    videoId: candidateId,
    canonicalUrl: `https://www.youtube.com/watch?v=${candidateId}`,
    embedUrl: buildYouTubeEmbedUrl(candidateId),
  };
}

/**
 * Builds a privacy-enhanced YouTube embed URL for a validated 11-char video ID.
 */
export function buildYouTubeEmbedUrl(videoId: string): string {
  if (!YOUTUBE_VIDEO_ID_RE.test(videoId)) return '';
  return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`;
}

/**
 * Cleans an external video title before displaying or storing it.
 */
export function sanitizeVideoTitle(raw: string, fallback = 'YouTube Sloka Audio'): string {
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

/**
 * Builds a safe `.wav` filename from an extracted video title.
 */
export function buildExtractedAudioFileName(title: string): string {
  const safe = sanitizeVideoTitle(title, 'extracted-audio')
    .replace(/[<>:"/\\|?*]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return `${safe || 'extracted-audio'}.wav`;
}

/**
 * Checks whether a dropped/selected file is a supported video format for local audio extraction.
 */
export function isSupportedVideoFile(file: { name: string; type?: string }): boolean {
  const lowerName = file.name.toLowerCase();
  if (SUPPORTED_VIDEO_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
    return true;
  }
  const mime = (file.type ?? '').toLowerCase();
  return mime.startsWith('video/');
}
