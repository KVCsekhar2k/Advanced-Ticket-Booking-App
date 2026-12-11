import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export function appConfig(root,port,base = '/') {
  const backend = 'http://127.0.0.1:' + (process.env.API_PORT ?? 4000);
  return defineConfig({
    root:fileURLToPath(root),base,
    server:{port,strictPort:true,fs:{allow:[fileURLToPath(new URL('../',import.meta.url))]},
      proxy:{'/api':backend,'/socket.io':{target:backend,ws:true}}},
    build:{outDir:fileURLToPath(new URL('../dist/'+(base === '/' ? 'customer' : 'admin'),import.meta.url)),emptyOutDir:true}
  });
}
