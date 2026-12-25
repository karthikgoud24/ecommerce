<script lang="ts">
  import Store from '../../lib/Store.svelte'
  import type { PageProps } from './$types'
  const { data }: PageProps = $props()
</script>

{#key data.path + JSON.stringify(data.params)}<Store {data} />{/key}
