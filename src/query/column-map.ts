import type { DatabaseRecordWithId } from '../endpoints/base-endpoint';
import type { SelectColumn, Join } from '@riao/dbal';

/**
 * Defines a mapped column that can be queried/returned by endpoints.
 * Acts as an allow-list for which columns are exposed in responses.
 *
 * Supports:
 * - Column name mapping (database column → API field name)
 * - Joining other tables (denormalization)
 * - Database expressions/computed fields (SQL functions, etc.)
 */
export interface RiaoMappedColumn<T extends DatabaseRecordWithId> {
	/** Database column name, expression, or SelectColumn reference */
	column: SelectColumn<T> | string;
	/** Single or multiple joins required for this column */
	join?: Join | Join[];
}

/**
 * Complete column map for a resource, keyed by API field name.
 */
export type RiaoColumnMap<T extends DatabaseRecordWithId> = Record<
	string,
	RiaoMappedColumn<T>
>;
