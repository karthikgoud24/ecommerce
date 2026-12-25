import adapter from '@sveltejs/adapter-cloudflare'
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'
const options: import('@sveltejs/kit/vite').Config = {
  preprocess: vitePreprocess(),
  adapter: adapter(),
  csp: {
    mode: 'auto',
    directives: {
      'default-src': ['self'],
      'script-src': ['self', 'https://challenges.cloudflare.com'],
      'frame-src': ['https://challenges.cloudflare.com'],
      'img-src': ['self', 'data:', 'blob:', 'https://*.supabase.co'],
      'style-src': ['self', 'unsafe-inline'],
      'object-src': ['none'],
      'base-uri': ['none'],
      'form-action': ['self'],
    },
  },
}
import { sveltekit } from '@sveltejs/kit/vite'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
export default defineConfig({
  plugins: [tailwindcss(), sveltekit(options)],
  server: { fs: { deny: ['**/.local/**', '**/.env*', '**/.git/**', '**/*.pem', '**/.dev.vars*'] } },
})
