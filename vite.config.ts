import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { devvit } from '@devvit/start/vite';

export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    return {
      plugins: [react(), devvit()],
    };
  }

  if (mode === 'test' || process.env.VITEST === 'true') {
    return {
      plugins: [react()],
    };
  }

  return {
    root: 'src/client',
    plugins: [react()],
  };
});
