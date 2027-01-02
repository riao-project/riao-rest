import { ApiNextFunction, ApiRequest, ApiResponse } from 'api-machine';
import { Router as ExpressRouter } from 'express';

import { DatabaseRecordWithId } from './base-endpoint';
import {
	ArrayValSan,
	ComposedValSan,
	EnumValidator,
	LengthValidator,
	ObjectValSan,
	PatternValidator,
	StringToNumberValSan,
} from 'valsan';

import { SelectQuery } from '@riao/dbal';
import { listValidators } from './get-list-endpoint';
import { EndpointMethod } from 'api-machine/router/endpoint';

import {
	RiaoSearchCondition,
	RiaoAggregateColumn,
	RiaoOrder,
	RiaoOrderDirection,
} from '@riao/rest-contract';
import { RiaoQueryEndpoint } from './base-query-endpoint';
import { RestSearchQueryBuilder } from '../query';

export const columnNameValidator = new ComposedValSan([
	new LengthValidator({ minLength: 1, maxLength: 255 }),
	new PatternValidator({ pattern: /^[a-zA-Z0-9_.]+$/ }),
]);

export const columnArrayValidator = new ArrayValSan({
	schema: columnNameValidator,
});

export const whereConditionValidator = new ObjectValSan({
	schema: {
		column: columnNameValidator,
		operator: new EnumValidator({
			allowedValues: [
				'=',
				'<',
				'<=',
				'>',
				'>=',
				'LIKE',
				'INARRAY',
				'BETWEEN',
			],
		}),
		// TODO: value: new ComposedValSan([...]),
	},
	// TODO: Disable once there's value validation
	allowAdditionalProperties: true,
});

export const whereArrayValidator = new ArrayValSan({
	schema: whereConditionValidator,
});

export const aggregateColumnValidator = new ObjectValSan({
	schema: {
		column: columnNameValidator,
		function: new EnumValidator({
			allowedValues: ['count', 'sum', 'avg', 'min', 'max'],
		}),
		alias: columnNameValidator.copy({ isOptional: true }),
	},
});

export const aggregateArrayValidator = new ArrayValSan({
	schema: aggregateColumnValidator,
});

export const columnOrderValidator = new EnumValidator<RiaoOrderDirection>({
	allowedValues: ['ASC', 'DESC'],
	isOptional: true,
});

export const createOrderValidator = (columns: string[]) =>
	new ObjectValSan({
		schema: Object.fromEntries(
			columns.map((column) => [column, columnOrderValidator])
		),
		isOptional: true,
	});

export const searchValidators = {
	...listValidators,
	columns: columnArrayValidator.copy({ isOptional: true }),
	where: whereArrayValidator.copy({ isOptional: true }),
	aggregates: aggregateArrayValidator.copy({ isOptional: true }),
	groupBy: columnArrayValidator.copy({ isOptional: true }),
};

export class RiaoSearchEndpoint<
	T extends DatabaseRecordWithId,
> extends RiaoQueryEndpoint<T> {
	override path = '/search';
	override method = EndpointMethod.POST;
	override statusCode: number = 200;

	override restQueryBuilder = RestSearchQueryBuilder;

	override bodyExample = {
		limit: 100,
		offset: 0,
		order: {
			name: 'ASC',
			id: 'ASC',
		},
	};

	override responseExample = {
		records: [{ id: 1, name: 'Example', email: 'example@example.com' }],
		count: 148,
	};

	override response = new ObjectValSan({
		schema: {
			records: new ArrayValSan({
				schema: new ObjectValSan({
					schema: {},
					allowAdditionalProperties: true,
				}),
			}),
			count: new ComposedValSan([new StringToNumberValSan()]),
		},
	});

	override async register(parentRouter: ExpressRouter, parentPath: string) {
		await super.register(parentRouter, parentPath);

		this.setQueryValsans();
	}

	protected setQueryValsans() {
		const columnMap = this.restQueryInstance.mapColumns();

		this.body = new ObjectValSan({
			schema: {
				limit: listValidators.limit,
				offset: listValidators.offset,
				columns: searchValidators.columns,
				where: searchValidators.where,
				aggregates: searchValidators.aggregates,
				groupBy: searchValidators.groupBy,
				order: createOrderValidator(Object.keys(columnMap)),
			},
		});
	}

	protected async getQuery(
		request: Pick<ApiRequest, 'body'>
	): Promise<SelectQuery<T>> {
		const columns = request.body['columns'] as string[] | undefined;
		const aggregates = request.body['aggregates'] as
			RiaoAggregateColumn[] | undefined;
		const where = request.body['where'] as
			RiaoSearchCondition[] | undefined;
		const groupBy = request.body['groupBy'] as string[] | undefined;
		const limit = request.body['limit'] as number | undefined;
		const offset = request.body['offset'] as number | undefined;
		const order = request.body['order'] as RiaoOrder | undefined;

		const restQueryBuilder = new this.restQueryBuilder({
			restQuery: this.restQueryInstance,
		});
		await restQueryBuilder.build({
			columns,
			limit,
			offset,
			order,
		});

		await restQueryBuilder.buildSearch({
			where,
			groupBy,
			aggregates,
		});

		return restQueryBuilder.getQuery();
	}

	override async handle(
		request: ApiRequest,
		// eslint-disable-next-line @typescript-eslint/no-unused-vars
		response: ApiResponse,
		// eslint-disable-next-line @typescript-eslint/no-unused-vars
		next: ApiNextFunction
	) {
		const query = await this.getQuery(request);

		const [records, count] = await Promise.all([
			// Find matching records
			this.repo.find(query),
			// Count total matching records
			this.repo.count({
				...query,
				limit: undefined,
				offset: undefined,
				orderBy: undefined,
			}),
		]);

		return {
			records,
			count,
		};
	}
}
