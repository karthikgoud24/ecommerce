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
    if (busy) return
    busy = true
    error = ''
    try {
      if (otp) {
        await api('totp', { code }, true)
        location.replace('/admin')
      } else {
        const result = await api<{ secret?: string; signedIn?: boolean }>(
          'password',
          { email: email.trim(), password },
          true,
        )
        password = ''
        if (result.signedIn) return location.replace('/admin')
        secret = result.secret || ''
        otp = true
      }
    } catch (e) {
      const reason = e instanceof Error ? e.message : ''
      if (reason === 'RATE') {
        error = 'Too many sign-in attempts. Wait 10 minutes before trying again.'
      } else if (reason === 'EXPIRED') {
        error = 'This sign-in expired. Allow cookies and start again in the same tab.'
      } else if (reason !== 'DENIED' && reason !== 'INPUT') {
        error = 'The shop could not complete sign-in. Check your connection and try again shortly.'
      } else if (otp) {
        error = 'Code rejected. Start again and use a fresh code from the latest Shop owner entry.'
      } else if (/^[a-f0-9]{64}$/i.test(password.trim())) {
        error =
          'This looks like a Cloudflare hash. Enter the password you saved in your password manager.'
      } else {
        error =
          'Email or password not accepted. Check the owner email and the most recent saved password.'
      }
      password = ''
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
        <p>Use the latest Shop owner entry in your authenticator. Codes change every 30 seconds.</p>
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
