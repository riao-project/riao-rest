import {
	ApiNextFunction,
	ApiRequest,
	ApiResponse,
	NotFoundError,
} from 'api-machine';
import { DatabaseRecordWithId } from './base-endpoint';
import { RiaoQueryEndpoint } from './base-query-endpoint';

export class RiaoGetOneEndpoint<
	T extends DatabaseRecordWithId,
> extends RiaoQueryEndpoint<T> {
	override path = '/:id';

	override getErrors() {
		return {
			not_found: new NotFoundError('Record not found'),
		};
	}

	override async handle(
		request: ApiRequest,
		// eslint-disable-next-line @typescript-eslint/no-unused-vars
		response: ApiResponse,
		// eslint-disable-next-line @typescript-eslint/no-unused-vars
		next: ApiNextFunction
	) {
		const id = (request.params as { id: string }).id;

		const restQueryBuilder = new this.restQueryBuilder({
			restQuery: this.restQueryInstance,
		});
		await restQueryBuilder.build({
			limit: 1,
			offset: 0,
		});

		restQueryBuilder.appendCondition({ id });

		const query = restQueryBuilder.getQuery();

		const record = await this.repo.findOne(query);
		if (!record) {
			throw this.getErrors().not_found;
		}

		return record;
	}
}
