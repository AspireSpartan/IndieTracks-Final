// Local demo data. The audio is synthesized here, so the repo ships no copyrighted music.
// Safe to run again: it only creates or updates its own rows.
import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const url = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
  throw new Error("The demo seed runs only against a local database.");
}

const GENRES = [
  "Bass House", "Future House", "House", "Tech House", "Progressive House", "Techno", "Trance",
  "Drum & Bass", "Dubstep", "R&B", "Hip Hop", "Electro", "Budots",
];

const TRACKS = [
  { id: "demo-1", title: "Harbor Lights", bpm: 124, key: "A min", root: 220, genre: "Progressive House", plays: 910, featured: true, exclusive: true },
  { id: "demo-2", title: "Jeepney Run", bpm: 140, key: "E min", root: 164.81, genre: "Budots", plays: 1320, featured: true, exclusive: false },
  { id: "demo-3", title: "Monsoon Season", bpm: 128, key: "D min", root: 146.83, genre: "Techno", plays: 640, featured: true, exclusive: false },
  { id: "demo-4", title: "Paper Lanterns", bpm: 122, key: "C min", root: 130.81, genre: "Future House", plays: 480, featured: true, exclusive: false },
  { id: "demo-5", title: "Night Market", bpm: 126, key: "G min", root: 196, genre: "Bass House", plays: 1105, featured: false, exclusive: true },
  { id: "demo-6", title: "Low Tide", bpm: 118, key: "F min", root: 174.61, genre: "House", plays: 275, featured: false, exclusive: false },
];

const SECONDS = 12;
const RATE = 22050;

/** A kick drum under a minor arpeggio, as a 16-bit mono WAV file. */
function synthesize(bpm: number, root: number): Buffer {
  const samples = SECONDS * RATE;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);

  const beat = 60 / bpm;
  const semitones = [0, 3, 7, 12];
  for (let i = 0; i < samples; i++) {
    const t = i / RATE;
    const kickTime = t % beat;
    const kick = Math.sin(2 * Math.PI * (45 * kickTime + 4 * (1 - Math.exp(-30 * kickTime)))) * Math.exp(-9 * kickTime);
    const noteTime = t % (beat / 2);
    const semitone = semitones[Math.floor(t / (beat / 2)) % 4]!;
    const note = Math.sin(2 * Math.PI * root * 2 ** (semitone / 12) * t) * Math.exp(-6 * noteTime);
    const fade = Math.min(1, t * 4, (SECONDS - t) * 2);
    wav.writeInt16LE(Math.round((kick * 0.5 + note * 0.25) * fade * 32000), 44 + i * 2);
  }
  return wav;
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href }) });
const folder = join(process.env.STORAGE_LOCAL_DIR || "./storage", "demo");
await mkdir(folder, { recursive: true });

for (const name of GENRES) await prisma.genre.upsert({ where: { name }, create: { name }, update: {} });

// This account has no password, so nobody can sign in with it.
await prisma.user.upsert({
  where: { id: "demo-producer" },
  create: {
    id: "demo-producer",
    name: "Demo Producer",
    email: "demo-producer@example.invalid",
    role: "PRODUCER",
    producerProfile: { create: { artistName: "Demo Producer", status: "APPROVED", decidedAt: new Date() } },
  },
  update: {},
});

for (const track of TRACKS) {
  await writeFile(join(folder, `${track.id}.wav`), synthesize(track.bpm, track.root));
  const data = {
    title: track.title,
    artist: "Demo Producer",
    label: "Independent",
    bpm: track.bpm,
    musicalKey: track.key,
    durationSec: SECONDS,
    audioPath: `demo/${track.id}.wav`,
    isExclusive: track.exclusive,
    isFeatured: track.featured,
    playCount: track.plays,
    status: "PUBLISHED" as const,
    producerId: "demo-producer",
    genres: { connect: { name: track.genre } },
  };
  await prisma.track.upsert({ where: { id: track.id }, create: { id: track.id, ...data }, update: data });
}

console.log(`Seeded ${GENRES.length} genres and ${TRACKS.length} demo tracks.`);
await prisma.$disconnect();
