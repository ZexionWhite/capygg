import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';
import { Pool } from 'pg';
import { from as copyFrom } from 'pg-copy-streams';

const MIGRATION_SCHEMA = 'capygg_migration';

export function quoteIdentifier(value) {
	return `"${value.replaceAll('"', '""')}"`;
}

function serializeValue(value, column) {
	if (value === null || value === undefined) return '\\N';

	if (column.data_type === 'boolean') {
		if (value === 1 || value === 1n || value === '1' || value === true) value = 'true';
		else if (value === 0 || value === 0n || value === '0' || value === false) value = 'false';
		else throw new Error(`Cannot convert value for boolean column "${column.column_name}".`);
	}

	if (column.data_type === 'timestamp without time zone' || column.data_type === 'timestamp with time zone') {
		const date = value instanceof Date ? value : new Date(value);
		if (Number.isNaN(date.getTime())) {
			throw new Error(`Cannot convert value for timestamp column "${column.column_name}".`);
		}
		value = column.data_type === 'timestamp with time zone'
			? date.toISOString()
			: date.toISOString().replace('T', ' ').replace('Z', '');
	} else if (Buffer.isBuffer(value)) {
		value = `\\x${value.toString('hex')}`;
	} else if (typeof value === 'object') {
		value = JSON.stringify(value);
	}

	return `"${String(value).replaceAll('"', '""')}"`;
}

export function formatCsvRow(row, columns) {
	return `${columns.map((column) => serializeValue(row[column.column_name], column)).join(',')}\n`;
}

async function hashFile(path) {
	const hash = createHash('sha256');
	for await (const chunk of createReadStream(path)) hash.update(chunk);
	return hash.digest('hex');
}

function getSourceTables(source) {
	return source.prepare(`
		SELECT name
		FROM sqlite_master
		WHERE type = 'table'
			AND name NOT LIKE 'sqlite_%'
			AND name <> '_prisma_migrations'
		ORDER BY name
	`).all().map(({ name }) => name);
}

function getSourceColumns(source, table) {
	return source.pragma(`table_info(${quoteIdentifier(table)})`)
		.map(({ name }) => name);
}

async function getTargetTables(pool) {
	const { rows } = await pool.query(`
		SELECT table_name
		FROM information_schema.tables
		WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
		ORDER BY table_name
	`);
	return rows.map(({ table_name }) => table_name);
}

async function getTargetColumns(pool, table) {
	const { rows } = await pool.query(`
		SELECT column_name, data_type, column_default
		FROM information_schema.columns
		WHERE table_schema = 'public' AND table_name = $1
		ORDER BY ordinal_position
	`, [table]);
	return rows;
}

async function getImportOrder(pool, tables) {
	const tableSet = new Set(tables);
	const { rows } = await pool.query(`
		SELECT tc.table_name AS table_name, ccu.table_name AS referenced_table
		FROM information_schema.table_constraints tc
		JOIN information_schema.constraint_column_usage ccu
			ON tc.constraint_schema = ccu.constraint_schema
			AND tc.constraint_name = ccu.constraint_name
		WHERE tc.constraint_type = 'FOREIGN KEY'
			AND tc.table_schema = 'public'
	`);
	const dependencies = new Map(tables.map((table) => [table, new Set()]));
	for (const { table_name, referenced_table } of rows) {
		if (tableSet.has(table_name) && tableSet.has(referenced_table)) {
			dependencies.get(table_name).add(referenced_table);
		}
	}

	const ordered = [];
	const remaining = new Set(tables);
	while (remaining.size) {
		const ready = [...remaining].filter((table) =>
			[...dependencies.get(table)].every((dependency) => !remaining.has(dependency))
		);
		if (!ready.length) {
			throw new Error(`Foreign-key cycle prevents safe import: ${[...remaining].join(', ')}`);
		}
		for (const table of ready) {
			remaining.delete(table);
			ordered.push(table);
		}
	}
	return ordered;
}

async function countRows(pool, table) {
	const result = await pool.query(`SELECT count(*)::text AS count FROM public.${quoteIdentifier(table)}`);
	return BigInt(result.rows[0].count);
}

