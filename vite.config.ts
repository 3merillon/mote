// WHY: one fixed port, so every note, test and script can name the same address.
import { defineConfig } from 'vite';

export default defineConfig({
    server: { port: 5200, strictPort: true },
    build: {
        target: 'esnext',
        // Cache the shader sources separately from changes to the page and controls.
        rolldownOptions: {
            output: {
                codeSplitting: {
                    groups: [
                        { name: 'meadow', test: /\/(grass|sow|meadow)\.wgsl\?raw/, priority: 1 },
                        { name: 'water', test: /\/(water|sea|swell|current|ocean|surf|volume|dive|breaker)\.wgsl\?raw/, priority: 1 },
                        { name: 'shaders', test: /\.wgsl\?raw/ },
                    ],
                },
            },
        },
    },
});
