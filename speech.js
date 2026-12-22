import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function speech(round) {
  if (process.platform !== 'darwin') {
    throw new Error('Offline TV speech uses macOS say. Read the word aloud from the host panel instead.');
  }
  const word = round?.pronunciation || round?.word;
  const script = round
    ? `Your word is ${word}. ${round.prompt.replace(/[.!?]+$/, '')}. Once more, ${word}.`
    : 'Sound is on. Get ready for the spelling bee!';
  const clean = script.replace(/[\[\]]/g, '');
  const directory = await mkdtemp(join(tmpdir(), 'aliplash-voice-'));
  const file = join(directory, 'speech.wav');
  try {
    // Play the generated audio in Chrome, not through the Mac's system speakers.
    try {
      await run('/usr/bin/say', ['-v', 'Samantha', '-r', '145', '-o', file,
        '--data-format=LEI16@22050', clean], { timeout: 10000 });
    } catch {
      await run('/usr/bin/say', ['-r', '145', '-o', file,
        '--data-format=LEI16@22050', clean], { timeout: 10000 });
    }
    return await readFile(file);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
