<script lang="ts">
  import ThemeToggle from '../lib/ThemeToggle.svelte'
  import { page } from '$app/state'
</script>

<main class="smallPage">
  <div class="between"><img src="/fish.svg" width="72" alt="" /><ThemeToggle /></div>
  <h1>{page.status === 404 ? 'Page not found' : 'Please try again'}</h1>
  <a class="btn" href="/">Home</a>
</main>
