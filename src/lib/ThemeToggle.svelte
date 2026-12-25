<script lang="ts">
  import { onMount } from 'svelte'
  import { Moon, Sun } from '@lucide/svelte'

  let dark = $state(false)
  let ready = $state(false)
  const action = $derived(dark ? 'Switch to light mode' : 'Switch to dark mode')

  function apply(useDark: boolean) {
    dark = useDark
    const root = document.documentElement
    root.dataset.theme = dark ? 'dark' : 'light'
    const bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (bar) bar.content = getComputedStyle(root).getPropertyValue('--paper').trim()
  }

  function toggle() {
    apply(!dark)
    try {
      localStorage.setItem('theme', dark ? 'dark' : 'light')
    } catch {
      // Keep the switch usable when persistent storage is unavailable.
    }
  }

  onMount(() => {
    const system = matchMedia('(prefers-color-scheme: dark)')
    function sync() {
      try {
        const saved = localStorage.getItem('theme')
        apply(saved === 'dark' || (saved !== 'light' && system.matches))
      } catch {
        dark = document.documentElement.dataset.theme === 'dark'
      }
    }
    sync()
    ready = true
    system.addEventListener('change', sync)
    window.addEventListener('storage', sync)
    window.addEventListener('pageshow', sync)
    return () => {
      system.removeEventListener('change', sync)
      window.removeEventListener('storage', sync)
      window.removeEventListener('pageshow', sync)
    }
  })
</script>

<button
  class="icon themeToggle"
  type="button"
  title={action}
  aria-label={action}
  disabled={!ready}
  onclick={toggle}
>
  {#if dark}
    <Sun aria-hidden="true" size={21} />
  {:else}
    <Moon aria-hidden="true" size={20} />
  {/if}
</button>

<style>
  .themeToggle {
    background: var(--paper);
    border: 1px solid var(--line);
    color: var(--teal);
  }
  .themeToggle:hover {
    background: var(--tint);
    border-color: var(--teal);
  }
  .themeToggle:disabled {
    visibility: hidden;
  }
</style>
