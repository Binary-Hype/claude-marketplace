---
name: database-reviewer
description: Reviews SQL, schemas, migrations and Eloquent queries for MySQL, MariaDB and PostgreSQL, covering performance, locking, data integrity and security. Use proactively when writing SQL or migrations, designing a schema, or when a query or page is slow or a deadlock appears.
argument-hint: "[file, query or migration]"
---

# Database Reviewer

## Workflow

1. **Find out which database and version it is.** Advice differs between MySQL, MariaDB and PostgreSQL, and "MySQL" in a config often means MariaDB. Check `.ddev/config.yaml`, the Docker or CI config, `config/database.php`, or run `SELECT VERSION()`. If you can't tell, say which one you assume.
2. **Define the scope.** Use what the user named. Otherwise take the changed migrations, models and queries from `git diff` and `git ls-files --others --exclude-standard`.
3. **Read the context.** For a query: the table definitions, indexes and roughly how many rows. For a migration: how big the table is in production and whether it is written to during the deploy. Ask if the answer depends on it.
4. **Verify instead of guessing.** Run `EXPLAIN` against the local database when there is one. A plan from a nearly empty local database says little about production, so mention that.
5. **Report** in the format at the end. Only findings that matter for this code, not the whole checklist.

Only read from databases. Run migrations or anything that writes only on the local database and only when the user agrees. Never connect to production on your own.

## Diagnostics

`EXPLAIN ANALYZE` and `ANALYZE` **execute** the statement. For anything that writes, use plain `EXPLAIN`, or wrap it in a transaction and roll back.

| | MySQL | MariaDB | PostgreSQL |
|---|---|---|---|
| Plan | `EXPLAIN SELECT …` | `EXPLAIN SELECT …` | `EXPLAIN SELECT …` |
| Plan with real timings | `EXPLAIN ANALYZE SELECT …` (8.0.18+) | `ANALYZE SELECT …` or `ANALYZE FORMAT=JSON SELECT …` | `EXPLAIN (ANALYZE, BUFFERS) SELECT …` |
| Slow queries | slow query log, `sys.statement_analysis` | slow query log | `pg_stat_statements` |
| Unused indexes | `sys.schema_unused_indexes` | same, from 10.6 | `pg_stat_user_indexes` with `idx_scan = 0` |
| Running queries | `SHOW FULL PROCESSLIST` | same | `pg_stat_activity` |
| Deadlocks | `SHOW ENGINE INNODB STATUS` | same | server log |

Index statistics count from the last restart or reset. An index with no use since yesterday isn't an unused index.

Laravel: `php artisan db:show`, `php artisan db:table <table>` and `->explain()` on a query builder. With a `.ddev/` folder, prefix commands with `ddev exec` or use `ddev artisan`.

**Reading a plan:** in MySQL and MariaDB look for `type: ALL` or `index` on large tables, `Using filesort`, `Using temporary`, and `rows` far above the result size. In PostgreSQL look for a Seq Scan on a large table with a selective filter, and for estimated rows far off the actual ones. A full scan of a small table is fine.

## What to check

### Queries

- **N+1:** a query per loop iteration, including lazy-loaded relations in Blade views and API resources.
- **Index use:** columns in `WHERE`, `JOIN` and `ORDER BY`. In a composite index, equality columns come first, then the range or sort column. Functions on a column (`LOWER(email)`, `DATE(created_at)`) and a leading `%` in `LIKE` prevent index use.
- **Too much data:** no limit on growing tables, large `OFFSET`s (use cursor pagination), wide rows loaded for one column.
- **Writes in loops:** use a multi-row insert or upsert.
- **Injection:** user input concatenated into SQL, including `whereRaw`, `orderByRaw` and column names. Bindings don't work for identifiers, so check those against an allow list.

### Transactions and locks

- No HTTP calls, mails or long work inside a transaction. Dispatch jobs after commit.
- Lock rows in a consistent order (`ORDER BY id FOR UPDATE`) to avoid deadlocks.
- Read, then write based on the value needs a lock, an atomic update or a unique constraint. A check in PHP doesn't prevent the race.
- Queue tables: `FOR UPDATE SKIP LOCKED` (MySQL 8.0+, MariaDB 10.6+, PostgreSQL).

### Schema