async function createImportLedger(pool) {
	await pool.query(`CREATE SCHEMA IF NOT EXISTS ${quoteIdentifier(MIGRATION_SCHEMA)}`);
	await pool.query(`
		CREATE TABLE IF NOT EXISTS ${quoteIdentifier(MIGRATION_SCHEMA)}.sqlite_import_run (
			id integer PRIMARY KEY CHECK (id = 1),
			source_sha256 text NOT NULL,
			status text NOT NULL CHECK (status IN ('running', 'complete')),
			started_at timestamptz NOT NULL DEFAULT now(),
			completed_at timestamptz
		)
	`);
	await pool.query(`
		CREATE TABLE IF NOT EXISTS ${quoteIdentifier(MIGRATION_SCHEMA)}.sqlite_import_table (
			table_name text PRIMARY KEY,
			row_count bigint NOT NULL,
			completed_at timestamptz NOT NULL DEFAULT now()
		)
	`);
}

async function importTable({ source, pool, table, columns, abortSignal }) {
	const sourceColumns = getSourceColumns(source, table);
	const targetColumnNames = columns.map(({ column_name }) => column_name);
	if (sourceColumns.length !== targetColumnNames.length || sourceColumns.some((name) => !targetColumnNames.includes(name))) {
		throw new Error(`SQLite and PostgreSQL columns differ for table "${table}".`);
	}

	const quotedColumns = targetColumnNames.map(quoteIdentifier).join(', ');
	const selectColumns = sourceColumns.map(quoteIdentifier).join(', ');
	const statement = source.prepare(`SELECT ${selectColumns} FROM ${quoteIdentifier(table)}`);
	const target = `public.${quoteIdentifier(table)}`;
	const copy = `COPY ${target} (${quotedColumns}) FROM STDIN WITH (FORMAT csv, NULL '\\N')`;
	const client = await pool.connect();
	let rowCount = 0;

	try {
		await client.query('BEGIN');
		const copyStream = client.query(copyFrom(copy));
		const encodeRows = new Transform({
			writableObjectMode: true,
			transform(row, _encoding, callback) {
				try {
					rowCount++;
					callback(null, formatCsvRow(row, columns));
				} catch (error) {
					callback(error);
				}
			}
		});
		await pipeline(Readable.from(statement.iterate()), encodeRows, copyStream, { signal: abortSignal });
		await client.query(`
			INSERT INTO ${quoteIdentifier(MIGRATION_SCHEMA)}.sqlite_import_table (table_name, row_count)
			VALUES ($1, $2)
		`, [table, String(rowCount)]);
		await client.query('COMMIT');
	} catch (error) {
		await client.query('ROLLBACK').catch(() => undefined);
		throw error;
	} finally {
		client.release();
	}

	return BigInt(rowCount);
}

async function resetSequences(pool, tables, columnsByTable) {
	for (const table of tables) {
		const serialColumn = columnsByTable.get(table).find(({ column_default }) =>
			column_default?.startsWith('nextval(')
		);
		if (!serialColumn) continue;

		const qualifiedTable = `public.${quoteIdentifier(table)}`;
		const sequenceName = `public.${quoteIdentifier(table)}`;
		await pool.query(`
			SELECT setval(
				pg_get_serial_sequence($1, $2),
				COALESCE(MAX(${quoteIdentifier(serialColumn.column_name)}), 1),
				COUNT(*) > 0
			)
			FROM ${qualifiedTable}
		`, [sequenceName, serialColumn.column_name]);
	}
}

