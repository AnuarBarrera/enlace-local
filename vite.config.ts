import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 6917,
    strictPort: true,
    host: true,
    allowedHosts: ['minegocio.anuarbarrera.dev'],
  },
});
