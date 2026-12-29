import { defineConfig } from 'vite';

export default defineConfig({
  base: '/kifisia-urban-observatory/',
  build: { rolldownOptions: { input: ['index.html', 'digital-twin/index.html'] } },
});
