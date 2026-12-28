// WHY: one fixed port, so every note, test and script can name the same address. And the shaders go to the site without their notes, which are a third of all
// that a visitor would have to wait for; the lines stay where they are, so a mistake is still reported with the number it has in the file.
import { readFile } from 'node:fs/promises';
import { defineConfig } from 'vite';

export default defineConfig({
    server: { port: 5200, strictPort: true },
    // One file on purpose: nearly all of it is needed for the first picture, so pieces would only be asked for one after another. Vite warns above 500 KB; this is
    // 1.3 MB, 0.4 of it over the wire. The limit stands a little above that, so a file that has really grown is still told.
    build: { target: 'esnext', chunkSizeWarningLimit: 1500 },
    plugins: [{
        name: 'shaders without notes', apply: 'build', enforce: 'pre',
        async load(id) {
            if (!id.endsWith('.wgsl?raw')) return null;
            const text = await readFile(id.slice(0, -4), 'utf8');
            return `export default ${JSON.stringify(text.replace(/[ \t]*\/\/(?!! uses).*$/gm, ''))}`;
        },
    }],
});
