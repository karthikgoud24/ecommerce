import { existsSync, readFileSync } from 'node:fs'
import cloudflareAdapter from '@sveltejs/adapter-cloudflare'
import amplifyAdapter from '@aws-amplifygen3/adapter-sveltekit'
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'
const options: import('@sveltejs/kit/vite').Config = {
  preprocess: vitePreprocess(),
  adapter: amplifyAdapter(),
  csp: {
    mode: 'auto',
    directives: {
      'default-src': ['self'],
      'script-src': ['self', 'https://checkout.razorpay.com'],
      'frame-src': ['https://*.razorpay.com'],
      'connect-src': ['self', 'https://*.razorpay.com'],
      'img-src': ['self', 'data:', 'blob:', 'https://*.razorpay.com'],
      'style-src': ['self', 'unsafe-inline'],
      'object-src': ['none'],
      'base-uri': ['none'],
      'form-action': ['self'],
    },
  },
}
import { sveltekit } from '@sveltejs/kit/vite'
import { defineConfig, normalizePath } from 'vite'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
const demoFile = '.local/admin-demo'
const demoOrigin = existsSync(demoFile) ? readFileSync(demoFile, 'utf8').trim() : ''
const demoHosts = /^https:\/\/[a-z0-9-]+-5173\.[a-z0-9]+\.devtunnels\.ms$/.test(demoOrigin)
  ? [new URL(demoOrigin).hostname]
  : []
export default defineConfig(({ mode }) => {
  if (mode === 'cloudflare') {
    options.adapter = cloudflareAdapter()
    for (const name of ['frame-src', 'script-src', 'connect-src'] as const) {
      options.csp!.directives![name]!.push('https://challenges.cloudflare.com')
    }
  }
  return {
    plugins: [tailwindcss(), sveltekit(options)],
    server: {
      allowedHosts: demoHosts,
      fs: {
        deny: [
          normalizePath(resolve('.local')) + '/**',
          '**/.secrets/**',
          '**/.aws/**',
          '**/.env*',
          '**/.git/**',
          '**/*.pem',
          '**/.dev.vars*',
        ],
      },
    },
  }
})
