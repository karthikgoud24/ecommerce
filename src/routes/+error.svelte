<script lang="ts">
  import { page } from '$app/state'
</script>

<main class="smallPage">
  <img src="/fish.svg" width="72" alt="" />
  <h1>{page.status === 404 ? 'Page not found · పేజీ కనబడలేదు' : 'Please try again · మళ్లీ ప్రయత్నించండి'}</h1>
  <a class="btn" href="/">Home · హోమ్</a>
</main>
