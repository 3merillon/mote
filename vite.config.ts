// WHY: one fixed port, so every note, test and script can name the same address. And the shaders go to the site without their notes, which are a third of all
// that a visitor would have to wait for; the lines stay where they are, so a mistake is still reported with the number it has in the file.
import { readFile } from 'node:fs/promises';
import { defineConfig } from 'vite';

export default defineConfig({
    server: { port: 5200, strictPort: true },
    // The first frame needs nearly every shader. Keep the bundle together to avoid serial requests.
    build: { target: 'esnext', chunkSizeWarningLimit: 1500 },
    plugins: [{
        name: 'shaders without notes', apply: 'build', enforce: 'pre',
        async load(id) {
            if (!id.endsWith('.wgsl?raw')) return null;
            const text = await readFile(id.slice(0, -4), 'utf8');
            // //! directives drive module assembly and tree-free shader selection.
            // Keep all of them while stripping ordinary comments.
            return `export default ${JSON.stringify(text.replace(/[ \t]*\/\/(?!!).*$/gm, ''))}`;
        },
    }],
});
