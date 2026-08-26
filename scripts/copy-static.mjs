import { cp, mkdir } from 'node:fs/promises';

const output = new URL('../dist/static/', import.meta.url);
await mkdir(output, { recursive: true });
await cp(new URL('../static/', import.meta.url), output, { recursive: true });