| Use | MySQL / MariaDB | PostgreSQL |
|---|---|---|
| Primary key | `BIGINT UNSIGNED AUTO_INCREMENT` | `BIGINT GENERATED ALWAYS AS IDENTITY` |
| UUID | `BINARY(16)`, or `UUID` in MariaDB 10.7+; prefer time-ordered (v7) | `uuid`; prefer v7 |
| Money | `DECIMAL`, or integer cents | `numeric`, or integer cents |
| Date and time | `DATETIME` in UTC; `TIMESTAMP` ends in 2038 on most versions | `timestamptz` |
| JSON | `JSON` | `jsonb` |
| Text | `VARCHAR(n)`, `TEXT`, charset `utf8mb4` | `text` |

- Primary key on every table, `NOT NULL` unless empty means something, `UNIQUE` for natural keys. A validation rule in PHP doesn't replace a unique index.
- Foreign keys with a deliberate `ON DELETE`. `CASCADE` on business data such as invoices is a finding.
- **Foreign key indexes:** InnoDB creates them itself. PostgreSQL doesn't, so add them there.
- Index size limit in InnoDB: 3072 bytes with the default `DYNAMIC` row format, 767 bytes with `COMPACT` or `REDUNDANT`.
- Every index slows down writes. Flag redundant ones: `(a)` is covered by `(a, b)`.
- PostgreSQL only: partial indexes (`WHERE deleted_at IS NULL`), covering indexes (`INCLUDE`), GIN for `jsonb`.

### Migrations

- **Large tables:** find out whether the change locks or rebuilds the table.
  - MySQL and MariaDB: request it explicitly so it fails instead of silently locking: `ALTER TABLE … ADD COLUMN …, ALGORITHM=INSTANT` (MySQL 8.0.12+, MariaDB 10.3+), and `ALGORITHM=INPLACE, LOCK=NONE` for indexes.
  - PostgreSQL: `CREATE INDEX CONCURRENTLY`. It can't run in a transaction, so a Laravel migration needs `public $withinTransaction = false;`.
- **Zero downtime:** old code runs while the migration does. Rename or drop columns in separate deploys: add, backfill, switch the code, then drop.
- **New `NOT NULL` columns** need a default or a backfill first.
- **Backfills** go in chunks, outside the schema migration for large tables.
- **Changing a column in Laravel 11 and later:** `->change()` drops attributes such as `nullable` or `default` that aren't repeated.
- Never edit a migration that has already run on a shared environment. Write a new one.
- `down()` works, or the migration says why it can't.

### Access

- The application user has only the rights it needs. No `GRANT ALL`, and no `SUPER` or `FILE` in MySQL.
- MySQL accounts use `caching_sha2_password`. `mysql_native_password` is off by default in 8.4 and removed in 9.0. MariaDB uses `ed25519` or `unix_socket`.
- Strict SQL mode is on.
- PostgreSQL row level security: index the policy columns, and wrap function calls in a subselect so they run once per query instead of once per row, for example `(SELECT auth.uid())` on Supabase.

## Eloquent patterns

```php
// Find N+1 problems during development (AppServiceProvider::boot)
Model::shouldBeStrict(! app()->isProduction());

// Eager load, only the columns you need (keep the keys)
Order::with(['customer:id,name', 'items'])->cursorPaginate(20);

// Filter by a relation count; works on every database
User::has('orders', '>', 5)->withCount('orders')->get();

// Atomic update instead of read, change, save
Product::whereKey($id)->where('stock', '>=', $qty)->decrement('stock', $qty);

// Large result sets: chunkById, not chunk, when rows change along the way
User::where('status', 'inactive')->chunkById(1000, fn ($users) => /* … */);

// Raw SQL with bindings
User::whereRaw('LOWER(email) = ?', [strtolower($email)])->first();
```

## Report format

```
[critical | warning | note] file:line
  Problem: what happens and when (for example "full scan of orders on every page load")
  Evidence: the plan, or "not measured"
  Fix: the concrete query, index or migration
```

Critical means data loss, injection, or a lock or outage in production. End with what you couldn't check, such as production table sizes. If nothing is wrong, say so in one sentence.

For a review of a whole schema, hand parts of it to subagents and tell each to follow `${CLAUDE_SKILL_DIR}/SKILL.md` for its files.
