/** WHY: checks and timings serve the engine themselves, beside a dev server that may be running. */
import { createServer } from 'vite';

export async function serve(): Promise<{ url: string; close: () => Promise<void> }> {
    const server = await createServer({ logLevel: 'error', server: { port: 5290, strictPort: false, hmr: false, watch: null } });
    await server.listen();
    const url = server.resolvedUrls?.local[0];
    if (!url) throw new Error('the local server has no address');
    return { url, close: () => server.close() };
}
