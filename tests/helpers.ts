import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface StaticDirFixture {
  dir: string;
  cleanup: () => void;
}

// Creates a throwaway public/ layout so app tests do not depend on `make build`
export function createStaticDirFixture(): StaticDirFixture {
  const dir = mkdtempSync(path.join(tmpdir(), 'bp430-static-'));
  mkdirSync(path.join(dir, 'assets'));
  writeFileSync(
    path.join(dir, 'index.html'),
    '<!doctype html><html><body>fixture-home</body></html>',
  );
  writeFileSync(path.join(dir, 'assets', 'app.css'), 'body { color: red; }');
  return {
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}
