import fs from 'node:fs'
import pg from 'pg'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
export const dir = resolve('.local')
export const config = () => ({
  host: '127.0.0.1',
  port: 55439,
  user: 'shore',
  password: fs.readFileSync(dir + '/pw', 'utf8').trim(),
  database: process.env.SHORE_E2E === 'yes' ? 'shore_e2e' : 'postgres',
})
export async function cluster(stop = false) {
  const { initdb, pg_ctl } = await import(
    /* @vite-ignore */ '@embedded-postgres/' +
      (process.platform === 'win32' ? 'windows' : process.platform) +
      '-' +
      process.arch
  )
  fs.mkdirSync(dir, { recursive: true })
  const data = dir + '/pg'
  function run(bin, ...args) {
    execFileSync(bin, ['-D', data, ...args], { windowsHide: true, stdio: 'inherit' })
  }
  if (stop) {
    run(pg_ctl, 'stop', '-m', 'fast')
    return
  }
  if (!fs.existsSync(data + '/PG_VERSION')) {
    fs.writeFileSync(dir + '/pw', randomBytes(32).toString('hex'), { mode: 0o600 })
    run(
      initdb,
      '-U',
      'shore',
      '--pwfile=' + dir + '/pw',
      '-A',
      'scram-sha-256',
      '-E',
      'UTF8',
      '--locale=C',
    )
  }
  if (!fs.existsSync(data + '/postmaster.pid'))
    run(pg_ctl, '-l', dir + '/pg.log', '-o', '-h 127.0.0.1 -p 55439', '-w', 'start')
}
export const pool = () => new pg.Pool(config())
export async function migrate(client) {
  await client.query('begin')
  try {
    await client.query(
      'create table if not exists public.shore_versions(version text primary key);revoke all on public.shore_versions from public',
    )
    for (const name of fs
      .readdirSync('migrations')
      .filter((n) => n.endsWith('.sql'))
      .sort()) {
      const version = name.replace(/^\d{14}_/, '')
      if (
        (await client.query('select 1 from public.shore_versions where version=$1', [version])).rowCount
      )
        continue
      console.log('Applying', name)
      await client.query(fs.readFileSync('migrations/' + name, 'utf8'))
      await client.query('insert into public.shore_versions values($1)', [version])
    }
    await client.query('commit')
  } catch (e) {
    await client.query('rollback')
    throw e
  }
}
