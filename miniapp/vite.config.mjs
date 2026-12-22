import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
export default defineConfig({root:fileURLToPath(new URL('.',import.meta.url)),base:'./',plugins:[react()],build:{outDir:fileURLToPath(new URL('../dist-miniapp',import.meta.url)),emptyOutDir:true},resolve:{dedupe:['react','react-dom']}});
