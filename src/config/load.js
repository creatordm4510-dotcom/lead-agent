import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const readConfig = (name) => JSON.parse(fs.readFileSync(path.join(here, name), 'utf8'));
export const readPrompt = (name) =>
  fs.readFileSync(path.join(here, '..', 'analyst', 'prompts', name), 'utf8');
