import base from './vite.config.js';
import { mergeConfig } from 'vite';
export default (env) => mergeConfig(typeof base === 'function' ? base(env) : base, { cacheDir: '.vite-cache-k9', server: { watch: { ignored: ['**/.vite-cache-k9/**'] } } });
