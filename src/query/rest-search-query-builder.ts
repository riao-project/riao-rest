import {
	between,
	DatabaseFunctions,
	type DatabaseFunctionToken,
	gt,
	gte,
	inArray,
	like,
	lt,
	lte,
} from '@riao/dbal';
import { identifier } from '@riao/dbal/expression/identifier';
import type {
	RiaoAggregateColumn,
	RiaoSearchCondition,
} from '@riao/rest-contract';
import { UnprocessableEntityError } from 'api-machine';
import type { DatabaseRecordWithId } from '../endpoints/base-endpoint';
import { RestQueryBuilder } from './rest-query-builder';

export class RestSearchQueryBuilder<
	T extends DatabaseRecordWithId,
> extends RestQueryBuilder<T> {
	public async buildSearch(options: {
		where: RiaoSearchCondition[] | undefined;
		aggregates: RiaoAggregateColumn[] | undefined;
		groupBy: string[] | undefined;
	}) {
		if (options.where && options.where.length > 0) {
			this.searchWhere(options.where);
		}

		if (options.groupBy && options.groupBy.length > 0) {
			if (!options.aggregates || options.aggregates.length === 0) {
				throw new UnprocessableEntityError(
					'At least one aggregate is required when using groupBy.'
				);
			}

			if (!this.explicitColumns) {
				this.selectColumns = {};
			}

			this.searchGroupBy(options.groupBy);
		}

		if (options.aggregates && options.aggregates.length > 0) {
			if (!options.groupBy || options.groupBy.length === 0) {
				throw new UnprocessableEntityError(
					'At least one groupBy column is required when ' +
						'using aggregates.'
				);
			}

			this.searchAggregates(options.aggregates);
		}
	}

	protected searchWhere(conditions: RiaoSearchCondition[]) {
		for (const condition of conditions) {
			const mappedColumn = this.loadColumn({
				column: condition.column,
				requireStringOperation: 'filtering',
			});
			const key = mappedColumn.column as string;

			if (condition.operator === '<') {
				this.appendCondition({ [key]: lt(condition.value) });
			}
			else if (condition.operator === '<=') {
				this.appendCondition({ [key]: lte(condition.value) });
			}
			else if (condition.operator === '=') {
				this.appendCondition({ [key]: condition.value });
			}
			else if (condition.operator === '>') {
				this.appendCondition({ [key]: gt(condition.value) });
			}
			else if (condition.operator === '>=') {
				this.appendCondition({ [key]: gte(condition.value) });
			}
			else if (condition.operator === 'LIKE') {
				this.appendCondition({ [key]: like(condition.value) });
			}
			else if (condition.operator === 'INARRAY') {
				// Parse comma-separated values or array of values
				const values = Array.isArray(condition.value)
					? condition.value
					: String(condition.value)
						.split(',')
						.map((v) => v.trim());

				this.appendCondition({ [key]: inArray(values) });
			}
			else if (condition.operator === 'BETWEEN') {
				if (
					condition.minValue === undefined ||
					condition.maxValue === undefined
				) {
					throw new UnprocessableEntityError(
						'BETWEEN operator requires both minValue and ' +
							`maxValue for column "${condition.column}".`
					);
				}

				this.appendCondition({
					[key]: between(condition.minValue, condition.maxValue),
				});
			}
			else {
				throw new UnprocessableEntityError(
					`Unsupported operator "${condition.operator}" ` +
						`for column "${condition.column}".`
				);
			}
		}
	}

	protected searchGroupBy(groupBy: string[]) {
		if (!this.query.groupBy?.length) {
			this.query.groupBy = [];
		}

		for (const column of groupBy) {
			const mappedColumn = this.loadColumn({
				column,
				select: !this.explicitColumns,
				requireStringOperation: 'grouping',
			});

			this.query.groupBy.push(mappedColumn.column as string);
		}
	}

	protected searchAggregates(aggregates: RiaoAggregateColumn[]) {
		const existingKeys: string[] = [];

		for (const aggregate of aggregates) {
			const mappedColumn = this.loadColumn({
				column: aggregate.column,
				requireStringOperation:
					aggregate.function === 'count'
						? false
						: 'non-count aggregation',
			});

			const key = aggregate.alias || aggregate.column;
			if (existingKeys.includes(key)) {
				throw new UnprocessableEntityError(
					`Duplicate aggregate alias or column "${key}".`
				);
			}

			existingKeys.push(key);

			let dbfn: DatabaseFunctionToken;

			if (aggregate.function === 'count') {
				dbfn = DatabaseFunctions.count();
			}
			else if (aggregate.function === 'sum') {
				dbfn = DatabaseFunctions.sum(
					identifier(mappedColumn.column as string)
				);
			}
			else if (aggregate.function === 'avg') {
				dbfn = DatabaseFunctions.average(
					identifier(mappedColumn.column as string)
				);
			}
			else if (aggregate.function === 'min') {
				dbfn = DatabaseFunctions.min(
					identifier(mappedColumn.column as string)
				);
			}
			else if (aggregate.function === 'max') {
				dbfn = DatabaseFunctions.max(
					identifier(mappedColumn.column as string)
				);
			}
			else {
				throw new UnprocessableEntityError(
					`Aggregate function "${aggregate.function}" ` +
						'is not supported.'
				);
			}

			this.appendSelectColumn(key, {
				query: dbfn,
				as: key,
			});
		}
	}
}
