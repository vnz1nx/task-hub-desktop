import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electronPath = require('electron');

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

// Compila o processo principal antes de abrir o Electron
const buildProc = spawn(process.execPath, ['scripts/build-electron.mjs'], {
  stdio: 'inherit',
});

buildProc.on('exit', (code) => {
  if (code !== 0) {
    process.exit(code ?? 1);
  }

  const viteProc = spawn(npmCmd, ['run', 'dev:renderer'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  // Aguarda o Vite subir na porta 5173
  const waitForVite = async () => {
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch('http://127.0.0.1:5173');
        if (res.ok) return true;
      } catch {
        // Ainda iniciando
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    return false;
  };

  waitForVite().then((ready) => {
    if (!ready) {
      console.error('[dev] Vite não respondeu na porta 5173.');
      viteProc.kill();
      process.exit(1);
    }

    const electronProc = spawn(electronPath, ['.'], {
      stdio: 'inherit',
      env: {
        ...process.env,
        VITE_DEV_SERVER_URL: 'http://127.0.0.1:5173',
      },
    });

    electronProc.on('exit', () => {
      viteProc.kill();
      process.exit(0);
    });
  });
});
