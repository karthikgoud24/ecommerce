<script lang="ts">
  import ThemeToggle from '../../../lib/ThemeToggle.svelte'
  import { onMount } from 'svelte'
  let mounted = $state(false)
  onMount(() => {
    mounted = true
  })
  import { api } from '../../../lib/model'
  import Dashboard from '../../../lib/Dashboard.svelte'
  import type { PageProps } from './$types'
  const { data }: PageProps = $props()
  let email = $state(''),
    password = $state(''),
    otp = $state(false),
    code = $state(''),
    secret = $state(''),
    error = $state(''),
    busy = $state(false)
  async function login() {
    busy = true
    error = ''
    try {
      if (otp) {
        await api('totp', { code }, true)
        location.replace('/admin')
      } else {
        const result = await api<{ secret?: string; signedIn?: boolean }>(
          'password',
          { email, password },
          true,
        )
        password = ''
        if (result.signedIn) return location.replace('/admin')
        secret = result.secret || ''
        otp = true
      }
    } catch (e) {
      error =
        e instanceof Error && e.message === 'RATE'
          ? 'Too many sign-in attempts. Wait 10 minutes before trying again.'
          : 'Sign-in failed. Check credentials and start again.'
      otp = false
      code = ''
      secret = ''
    } finally {
      busy = false
    }
  }
</script>

<svelte:head>
  <title>Owner · {data.tab}</title><meta name="robots" content="noindex,nofollow" />
</svelte:head>
{#if data.db}
  {#key data.tab}<Dashboard
      initial={data.db}
      tab={data.tab}
      configured={!!data.configured}
      origin={data.origin || ''}
      local={!!data.local}
    />{/key}
{:else}
  <main class="smallPage login">
    <div class="between"><img src="/fish.svg" alt="" width="68" /><ThemeToggle /></div>
    <h1>Owner sign in</h1>
    <form
      class="panel stack"
      onsubmit={(e) => {
        e.preventDefault()
        login()
      }}
    >
      {#if otp}
        {#if secret}<p>Add this secret to your authenticator now. It is shown once.</p>
          <code>{secret}</code>{/if}
        <label>
          Authenticator code<input
            autocomplete="one-time-code"
            bind:value={code}
            required
            inputmode="numeric"
            maxlength="6"
            pattern={'[0-9]{6}'}
          />
        </label>
      {:else}<label>
          Email<input
            disabled={!mounted}
            type="email"
            autocomplete="username"
            bind:value={email}
            required
          />
        </label><label>
          Password<input
            type="password"
            required
            autocomplete="current-password"
            bind:value={password}
          />
        </label>{/if}
      <button class="btn" disabled={!mounted || busy}>{otp ? 'Verify' : 'Continue'}</button>
      {#if error}<p class="warn" role="alert">{error}</p>{/if}
    </form>
  </main>
{/if}

<style>
  .login h1 {
    margin-top: 22px;
    font-size: clamp(32px, 4vw, 40px);
  }
  .login {
    max-width: 460px;
    margin: 10vh auto;
  }
</style>
