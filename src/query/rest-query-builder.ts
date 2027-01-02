import {
	and,
	type Expression,
	type Join,
	type SelectColumn,
	type SelectQuery,
} from '@riao/dbal';
import type { RiaoOrder } from '@riao/rest-contract';
import { UnprocessableEntityError } from 'api-machine';
import type { DatabaseRecordWithId } from '../endpoints/base-endpoint';
import type { RiaoColumnMap, RiaoMappedColumn } from './column-map';
import type { RestQuery } from './rest-query';

export interface RestQueryBuilderOptions<T extends DatabaseRecordWithId> {
	restQuery: RestQuery<T>;
}

export class RestQueryBuilder<T extends DatabaseRecordWithId> {
	protected restQuery: RestQuery<T>;

	protected columnMap: RiaoColumnMap<T>;
	protected query: SelectQuery<T>;

	protected selectColumns: Record<string, SelectColumn<T>> = {};
	protected joins = new Map<string, Join>();
	protected explicitColumns = false;

	constructor(options: RestQueryBuilderOptions<T>) {
		this.restQuery = options.restQuery;

		this.columnMap = this.restQuery.mapColumns();
		const defaults = this.restQuery.defaultQuery();
		this.query = { ...defaults };

		// Copy defaultQuery

		if (Array.isArray(defaults.where)) {
			// Keep the default expression grouped when conditions are appended.
			this.query.where = defaults.where.length
				? [[...defaults.where]]
				: [];
		}

		if (defaults.orderBy) {
			this.query.orderBy = { ...defaults.orderBy };
		}

		if (defaults.groupBy) {
			this.query.groupBy = [...defaults.groupBy];
		}

		if (defaults.columns) {
			this.query.columns = [...defaults.columns];
		}

		if (defaults.join) {
			this.query.join = [...defaults.join];
			for (const join of defaults.join) {
				this.joins.set(join.alias || join.table, join);
			}
		}
	}

	/**
	 * Build a query
	 */
	public async build(options: {
		columns?: string[];
		order?: Partial<RiaoOrder>;
		limit?: number;
		offset?: number;
	}) {
		if (options.limit !== undefined) {
			this.query.limit = options.limit;
		}

		if (options.offset !== undefined) {
			this.query.offset = options.offset;
		}

		if (options.columns !== undefined && options.columns.length > 0) {
			this.explicitColumns = true;
			this.buildRequestedSelectColumns(options.columns);
		}
		else {
			this.explicitColumns = false;
			this.buildDefaultSelectColumns();
		}

		if (
			options.order !== undefined &&
			Object.keys(options.order).length > 0
		) {
			this.buildOrder(options.order);
		}

		await this.buildBaseWhere();
	}

	public getQuery(): SelectQuery<T> {
		const columns = Object.values(this.selectColumns);
		if (columns.length > 0) {
			this.query.columns = columns;
		}
		else if (!this.query.columns?.length) {
			throw new Error(
				'No selectable columns are configured for this query.'
			);
		}

		if (this.joins.size > 0) {
			this.query.join = [...this.joins.values()];
		}

		return this.query;
	}

	/**
	 * Resolve a column from the column-map. Throws an error if the
	 * 	column is not found.
	 *
	 * @param column Mapped column key to retrieve
	 * @returns The mapped column object for the given key
	 */
	public getMappedColumn(column: string): RiaoMappedColumn<T> {
		if (!Object.hasOwn(this.columnMap, column)) {
			throw new UnprocessableEntityError(
				`Column "${column}" is not a valid selectable column.`
			);
		}

		return this.columnMap[column];
	}

	/**
	 * Load a column into the query
	 *
	 * @param column Column key to load into the query
	 * @returns The mapped column object for the given key
	 */
	public loadColumn(options: {
		column: string;
		mappedColumn?: RiaoMappedColumn<T>;
		select?: boolean;
		requireStringOperation?: boolean | string;
	}) {
		const { column, mappedColumn: initialMappedColumn } = options;
		let mappedColumn = initialMappedColumn;
		if (!mappedColumn) {
			mappedColumn = this.getMappedColumn(column);
		}

		/**
		 * TODO: Remove this once other column types are properly supported
		 */
		if (
			options.requireStringOperation &&
			typeof mappedColumn.column !== 'string'
		) {
			const operation =
				typeof options.requireStringOperation === 'string'
					? options.requireStringOperation
					: 'this operation';
			throw new UnprocessableEntityError(
				`Column "${column}" is not supported for ${operation}.`
			);
		}

		if (options.select && !Object.hasOwn(this.selectColumns, column)) {
			this.appendSelectColumn(column, mappedColumn.column);
		}

		this.loadColumnJoins(mappedColumn);

		return mappedColumn;
	}

	public loadColumnJoins(mappedColumn: RiaoMappedColumn<T>) {
		if (mappedColumn.join) {
			const joinList = Array.isArray(mappedColumn.join)
				? mappedColumn.join
				: [mappedColumn.join];

			for (const join of joinList) {
				this.joins.set(join.alias || join.table, join);
			}
		}
	}

	public appendCondition(condition: Expression) {
		if (!this.query.where) {
			this.query.where = [];
		}
		else if (!Array.isArray(this.query.where)) {
			this.query.where = [this.query.where];
		}

		if ((this.query.where as Expression[]).length > 0) {
			(this.query.where as Expression[]).push(and);
		}

		(this.query.where as Expression[]).push(condition);
	}

	/**
	 * By default (when the request does not specify columns), include all
	 * 	base-table columns (omit joins)
	 */
	protected buildDefaultSelectColumns() {
		for (const column of Object.keys(this.columnMap)) {
			// Getting the mapped column directly without loading
			const mappedColumn = this.getMappedColumn(column);

			// TODO: Also omit expression columns?
			const omit = mappedColumn.join;

			if (!omit) {
				this.loadColumn({ column, mappedColumn, select: true });
			}
		}
	}

	/**
	 * Build the select columns when the request specifies columns
	 *
	 * @param requestedColumns Array of column keys requested for selection
	 */
	protected buildRequestedSelectColumns(requestedColumns: string[]) {
		for (const column of requestedColumns) {
			this.loadColumn({ column, select: true });
		}
	}

	/**
	 * Append a select column to the query, using the given key
	 * and column definition.
	 *
	 * @param key The column mapping key
	 * @param column The column definition to append to the select statement
	 */
	protected appendSelectColumn(key: string, column: SelectColumn<T>) {
		Object.defineProperty(this.selectColumns, key, {
			value:
				typeof column === 'string'
					? { column, as: key }
					: { ...column, as: key },
			enumerable: true,
			configurable: true,
		});
	}

	protected async buildBaseWhere() {
		const conditions = await this.restQuery.baseWhere();

		for (const condition of conditions) {
			this.appendCondition(condition);
		}
	}

	protected buildOrder(order: Partial<RiaoOrder>) {
		for (const key of Object.keys(order)) {
			const mappedColumn = this.getMappedColumn(key);
			const direction = order[key];
			if (direction === undefined) {
				continue;
			}

			this.loadColumn({
				column: key,
				mappedColumn,
				requireStringOperation: 'sorting',
			});
			if (!this.query.orderBy) {
				this.query.orderBy = {};
			}

			this.query.orderBy[mappedColumn.column as keyof T] =
				direction || 'ASC';
		}
	}
}
