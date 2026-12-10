import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // 상대 경로로 빌드해야 GitHub Pages의 하위 주소(/저장소이름/)에서도 동작한다
  base: './',
  server: { port: 5173 },
});
