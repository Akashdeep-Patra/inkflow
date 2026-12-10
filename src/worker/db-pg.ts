import pg from 'pg'

export type PgDb = {
  prepare: (sql: string) => PgPreparedStatement
  batch: (statements: PgPreparedStatement[]) => Promise<unknown[]>
  exec: (sql: string) => Promise<void>
}

export type PgPreparedStatement = {
  sql: string
  args: unknown[]
  bind: (...args: unknown[]) => PgPreparedStatement
  first: <T = Record<string, unknown>>() => Promise<T | null>
  all: <T = Record<string, unknown>>() => Promise<{ results: T[] }>
  run: () => Promise<{ success: boolean; meta: { changes: number } }>
}

function convertPlaceholders(sql: string): string {
  let index = 0
  let out = ''
  let inString = false
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i]
    if (ch === "'") {
      inString = !inString
      out += ch
      continue
    }
    if (!inString && ch === '?') {
      index += 1
      out += `$${index}`
      continue
    }
    out += ch
  }
  return out
}

export function createPgDb(connectionString: string): PgDb {
  const pool = new pg.Pool({
    connectionString,
    ssl: connectionString.includes('sslmode=disable') ? false : { rejectUnauthorized: false },
  })

  const prepare = (sql: string): PgPreparedStatement => {
    const stmt: PgPreparedStatement = {
      sql,
      args: [],
      bind(...args: unknown[]) {
        stmt.args = args
        return stmt
      },
      async first<T = Record<string, unknown>>() {
        const result = await pool.query(convertPlaceholders(stmt.sql), stmt.args)
        return (result.rows[0] as T) ?? null
      },
      async all<T = Record<string, unknown>>() {
        const result = await pool.query(convertPlaceholders(stmt.sql), stmt.args)
        return { results: result.rows as T[] }
      },
      async run() {
        const result = await pool.query(convertPlaceholders(stmt.sql), stmt.args)
        return { success: true, meta: { changes: result.rowCount ?? 0 } }
      },
    }
    return stmt
  }

  const batch = async (statements: PgPreparedStatement[]) => {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const results = []
      for (const stmt of statements) {
        const result = await client.query(convertPlaceholders(stmt.sql), stmt.args)
        results.push({ success: true, meta: { changes: result.rowCount ?? 0 }, results: result.rows })
      }
      await client.query('COMMIT')
      return results
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  const exec = async (sql: string) => {
    await pool.query(sql)
  }

  return { prepare, batch, exec }
}
