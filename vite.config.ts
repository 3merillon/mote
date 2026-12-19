// WHY: one fixed port, so every note, test and script can name the same address.
import { defineConfig } from 'vite';

export default defineConfig({
    server: { port: 5200, strictPort: true },
    build: { target: 'esnext' },
});