export async function migrateSqliteToPostgres(sourcePath, databaseUrl, { signal } = {}) {
	if (!sourcePath) throw new Error('Provide the read-only SQLite source path.');
	if (!databaseUrl || !/^postgres(?:ql)?:\/\//i.test(databaseUrl)) {
		throw new Error('DATABASE_URL must be a PostgreSQL connection URL.');
	}

	const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
	source.defaultSafeIntegers(true);
	const pool = new Pool({ connectionString: databaseUrl, max: 1, application_name: 'capygg-sqlite-import' });

	try {
		const integrity = source.pragma('quick_check');
		if (integrity.some((entry) => entry.quick_check !== 'ok')) {
			throw new Error(`SQLite quick_check failed: ${JSON.stringify(integrity.slice(0, 5))}`);
		}
		const foreignKeyViolations = source.pragma('foreign_key_check');
		if (foreignKeyViolations.length) {
			throw new Error(`SQLite contains ${foreignKeyViolations.length} foreign-key violations; refusing import.`);
		}

		const sourceHash = await hashFile(sourcePath);
		const sourceTables = getSourceTables(source);
		const targetTables = await getTargetTables(pool);
		const missingTables = sourceTables.filter((table) => !targetTables.includes(table));
		if (missingTables.length) {
			throw new Error(`PostgreSQL schema is missing tables: ${missingTables.join(', ')}`);
		}
		if (sourceTables.length !== targetTables.length || targetTables.some((table) => !sourceTables.includes(table))) {
			throw new Error('SQLite and PostgreSQL table sets differ; refusing a partial import.');
		}

		const importOrder = await getImportOrder(pool, sourceTables);
		const columnsByTable = new Map();
		for (const table of importOrder) {
			const columns = await getTargetColumns(pool, table);
			const sourceColumns = getSourceColumns(source, table);
			if (columns.length !== sourceColumns.length || columns.some(({ column_name }) => !sourceColumns.includes(column_name))) {
				throw new Error(`SQLite and PostgreSQL columns differ for table "${table}".`);
			}
			columnsByTable.set(table, columns);
		}

		await createImportLedger(pool);
		const run = await pool.query(`
			SELECT source_sha256, status
			FROM ${quoteIdentifier(MIGRATION_SCHEMA)}.sqlite_import_run
			WHERE id = 1
		`);

		if (run.rows.length && run.rows[0].source_sha256 !== sourceHash) {
			throw new Error('PostgreSQL already contains an import from a different SQLite file; refusing to continue.');
		}
		if (!run.rows.length) {
			for (const table of importOrder) {
				if ((await countRows(pool, table)) !== 0n) {
					throw new Error(`PostgreSQL table "${table}" is not empty and has no import checkpoint.`);
				}
			}
			await pool.query(`
				INSERT INTO ${quoteIdentifier(MIGRATION_SCHEMA)}.sqlite_import_run (id, source_sha256, status)
				VALUES (1, $1, 'running')
			`, [sourceHash]);
		}

		const completedTables = await pool.query(`
			SELECT table_name, row_count::text AS row_count
			FROM ${quoteIdentifier(MIGRATION_SCHEMA)}.sqlite_import_table
		`);
		const completed = new Map(completedTables.rows.map(({ table_name, row_count }) => [table_name, BigInt(row_count)]));

		for (const table of importOrder) {
			const checkpoint = completed.get(table);
			if (checkpoint !== undefined) {
				const actual = await countRows(pool, table);
				if (actual !== checkpoint) {
					throw new Error(`Checkpoint row count mismatch for "${table}": expected ${checkpoint}, found ${actual}.`);
				}
				console.info(`Verified ${table}: ${actual} rows (already imported).`);
				continue;
			}

			if ((await countRows(pool, table)) !== 0n) {
				throw new Error(`PostgreSQL table "${table}" has rows without an import checkpoint.`);
			}

			const imported = await importTable({ source, pool, table, columns: columnsByTable.get(table), abortSignal: signal });
			const actual = await countRows(pool, table);
			if (actual !== imported) {
				throw new Error(`Row count mismatch for "${table}": imported ${imported}, found ${actual}.`);
			}
			console.info(`Imported ${table}: ${imported} rows.`);
		}

		await resetSequences(pool, importOrder, columnsByTable);
		await pool.query(`
			UPDATE ${quoteIdentifier(MIGRATION_SCHEMA)}.sqlite_import_run
			SET status = 'complete', completed_at = now()
			WHERE id = 1
		`);
		console.info(`SQLite import complete: ${importOrder.length} tables from SHA-256 ${sourceHash}.`);
	} finally {
		source.close();
		await pool.end();
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const controller = new AbortController();
	process.once('SIGINT', () => controller.abort(new Error('Import interrupted.')));
	process.once('SIGTERM', () => controller.abort(new Error('Import interrupted.')));

	try {
		await migrateSqliteToPostgres(process.argv[2] ?? process.env.SQLITE_IMPORT_PATH, process.env.DATABASE_URL, {
			signal: controller.signal
		});
	} catch (error) {
		console.error(`SQLite import failed: ${error instanceof Error ? error.message : String(error)}`);
		process.exitCode = 1;
	}
}
