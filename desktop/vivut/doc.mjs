// Makes Vietnamese speech for Nuvio with ViVut (https://github.com/toantranct/vivut-tts, Apache-2.0).
// Run: node doc.mjs <voice>
// In:  one JSON object per line: { id, text, speed }
// Out: "R" when ready, then "id|base64" (24 kHz, 16 bit, mono) for each line, or "id|" when it failed.
import { createInterface } from 'node:readline';
import { ViVut } from './src/index.js';

const voice = process.argv[2];
const PRO = ['bao-trang', 'kim-oanh', 'tien-dat', 'gia-huy'];
const tts = await ViVut.load({ voice, edition: PRO.includes(voice) ? 'pro' : 'light' });
process.stdout.write('R\n');
for await (const line of createInterface({ input: process.stdin })) {
  let id = '';
  let sound = '';
  try {
    const wanted = JSON.parse(line.replace(/^\uFEFF/, ''));
    id = wanted.id;
    const { samples } = await tts.speak(wanted.text, { voice, speed: Math.min(2, Math.max(0.5, wanted.speed)) });
    const out = Buffer.alloc(samples.length * 2);
    for (let i = 0; i < samples.length; i++) out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), i * 2);
    sound = out.toString('base64');
  } catch (error) {
    console.error(String(error));
  }
  process.stdout.write(`${id}|${sound}\n`);
}
