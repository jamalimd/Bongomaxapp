import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Request, Response } from 'express';

const execFileAsync = promisify(execFile);
const MEDIA_CACHE_DIR = path.resolve(process.cwd(), 'data', 'media_cache');

if (!fs.existsSync(MEDIA_CACHE_DIR)) {
  fs.mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
}

const VIDEO_COLOR_PROFILES: Record<string, { bg: string; freq: number }> = {
  'beyond-ring-zanzibar': { bg: '#0c1026', freq: 220 },
  'midnight-samora-avenue': { bg: '#160d24', freq: 196 },
  'obsidian-frequency-doc': { bg: '#091a20', freq: 261 },
  'mlimani-comedy-night': { bg: '#1c1209', freq: 293 },
  'bot-replies-boss': { bg: '#1a0c20', freq: 329 },
  'nodejs-bot-architecture': { bg: '#08161a', freq: 246 },
};

export async function ensureSampleMp4(slug: string): Promise<string> {
  const safeSlug = slug.replace(/[^a-z0-9-]/gi, '_');
  const outPath = path.resolve(MEDIA_CACHE_DIR, `${safeSlug}.mp4`);
  if (!outPath.startsWith(MEDIA_CACHE_DIR + path.sep)) {
    throw new Error('Invalid media path');
  }
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1024) {
    return outPath;
  }

  const profile = VIDEO_COLOR_PROFILES[slug] || { bg: '#0d0d1f', freq: 220 };
  // Generate a crisp 8-second 720p MP4 with subtle audio tone using fixed ffmpeg args
  await execFileAsync('ffmpeg', [
    '-y',
    '-f', 'lavfi',
    '-i', `color=c=${profile.bg}:s=1280x720:d=8:r=24`,
    '-f', 'lavfi',
    '-i', `sine=frequency=${profile.freq}:duration=8:sample_rate=44100`,
    '-vf', 'drawbox=x=120:y=340:w=1040:h=4:color=0x8b5cf6@0.6:t=fill,drawbox=x=120:y=360:w=640:h=2:color=0x06b6d4@0.5:t=fill',
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac',
    '-b:a', '96k',
    '-movflags', '+faststart',
    outPath,
  ]);
  return outPath;
}

export function generateSynthesizedWavBuffer(trackIndex: number): Buffer {
  const sampleRate = 22050;
  const durationSec = 10;
  const numSamples = sampleRate * durationSec;
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  // RIFF header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  const chordSets = [
    [220, 277.18, 329.63, 440],
    [196, 246.94, 293.66, 392],
    [261.63, 329.63, 392, 523.25],
  ];
  const notes = chordSets[(trackIndex - 1) % chordSets.length] || chordSets[0];

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const step = Math.floor(t * 2) % notes.length;
    const freq = notes[step];
    const beatEnv = Math.exp(-((t * 2) % 1) * 3.2);
    const wave =
      (Math.sin(2 * Math.PI * freq * t) * 0.45 +
        Math.sin(2 * Math.PI * (freq * 0.5) * t) * 0.35 +
        Math.sin(2 * Math.PI * (freq * 1.5) * t) * 0.15) *
      beatEnv;
    const sample = Math.max(-1, Math.min(1, wave));
    buffer.writeInt16LE(Math.floor(sample * 24000), 44 + i * 2);
  }
  return buffer;
}

export async function ensureSampleWav(trackId: string): Promise<string> {
  const idx = Math.max(1, parseInt(trackId, 10) || 1);
  const outPath = path.resolve(MEDIA_CACHE_DIR, `audio_track_${idx}.wav`);
  if (!outPath.startsWith(MEDIA_CACHE_DIR + path.sep)) {
    throw new Error('Invalid audio path');
  }
  if (!fs.existsSync(outPath)) {
    const buf = generateSynthesizedWavBuffer(idx);
    fs.writeFileSync(outPath, buf);
  }
  return outPath;
}

export function streamFileWithRange(req: Request, res: Response, filePath: string, contentType: string): void {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
    if (Number.isNaN(start) || start >= fileSize || end >= fileSize) {
      res.status(416).set('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Accept-Ranges': 'bytes',
      'Content-Type': contentType,
    });
    fs.createReadStream(filePath).pipe(res);
  }
}
